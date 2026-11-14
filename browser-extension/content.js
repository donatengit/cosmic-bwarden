if (typeof globalThis.browser === 'undefined') { globalThis.browser = globalThis.chrome; }

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // Presence probe from popup-fill.js. Any frame that has this script answers,
    // whether or not it matches the entry, so the popup can tell "no content
    // script here" (a reload fixes it) from "no fillable field here".
    if (message && message.type === "PING") {
        if (typeof sendResponse === 'function') sendResponse({ present: true });
        return;
    }
    if (message && message.type === "FILL_FORM") {
        // The vault entry's hosts, not the tab's: with all_frames the message
        // reaches every frame in the tab, and each one decides for itself.
        if (!hostMatchesAny(location.hostname, message.entryHosts)) return;
        const filled = fillForm(message.username || '', message.password || '');
        // Answer only when something was written. The message is broadcast to
        // every frame, and `tabs.sendMessage` resolves with the first response:
        // a "0 fields" answer from an unrelated frame (an ad iframe on the same
        // host, a shadow-root widget that matched nothing) would otherwise hide
        // a successful fill in the frame that has the form. A tab where no
        // frame answers is reported by the popup as "no fillable fields".
        if (filled > 0 && typeof sendResponse === 'function') sendResponse({ filled });
    }
});

// Writes the login and returns how many fields it wrote (0 when the page has
// no usable target), so the caller can report a no-op instead of closing the
// popup as if the fill had worked.
function fillForm(username, password) {
    // findPasswordInput/passwordInputsIn/findUsernameInput come from
    // content-heuristics.js; isVisible/formOf/treeRootOf/setInputValue from
    // content-dom.js (loaded before it).
    const passwordInputs = passwordInputsIn(document).filter(isVisible);

    if (passwordInputs.length === 0) {
        // Multi-step logins (Google/Microsoft/SSO-style) show only a
        // username/email field first; the password field appears after
        // "Next" is clicked.
        const usernameOnlyInput = findUsernameOnlyInput();
        if (!usernameOnlyInput) return 0;
        setInputValue(usernameOnlyInput, username);
        return 1;
    }

    let filled = 0;
    for (const passwordInput of passwordInputs) {
        const form = formOf(passwordInput);
        // One target per scope: on change-password and sign-up forms the
        // target is the current (or only) field, so a confirmation box is
        // never overwritten with the stored login password. A form whose only
        // password fields are PIN/one-time-code/card targets nothing, and the
        // null return is what keeps the vault password out of them. Without a
        // form, the field is its own scope.
        const target = findPasswordInput(form || passwordInput);
        if (!target || target !== passwordInput) continue;

        setInputValue(target, password);
        filled += 1;

        // A field inside a web component has no form and its shadow boundary
        // stops closest('form'), so the username is searched in the same tree
        // rather than the whole document.
        const usernameInput = findUsernameInput(form || treeRootOf(passwordInput));
        if (usernameInput) {
            setInputValue(usernameInput, username);
            filled += 1;
        }
    }
    return filled;
}
