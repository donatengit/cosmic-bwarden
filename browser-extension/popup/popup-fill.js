// Fill: write a Login entry into the active tab's form.
// Split out of popup.js once that file passed the project's target size; the
// functions call popup.js globals (browser, showStatus, extractDomain) from
// their bodies only. hostMatches comes from host-match.js, loaded before this
// file.

// ── Fill ──────────────────────────────────────────────────────────────────────
// `UriMatchType` is a serde_repr enum on the wire: Never = 5. The agent skips
// those URIs when it decides which entries belong to a host, so the popup must
// skip them too — a URI the entry explicitly says never to use must not be the
// reason a password is written somewhere.
const URI_MATCH_NEVER = 5;

const PAGE_NOT_RESPONDING = "The page did not respond. Reload it and try again.";
const NO_FILLABLE_FIELDS = "No fillable fields found on this page.";

// Same normalization the agent applies to stored hosts and to the tab domain
// (`cosmarden_core::domain::host_from_uri`): lowercase, no leading `www.`.
// Keeping `www.` here made a name-only entry matched as example.com miss a
// login iframe on login.example.com — the two are one site, not siblings.
function normalizeHost(host) {
    return String(host || '').toLowerCase().replace(/^www\./, '');
}

function hostFromVaultUri(uri) {
    if (!uri) return null;
    try {
        const url = new URL(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(uri) ? uri : `https://${uri}`);
        return normalizeHost(url.hostname) || null;
    } catch { return null; }
}

// Mirrors `cosmarden_core::domain::host_from_name`: only a hostname-shaped name
// is a site anchor. Free text, email addresses and dotless names are not.
function hostFromEntryName(name) {
    const n = String(name || '').trim();
    if (!n || n.includes(' ') || n.includes('@') || !n.includes('.')) return null;
    return hostFromVaultUri(n);
}

// Hosts a frame may receive the password on. Stored URI hosts always count.
// When the agent matched this entry to the tab's domain, the tab's own host is
// added too: that match may come from the PSL eTLD+1 rule, which no stored URI
// host spells out. A legacy entry with no usable URI host was matched through
// its hostname-shaped name, so the name's host is added as the only anchor that
// also covers a sibling-subdomain login frame.
function fillHosts(entry, tabHost, agentMatched) {
    const login = (entry && entry.data && entry.data.Login) || {};
    const stored = ((login.uris) || [])
        .filter(u => !u || u.match_type !== URI_MATCH_NEVER)
        .map(u => hostFromVaultUri(u && u.uri))
        .filter(Boolean);
    const hosts = stored.slice();
    if (agentMatched) {
        const tab = normalizeHost(tabHost);
        if (tab) hosts.push(tab);
        if (stored.length === 0) {
            const nameHost = hostFromEntryName(entry && entry.name);
            if (nameHost) hosts.push(nameHost);
        }
    }
    return [...new Set(hosts)];
}

// For rows from search or favourites (not the tab-domain list), the stored
// URIs are the only local evidence that this entry belongs to the site. Kept
// strict: a free-text entry name must not authorize a fill the user reached
// through a search.
function entryMatchesTab(login, tabUrl) {
    let tabHost;
    try { tabHost = new URL(tabUrl).hostname; } catch { return false; }
    const uris = (login && login.uris) || [];
    for (const u of uris) {
        if (u && u.match_type === URI_MATCH_NEVER) continue;
        const h = hostFromVaultUri(u && u.uri);
        if (h && hostMatches(tabHost, h)) return true;
    }
    return false;
}

// Ask the agent the question the list asks. A row reached through search or
// favourites was not part of the domain list, but its fill answer must not
// depend on which list the user is looking at: the agent still knows the PSL
// eTLD+1 and the hostname-shaped-name fallback, and the popup cannot re-derive
// either. An unreachable agent just falls back to the stored-URI gate.
async function entryMatchedByAgent(id, domain) {
    if (!domain) return false;
    try {
        const response = await browser.runtime.sendMessage({
            "GetSidebarEntries": {
                "query": null, "entry_type": null, "only_pinned": false, "domain": domain
            }
        });
        const entries = (response && response.SidebarEntries && response.SidebarEntries.entries) || [];
        return entries.some(entry => entry && entry.id === id);
    } catch { return false; }
}

// A page loaded before the extension was installed or reloaded has no content
// script at all. That failure does get better on reload, unlike a page with no
// usable field, so it gets its own message.
async function contentScriptPresent(tabId) {
    try {
        const answer = await browser.tabs.sendMessage(tabId, { type: "PING" });
        return !!(answer && answer.present);
    } catch { return false; }
}

async function fillEntry(id, { fromDomainList = false } = {}) {
    try {
        const response = await browser.runtime.sendMessage({ "GetEntry": { "id": id, "password": null } });
        if (!response || !response.Entry) {
            // A reprompt-gated entry answers `reprompt_required`: the popup has
            // no field to ask for the master password, so this path can only
            // report where the fill is possible. Every other error used to be
            // ignored, leaving a button that did nothing at all.
            const message = response && response.Error && response.Error.message;
            showStatus(message === "reprompt_required"
                ? "This login requires master-password confirmation; fill it from the Cosmarden app."
                : `Could not read this login${message ? `: ${message}` : "."}`, 'error');
            return;
        }

        const entry = response.Entry.entry;
        const login = entry.data.Login;
        if (!login) { showStatus("Not a login entry."); return; }
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
        if (!tab) return;

        // Lowercased, `www.` stripped — the same value the popup sends to the
        // agent when it builds the list.
        const domain = extractDomain(tab.url);
        if (!domain) { showStatus("This login does not match the current site."); return; }
        const agentMatched = fromDomainList || await entryMatchedByAgent(id, domain);
        if (!agentMatched && !entryMatchesTab(login, tab.url)) {
            showStatus("This login does not match the current site."); return;
        }
        if (!await contentScriptPresent(tab.id)) {
            showStatus(PAGE_NOT_RESPONDING, 'error');
            return;
        }

        let answer;
        try {
            // The entry's own hosts, plus the tab host when the agent matched
            // this entry to it: the content script runs in every frame of the
            // tab (manifest all_frames), and each frame decides for itself
            // whether the password may be written there.
            answer = await browser.tabs.sendMessage(tab.id, {
                type: "FILL_FORM",
                username: login.username || '',
                password: login.password || '',
                entryHosts: fillHosts(entry, domain, agentMatched),
            });
        } catch {
            // A content script answered the ping but not the fill: every frame
            // either refused the host or found no usable field.
            showStatus(NO_FILLABLE_FIELDS, 'error');
            return;
        }
        // Firefox resolves with the first answering frame; Chrome rejects when
        // none answered (handled above). A frame answers only when it wrote at
        // least one field, so anything falsy here is a no-op.
        if (!answer || !answer.filled) { showStatus(NO_FILLABLE_FIELDS, 'error'); return; }
        window.close();
    } catch { showStatus("Failed to fill form.", 'error'); }
}
