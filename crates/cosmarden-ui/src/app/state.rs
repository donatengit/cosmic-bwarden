use cosmarden_core::config::CosmardenConfig;
use cosmarden_core::db::{Entry, Secret};
use cosmarden_core::protocol::{EntryType, SidebarEntry};
use cosmic::app::Core;
use cosmic::iced::window;
use cosmic::widget;
use std::collections::{HashMap, HashSet};

use crate::message::{Message, UnlockMode, View, WindowState};

/// libcosmic's `run_single_instance`/`dbus_activation` derive a D-Bus object
/// path from this by replacing `.` with `/`; the current libcosmic revision
/// also replaces `-` with `_`. D-Bus object-path segments accept only
/// `[A-Za-z0-9_]`, so every dot-separated segment here stays in that set: the
/// derived path then equals the App ID exactly and does not depend on the
/// newer sanitizer. A hyphenated segment once made
/// `conn.object_server().at(path, ...)` fail and
/// `dbus_activation::subscription` exit the process, silently killing "Open
/// Vault Window"; newer libcosmic only logs that failure, which still loses
/// the handoff. See `tests` below for the regression guard.
pub const APP_ID: &str = "com.enikeev.cosmarden";

#[cfg(test)]
mod app_id_tests {
    use super::APP_ID;

    #[test]
    fn app_id_is_a_valid_dbus_object_path_when_dot_replaced_with_slash() {
        assert_eq!(APP_ID, "com.enikeev.cosmarden");
        assert!(
            !APP_ID.contains("cosmic-bwarden") && !APP_ID.contains("COSMIC_BWARDEN"),
            "shipped App ID still uses the old product prefix: {APP_ID}"
        );
        for segment in APP_ID.split('.') {
            assert!(
                !segment.is_empty()
                    && segment
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '_'),
                "APP_ID segment {segment:?} is not a valid D-Bus object path \
                 segment (only [A-Za-z0-9_] allowed) — this keeps the \
                 single-instance object path identical to the App ID for \
                 run_single_instance/dbus_activation in the Application-mode \
                 window (\"Open Vault Window\")"
            );
        }
    }
}

/// The two panes of the main vault window's resizable split.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VaultPane {
    Sidebar,
    Content,
}

/// Minimum — and initial — width of the vault sidebar, in logical pixels.
pub const SIDEBAR_MIN_WIDTH: f32 = 340.0;
/// Upper drag limit for the sidebar split, as a share of the window width.
pub const SIDEBAR_MAX_RATIO: f32 = 0.60;
/// Initial split ratio for the vault window's pane grid, used only to seed
/// `vault_panes`/`sidebar_ratio` before the first real window width is known.
/// With `view_vault`'s placeholder layout the vault window never renders this
/// ratio — it renders a fixed sidebar at [`SIDEBAR_MIN_WIDTH`] until
/// `vault_window_resized` reports, so this value must not be visible as a
/// starting geometry (it was drawn as-is once, causing the sidebar to jump on
/// the first resize report).
pub const SIDEBAR_DEFAULT_RATIO: f32 = 0.35;

/// Lowest allowed sidebar ratio for the given window width: the ratio that
/// keeps the sidebar at [`SIDEBAR_MIN_WIDTH`], capped so the clamp range
/// stays valid on windows too narrow to honor the pixel minimum.
pub fn sidebar_min_ratio(window_width: f32) -> f32 {
    (SIDEBAR_MIN_WIDTH / window_width).min(SIDEBAR_MAX_RATIO)
}

pub struct CosmardenApp {
    pub core: Core,
    pub config: CosmardenConfig,
    /// True once the agent has answered `GetConfig` and `config` reflects what
    /// is actually on disk. Until then `config` is `Default::default()` — every
    /// field `None` — and must never be written back: doing so once erased a
    /// live account's `email`/`base_url`/TPM flags, leaving a running agent that
    /// worked from memory but could not persist a single vault write.
    pub config_loaded: bool,
    pub windows: HashMap<window::Id, WindowState>,

