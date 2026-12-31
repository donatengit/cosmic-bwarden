# Upstream applet review: `pop-os/cosmic-applets` at `epoch-1.12.0`

Reference material for the applet side of `cosmarden-ui`, refreshed for
COSMIC Epoch 1.12. This document records the revisions held locally, what
changed upstream since the 1.11 snapshot, and which upstream practices or
patches are worth copying. The code-level comparison of our applet against the
upstream examples stays in
[`applet_reference_comparison.md`](applet_reference_comparison.md); this file
covers revisions, change history, and which of the newer libcosmic/iced
patches matter to us.

The workspace moved to the COSMIC 1.12-era libcosmic revision `be7937d5c` on
2026-11-30 and then to the 1.12-era master tip `93eb5d71a` on 2026-12-05.
The 1.11 snapshot is
[`cosmic_applets_review_1.11.md`](cosmic_applets_review_1.11.md); every "our
pin" statement there describes `430f3d48a` and the applets tag `epoch-1.11.0`,
not the current tree.

All paths below are relative to the repository root unless stated otherwise.
The reference clones live under `tmp_code_examples/`, which is gitignored
(`.gitignore:77`) — nothing here is a build input.

## 1. Local reference checkouts

| Path | Revision | Date | Notes |
|---|---|---|---|
| `tmp_code_examples/cosmic_examples/cosmic-applets` | `c0fca14c85d3f0f2c32065dbc5b3c6382afe89d8` | 2026-11-24 | Tag `epoch-1.12.0`, also `master` tip. |
| `tmp_code_examples/libcosmic` | `93eb5d71aa748795465b2ec2e8f3f2f845c967ae` | 2026-12-03 | `origin/master`, 11 commits past the `epoch-1.12.0` tag revision `be7937d5c`. Matches `Cargo.lock`. |
| `tmp_code_examples/iced` | `ae430f83cde2b1eb06b220503d3741447fb80508` | 2026-11-30 | `pop-os/iced` at the revision libcosmic bundles at `93eb5d71a`; 3 commits past `115018bfb`. |
| `tmp_code_examples/cosmic_examples/cosmic-panel` | `7e3dc12e50d80181b8f935a33e5896e3a76ec096` | 2026-11-24 | Tag `epoch-1.12.0`. Crate versions 1.12.0. |
| `tmp_code_examples/cosmic_examples/cosmic-settings` | `33991c179a75e736b43488c6fc67af7604b5a3fa` | 2026-11-24 | Tag `epoch-1.12.0`. |
| `tmp_code_examples/cosmic_examples/cosmic-notifications` | `ec04a74d4f68be668d4b4b1e8f6a78ea413e167c` | 2026-11-24 | Tag `epoch-1.12.0`. |
| `tmp_code_examples/cosmic_examples/cosmic-ext-applet-external-monitor-brightness` | `b068d5c4c2e604f79d48060cb2a53c926165bf4e` | 2026-09-12 | Unchanged since the 1.9 review. |
| `tmp_code_examples/cosmic_examples/cosmic-applet-template` | `fc6b688eae769be2821d23b264ccd711f2abf0a6` | 2026-01-22 | Unchanged since before the 1.8 review. |
| `tmp_code_examples/cosmic_examples/toot` | `1c20d33dae5cac6bd543fe782eec745eb762980e` | 2026-07-14 | Unchanged since before the 1.8 review. |
| `tmp_code_examples/vaultwarden` | local `b71cb7a832080d9fdfdd97bcccf065307cf73236` | 2026-10-22 | `main` has moved to `2545ee1c` (2026-11-30), 63 commits. Newest tag is `1.37.5` (`6ed6921c`, 2026-11-01). |
| `tmp_code_examples/bitwarden-official-clients` | local `c0ca72a0c83cc8b7f990138ac04961cf63d985bc` | 2026-10-23 | `main` has moved to `484afbbd` (2026-11-30), 539 commits. Not re-audited this cycle; see section 4.5. |
| `tmp_code_examples/rbw_reference` | `ecc1654a6c15f03cbdfc4dcb23ed0ddc351b9b76` | 2026-05-07 | A fork of `rbw`; the upstream `dozens/rbw` repository no longer resolves. |

