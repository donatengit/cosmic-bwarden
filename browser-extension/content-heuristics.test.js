// @vitest-environment jsdom
// Unit tests for the username heuristics shared by fill and submit capture.
// Password-target detection lives in content-password.test.js (the two files
// keep each test module within the project's size limit).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const domSource = readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), 'content-dom.js'),
    'utf8'
);
const source = readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), 'content-heuristics.js'),
    'utf8'
);
// Vitest files are ESM (strict mode), where eval() keeps function declarations
// local — load through new Function and return the helpers instead.
// content-dom.js must be in scope: the heuristics call its visibility and
// shadow-traversal helpers.
const { findUsernameInput, findUsernameOnlyInput } = new Function(
    `${domSource}\n${source}\nreturn { findUsernameInput, findUsernameOnlyInput };`
)();

function form(html) {
    document.body.innerHTML = `<form id="f">${html}</form>`;
    return document.getElementById('f');
}

function shadowForm(html) {
    document.body.innerHTML = '<div id="host"></div>';
    const root = document.getElementById('host').attachShadow({ mode: 'open' });
    root.innerHTML = `<form id="sf">${html}</form>`;
    return { root, form: root.getElementById('sf') };
}

describe('findUsernameInput', () => {
    it('prefers inputs whose name/id/placeholder look like a username', () => {
        const f = form(`
            <input type="text" name="captcha">
            <input type="text" name="login-user">
        `);
        expect(findUsernameInput(f).name).toBe('login-user');
    });

    it('matches email-type inputs by name', () => {
        const f = form(`<input type="email" name="email"><input type="password" name="p">`);
        expect(findUsernameInput(f).name).toBe('email');
    });

    it('falls back to the first text input when nothing matches', () => {
        const f = form(`<input type="text" name="first"><input type="text" name="second">`);
        expect(findUsernameInput(f).name).toBe('first');
    });

    it('returns null when the form has no text inputs', () => {
        const f = form(`<input type="password" name="p">`);
        expect(findUsernameInput(f)).toBeNull();
    });

    it('matches a hyphenated compound at full weight', () => {
        const f = form(`
            <input type="text" name="first">
            <input type="text" name="ldap-username">
        `);
        expect(findUsernameInput(f).name).toBe('ldap-username');
    });

    it('splits camelCase before matching (idLogin)', () => {
        const f = form(`
            <input type="text" name="first">
            <input type="text" id="idLogin">
        `);
        expect(findUsernameInput(f).id).toBe('idLogin');
    });

    it('matches a fused lowercase keyword at half weight', () => {
        const f = form(`
            <input type="text" name="first">
            <input type="text" name="idlogin">
        `);
        expect(findUsernameInput(f).name).toBe('idlogin');
    });

    it('uses required only as a tie-break, never as a gate', () => {
        const f = form(`
            <input type="text" name="user_a">
            <input type="text" name="user_b" required>
        `);
        expect(findUsernameInput(f).name).toBe('user_b');
    });

    it('finds a plain login field that is not required', () => {
        const f = form(`<input type="text" name="login">`);
        expect(findUsernameInput(f).name).toBe('login');
    });

    it('prefers a username field over a newsletter or search field', () => {
        const f = form(`
            <input type="email" name="newsletter-email" required>
            <input type="text" name="username">
        `);
        expect(findUsernameInput(f).name).toBe('username');
    });

    it('reads the data-testid hint', () => {
        const f = form(`<input type="text" name="first" data-testid="username">`);
        expect(findUsernameInput(f).name).toBe('first');
    });

    it('reads the aria-label hint', () => {
        const f = form(`<input type="text" name="first" aria-label="Login">`);
        expect(findUsernameInput(f).name).toBe('first');
    });

    it('reads the text of an associated label', () => {
        const f = form(`
            <input type="text" name="first">
            <label for="uid">Email address</label>
            <input type="text" id="uid">
        `);
        expect(findUsernameInput(f).id).toBe('uid');
    });

    it('does not fall back to a search box in a password form', () => {
        const f = form(`
            <input type="text" name="site-search" placeholder="Search">
            <input type="password" name="password">
        `);
        expect(findUsernameInput(f)).toBeNull();
    });

    // A field associated through the `form` attribute is not a DOM descendant
    // of the form, so a descendant-only query misses it: the password gets
    // filled and the username silently does not.
    it('finds a username associated through the form attribute', () => {
        document.body.innerHTML = `
            <input type="email" name="email" form="f">
            <form id="f"><input type="password" name="password"></form>
        `;
        const f = document.getElementById('f');
        expect(findUsernameInput(f).name).toBe('email');
    });

    it('finds a username inside the same shadow root', () => {
        const { form: f } = shadowForm(`
            <input type="text" name="username">
            <input type="password" name="password">
        `);
        expect(findUsernameInput(f).name).toBe('username');
    });

    it('skips a honeypot hidden by an ancestor wrapper', () => {
        document.body.innerHTML = `
            <div style="display: none">
                <input type="text" name="username" id="decoy">
            </div>
            <form id="f">
                <input type="text" name="user" id="real">
                <input type="password" name="password">
            </form>
        `;
        expect(findUsernameInput(document.getElementById('f')).id).toBe('real');
    });

    // A password field a show/hide toggle rewrote to type="text" is a text
    // input too. Left in the candidate pool, `user[password]` scores on the
    // `user` root and would be filled with the username after the password.
    it('does not treat a toggled password field as the username', () => {
        const f = form(`
            <input type="text" id="uid">
            <input type="text" name="user[password]" id="password">
        `);
        expect(findUsernameInput(f).id).toBe('uid');
    });
});