    // Global State
    pub view: View,
    /// True while a login/unlock/pin IPC request is in flight.
    /// Disables the submit button without switching away from the form view.
    pub auth_loading: bool,
    pub search_query: String,
    pub entries: Vec<SidebarEntry>,
    pub all_entries: Vec<SidebarEntry>,
    pub error: Option<String>,
    pub selected_entry_id: Option<String>,
    pub selected_entry: Option<Entry>,
    pub editing_entry: Option<Entry>,
    pub filter_type: Option<EntryType>,
    /// Selection model backing the sidebar's type-filter segmented control.
    /// Item order matches `view::vault::sidebar::filter_to_idx`; kept in sync
    /// with `filter_type` by the `FilterTabActivated`/`FilterTypeChanged`
    /// handlers.
    pub filter_model: widget::segmented_button::SingleSelectModel,
    /// Pane layout of the vault window (sidebar | content), resizable by
    /// dragging the split.
    pub vault_panes: widget::pane_grid::State<VaultPane>,
    /// Current sidebar share of the window width, mirrored from `vault_panes`
    /// on every resize so it can be re-clamped when the window itself resizes.
    pub sidebar_ratio: f32,
    /// Last reported width of the vault window, in logical pixels; `None`
    /// until the runtime's first `on_window_resize` callback.
    pub vault_window_width: Option<f32>,
    pub search_only_pinned: bool,
    pub revealed_fields: HashSet<(String, String)>,

    // Login form
    pub login_email: String,
    pub login_password: String,
    pub login_server: String,
    pub login_remember: bool,
    pub login_verification_code: String,
    pub show_verification_input: bool,

    // Unlock form
    pub unlock_password: String,
    /// PIN entered on the master-password unlock view to (re-)enable PIN unlock on
    /// this device. Empty means "disable PIN unlock" when a (possibly stale) blob
    /// exists. Shared by the main-window and applet master-password unlock views.
    pub unlock_pin: String,
    pub unlock_pin_revealed: bool,
    /// Set when a master-password unlock is submitted from a view that showed the
    /// PIN (re-)enable field, so `AuthResult` knows to apply `unlock_pin` (and not
    /// confuse it with a login or PIN-unlock success).
    pub unlock_pin_apply_pending: bool,

    // Applet State
    pub token_tx: Option<
        cosmic::cctk::sctk::reexports::calloop::channel::Sender<
            cosmic::applet::token::subscription::TokenRequest,
        >,
    >,
    pub applet_popup: Option<window::Id>,
    pub applet_unlock_password: String,
    pub applet_error: Option<String>,
    pub applet_search_query: String,
    pub applet_search_only_favourites: bool,
    pub applet_search_results: Vec<SidebarEntry>,
    pub applet_search_id: u32,
    pub applet_reprompt_id: Option<String>,
    pub applet_reprompt_password: String,
    pub applet_unlock_password_revealed: bool,
    pub applet_reprompt_password_revealed: bool,
    pub applet_toasts: widget::Toasts<crate::message::Message>,
    /// Monotonic timestamp of the last time the applet popup was closed by an
    /// icon click. Used to suppress the Wayland same-press reopen race: a
    /// single physical press can deliver a close event and then a second event
    /// that sees the popup already gone and re-opens it, causing a flicker.
    /// Mirrors the `last_quit` debounce in
    /// `cosmic-ext-applet-external-monitor-brightness`.
    pub applet_last_popup_closed_at: Option<std::time::Instant>,

    // Settings editing state
    pub editing_config: Option<CosmardenConfig>,
    /// Login-time PIN setup (shown when TPM is available but not yet configured)
    pub login_pin_enabled: bool,
    pub login_pin: String,
    pub login_pin_revealed: bool,
    pub master_password_revealed: bool,
    pub show_advanced: bool,
    pub notes_content: widget::text_editor::Content,
    pub search_id: u32,
    pub show_delete_confirm: Option<String>,
    pub show_reprompt: Option<String>,
    pub reprompt_password: String,
    pub edit_password_revealed: bool,
    pub reprompt_password_revealed: bool,
    pub protocol_mismatch: bool,
    /// Entry id received via `Event::OpenEntry` before the vault view was ready.
    /// Applied as `SelectEntry` on the next transition to `View::Vault`.
    pub pending_vault_entry: Option<String>,
    /// A navigation message parked while an edit draft was open, waiting for
    /// the discard confirmation in `view_dialogs`. Replayed verbatim once the
    /// user confirms, so each destination keeps its single definition in the
    /// module that already handles it.
    pub pending_navigation: Option<Message>,
    /// Mirrors `State::sync_failed` from the agent. True when the last server
    /// operation (add/update/delete/sync) failed. Shown as a red "Not synced"
    /// button so the user knows the vault may be out of date.
    pub sync_failed: bool,
    /// True while a Sync request is in flight; shows a spinner on the Sync button.
    pub syncing: bool,
    /// True while a DeleteEntry request is in flight; shows a spinner in place of
    /// the Delete button so the user knows the operation is running.
    pub deleting: bool,

