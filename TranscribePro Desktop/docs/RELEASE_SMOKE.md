# Desktop release smoke checklist

Use after every **BYO** installer (`dist:byo` / GitHub Release). Target: a clean Windows 10/11 x64 machine (or VM).

> **Scope note (BYO only).** This build has no account, subscription or
> checkout. Any mention of "Subscription", "Plan", or "Cloud checkout"
> below appears inside dated historical entries that describe the build at
> that time. Treat those as release history, not as current requirements.

## 0. Artifact

- [ ] Installer filename includes version (e.g. `TranscribePro-Setup-1.0.x.exe`)
- [ ] SHA / size recorded on the Release page
- [ ] Fresh install (or uninstall previous build first)

## 1. First launch

- [ ] App window opens within ~20s
- [ ] No permanent red/yellow **engine disconnected** after ~15s
- [ ] Onboarding appears if `tutorial_completed` is false
- [ ] About shows **Open-source BYO** (not Cloud login)

## 2. Setup paths (pick one)

### A — Cloud provider (BYO key)

- [ ] Settings → API: add Base URL + key + ASR/text models
- [ ] Console → Start receive → system audio produces subtitles

### B — Ollama

- [ ] Ollama running; model pulled (`gemma2:9b` or configured)
- [ ] Settings → Translation → Ollama; connectivity OK
- [ ] Subtitles translate without cloud key

### C — Offline mode

- [ ] Settings → General → Offline mode ON  
  (pins ASR local + Ollama + SAPI)
- [ ] Local ASR status available (model may download once)
- [ ] Ollama still required for MT

## 3. Core features

- [ ] Floating subtitles toggle (hotkey or UI)
- [ ] History shows session; export **TXT / SRT / JSON / DOCX**
- [ ] Glossary add + import/export
- [ ] Auto-record creates a file under Recordings
- [ ] Hotkey change in Settings applies **without restart**

## 4. Resilience

- [ ] Kill Python daemon process → banner appears → **Reconnect** recovers (or restart app)
- [ ] **Copy diagnostics** from banner or Settings → Advanced works (no API keys in paste)
- [ ] Settings → Updates → Check now hits GitHub Releases (or configured URL)

## 5. Packaging hygiene

- [ ] No `.env` secrets bundled
- [ ] App data under user profile (`%APPDATA%` / Electron userData), not Program Files
- [ ] Uninstall removes shortcuts; user data may remain (OK)

## Quick automated preflight (dev machine)

```powershell
cd "TranscribePro Desktop"
.\scripts\smoke-preflight.ps1
```

Does **not** replace a real installer test on a clean OS.

## Local validation — 1.0.1 (2026-10-02)

- Renderer and Electron typechecks passed; frontend 42 tests and Python 333 tests passed.
- Vite/Electron build and NSIS packaging completed. SHA256 is in `release/SHA256SUMS-1.0.1.txt`.
- Real cached Silero model loaded, accepted 480-sample audio chunks, and reset successfully.
- Packaged Python daemon started with isolated temporary data, answered an authenticated local ASR status request, and shut down cleanly.
- Packaged config JSON and `.env` were excluded; the application loopback helper is non-empty.
- Installer is unsigned. Clean Windows installation/upgrade, real audio capture, and hosted update-feed verification remain unchecked.

## Local validation — 1.0.2 (2026-10-02)

- Python 335 tests, frontend 42 tests, renderer/Electron typechecks, build, and NSIS packaging passed.
- Synthetic Windows speech played in a dedicated test process; only that process was captured. The final check received 508 chunks / 20 seconds, including non-silent audio after 12 seconds. No microphone or system-wide recording was performed.
- The real cached Zipformer model recognized the captured speech and produced streaming captions. This checks partial captions, not the complete Whisper/translation pipeline.
- Fixed the incompatible streaming recognizer API and the Windows SoundCard PROPVARIANT allocation. Native device enumeration passed ten rounds without heap corruption; packaged native enumeration also passed.
- Fixed process-capture cleanup waiting for the helper to release its temporary WAV. The repeat audio check ended without a cleanup exception.
- Installed 1.0.0 and silently upgraded the same test installation to 1.0.2. Four seeded profile files (settings, glossary, history SQLite, and recording) retained identical SHA256 hashes. Both history entries remained readable; TXT/SRT/JSON/DOCX exports succeeded with the installed runtime.
- Installed app/daemon startup was exercised with `TRANSCRIBEPRO_DATA_DIR` pointing to an isolated profile. Visual UI inspection was not confirmed by the automation tool. The temporary test installation was subsequently uninstalled successfully.
- `latest.yml` filename and SHA512 match the installer, and `resources/app-update.yml` selects the intended GitHub repository. CI checks both metadata files and overrides owner/repo for fork releases. Remote update download/install is untested until release publication.
- Installer: `release/TranscribePro-Desktop-Setup-1.0.2.exe` (209270115 bytes). SHA256 is in `release/SHA256SUMS-1.0.2.txt`.
- Still pending: code signing, clean Windows VM validation, complete ASR/MT integration with configured models/providers, and hosted update delivery. No GitHub release was published.