describe('findUsernameOnlyInput', () => {
    it('finds a username field by autocomplete when no password field exists yet', () => {
        // Multi-step logins (Google/Microsoft/SSO-style): the first screen
        // only has an email/username field, no password field.
        form(`<input type="email" name="identifier" autocomplete="username">`);
        expect(findUsernameOnlyInput().name).toBe('identifier');
    });

    it('finds a username field by keyword when no password field exists yet', () => {
        form(`<input type="text" name="login-user">`);
        expect(findUsernameOnlyInput().name).toBe('login-user');
    });

    it('accepts a bare email-type field as a username signal', () => {
        // Providers routinely leave name/id empty and mark the field only
        // with type="email".
        form(`<input type="email">`);
        expect(findUsernameOnlyInput()).not.toBeNull();
    });

    it('reads an associated label when name and id are opaque', () => {
        form(`<label for="uid">Email address</label><input type="text" id="uid">`);
        expect(findUsernameOnlyInput().id).toBe('uid');
    });

    it('matches a German benutzername field', () => {
        form(`<input type="text" name="benutzername">`);
        expect(findUsernameOnlyInput().name).toBe('benutzername');
    });

    it('accepts autocomplete="email" as a username signal', () => {
        form(`<input type="text" name="q" autocomplete="email">`);
        expect(findUsernameOnlyInput().name).toBe('q');
    });

    it('does not fall back to an unrelated field (e.g. a search box)', () => {
        form(`<input type="text" name="site-search" placeholder="Search...">`);
        expect(findUsernameOnlyInput()).toBeNull();
    });

    it('rejects a required newsletter field when no login field is present', () => {
        form(`<input type="email" name="newsletter-email" required autocomplete="email">`);
        expect(findUsernameOnlyInput()).toBeNull();
    });

    it('rejects a field that is also required', () => {
        form(`<input type="text" name="sms-code" required>`);
        expect(findUsernameOnlyInput()).toBeNull();
    });

    it.each(['verification-code', 'pin', 'captcha', 'site-search'])(
        'does not fill a %s field',
        (name) => {
            form(`<input type="text" name="${name}" required>`);
            expect(findUsernameOnlyInput()).toBeNull();
        }
    );

    it('does not treat required as a signal on its own', () => {
        form(`<input type="text" name="promo" required>`);
        expect(findUsernameOnlyInput()).toBeNull();
    });

    it('does not fill a one-time-code field named otc-confirmation', () => {
        // Microsoft marks its TOTP box `otc-confirmation-input`; filling the
        // stored username into it at the second step is a visible bug.
        form(`<input type="text" id="otc-confirmation-input" required>`);
        expect(findUsernameOnlyInput()).toBeNull();
    });

    it('does not fill a field described by aria-describedby as a one-time code', () => {
        form(`<input type="text" name="q" aria-describedby="oneTimeCodeDescription" required>`);
        expect(findUsernameOnlyInput()).toBeNull();
    });

    it('does not fill a field inside a newsletter signup form', () => {
        document.body.innerHTML = `
            <form id="newsletter-signup"><input type="email"></form>
        `;
        expect(findUsernameOnlyInput()).toBeNull();
    });

    it('returns null on a page with no text inputs', () => {
        form(`<input type="password" name="password">`);
        expect(findUsernameOnlyInput()).toBeNull();
    });

    it('skips hidden fields such as honeypots', () => {
        form(`
            <input type="text" name="user" style="display: none">
            <input type="email" name="email-real" autocomplete="username">
        `);
        expect(findUsernameOnlyInput().name).toBe('email-real');
    });

    it('finds a username field inside an open shadow root', () => {
        shadowForm(`<input type="email" name="identifier" autocomplete="username">`);
        expect(findUsernameOnlyInput().name).toBe('identifier');
    });

    it('does not treat a toggled password field as a username-only field', () => {
        form(`<input type="text" name="user[password]" id="password">`);
        expect(findUsernameOnlyInput()).toBeNull();
    });
});