    // TPM / PIN unlock state
    /// False until the first TpmStatusReceived arrives. Prevents showing
    /// "not accessible" before the agent has been queried — and gates the
    /// unlock form so it never renders before we know whether to offer PIN
    /// or password (no password form flickering into a PIN form).
    pub tpm_status_known: bool,
    pub tpm_available: bool,
    pub tpm_configured: bool,
    /// Which form the unlock views show. Event-driven: `PinRequested`/
    /// `UnlockRequested` set it explicitly, `TpmStatusReceived` promotes
    /// Password→Pin when a PIN is configured, but only while the view is
    /// actually locked — never while unlocked (that used to make the next
    /// unlock prompt depend on message arrival order).
    pub unlock_mode: UnlockMode,
    /// True after the user explicitly chose "use master password instead".
    /// Blocks `TpmStatusReceived` from flipping the form back to PIN for the
    /// rest of the session.
    pub password_preferred: bool,
    pub applet_pin: String,
    pub applet_pin_revealed: bool,
    /// PIN for the main-window unlock view (View::Unlock when tpm_configured).
    pub main_window_pin: String,
    /// (session_id, lock_epoch) of the newest applied `Response::Config`.
    /// Older snapshots are dropped so a stale "still locked" response cannot
    /// bounce the user back to the lock screen after a successful unlock.
    pub last_config: Option<(u64, u64)>,
    // TPM settings dialog state
    pub show_tpm_setup_form: bool,
    pub tpm_setup_pin: String,
    pub tpm_setup_pin_revealed: bool,
    /// Inline "restore session" prompt in the sidebar: the vault is open but
    /// the server session is gone, which a master-password unlock repairs
    /// without the full logout the old affordance forced.
    pub show_session_restore: bool,
    pub session_restore_password: String,
    pub session_restore_revealed: bool,
    pub show_tpm_disable_form: bool,
    /// Diagnostic check results populated by CheckTpmDiagnostics (shown when !tpm_available).
    pub tpm_diagnostics: Vec<(String, bool, String)>,
    /// Last error from a TPM setup/disable operation — shown in the settings TPM section.
    pub tpm_error: Option<String>,
    /// TPM dictionary-attack lockout status (attempts remaining before lockout).
    /// Fetched on demand; `None` until first queried or if the TPM is unavailable.
    pub tpm_da: Option<cosmarden_core::protocol::TpmDaStatus>,
    /// True after a failed PIN unlock in the current lock session. Gates the
    /// "attempts remaining" line so it only appears once the user got the PIN
    /// wrong, not on every PIN prompt. Reset on a fresh prompt / success / lock.
    pub pin_incorrect: bool,
    /// True when the agent reports a configured account (`has_account`). Used to
    /// avoid prompting to unlock when there is nothing to unlock (no account/email).
    pub has_account: bool,
    /// Last desktop-notify payload decided by `EventReceived(UnlockRequested
    /// | PinRequested)`. `None` if that event was skipped (no account). The
    /// D-Bus task is fed this same value; tests assert against it.
    pub last_unlock_notify: Option<crate::app::update::unlock_notify::NotifyPayload>,

    // Password generator pane
    /// Current draft checkbox/slider state — may differ from the device's
    /// last-saved settings until Generate is pressed (Reset restores schema
    /// defaults locally, without touching what's persisted).
    pub generator_settings: cosmarden_core::protocol::GeneratorSettings,
    pub generator_result: Option<Secret>,
    pub generator_result_revealed: bool,
    pub generator_history: Vec<cosmarden_core::protocol::GeneratorHistoryEntry>,
    /// Per-row reveal state, keyed by index into `generator_history`. Safe to
    /// key by index because the pane always refetches and replaces the whole
    /// Vec together (on open and after each Generate), so indices never go
    /// stale mid-session.
    pub generator_history_revealed: HashSet<usize>,
    pub generator_error: Option<String>,
    /// Index into `generator_history` pending delete confirmation; shown via
    /// the same dialog widget as vault-entry deletion (`view_dialogs`).
    pub generator_history_delete_pending: Option<usize>,
    /// Tab model for the generator pane (Settings | History), backed by
    /// `GeneratorTab` data. Reset to the Settings tab whenever the pane is
    /// entered.
    pub generator_tabs: widget::segmented_button::SingleSelectModel,

    // Clipboard auto-clear (`[P1-9]`)
    /// Bumped on every copy; a pending clear only fires if its generation is
    /// still current (i.e. no newer copy has claimed the clipboard since).
    pub clipboard_clear_generation: u32,
    /// The value most recently copied, held only while a clear is scheduled so
    /// the readback can verify the clipboard still contains it before wiping.
    /// Zeroized when the clear resolves either way.
    pub clipboard_pending_clear: Option<String>,
    /// Why `show_reprompt` is open: edit vs reveal vs copy.
    pub reprompt_intent: Option<crate::message::RepromptIntent>,
    /// Field a secret fetch was started for (MVU tests assert this).
    pub pending_secret_field: Option<String>,
    /// Live TOTP code from `GetTotp`, not the stored seed.
    pub totp_code: Option<Secret>,
}