Refresh procedure:

```sh
cd tmp_code_examples/cosmic_examples/cosmic-applets
git fetch --tags --prune origin
git checkout -B epoch-1.12.0 epoch-1.12.0
```

## 2. libcosmic revision map

| Consumer | libcosmic revision | Date | iced revision | Commits behind `93eb5d71a` |
|---|---|---|---|---|
| cosmic-applets `epoch-1.12.0` | `be7937d5c` | 2026-11-17 | `115018bfb` | 11 |
| cosmic-panel `epoch-1.12.0` | `be7937d5c` | 2026-11-17 | `115018bfb` | 11 |
| cosmic-settings `epoch-1.12.0` | `be7937d5c` | 2026-11-17 | `115018bfb` | 11 |
| cosmic-notifications `epoch-1.12.0` | `be7937d5c` | 2026-11-17 | `115018bfb` | 11 |
| cosmarden (`Cargo.lock`) | `93eb5d71a` | 2026-12-03 | `ae430f83` | 0 |

All four consumer tags pin the same revision, so the 1.12 release shipped one
libcosmic for every COSMIC surface. Our pin is the 1.12-era master tip 11
commits ahead of it; section 6.4 classifies those commits. The applet API they
touch is additive (a defaulted `on_applet_settings` hook and an optional
Wayland protocol bind), so the tag's applet code still compiles against what
this project builds.