## Local validation — 1.0.3 security follow-up

- Renderer/Electron typechecks, 44 frontend tests, 350 Python tests, and BYO builds passed. Six new tests cover DNS rebinding, pinned-IP TLS/SNI/Host behavior, mixed/empty DNS answers, and rejection of tampered Python/native source caches before install/compilation.
- Rebuilt a clean Python 3.13.16 environment from the pinned Python.org SHA256 and 77 exact PyPI package/hash entries. Verified pip bootstrap replaced get-pip.py; zhconv's only source-build exception uses a pinned setuptools backend with build isolation disabled. The build backend was removed and pip check passed. CI installs from these same locks.
- Native audio helpers rebuilt using the locked Microsoft Windows-classic-samples commit and WIL release commit, plus project AudioSessions.cpp. Source hashes, compiler/SDK, output hashes and licenses are bundled. Native cached EXEs require matching provenance and input/output hashes.
- NSIS installer: `release/1.0.3/TranscribePro-Desktop-Setup-1.0.3.exe` (219757646 bytes). SHA256: `be43db4deffe4f49fe0a8df41d29996db38a7f9af5969813f05440238c76d33f`. SHA256SUMS.txt and verification.json are beside it. The installer is **unsigned** and was not published.
- Actual bundled Electron reports 44.5.1. Bundled source/lock/native hashes match the workspace; ASAR version is 1.0.3; no .env or user config JSON was found at the checked bundle paths. Unused build-time console launchers and Python bytecode caches are excluded.
- latest.yml's filename/version/SHA512 match the installer. A daemon launched from bundled Python with a fresh isolated profile accepted authenticated settings/ASR-status requests, rejected a request without the daemon token, and shut down cleanly. `python scripts/verify-test-package.py release/1.0.3` reproduces these checks.
- New bundled native helper and Python captured **555 chunks / 19.9 seconds**, with non-silent synthetic speech after 12 seconds. Capture was restricted to the dedicated test player process. No microphone or system-wide audio recording was used. This is capture regression, not a new full ASR/MT/cloud-provider test.
- Shared public-only HTTPS transport blocks connection-time DNS rebinding, retains TLS verification/SNI/Host, and disables redirect/environment-proxy bypasses. An unauthenticated read of GitHub's public metadata returned 200 using this transport; no project credentials were sent. Webhook/update metadata now require direct network access.
- Existing 1.0.2 installer and root release/latest.yml retained unchanged SHA256. Clean Windows install/upgrade/visual UI, signing, real production providers/JWT and hosted updates remain pending.

## 1.0.4 automatic-update follow-up (2026-10-03)

- Startup (8 seconds) and six-hour periodic checks; background downloads and
  normal-quit installation enabled. No forced restart during sessions.
- Settings shows live progress and queries a cached state when opened later.
- One in-flight check, retained downloaded state, retry after offline failure or
  cancellation. Dev builds do not check/download/install automatically.
- Trusted-window IPC required for checks and snapshots; custom installer feed
  rejects HTTP, production files, embedded credentials and fragments.
- 55 TypeScript tests (including 11 tests of the actual updater module), 350
  Python tests, typecheck and BYO build passed. Existing build/deprecation warnings
  remain. No dependencies changed.
- Installer output is isolated under `release/1.0.4`; previous 1.0.3 artifacts
  are retained. This is an unsigned local test package, not a published release.
