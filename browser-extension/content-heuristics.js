// Shared pure DOM heuristics for the fill (content.js) and submit-capture
// (content-submit.js) content scripts. Must be listed after content-dom.js and
// before the scripts that call it in the manifest's content_scripts js array —
// all files share one isolated world.

const USERNAME_TEXT_INPUT_SELECTOR = 'input[type="text"], input[type="email"], input[type="tel"], input:not([type])';

// `type="password"` is the common case, but a masked field can also be a text
// input marked through autocomplete (custom widgets) or named like a password
// (a "show password" toggle rewrote `type` to `text`). Text inputs are scanned
// and then filtered by `isPasswordInput`, because the name check cannot be
// expressed as a selector without matching every text field on the page.
// Matched in JS rather than with a CSS attribute selector for the same reason
// attribute-value matching is avoided: case sensitivity and the `i` flag are
// not portable.
const PASSWORD_INPUT_SELECTOR = 'input[type="password"], input[autocomplete], input[type="text"], input:not([type])';
const PASSWORD_AUTOCOMPLETE = ["current-password", "new-password"];

// Words that name a password field. `pwd`, `pw` and `pass` are the common
// abbreviations. A trailing number (`password1`, `passwd2`) is still the same
// field; any other continuation is a different word (`passenger`, `passcode`).
const PASSWORD_WORDS = ["password", "passwd", "passphrase", "pwd", "pass", "pw"];
// `password-field` / `password_input` are still the field itself. Any other
// trailing word changes the meaning (`password_reset_email` is an email box).
const GENERIC_FIELD_WORDS = ["field", "input", "text", "box", "value", "control", "group"];
// A placeholder or aria-label is human text, so the password word may be at
// either end ("Enter password", "Password (required)"), but not in a hint that
// names another kind of field ("Email or username — not your password") or
// negates it.
const PASSWORD_HINT_NEGATIONS = ["not", "no", "never", "cannot", "cant", "without"];
const PASSWORD_HINT_OTHER_FIELD_WORDS = ["email", "username", "identifier", "hint"];

// Words that still disqualify a field when they appear only in its
// `aria-describedby`: one-time-code and card boxes are often described by an
// id such as `oneTimeCodeDescription`. Context words (`hint`, `message`,
// `comment`) are deliberately absent — `aria-describedby="password-hint"`
// describes a real password field, and reading the full exclusion list there
// made that field unfillable.
const EXCLUDED_DESCRIPTION_PREFIXES = [
    "otp", "otc", "totp", "mfa", "onetime", "twofa", "twofactor", "2fa",
];
const EXCLUDED_DESCRIPTION_TOKENS = ["code", "pin", "cvv", "cc", "card", "captcha", "recaptcha"];

// Identity roots. A token that starts with one scores full weight; one that
// merely contains it scores half. Tokens are split on camelCase and
// separators before the check, so `ldap-username`, `idLogin`, `user_name` and
// `emailAddress` all reach full weight, while a fused lowercase name like
// `idlogin` still matches at half weight. `benutzer` covers the German
// `benutzername` / `benutzer-id` login names.
const USERNAME_ROOTS = [
    "user", "username", "userid", "login", "email", "mail",
    "identifier", "account", "nickname", "handle", "phone", "mobile",
    "benutzer",
];

// Fields that are not login identifiers, whatever else they match. Short
// words are exact-token only: `pin` must not hit `shipping` and `cc` must not
// hit `success`. `address` is deliberately absent because `email-address` is
// a common login field name. `otc`, `onetime`, `twofa`, `2fa` and `approvals`
// mirror the one-time-code names Bitwarden keeps in its TOTP list —
// Microsoft's TOTP input is `otc-confirmation-input`, and the two-factor
// names can appear on a username-only step, where a fill would write the
// stored username into the code box.
const EXCLUDED_PREFIXES = [
    "search", "query", "filter", "find", "captcha", "recaptcha",
    "newsletter", "subscribe", "verification", "otp", "otc", "totp", "mfa",
    "csrf", "token", "onetime", "twofa", "twofactor", "2fa", "approvals",
];
const EXCLUDED_TOKENS = [
    "code", "pin", "cvv", "cc", "card", "company", "organization",
    "organisation", "website", "url", "message", "subject", "comment",
];