The bundled iced moves from `229186b5` to `ae430f83` (8 commits over the 1.12
release's `115018bfb`). Since `8fa46ccd4` (libcosmic) and `d09109da` (iced)
each removed the `rev` from the `cctk` dependency, cosmic-protocols is no
longer pinned per revision: both crates use the bare URL, so the lock resolves
one source at the cosmic-protocols `main` tip. The tip moved to `7410f60f`
(2026-11-30) because iced's panel-applet protocol needs it. That is one
source, but it is not fixed by the release tag any more — a later
`cargo update` can move it, so re-check after one (section 8).

## 3. What changed in cosmic-applets since the 1.11 snapshot

`dc252e34..c0fca14c` is 14 commits (13 non-merge) and 124 files,
+1917/−1197. Most of the diff is translations and a workspace-wide dependency
update. The product commits:

| Commit | Change | Verdict for cosmarden |
|---|---|---|
| `dc252e34` | Audio applet thumbnails use `ContentFit::Contain` and titles truncate at 32 characters. | Audio-specific. |
| `582281f9` | App list launches applications as `.service` units with XDG cgroup names through `cosmic_launch::spawn`; the audio and time applets switch their detached spawn to `cosmic_launch::process::spawn`, and the battery applet launches cosmic-settings through the launcher. | **Adopted in the forced part**: our `cosmic::process::spawn` call became `cosmic_launch::process::spawn` (section 5). The systemd launcher is not adopted (section 6). |
| `6f89bfa3` | Bluetooth `authorize_service` answers with the paired state. | Bluetooth-specific. |
| `2ad004a9` | cosmic-launch does not apply a GPU preference override when the ID is the default. | We use only the crate's `process` module, not its GPU enumeration. |
| `5650d7ee` | Workspace update to libcosmic 1.12 and zbus 6. | The fork point for this review. |
| `66865a70` | Dependency refresh. | Nothing. |
| `ef6c9e62` | App-list desktop-action menu entries sent their display label instead of the action key, so the actions did nothing. | App-list menu bug; our applet uses `menu_button` rows with direct messages. |
| `ecb6b619` | App list: do not abort or wait forever on Wayland errors. | App-list-specific. |
| `779f920c` | Network VPN row in a scrollable, max height. | Network-specific. |
| `cb3ea91a` | Workspaces and tiling applets do not abort when the workspace manager is gone. | The general lesson (keep the applet alive when a background service disappears) is already how our agent subscription falls back to `RefreshStateInternal`; no code change. |
| `14501467` | CI toolchain fix. | Nothing. |
| `438f5499` | Epoch 1.12.0 version bump. | Nothing. |

## 4. What changed in the other reference clones

### 4.1 cosmic-panel `ca20ce31..7e3dc12` (16 commits)

The panel grew the applet-lifecycle and theme work this release:

- `45340f5` cleans up the client of an applet that exited, `160a951`
  restarts applets killed by a signal, and `cc0bdb3` redraws the panel when an
  applet's window disappears. Together these mean a crashed or killed applet
  no longer leaves a dead panel entry; our applet is restarted instead of
  disappearing.
- `511fb77` fixes `close_popup`: when a popup reports done, the panel now
  destroys that surface and keeps the bookkeeping of the others straight.
  Our popup's `on_close_requested` path is the caller side of that handshake;
  no code change.
- `71c49f4` derives panel border radius and padding from the active theme and
  renames the config keys to `border_radius_override` / `padding_override`.
  The panel owns those keys; our applet `.ron` sets neither.
- `03c1358` (scale-factor panic), `4c990b4` (blur radius), `20797de`
  (maximized state), `4e09ff7` (radius math), `add4154` (dock size) are
  panel-drawing fixes.

Nothing in the panel range needs a cosmarden edit. The theme-derived radius
and the popup-close fix change how our popup looks and closes; no cosmarden
code depends on either.

### 4.2 cosmic-settings `f1d00fc..33991c17` (47 non-merge commits)

This is the theme-bundle release: `cf6cac0a`, `ee05a284`, `b5d77620`,
`ad3c475a`, `4a8b077f`, and the surrounding commits replace the single
appearance page with saved theme bundles, RON import/export, and bundle
cards. `74185d1b` improves font and icon selection, `33ee0ce0` moves the
crate to zbus 6, and `5f43cfc8` adds a server/client-side decoration setting.

For cosmarden the effect is indirect and free: our windows use the default
system theme, so they pick up the bundle's font, icon theme, cursor theme and
the renamed built-in themes without a call-site change. There is no settings
API we consume.

### 4.3 cosmic-notifications `382927d..ec04a74` (4 commits)

`2137773` adds an option to show urgent notifications over fullscreen
windows and `6131f80` renames `FullscreenBehavior` to `UrgencyFilter`.
Our unlock notification (`app/update/unlock_notify.rs`) sends no `urgency`
hint, so the filter's default applies. Marking the unlock prompt urgent is a
possible later change if users miss it behind a fullscreen window; it is not
part of this bump.

### 4.4 template, toot, and external-brightness

Unchanged; see section 1.

### 4.5 The non-COSMIC reference clones

**vaultwarden.** The newest tag is `1.37.5` (2026-11-01); `main` is 63 commits
past the local checkout (2026-11-30). The range carries V2 encryption and
blob-encrypted ciphers, passkey login, custom roles, and response-alignment
work in `src/api/core/ciphers.rs`, which also holds the `/sync` handler. Our
client ignores unknown JSON fields and creates/reads ciphers the pre-V2 way,
so no wire change is made here. The reason to record it at all: the E2E suite
runs `vaultwarden/server:latest` (`crates/cosmarden-tests/src/common.rs:320`),
so every run already exercises whatever Vaultwarden `main` currently is; a
server-side regression would show up as an E2E failure, not as a client
incompatibility introduced by this bump.

**bitwarden-official-clients.** `main` moved 539 commits since the 1.11
review. It is not re-audited here: this bump changes no protocol, autofill, or
secret-handling code, and the three candidates from the 1.11 review are still
open or still not applicable.

**rbw_reference.** No commits behind its fork point; nothing to read.

## 5. Adopted: `cosmic_launch::process::spawn`

libcosmic `95236a944` introduced the `cosmic-launch` crate and moved
`src/process.rs` into it. Since then there is no `cosmic::process` module: the
`process` feature still exists in `Cargo.toml` but nothing references it. The
replacement is `cosmic_launch::process::spawn`, with the same signature
(`async fn spawn(Command) -> Option<u32>`) and the same double fork: the
intermediate child is reaped by its own `waitpid`, and the real child is
reparented to init.

Changes:

- `Cargo.toml` adds a workspace dependency on `cosmic-launch` from the same
  git source, with `default-features = false, features = ["tokio"]`. Its
  default `systemd` feature would pull the launcher's D-Bus side in; the
  applet only detaches a process.
- `crates/cosmarden-ui/Cargo.toml` drops libcosmic's dead `process` feature
  and adds `cosmic-launch`.
- `app/update/activation.rs` calls `cosmic_launch::process::spawn`; the
  zombie regression test and the real fork/exec test still pass.

The upstream release also uses `cosmic_launch::spawn` (the launcher, not the
process helper) to start `.service` units with cgroup tracking — the battery
applet launches cosmic-settings that way. That is **not** adopted for "Open
Vault Window": it needs a session-bus connection in the applet state, and the
vault window is our own binary that already has a single-instance name and
takes an activation token through the existing handshake. The only property
we need from libcosmic here is the double fork, and the `process` module
provides exactly that.

## 6. Which of the other 1.12 patches matter to us

`430f3d48a..93eb5d71a` is 40 commits (39 non-merge): the 29 release commits up
to `be7937d5c`, plus the 11 post-tag commits classified in section 6.4. The
bundled iced moves from `229186b5` to `ae430f83` (8 commits). Reproduce any of
them with `git show <hash>` inside `tmp_code_examples/libcosmic` or
`tmp_code_examples/iced`.

### 6.1 User-visible through the bump

| Commit | What a user of cosmarden sees |
|---|---|
| `4c853eba1` | Font and icon theme move from the `CosmicTk` config to the active theme. The applet's text and symbolic icons now follow the theme bundle chosen in cosmic-settings 1.12 (they previously followed the separate toolkit settings). `Settings::default_font` became `Option<Font>`; we never set it, so no call-site change. |
| `603f63b38` | Icon handles created from a name re-resolve when the icon theme changes. Our views rebuild icons on every view call, so nothing was stale before; the fix matters only if a handle is cached, and we cache none. |
| `ecc5fe416` | `Theme::get_active` reads the mode from `com.system76.CosmicTheme.Mode` rather than from the theme config. Switching dark/light now reaches our windows through the default system theme. |
| `896b252df` | Built-in themes are named "COSMIC Dark"/"COSMIC Light" rather than "cosmic-dark"/"cosmic-light". Nothing in the repo references the old names. |
| `dfc68d1e1` | Cursor theme support in `cosmic-theme`; the cursor follows the theme. |
| `e8c8a20c0`, iced `69601514`, `6522bf65`, `115018bf` | Windows larger than the GPU's maximum texture size no longer crash the renderer or the winit surface. Our vault window is freely resizable, so a very large window is now safe. |
| `8990a058e` | `applet::run` sets `CLOEXEC` on the privileged Wayland socket. Our applet spawns the vault window and `xdg-open`; neither inherits the panel's socket any more. |
| `d520284d8`, `e0ac3016d` | Theme lock waits and the Wayland theme-update task: live theme changes no longer race the settings update. |
| `b147a91ce` | `Context::text_button` switches from press-down to press. We do not call it; our rows are `menu_button`/`Button` with `on_press`. |

### 6.2 Compatibility

- zbus 6 (`b5396bc2f`) is internal to libcosmic, cosmic-config and
  cosmic-launch. Our workspace uses zbus 6.10 for the agent protocol and the
  Plasma tray; only the pinned accesskit/atspi accessibility stack still
  carries zbus 5.19.2, so both majors coexist in the lock. No API crosses.
- `20641d68f` removes the `async-std` feature; we build with tokio.
- `be7937d5c` fixes `surface_update` building without the `wayland` feature.
  We build with Wayland, so it is a no-op here.
- `80f0909ab` exposes config paths and `id_v` on `cosmic_config::Config`; we
  do not use cosmic-config for our own files.
- `12ae9ef3a` keeps the nav-bar content position stable; the UI has no
  libcosmic nav bar.
- `daca62bb7` improves the table-view example; the UI has no table widget.

### 6.3 Does not reach us

- The `cosmic-launch` launcher API (`1e539b94f`, `953ff7810`, `dd108aa99`),
  including systemd `ExitType=cgroup`: we use only `process::spawn` (section
  5).
- `src/desktop.rs` now delegates to cosmic-launch; we do not launch desktop
  entries.
- Dependency and CI commits: `22160bca8` (jiff 1.0), `639670a2e` (ashpd/rfd),
  `d82d438c3` (taffy), `8a5a08f24` (dependency refresh), `822260fbe`
  (clippy), `fb9189b92` (SPDX header), `3c3184e7d` (CI).

### 6.4 Post-tag commits in this pin

`be7937d5c..93eb5d71a` is 11 commits (10 non-merge), 30 files, +845/−127, plus
3 iced commits. These are not in the 1.12 release; the pin takes them because
the 1.10-era precedent is to ride the master tip when it carries fixes. The
applet-facing API changes are additive, so a 1.12 panel still runs this build.

| Commit | Change | Verdict for cosmarden |
|---|---|---|
| `4863502fa` | Text inputs draw the caret after the text and clamp it to the text bounds, so an empty focused field shows a blinking caret. | Adopted by the bump. Our unlock, search and entry forms get it with no call-site change. |
| `d00831728` | Segmented-button bounds account for the virtual offset of a scrolled parent. | Adopted. Our filter control is not scrolled, so the visible behavior is unchanged; hit-testing is correct if it ever moves into one. |
| `dd5f76b10` | Panel-applet protocol: libcosmic applies panel settings received over Wayland (`Action::AppletSettings`, `Application::on_applet_settings`, optional `PanelAppletV1` bind); the `COSMIC_PANEL_*` env vars remain the initial values. | Not adopted in code. The bind is optional and the 1.12 panel does not speak the protocol, so our applet keeps using the env vars. It activates only when the panel does; our default `on_applet_settings` is fine. |
| `42362d98a` | Nav bar and context drawer animation (`widget::slide`). | Not applicable: the UI has neither. |
| `2aa118c04` | Dropdown ignores scroll-wheel movement for item selection. | Not applicable: the UI uses no dropdown. |
| `56750c769` | Single-instance D-Bus path replaces `-` with `_`, and a failure to serve the interface is logged instead of exiting the process. | Adopted. Our `APP_ID` has no hyphen, so the path is unchanged; the `APP_ID` comment in `app/state.rs` was updated because the exit-on-failure wording no longer describes the code. |
| `b61feff32` | Opt-in text ellipsis (`text_ellipsize_{start,middle,end,none}`) for segmented-button/nav-bar models. | Not adopted. Our two models (vault-type filter, generator tabs) carry short labels; the entry list is `button::text`, not a model. |
| `499df2cf2` | Theme portal settings watch waits before restarting, instead of restarting in a tight loop. | Adopted by the bump; no code change. |
| `93eb5d71a` | Context-drawer overlay keeps the left padding. | Not applicable: the UI uses no context drawer. |
| `009fb9d41`, `5a5ad1eab` | Weblate translation updates. | Nothing. |

The iced commits are `7b582c08` (SVG alpha channel support; our embedded
symbolic icon is opaque), `4a366256` (the panel-applet protocol transport used
by `dd5f76b10`), and `ae430f83` (dependency refresh).

## 7. Practices: status of the 1.11 verdicts

| Item | Status at 1.12 |
|---|---|
| 1.9/1.8 `[patch]` trailing-`//` redirect | **Moot.** The lock resolves one cosmic-protocols source with no patch. The source is now the floating `main` tip, so the check moves from "one revision" to "one source" (section 8). |
| `desktop-file-validate` in CI | **Still open.** Nothing in `justfile`, `.github/`, or `packaging/` validates our `.desktop`. |
| Upstream `require-checklist.yml` + PR checklist | **Not adopted.** Our gates live in `CONTRIBUTING.md`. |
| Localized `.desktop` entries | **Still open.** Upstream i18n keeps landing; our `.desktop` is English-only. |
| fmt/clippy gates, `[workspace.dependencies]`, release profile | Unchanged. |
| `rust-toolchain.toml` pin | Skip; we build with the distribution toolchain (`rustc 1.100.0` here, above the 1.93 MSRV). |
| Do not imitate upstream's test culture | Keep ours. |

## 8. Cautions

- **cosmic-protocols is no longer pinned by the libcosmic tag.** Both
  libcosmic and iced use the bare URL now, so `cargo update` moves `cctk` and
  the protocols together. After any update run
  `grep -o 'git+https://github.com/pop-os/cosmic-protocols[^"]*' Cargo.lock | sort -u`
  and check it prints one line. It currently prints
  `git+https://github.com/pop-os/cosmic-protocols#7410f60f…`, which the iced
  panel-applet protocol requires.
- **The pin is 1.12-era master, not the 1.12 release.** It is newer than the
  panel, settings and notifications that ship `epoch-1.12.0`. The only
  protocol-level difference is the opt-in panel-applet interface: iced binds
  it with `.ok()` and the 1.12 panel never advertises it, so the applet runs on
  `COSMIC_PANEL_*` exactly as before. A panel that speaks the protocol will
  switch the applet to it without a cosmarden change.
- **`cosmic-launch` needs `rand ^0.10.3`.** The lock's quinn chain had
  `rand 0.10.2`, so the first `cargo update -p libcosmic --precise
  93eb5d71a` fails to resolve. Bump `rand` first:
  `cargo update -p rand@0.10.2 --precise 0.10.4`, then pin libcosmic.
- `cosmic-panel`'s own `Cargo.lock` names different cosmic-protocols
  revisions for its binary crates (`32283d7` for the panel, `c0cff4d` for the
  applets). The two config crates we consume depend on neither, so that does
  not split our graph; check our lock, not theirs.
- The iced clone is blob-filtered: `git show <rev>:<path>` works, but the
  libcosmic clone's `iced/` submodule directory is empty.
- The ext-brightness clone pins a July libcosmic (99+ commits behind); its
  popup code is a pattern reference, not a compile reference.
- The E2E suite runs `vaultwarden/server:latest`, which is now Vaultwarden
  `main` with V2 encryption support. The bump does not change that pin; if
  the server ever requires V2 key blobs, the failure will surface in E2E, not
  here.

## 9. Refreshing these clones next time

```sh
# Applets: tag (release baseline) or master (newest API usage)
cd tmp_code_examples/cosmic_examples/cosmic-applets
git fetch --tags --prune origin
git checkout -B epoch-1.12.0 epoch-1.12.0

# libcosmic: keep in step with what the project builds against
cd ../../libcosmic
git fetch --tags origin
git checkout --detach "$(grep -A2 '^name = "libcosmic"' ../../Cargo.lock | grep -o '[0-9a-f]\{40\}')"

# iced: the libcosmic submodule revision, read-only
cd ../iced
git fetch --prune origin
git checkout --detach "$(git -C ../libcosmic ls-tree HEAD iced | awk '{print $3}')"

# The other consumers: bring their tags forward to the same epoch
cd ../..
for d in cosmic-panel cosmic-settings cosmic-notifications; do
    git -C "tmp_code_examples/cosmic_examples/$d" fetch --tags --prune origin
    git -C "tmp_code_examples/cosmic_examples/$d" checkout -B epoch-1.12.0 epoch-1.12.0
done
```
