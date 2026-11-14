// @vitest-environment jsdom
// Unit tests for password-target detection and submit capture. Split from
// content-heuristics.test.js to keep each test file within the project's size
// limit; both load the same shared source.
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
const { findPasswordInput, findSubmittedCredentials } = new Function(
    `${domSource}\n${source}\nreturn { findPasswordInput, findSubmittedCredentials };`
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

describe('findPasswordInput', () => {
    it('prefers an explicit current-password field', () => {
        const f = form(`
            <input type="password" name="new" autocomplete="new-password">
            <input type="password" name="current" autocomplete="current-password">
        `);
        expect(findPasswordInput(f).name).toBe('current');
    });

    it('skips a confirmation field when a plain password field exists', () => {
        const f = form(`
            <input type="password" name="password">
            <input type="password" name="confirmpassword">
        `);
        expect(findPasswordInput(f).name).toBe('password');
    });

    it('falls back to the first field when every field is new or confirmation', () => {
        const f = form(`
            <input type="password" name="new">
            <input type="password" name="confirm">
        `);
        expect(findPasswordInput(f).name).toBe('new');
    });

    it('returns null when the form has no password fields', () => {
        const f = form(`<input type="text" name="username">`);
        expect(findPasswordInput(f)).toBeNull();
    });

    it.each(['pin', 'verification-code'])('refuses to fill a %s field', (name) => {
        const f = form(`<input type="password" name="${name}" required>`);
        expect(findPasswordInput(f)).toBeNull();
    });

    it('refuses a field explicitly marked one-time-code', () => {
        const f = form(`<input type="password" name="p" autocomplete="one-time-code">`);
        expect(findPasswordInput(f)).toBeNull();
    });

    it('refuses a hidden password field', () => {
        const f = form(`<input type="password" name="password" style="display: none">`);
        expect(findPasswordInput(f)).toBeNull();
    });

    it('refuses a password field hidden by an ancestor wrapper', () => {
        document.body.innerHTML = `
            <div style="display: none">
                <form id="f"><input type="password" name="password"></form>
            </div>
        `;
        expect(findPasswordInput(document.getElementById('f'))).toBeNull();
    });

    it('picks the real password when an OTP field shares the form', () => {
        const f = form(`
            <input type="password" name="verification-code" autocomplete="one-time-code">
            <input type="password" name="password">
        `);
        expect(findPasswordInput(f).name).toBe('password');
    });

    it('accepts a single input as its own scope', () => {
        document.body.innerHTML = `<input id="p" type="password" name="password">`;
        const input = document.getElementById('p');
        expect(findPasswordInput(input)).toBe(input);
    });

    // Sites that mask a text field, or swap `type` for a "show password"
    // toggle, still mark it through autocomplete.
    it('accepts a text field marked autocomplete="current-password"', () => {
        const f = form(`
            <input type="text" name="email" autocomplete="username">
            <input type="text" name="pass" autocomplete="current-password">
        `);
        expect(findPasswordInput(f).name).toBe('pass');
    });

    it('accepts a text field marked autocomplete="new-password"', () => {
        const f = form(`<input type="text" name="newpass" autocomplete="new-password">`);
        expect(findPasswordInput(f).name).toBe('newpass');
    });

    // A "show password" toggle rewrites a real password input to type="text",
    // and several sites set no autocomplete at all — after the toggle only the
    // name still identifies the field. This is the reported login page.
    it('accepts a text field named like a password (show/hide toggle)', () => {
        const f = form(`
            <input type="text" autocomplete="email" name="user[login]" id="user_login">
            <input type="text" placeholder="Password" name="user[password]" id="password">
        `);
        expect(findPasswordInput(f).id).toBe('password');
    });

    it('accepts a password word followed only by generic words', () => {
        const f = form(`<input type="text" name="password-field">`);
        expect(findPasswordInput(f).name).toBe('password-field');
    });

    it('does not treat a name that continues after the password word as a password', () => {
        // A password-reset form's email box; writing the stored password here
        // would send it to the reset endpoint in the email field.
        const f = form(`<input type="text" name="password_reset_email">`);
        expect(findPasswordInput(f)).toBeNull();
    });

    it('prefers the account field over a confirm field when only the account field lost its type', () => {
        const f = form(`
            <input type="text" name="password">
            <input type="password" name="confirm_password">
        `);
        expect(findPasswordInput(f).name).toBe('password');
    });

    // The identifier check must not depend on attribute order. Joining every
    // attribute into one token list made `name="password" autocomplete="off"`
    // end in `off`, so a toggled field was invisible again.
    it('accepts a toggled field whose autocomplete is off', () => {
        const f = form(`<input type="text" name="password" autocomplete="off">`);
        expect(findPasswordInput(f).name).toBe('password');
    });

    it('accepts a placeholder hint when other attributes follow it', () => {
        const f = form(`
            <input type="text" id="q" placeholder="Enter password"
                   autocomplete="off" aria-describedby="pw-rules">
        `);
        expect(findPasswordInput(f).id).toBe('q');
    });

    it('accepts a placeholder that adds a word after Password', () => {
        const f = form(`<input type="text" id="q" placeholder="Password (required)">`);
        expect(findPasswordInput(f).id).toBe('q');
    });

    it('accepts a hint with guidance after the password word', () => {
        const f = form(`<input type="text" id="q" placeholder="Password (min 8 characters)">`);
        expect(findPasswordInput(f).id).toBe('q');
    });

    it('accepts a Login password hint', () => {
        const f = form(`<input type="text" id="q" placeholder="Login password">`);
        expect(findPasswordInput(f).id).toBe('q');
    });

    it('does not treat a username hint that mentions a password as a password', () => {
        const f = form(`
            <input type="text" name="email"
                   placeholder="Email or username — not your password">
        `);
        expect(findPasswordInput(f)).toBeNull();
    });

    it('does not treat a password hint box as the password field', () => {
        const f = form(`<input type="text" id="q" placeholder="Password hint">`);
        expect(findPasswordInput(f)).toBeNull();
    });

    // `aria-describedby` is an element id that describes the field, not a name.
    // The full exclusion list there made a real password field unfillable when
    // its help text was a common id like password-hint.
    it.each(['password-hint', 'passwordHint', 'password-error-message'])(
        'accepts a password field described by %s',
        (describedBy) => {
            const f = form(`
                <input type="password" id="password" aria-describedby="${describedBy}">
            `);
            expect(findPasswordInput(f).id).toBe('password');
        }
    );

    it('still refuses a password field described as a one-time code', () => {
        const f = form(`
            <input type="password" id="p" aria-describedby="oneTimeCodeDescription">
        `);
        expect(findPasswordInput(f)).toBeNull();
    });

    it('finds a password field inside an open shadow root', () => {
        const { form: f } = shadowForm(`<input type="password" name="password">`);
        expect(findPasswordInput(f).name).toBe('password');
    });

    it('finds a password field associated through the form attribute', () => {
        document.body.innerHTML = `
            <form id="f"><input type="password" name="password" form="g"></form>
            <form id="g"></form>
        `;
        expect(findPasswordInput(document.getElementById('g')).name).toBe('password');
    });
});

describe('findSubmittedCredentials', () => {
    it('captures username and password from a plain login form', () => {
        const f = form(`
            <input type="text" name="username" value="alice">
            <input type="password" name="password" value="secret1">
        `);
        expect(findSubmittedCredentials(f)).toEqual({ username: 'alice', password: 'secret1' });
    });

    it('trims whitespace around the username', () => {
        const f = form(`
            <input type="text" name="username" value="  alice  ">
            <input type="password" name="password" value="secret1">
        `);
        expect(findSubmittedCredentials(f).username).toBe('alice');
    });

    it('picks the last non-empty password (registration confirm field)', () => {
        const f = form(`
            <input type="email" name="email" value="alice@example.com">
            <input type="password" name="new-password" value="chosen-pw">
            <input type="password" name="confirm-password" value="chosen-pw">
        `);
        expect(findSubmittedCredentials(f)).toEqual({
            username: 'alice@example.com',
            password: 'chosen-pw',
        });
    });

    it('picks the new password on a change-password form, not the current one', () => {
        const f = form(`
            <input type="text" name="username" value="alice">
            <input type="password" name="current" value="old-pw">
            <input type="password" name="new" value="new-pw">
            <input type="password" name="confirm" value="new-pw">
        `);
        expect(findSubmittedCredentials(f).password).toBe('new-pw');
    });

    it('skips empty password inputs when picking the last one', () => {
        const f = form(`
            <input type="text" name="username" value="alice">
            <input type="password" name="password" value="secret1">
            <input type="password" name="unused" value="">
        `);
        expect(findSubmittedCredentials(f).password).toBe('secret1');
    });

    it('returns empty strings when the form is empty', () => {
        const f = form(`<input type="password" name="password" value="">`);
        expect(findSubmittedCredentials(f)).toEqual({ username: '', password: '' });
    });

    it('reports no password when the only password field is a PIN', () => {
        const f = form(`
            <input type="text" name="username" value="alice">
            <input type="password" name="pin" value="1234">
        `);
        expect(findSubmittedCredentials(f)).toEqual({ username: 'alice', password: '' });
    });

    it('captures the real password when an OTP field is also present', () => {
        const f = form(`
            <input type="text" name="username" value="alice">
            <input type="password" name="password" value="secret1">
            <input type="password" name="verification-code" value="123456">
        `);
        expect(findSubmittedCredentials(f).password).toBe('secret1');
    });

    it('captures a text field marked autocomplete="current-password"', () => {
        const f = form(`
            <input type="email" name="email" value="alice@example.com">
            <input type="text" name="pass" autocomplete="current-password" value="secret1">
        `);
        expect(findSubmittedCredentials(f)).toEqual({
            username: 'alice@example.com',
            password: 'secret1',
        });
    });

    it('captures a password field a show/hide toggle rewrote to type="text"', () => {
        const f = form(`
            <input type="text" autocomplete="email" name="user[login]" value="alice">
            <input type="text" name="user[password]" id="password" value="secret1">
        `);
        expect(findSubmittedCredentials(f)).toEqual({ username: 'alice', password: 'secret1' });
    });

    it('captures a password field described by a hint id', () => {
        const f = form(`
            <input type="text" name="username" value="alice">
            <input type="password" name="password" value="secret1"
                   aria-describedby="password-hint">
        `);
        expect(findSubmittedCredentials(f)).toEqual({ username: 'alice', password: 'secret1' });
    });

    it('captures credentials from a shadow-root login widget with no form', () => {
        document.body.innerHTML = '<div id="host"></div>';
        const root = document.getElementById('host').attachShadow({ mode: 'open' });
        root.innerHTML = `
            <input type="text" name="username" value="alice">
            <input type="password" name="password" value="secret1">
        `;
        expect(findSubmittedCredentials(root)).toEqual({ username: 'alice', password: 'secret1' });
    });
});