// Current/new password words. Prefix matching on normalized tokens tells
// `currentpassword`, `old_password` and `confirm-password` apart without
// matching `gold` for `old`.
const PASSWORD_CURRENT_HINTS = ["current", "old", "existing"];
const PASSWORD_NEW_HINTS = ["new", "confirm", "repeat", "again", "verify", "retype"];

// Split a DOM attribute into lowercase word tokens: camelCase boundaries and
// any non-alphanumeric run separate words.
function tokens(value) {
    if (!value) return [];
    return String(value)
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
}

// Text of the <label> elements associated with the input — wrapping label or
// `label[for=...]`. Often the only human-readable name when a framework
// generates opaque ids; `input.labels` covers both association forms.
function labelText(input) {
    if (!input.labels || input.labels.length === 0) return "";
    return Array.from(input.labels).map(label => label.textContent).join(" ");
}

// Everything that names the field itself. `aria-describedby` is deliberately
// absent: it is an element id that *describes* the field ("password-hint",
// "password-error-message"), so reading it as a name both invents signals and
// disqualifies fields whose help text happens to contain an excluded word.
function identityText(input) {
    return [input.name, input.id, input.placeholder,
        input.getAttribute("aria-label"), input.getAttribute("autocomplete")]
        .filter(Boolean).join(" ");
}

function matchScore(text, full, half) {
    let score = 0;
    for (const token of tokens(text)) {
        if (USERNAME_ROOTS.some(root => token.startsWith(root))) score += full;
        else if (USERNAME_ROOTS.some(root => token.includes(root))) score += half;
    }
    return score;
}

function isExcluded(text) {
    return tokens(text).some(token =>
        EXCLUDED_PREFIXES.some(prefix => token.startsWith(prefix)) ||
        EXCLUDED_TOKENS.includes(token));
}

// A form whose own id/name/class/action reads as a non-login form (a
// newsletter signup, for example). Only consulted on the document-wide
// multi-step path: there the scope is every field on the page, so a footer
// signup field would otherwise be filled with the stored username.
function formIsNonLogin(input) {
    const form = formOf(input);
    if (!form) return false;
    return isExcluded([form.id, form.name, form.className,
        form.getAttribute("action")].filter(Boolean).join(" "));
}

// Scoring, not boolean matching: autocomplete is the strongest signal, then
// name/id, then human-facing hints. `required` only breaks ties — many login
// forms never set it, and setting it is a validation choice, not an identity
// signal. An exclusion outweighs any combination of positives.
function scoreUsernameInput(input) {
    const identity = [input.name, input.id].filter(Boolean).join(" ");
    const hints = [
        input.placeholder,
        input.getAttribute("aria-label"),
        input.getAttribute("data-testid"),
        input.getAttribute("aria-describedby"),
        labelText(input),
    ].filter(Boolean).join(" ");
    const autocomplete = tokens(input.getAttribute("autocomplete"));
    const type = (input.type || "").toLowerCase();

    let score = matchScore(identity, 60, 25) + matchScore(hints, 30, 12);
    if (autocomplete.includes("username")) score += 100;
    if (autocomplete.includes("email")) score += 80;
    // `type="email"` is a login-identifier signal on its own: providers
    // routinely leave name/id empty and mark the field only this way.
    if (type === "email") score += 30;
    if (isExcluded(identity) || isExcluded(hints)) score -= 200;
    // Applied after the exclusions, and only when a positive signal already
    // matched: on its own `required` made any lone required text field (an
    // OTP box) eligible for the username.
    if (score > 0 && (input.required || input.getAttribute("aria-required") === "true")) score += 10;
    return score;
}

function bestUsernameCandidate(candidates) {
    let best = null;
    let bestScore = 0;
    for (const input of candidates) {
        const score = scoreUsernameInput(input);
        if (score > bestScore) {
            best = input;
            bestScore = score;
        }
    }
    return best;
}

// A password word, with the numeric suffix sites use for repeated fields
// (`password1`, `passwd2`). The remainder may only be digits, so `passenger`
// and `passcode` are not passwords.
function isPasswordWord(word) {
    return PASSWORD_WORDS.some(root => word === root ||
        (word.startsWith(root) && /^\d+$/.test(word.slice(root.length))));
}

// The name must *end* in the password word (`user[password]`,
// `login_password`, `password1`) or have only generic words after it
// (`password-field`). That is what separates the password box from
// `password_reset_email`.
function identifierNamesPassword(text) {
    const words = tokens(text);
    if (words.length === 0) return false;
    if (isPasswordWord(words[words.length - 1])) return true;
    return isPasswordWord(words[0]) &&
        words.slice(1).every(word => GENERIC_FIELD_WORDS.includes(word));
}