- Installer: **219758255 bytes**, SHA256
  **1d5aa6521af6a12107b08fe6761e416d393730c4d856a668d28d25c8b7818a8b**.
  Authenticode reports **NotSigned**. `verify-test-package.py release/1.0.4`
  passed latest.yml/version/SHA512 checks, bundle/native hashes, and isolated
  authenticated daemon startup/shutdown. Results are saved beside the installer.
  The bundled app-update.yml contains the configured GitHub provider. Old 1.0.3
  installer SHA256 remains unchanged.
- Remaining: disposable Windows installed upgrade from a hosted newer release,
  publisher signing, and interrupted-download/Windows session-end acceptance.
  Closing to the tray does not trigger installation; use the application's Quit.

## 1.0.5 icon refresh (2026-10-03)

- Replaced the busy app artwork with a navy tile and a cyan waveform microphone.
  The title bar, onboarding, About dialog, taskbar/window, installer and tray use
  the same artwork. Documentation PNG updated; marketing-site assets are unchanged.
- Reused the existing Pillow generator; removed decorative rings, text/bubbles,
  font lookup, glow and conflicting small-icon designs. 16/24 px glyphs use three
  broader bars for legibility. No app dependencies added.
- Generator decoded and compared every saved ICO frame against its source pixels:
  7 app sizes (16–256 px) and 3 tray sizes (16/24/32). Light/dark size previews
  visually reviewed. All 7 new frame payloads found in the packaged application EXE.
- 55 frontend/updater tests, 350 Python tests, typecheck and BYO build passed.
  Existing build/deprecation warnings remain. Four version declarations are 1.0.5.
- New package lives under `release/1.0.5`; the existing 1.0.4 installer remains
  unchanged. No remote publication or installation on the user's Windows profile.
- NSIS: **219458059 bytes**, SHA256
  **f6b431a08be5d2c67b90b931a4ee0b642e2435be2a6dcaeb388a10dbf128313f**.
  Authenticode: **NotSigned**. Package verification passed updater metadata,
  source/native/icon asset hashes, EXE icon frames and authenticated daemon
  startup/shutdown. Evidence is in `release/1.0.5/verification.json` and SHA256SUMS.txt.

## 1.0.6 settings and workspace layout (2026-10-03)

- Default settings now use eight peer categories: General, Services & models,
  Audio & recognition, Translation, Text-to-Speech, Subtitle display,
  Recordings & automation, System & updates. Subscription remains conditional.
  Hotkeys move to General; diarization and VAD belong to recognition; retention,
  automation and the separate destructive-data card belong to the data page.
- Offline setup lives with services and expands on demand. Fixed Chinese guide
  keys and remaining Chinese descriptions. Its navigation button no longer
  silently changes the recognition engine. Existing deep-link keys remain valid.
- Provider tests distinguish credentials configured from a successful test.
  Edits invalidate test results; stale replies cannot mark changed profiles ready.
  Save feedback stays inside the existing button. Unsaved drafts prompt on the
  workspace return action, with a before-unload guard. Workspace return preserves
  the prior primary page when entered through the main sidebar.
- Added panel/floating subtitle appearance previews; increased settings text and
  spacing, capped content at 1100 px, and improved compact provider forms.
  Subtitle filters/export move to More; font/color stay under Display. Fixed
  popup clipping, outside-click/Escape dismissal and accessible control labels.
  History's four export formats share one selector using the existing handlers.
- Typecheck, BYO production build and 56 frontend/updater tests passed. Python:
  initial run 349/350 with one 10-second recorder-thread join timeout; isolated
  rerun passed (4.03 s), then full serial rerun passed 350/350 (11.45 s).
  Recorder implementation was unchanged. Existing deprecation/chunk warnings remain.
- Browser checks used an isolated renderer with simulated settings and providers,
  without daemon requests, real credentials, recording, downloads or data clearing.
  Verified Chinese and French, light/dark settings, 880/1100/1280/1920 px widths,
  bounded wide-screen content, category ownership, offline navigation, draft
  cancel/save, connection-result invalidation, subtitle language preview, speaker
  filtering and the complete popup. Other four locales' new labels were checked.
  Saved previews: `.release-validation/layout-preview-1.0.6.jpg` and
  `.release-validation/console-tools-1.0.6.jpg`.