impl Default for CosmardenApp {
    fn default() -> Self {
        Self {
            core: Core::default(),
            config: CosmardenConfig::default(),
            config_loaded: false,
            windows: HashMap::new(),
            view: View::Loading,
            auth_loading: false,
            search_query: String::new(),
            entries: Vec::new(),
            all_entries: Vec::new(),
            error: None,
            selected_entry_id: None,
            selected_entry: None,
            editing_entry: None,
            filter_type: None,
            filter_model: crate::view::vault::sidebar::filter_model(),
            vault_panes: widget::pane_grid::State::with_configuration(
                widget::pane_grid::Configuration::Split {
                    axis: widget::pane_grid::Axis::Vertical,
                    ratio: SIDEBAR_DEFAULT_RATIO,
                    a: Box::new(widget::pane_grid::Configuration::Pane(VaultPane::Sidebar)),
                    b: Box::new(widget::pane_grid::Configuration::Pane(VaultPane::Content)),
                },
            ),
            sidebar_ratio: SIDEBAR_DEFAULT_RATIO,
            vault_window_width: None,
            search_only_pinned: false,
            revealed_fields: HashSet::new(),
            login_email: String::new(),
            login_password: String::new(),
            login_server: String::new(),
            login_remember: true,
            login_verification_code: String::new(),
            show_verification_input: false,
            unlock_password: String::new(),
            unlock_pin: String::new(),
            unlock_pin_revealed: false,
            unlock_pin_apply_pending: false,
            token_tx: None,
            applet_popup: None,
            applet_unlock_password: String::new(),
            applet_error: None,
            applet_search_query: String::new(),
            applet_search_only_favourites: false,
            applet_search_results: Vec::new(),
            applet_search_id: 0,
            applet_reprompt_id: None,
            applet_reprompt_password: String::new(),
            applet_unlock_password_revealed: false,
            applet_reprompt_password_revealed: false,
            applet_toasts: widget::Toasts::new(crate::message::Message::CloseToast),
            applet_last_popup_closed_at: None,
            editing_config: None,
            login_pin_enabled: false,
            login_pin: String::new(),
            login_pin_revealed: false,
            master_password_revealed: false,
            show_advanced: false,
            notes_content: widget::text_editor::Content::new(),
            search_id: 0,
            show_delete_confirm: None,
            show_reprompt: None,
            reprompt_password: String::new(),
            edit_password_revealed: false,
            reprompt_password_revealed: false,
            protocol_mismatch: false,
            pending_vault_entry: None,
            pending_navigation: None,
            sync_failed: false,
            syncing: false,
            deleting: false,
            tpm_status_known: false,
            tpm_available: false,
            tpm_configured: false,
            unlock_mode: UnlockMode::default(),
            password_preferred: false,
            applet_pin: String::new(),
            applet_pin_revealed: false,
            main_window_pin: String::new(),
            last_config: None,
            show_tpm_setup_form: false,
            tpm_setup_pin: String::new(),
            tpm_setup_pin_revealed: false,
            show_session_restore: false,
            session_restore_password: String::new(),
            session_restore_revealed: false,
            show_tpm_disable_form: false,
            tpm_diagnostics: Vec::new(),
            tpm_error: None,
            tpm_da: None,
            pin_incorrect: false,
            has_account: false,
            last_unlock_notify: None,
            clipboard_clear_generation: 0,
            clipboard_pending_clear: None,
            reprompt_intent: None,
            pending_secret_field: None,
            totp_code: None,
            generator_settings: cosmarden_core::protocol::GeneratorSettings::default(),
            generator_result: None,
            generator_result_revealed: false,
            generator_history: Vec::new(),
            generator_history_revealed: HashSet::new(),
            generator_error: None,
            generator_history_delete_pending: None,
            generator_tabs: crate::view::vault::generator::generator_tabs_model(),
        }
    }
}

#[derive(Default, Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct AppFlags {
    pub config: Option<std::path::PathBuf>,
    pub socket: Option<std::path::PathBuf>,
}

impl cosmic::app::CosmicFlags for AppFlags {
    type SubCommand = String;
    type Args = Vec<String>;

    fn action(&self) -> Option<&String> {
        None
    }
}