// Placeholder / aria-label: the password word must be at either end ("Enter
// password", "Password (required)"), and the hint must not name a different
// kind of field ("Email or username — not your password"), negate the word, or
// be excluded itself (a search box whose placeholder says "Search password").
function hintNamesPassword(text) {
    const words = tokens(text);
    if (words.length === 0) return false;
    if (isExcluded(text)) return false;
    if (words.some(word => PASSWORD_HINT_NEGATIONS.includes(word))) return false;
    if (words.some(word => PASSWORD_HINT_OTHER_FIELD_WORDS.includes(word))) return false;
    return isPasswordWord(words[0]) || isPasswordWord(words[words.length - 1]);
}

// A text field named like a password: each identifier is checked on its own.
// Joining every attribute into one token list made the result depend on
// attribute order — `name="password" autocomplete="off"` ended in `off`, so a
// show/hide toggle that rewrote `type` left the field undiscoverable. The
// autocomplete and aria-describedby attributes are deliberately not part of
// this test: autocomplete has its own signal below, and aria-describedby is an
// element id reference, not a name.
function looksLikePasswordField(input) {
    if ([input.name, input.id].some(identifierNamesPassword)) return true;
    return [input.placeholder, input.getAttribute("aria-label")].some(hintNamesPassword);
}

// `el.type` normalizes a missing or unknown attribute to "text", so this is
// also true for `<input>` with no type; toggles always produce type="text".
function isTextInput(el) {
    return (el.type || "").toLowerCase() === "text";
}

function hasPasswordAutocomplete(el) {
    const autocomplete = (el.getAttribute("autocomplete") || "").toLowerCase();
    return autocomplete.split(/\s+/).some(value => PASSWORD_AUTOCOMPLETE.includes(value));
}

// A password field the vault may write into: `type="password"`, a text field
// whose autocomplete says it holds a password, or a text field named like one.
// The last case matters because the ubiquitous "show password" toggle rewrites
// a real password input to `type="text"`, and a site may set no `autocomplete`
// at all: after the toggle the field was invisible to every other signal and
// the fill silently degraded to username-only. The user having clicked Fill
// does not license "write into the only visible text box" — on a multi-step
// login that box is the identifier. PINs, one-time codes and card fields are
// routinely masked; isExcludedPasswordInput still wins over any name match.
function isPasswordInput(el) {
    if (!el || el.tagName !== "INPUT") return false;
    if ((el.type || "").toLowerCase() === "password") return true;
    if (hasPasswordAutocomplete(el)) return true;
    return isTextInput(el) && looksLikePasswordField(el);
}

// Every password-like field under `scope` — including a text field whose
// `type` a show/hide toggle rewrote, fields inside open shadow roots, and
// fields associated with a form through the `form` attribute (which are not
// descendants of it — `form.elements` is the only cheap way to reach them,
// without scanning the whole document for every form).
function passwordInputsIn(scope) {
    const inputs = collectElements(scope, PASSWORD_INPUT_SELECTOR).filter(isPasswordInput);
    if (scope && scope.tagName === "FORM" && scope.elements) {
        for (const input of scope.elements) {
            if (input.form === scope && isPasswordInput(input) && !inputs.includes(input)) inputs.push(input);
        }
    }
    return inputs;
}

// Visible username-like fields under `scope`. Same `form.elements` handling as
// above: SPAs that keep the email field in a header component associate it
// with the form by id, so it is not in the form's subtree. A password field
// is never a username candidate — including one a show/hide toggle rewrote to
// `type="text"`, whose `user[password]` name otherwise scores on the `user`
// root and could be filled after the password, overwriting it.
function usernameInputsIn(scope) {
    const isCandidate = input => !isPasswordInput(input);
    const candidates = collectElements(scope, USERNAME_TEXT_INPUT_SELECTOR)
        .filter(input => isCandidate(input) && isVisible(input));
    if (scope && scope.tagName === "FORM" && scope.elements) {
        for (const input of scope.elements) {
            if (input.form === scope && input.matches(USERNAME_TEXT_INPUT_SELECTOR)
                && isCandidate(input) && !candidates.includes(input) && isVisible(input)) {
                candidates.push(input);
            }
        }
    }
    return candidates;
}