- Local NSIS package is under `release/1.0.6`. No remote publication or automatic
  installation on the user's Windows profile. Full OS display-scaling acceptance
  and real-provider/recording sessions remain separate from this renderer check.
- Final NSIS: **219460874 bytes**, SHA256
  **03d72988ed7d01ecca8a347701483ef803c789397f1f093731d0e4ad4301e4d2**.
  Authenticode: **NotSigned**. Package validation passed metadata, Python/native
  hashes, icon resources, authenticated daemon startup/shutdown, and byte-for-byte
  equality of all six packaged renderer/Electron build files with the final build.
  Evidence: `release/1.0.6/verification.json`, `ui-verification.json`, SHA256SUMS.txt.
  The previous 1.0.5 installer's SHA256 was checked and remains unchanged.

## 1.0.7 history and session artifacts (2026-10-04)

- History loads 500 rows at a time and offers an explicit older-records action.
  Stable timestamp/ID ordering, stale-request guards and row deduplication protect
  paging. Older session links continue loading until found. Search and filters
  apply to loaded rows, as stated in the UI; this is not server-side full-text search.
- Global TXT/JSON/SRT/DOCX exports now iterate the complete database instead of
  truncating at 1000 rows. JSON streams records; DOCX still builds its document in
  memory. Browser fallback exports clearly identify the loaded subset, and use
  actual subtitle timings with valid SRT hour/minute formatting.
- Added authenticated session artifact downloads for DOCX, SRT, terms, brief and
  automation reports. File resolution verifies the session, report, supported kind
  and immediate export-root ownership; unsafe links and arbitrary paths are rejected.
  Responses use safe attachment names, no-store and nosniff headers. Missing files
  and download failures are visible in the UI instead of silently disappearing.
- New automation export names include the session ID to prevent same-title
  collisions. Old names are accepted only when ownership is unambiguous. Export
  directories are created for export-only runs and failed export return values are
  reflected in the report; successful sibling artifacts remain downloadable.
- Floating side-by-side subtitles now use two columns. The legacy `sidebyside`
  value maps to `side_by_side` across settings, the main panel, preview and floating
  window. Long text wraps inside each column. Eleven affected UI labels were
  translated in all six locales; this is not a complete localization audit.
- Typecheck, production build and 58 frontend/updater tests passed. Full Python
  suite: 384 passed, with one existing Starlette/httpx deprecation warning. Real
  authenticated TestClient checks cover 1205 history entries, complete exports,
  generated artifact bytes, attachment headers, unauthorized and invalid requests.
  Automation regression tests cover collisions, legacy ownership and unsafe paths.
- Browser QA used an isolated renderer with simulated history/settings/artifacts:
  500 -> 1000 -> 1205 rows, older-session search, visible missing-artifact feedback,
  report display and the production floating component with long text in two
  columns. Both columns had equal client/scroll widths; browser console errors
  were empty. Preview: `.release-validation/floating-1.0.7.jpg`. These checks did
  not use personal data, record audio or validate the installed native app.
- Local unsigned NSIS package: `release/1.0.7/TranscribePro-Desktop-Setup-1.0.7.exe`,
  **219465393 bytes**, SHA256
  **997f6589c9eef4487062378ee9d45a5a2e305070e4e84efaba7d484fb75db359**.
  Authenticode: **NotSigned**. Package verification passed updater metadata,
  Python/native/icon hashes, EXE icon resources and isolated authenticated daemon
  startup/shutdown. All six packaged renderer/Electron build files match the
  final build byte for byte. Evidence: `verification.json`, `ui-verification.json`
  and `SHA256SUMS.txt` beside the installer. Previous 1.0.6 SHA256 is unchanged.
- No installation or remote publication was performed. Full real-audio/provider
  acceptance, clean Windows installation/upgrade, OS display scaling, publisher
  signing and hosted automatic updates remain pending. The local Ollama endpoint
  was unavailable during this check. Website release metadata was not updated.

## 1.0.8 update feedback, draft protection and accessibility (2026-10-04)

- Update checks now return an explicit, backward-compatible status:
  `not_configured`, `error`, `available` or `up_to_date`. Timeouts, HTTP failures,
  malformed metadata and missing/invalid versions cannot masquerade as a successful
  latest-version check. About also recognizes older daemon failure responses.
  A newer version without a download URL remains visible as an available update.
- Settings uses the existing React Router data hash router and `useBlocker`,
  covering in-app navigation and browser back/forward through one confirmation.
  Document unload remains protected by `beforeunload`. Cancel retains drafts;
  accepted navigation proceeds. Provider profiles, legacy key drafts and inline
  model edits are protected; same-page query changes remain usable. Settings and
  subtitle paths respect the router's case/trailing-slash matching behavior.
  Legacy direct hash assignments in subtitles, history, stats and onboarding now
  use router navigation, so their history entries also support draft protection.
  Routing references: [useBlocker](https://reactrouter.com/api/hooks/useBlocker)
  and [createHashRouter](https://reactrouter.com/api/data-routers/createHashRouter).
- Confirmation and About dialogs support Escape, Tab/Shift+Tab containment and
  trigger-focus restoration. Dangerous confirmations initially focus Cancel.
  Replaced/unmounted confirmations resolve false, and toast timers are cleaned up.
  Window controls have localized accessible names; update messages are announced.
- All six locale dictionaries now contain 1134 keys, with zero missing English
  keys or interpolation-variable mismatches. Added the original 638 missing
  Spanish messages, 60 previously Chinese-only prompts and three window labels.
  Preserved existing translations except verified placeholder fixes: task counts
  in French/Korean and an unprovided error variable in one Chinese recording label.
  This validates dictionary coverage, not every static string or translation's
  linguistic quality; native-language review can still improve wording.
- Typecheck, production build and all 67 frontend/updater tests passed. Full Python
  suite: 395 passed with one existing Starlette/httpx deprecation warning. Existing
  Vite config-loader and large-bundle warnings remain. No dependencies were added.
- Browser acceptance used production Settings, About, Feedback and the actual App
  router/providers, with isolated simulated API/IPC/WebSocket transports. Verified
  button/back/direct-link cancellation, accepted navigation, saved-profile exit,
  unadded model drafts, uppercase/trailing-slash settings deep links, Cancel-first
  focus, Tab/Shift+Tab wrapping, Escape and trigger restoration. About displays
  failure for a simulated timeout. Spanish settings have no horizontal overflow;
  actual titlebar controls have accessible names. Final in-app console checks were
  empty, including entering settings from the subtitle empty-state button and
  cancelling browser Back. A manual address-bar hash edit during the earlier
  browser check produced the router's external-history warning; manual URL edits
  are outside guaranteed blocker coverage. All production direct hash assignments
  were removed. Development HMR warnings during code edits were excluded from the
  final stable-page console check.
  Evidence: `.release-validation/settings-guard-1.0.8.png` and
  `.release-validation/usability-qa-1.0.8.json`. These are renderer checks, not an
  installed-app or OS display-scaling acceptance.
- Replayed the existing generated speech in a dedicated test player. Only that
  process was captured: 462 chunks / 19.8 seconds, with non-silent audio after
  12 seconds. No microphone or system-wide capture. The real cached Zipformer
  recognized that capture and produced 38 distinct partial captions. Model loading
  succeeded after an approved retry outside the sandbox's file-access restriction;
  no models were downloaded and no file permissions were changed. This verifies
  capture and streaming captions, not complete Whisper/translation/automation.
- Local NSIS package: `release/1.0.8/TranscribePro-Desktop-Setup-1.0.8.exe`,
  **219491797 bytes**, SHA256
  **b9e7410c24d73d427dc00bf7267f83f4c164dd82c9e6dfe14ec305399f179ac9**.
  Authenticode: **NotSigned**. Verification passed updater metadata, bundled
  Python/native/icon hashes (including the update checker), EXE icon resources
  and isolated authenticated daemon startup/shutdown. All six packaged UI/Electron
  build files match the final build byte for byte. The previous 1.0.7 installer
  SHA256 remains unchanged. Evidence is beside the installer in `verification.json`,
  `ui-verification.json` and `SHA256SUMS.txt`.
- No installation or remote publication was performed. Full final-ASR/translation
  acceptance remains pending: the workspace has no full local Whisper model and
  Ollama was unavailable. Clean Windows installation/upgrade, OS display scaling,
  signing and hosted automatic-update acceptance remain pending. Website metadata,
  unified backup/restore and optional Cloud checkout are outside this repair batch.