// Finds the best username-like field within `scope` (typically a <form> that
// already contains a password field, or the shadow root of a login widget).
// When nothing scores, the first non-excluded visible candidate is used
// because the scope is already narrowed to one form; a search/captcha/OTP
// field never is, so it returns null and the caller fills nothing.
function findUsernameInput(scope) {
    const candidates = usernameInputsIn(scope);
    return bestUsernameCandidate(candidates) ||
        candidates.find(input => scoreUsernameInput(input) >= 0) || null;
}

// Finds a username-only field anywhere on the page, for multi-step logins
// (Google/Microsoft/SSO-style) whose first screen has no password field yet.
// Unlike findUsernameInput, this never falls back to "first visible field":
// the scope here is the whole document, so a search box, a newsletter signup
// field or an OTP box would otherwise get filled instead.
function findUsernameOnlyInput() {
    const candidates = collectElements(document, USERNAME_TEXT_INPUT_SELECTOR)
        .filter(input => isVisible(input) && !isPasswordInput(input) && !formIsNonLogin(input));
    return bestUsernameCandidate(candidates);
}

// Which password of a form this is: the field holding the account password,
// or a new/confirmation field that must not receive a stored password.
function passwordRole(input) {
    const autocomplete = (input.getAttribute("autocomplete") || "").toLowerCase();
    if (autocomplete.includes("current-password")) return "current";
    if (autocomplete.includes("new-password")) return "new";
    const words = tokens([input.name, input.id, input.placeholder, input.getAttribute("aria-label")]
        .filter(Boolean).join(" "));
    if (words.some(word => PASSWORD_CURRENT_HINTS.some(hint => word.startsWith(hint)))) return "current";
    if (words.some(word => PASSWORD_NEW_HINTS.some(hint => word.startsWith(hint)))) return "new";
    return "unknown";
}

// A password-typed field that is not a stored-login target: PINs, one-time
// codes and card fields are routinely `type="password"` for masking, and a
// vault password must never be written into them. The field's own naming
// attributes get the full list; its description gets only the purpose words,
// so `aria-describedby="password-hint"` does not hide a real password field.
function descriptionIsExcluded(text) {
    return tokens(text).some(token =>
        EXCLUDED_DESCRIPTION_PREFIXES.some(prefix => token.startsWith(prefix)) ||
        EXCLUDED_DESCRIPTION_TOKENS.includes(token));
}

function isExcludedPasswordInput(input) {
    return isExcluded(identityText(input)) ||
        descriptionIsExcluded(input.getAttribute("aria-describedby"));
}

// The password field a stored login should be written into: an explicit
// current-password field, else the first field that is not a new/confirm
// field, else the first usable field (sign-up-only forms). One target per
// scope, so a confirmation box is never overwritten with the stored password,
// and a `type="password"` confirmation does not outrank the account field just
// because a toggle stripped the account field's type. `scope` may be a form, a
// container, a shadow root, or the input itself; null means filling nothing.
function findPasswordInput(scope) {
    const usable = passwordInputsIn(scope)
        .filter(input => isVisible(input) && !isExcludedPasswordInput(input));
    if (usable.length === 0) return null;
    const current = usable.find(input => passwordRole(input) === "current");
    if (current) return current;
    const notConfirm = usable.filter(input => passwordRole(input) !== "new");
    const pool = notConfirm.length > 0 ? notConfirm : usable;
    // Among fields with the same role, a masked or autocomplete-marked field
    // is a stronger signal than a name-only match.
    const marked = pool.filter(input =>
        (input.type || "").toLowerCase() === "password" || hasPasswordAutocomplete(input));
    return (marked.length > 0 ? marked : pool)[0];
}

// Credentials present in `scope` at submit time. The password is the value of
// the last non-empty password input: on registration and change-password forms
// that is the freshly chosen (or confirmed) password, not the old one.
// Excluded fields (PIN, one-time code, card) are ignored, so a form that only
// has those reports no password and the background offers no save.
function findSubmittedCredentials(scope) {
    let password = '';
    for (const input of passwordInputsIn(scope)) {
        if (isExcludedPasswordInput(input)) continue;
        if (input.value) password = input.value;
    }

    const usernameInput = findUsernameInput(scope);
    const username = usernameInput ? usernameInput.value.trim() : '';

    return { username, password };
}
