# Project context

## Purpose

French scene-text capture helps language learners collect expressions while watching films and shows. Use the browser extension or the KDE shortcut when a subtitle, sign, letter, or phone message is visible. The app extracts the original French, translates it into Arabic and English, and explains it in French. The saved entry includes the video link, playback time, and captured title when available so the learner can revisit the scene.

## Existing KDE and Google Docs workflow

- The KDE launcher runs `capture`. The Python client records browser playback metadata through KDE Plasma Integration, captures the current monitor with Spectacle, and queues the image locally. It uses the user's signed-in Codex CLI for text extraction and translation.
- The client keeps translated entries locally until the Google Apps Script receiver confirms the save. It checks for schema 2 and layout 6 or newer before posting. `capture --retry` retries failed work with the original capture and source metadata.
- The receiver writes to the user's own Google Doc. The French expression sits on the left. Arabic, English, and French explanation sit on the right above a merged source footer. The receiver uses the Advanced Docs service to merge the footer and can migrate legacy four- and five-column tables.
- The Chromium extension opens timestamp links in Chrome or Brave. The separate `retrouver-expression` skill searches the expression collection by meaning and caches the export locally. The skill's current export method requires link-view access. The capture app can write to a private document.

See [architecture and data flow](ARCHITECTURE.md), [setup and test commands](README.md), and the [browser extension guide](extension/README.md).

## Cross-platform beta implementation

The first beta targets Chrome and Brave with a desktop companion on Linux, Windows, and macOS. The browser reads active subtitle cues, captures a video frame when cues are unavailable, and can crop a visible-tab screenshot when direct extraction is blocked and the player bounds are known. Bundled French OCR runs locally. Clear results use text translation and ambiguous images go to the selected vision provider. The existing KDE launcher and Google Docs layout are preserved.

Options guide the user through the companion, local Codex or Gemini API authentication, Google Docs setup, and a test capture. The Apps Script provisioning flow needs a configured Google Cloud Desktop OAuth client. It persists completed setup steps and can resume after any owner authorization required by Google. Existing compatible deployments can be connected in options. Upload retry keeps the capture ID, and the updated receiver records IDs as document named ranges.

Local verification covers Chromium caption capture, local OCR from a frame and cropped tab, image fallback, reopening a video at a timestamp, real Codex and Gemini text/image responses, receiver behavior with test doubles, and registration and messaging from a Linux packaged native host. Pending verification includes a real Apps Script deployment and save with a staging OAuth client and Google account, and clean Windows and macOS installs. The CI matrix configures native package builds for each OS.

## Linux beta installation and Google setup verification — 2026-12-09

Rebuilt the Linux x86-64 companion and Chromium extension archives in `dist/`. Unpacked both into a temporary directory, registered the companion, and opened the extension in a fresh Brave profile. The companion verified the existing ChatGPT sign-in through the Codex CLI. A real Codex translation of a synthetic caption produced all four fields and the original source title and timestamp. A local HTTPS receiver confirmed the compatibility GET preceded the upload POST, and the extension reported the capture saved. The Chromium capture suite, 34 Python tests, and JavaScript receiver suite also passed.

An installed companion now detects a Google Cloud Desktop OAuth client added to its data folder. Refreshing the extension options picks up the file without a reinstall. Verified detection with a dummy client in the fresh Brave profile. The public GitHub repository has no registered workflow for the local implementation. The CI definition now checks Windows registry entries and macOS manifests on their respective runners. Windows and macOS package builds and clean browser installs remain unverified.

Live Google setup succeeded after the owner authorized the new Apps Script. The provisioned endpoint initially returned HTTP 403, then passed the read-only layout 6 check and the connection check after authorization. The installed companion completed the connection and retried two queued captures. The receiver confirmed both saves and the upload queue reached zero. The document layout was not inspected visually, and replay of a confirmed capture ID against this deployment remains unverified.

The reported missing Python library came from launching the intermediate executable in `build/desktop`. Confirmed the full runtime is present in `dist/desktop` and the Linux archive. Both copies registered successfully in temporary browser configuration directories. The README now points local builds to `dist/desktop` and explains how to keep the bundled runtime beside the executable.

The extension options group provider setup, Google Docs, and capture queue status into three sections. The queue shows counts separately from the current message, and the Linux notification distinguishes processing failures from save failures. The Gemini provider form leaves key format verification to Google after checking that the credential can be sent safely in an HTTP header. The user confirmed Gemini connected after refreshing. A retained Gemini capture was retried with the current provider, the live receiver confirmed the save, and both the failed and pending queues reached zero.

Verified 35 Python tests, the JavaScript receiver suite, the Chromium capture suite, and the packaged Linux companion registration. Rendered the options page at three viewport widths in light and dark modes and exercised provider validation, Google setup and connection states, queue retry, keyboard focus, and bridge settings with simulated responses.

## Browser Edition

The Gemini-only Chromium package omits native messaging. It captures and runs OCR in the extension, calls Gemini from the service worker, and retains queued work in the browser profile. It connects to an existing Apps Script deployment and checks its layout before writes. Desktop OAuth provisioning and Codex subscription login are available through the desktop edition. The options page in both editions shows whether Gemini is connected and can replace a saved key after Gemini validates the new one.

The browser build can enable Google Chrome consent using a Google Cloud Chrome Extension OAuth client registered to its stable extension ID. Automated Chromium tests simulate consent, Doc and bound script creation, the Advanced Docs manifest, an inaccessible deployment, and resuming setup through a layout GET before the authenticated connection check. After the maintainer supplied the client ID, built a separate Google-enabled ZIP and verified that Google Chrome loads it at the registered extension ID and displays **Sign in with Google**. Brave's alternate Chrome Identity flow sends `response_type=token` and Google rejected the user's authorization request with `unsupported_response_type`. The Browser Edition now shows Chrome instructions in Brave and leaves the existing-deployment connection available. Live consent in Chrome requires a signed-in Google profile and remains unverified.

Verified in Linux Chromium with a simulated receiver that an old layout blocks POST, an interrupted upload retains the original capture ID, and a retry sends all four fields and the timestamped source link. Verified connected-key status across an options reload and that a rejected replacement leaves the working key in place. In a clean Linux Brave profile, the browser-only package passed a live Gemini test translation and the Google receiver's authenticated connection check. A new live capture write from this package and testing on a Windows VM remain pending.

Both extension packages now omit the Obsidian Timestamp Notes bridge, its settings, its localhost connection, and the bridge-specific YouTube fullscreen command. The standalone Obsidian integration is outside these packages. Rebuilt both extension archives and verified the removed files are absent. Both Chromium suites passed, including capture and timestamp reopening.

After Chrome also failed during live sign-in, the consent request was moved to the options button click and now reports specific OAuth errors when available. Google Cloud listed the original client as Desktop. The cross-browser build uses the maintainer's Web application OAuth client and the stable extension's `chromiumapp.org` redirect. Google accepted that registration and redirected a direct authorization request to sign-in. Verified that clicking **Sign in with Google** in the packaged options opens Google's live account sign-in page in isolated Brave and Chrome profiles. State validation, Apps Script provisioning, and resume also passed with simulated Google responses in Chromium and Brave. Live account consent, provisioning, and capture save from the cross-browser package remain unverified.

The Browser Edition ZIPs now place `manifest.json` and its assets directly at the archive root. The prior ZIPs included a same-named folder, which could produce a double nesting when Windows Extract All created its own destination folder. Verified both archives extract a valid manifest, service worker, and options page at the selected root.

On 2026-12-10, installed the supplied Windows 11 IoT Enterprise LTSC ISO in a local Docker/KVM VM. Windows extracted the flat Browser Edition ZIP and read the manifest at the extraction root. The ISO's Edge 122 did not finish the automated load test. After installing Microsoft's current Edge 158.0.4370.61 in the guest, the Windows smoke test loaded the extension without a desktop companion, displayed **Sign in with Google**, and reached Google's live account sign-in page. The VM was left running with the extension options open, and a copy of the ZIP is available through its local file share. The user completed Google consent and connected the document in Edge. The first capture briefly remained queued with a Gemini availability message. The user confirmed it worked, and the VM options showed **Last capture saved to Google Docs** with all queue counters at zero. The document itself was not inspected.

The user subsequently confirmed the Browser Edition works in both Edge and Chrome. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for the current release status.

## Multi-language generalization — 2026-12-10

Generalized the extension, desktop companion, and Google Docs receiver from French-only (`French → Arabic + English + French explanation`) to configurable `X → Y (+ optional Z, + optional Explanation)` languages:

- **Shared language config**: Added `extension/languages.js` and `languages.py` with built-in presets (French, English, Arabic, Spanish, German, Italian, Portuguese, Japanese, Korean, Chinese, Russian, Turkish, Dutch, Hebrew, Persian, Urdu), `Auto-detect` source, `Same as source language` explanation, and custom language names. Default remains `French → Arabic + English + French explanation` for full backward compatibility.
- **Flexible Google Docs receiver (`layout_version: 7`)**: Updated `GoogleDocs.gs` to accept 1 to 3 detail columns (`details`, `headers`, `column_rtl`, `source_locale`) as well as legacy 4-field French payloads (`expression`, `arabic`, `english`, `explanation`). Single-column layouts skip horizontal footer merge; 2- and 3-column layouts merge across their detail column count via the Docs API; RTL is applied per column; mismatched column counts are rejected without mutating the document. Default French setups still accept layout 6+ receivers; custom language configs require layout 7+.
- **OCR and video platform capture**: Bundled English Tesseract data (`@tesseract.js-data/eng`) alongside French (`@tesseract.js-data/fra`). `extension/ocr.js` runs local OCR for French (`fra`) and English (`eng`) and skips local OCR for other languages or `Auto-detect` so the cropped frame goes directly to AI vision. `extension/scene-capture.js` selects `<track>` cues matching the configured source language and adds DOM caption selectors for YouTube, Netflix, Prime Video, Video.js, JW Player, Shaka, Plyr, and Vimeo.
- **Options UI and provisioning**: Added a **Languages** section in `extension/options.html` / `extension/setup-options.js` with live column/OCR preview, synced across Browser Edition and Desktop Companion (`set_languages`). Google Doc provisioning (`browser-google-setup.js` and `google_setup.py`) sets the Doc title, `HEADERS`, `COLUMN_RTL`, and `SOURCE_LOCALE` from the selected languages.

**Verified on Ubuntu (2026-12-10)**:
- 38 Python unit tests (`tests/test_languages.py`, `tests/test_capture_queue.py`, `tests/test_desktop_beta.py`, `tests/test_source_pipeline.py`) passed.
- Node Apps Script receiver suite (`tests/test_receiver_upgrade.js`) passed, including legacy 4/5-column French migrations, 1-column (`Spanish → English`) and 2-column (`English → Arabic + English explanation`) layouts, per-column RTL, footer spans, and mismatch guards.
- Chromium and Brave Playwright suites (`tests/test_browser_capture.mjs`, `tests/test_browser_only.mjs`, `tests/test_browser_google_setup.mjs` chrome/web/brave, and new `tests/test_multilang_platforms.mjs`) passed across YouTube, Netflix, Prime Video, multi-track HTML5 players, bundled English OCR, and non-bundled Spanish vision fallback.
- Rebuilt the flat Google-enabled Browser Edition ZIP (`dist/french-scene-capture-browser-google.zip`, 15 MB with French + English OCR) and copied it to the running Windows 11 VM shared folder (`/shared/french-scene-capture-browser-google.zip`).

**Pending verification**:
- Live Windows 11 Edge/Chrome capture and Google Docs save with a non-French language configuration (e.g., `English → Arabic + English explanation`) using the updated ZIP in the VM share.
- GitHub Actions CI matrix run across `ubuntu-22.04`, `macos-latest`, and `windows-latest` after pushing these changes.

## Multiple connected Google Docs per language configuration — 2026-12-10

Added multi-document management across Browser Edition, Desktop Companion, and the Options UI:

- **Saved Doc registry**: Browser Edition (`sceneDocs` / `sceneActiveDocId` in `chrome.storage.local`) and Desktop Companion (`docs` / `active_doc_id` in `config.json`) now retain multiple connected Google Docs with each Doc's name and language configuration, automatically migrating single-deployment setups on load. Queued captures snapshot their target `docId` and `languages` so switching Docs does not misroute pending uploads.
- **Options UI redesign with progressive disclosure**: Layered `extension/options.html`, `extension/options.css`, and `extension/setup-options.js` into three progressive levels: (1) a calm default view showing only the **Language workspaces** table (Active/Use status, visual language tags, inline Google Doc selector + `Open`, and `Edit`/`Remove`) above AI Provider and Capture Queue; (2) a simple **Quick Setup** editor (auto-open for newcomers or via `+ New workspace`) with 4 visual preset cards and a single primary Google Doc action; and (3) collapsible **Advanced** drawers revealing all 4 language dropdowns (with custom languages), auto-suggested Document name override, live miniature Google Doc layout preview (with per-column RTL), and manual Apps Script deployment fields. Visually inspected both the everyday and newcomer views via Playwright screenshots.
- **Verified on Ubuntu**: All 39 Python tests (including `test_multiple_connected_docs_and_switching`), the Apps Script receiver suite, `test_browser_capture.mjs`, `test_browser_only.mjs`, `test_multilang_platforms.mjs` (Chromium and Brave, verifying the workspaces table renders both configs and assigned Docs, clicking `Use` switches active language + Doc, and captures route to the paired Doc), and `test_browser_google_setup.mjs` (Chrome, Web, and Brave) passed. Rebuilt `dist/french-scene-capture-browser-google.zip` and refreshed the Windows VM shared copy. Live multi-Doc provisioning against Google in a browser remains pending user testing.

## Automatic document selection and needs-doc waiting queue — 2026-12-10

Implemented automatic Google Doc selection by detected language with a non-blocking waiting queue (`needs_doc`) when a new unconfigured language is captured:

- **Language detection & matching**: Added `normalizeDetectedLanguage` / `findMatchingConfig` in `extension/languages.js` and `normalize_detected_language` / `find_matching_config` in `languages.py`. `scene-capture.js` reports active `<track>` language hints (`trackLang`), and AI translation prompts/schemas request `detected_language` (tolerated as optional when omitted by legacy mocks). Matching prefers an exact connected workspace (breaking ties toward the active workspace) and falls back to a connected `Auto-detect` workspace if configured.
- **Auto-routing & re-translation**: Across both Browser Edition (`extension/browser-client.js`) and Desktop Companion (`capture.py` + `desktop.py`), captures whose detected language matches a non-active connected workspace are routed straight to that workspace's Doc (with per-row `doc_id` endpoint resolution in `capture.py` and automatic text-only re-translation if the matched Doc uses different target columns).
- **Waiting queue (`needs_doc`) for new languages**: When a detected language has no matching connected workspace (and at least one Doc is already connected), captures are held safely (`state: 'needs_doc'` in Browser Edition, `waiting/` directory in Desktop Companion) instead of writing to the wrong Doc. Connecting or assigning a matching Doc automatically promotes and flushes waiting captures; explicit `assign_waiting` and `discard_waiting` operations allow routing waiting captures to an existing Doc or discarding them.
- **Options UI**:
  - Added a guided **3-step initial setup mode** (`body.is-setup` + `#setup-stepper`) shown until both Gemini AI and at least one Google Doc are connected: Step 1 (Connect Gemini AI) appears first, Step 2 & 3 (pick a preset language + Sign in with Google / Apps Script `setup()` / resume) appear cleanly below with the workspaces table and empty queue hidden. Once both are connected, Options automatically transitions to the simplified everyday dashboard (workspaces table, AI provider, capture queue) while keeping custom language/layout/manual-deploy controls in collapsible Advanced drawers.
  - Added a collapsible-when-empty **New languages detected** banner (`#waiting-docs`) in `extension/options.html` / `extension/options.css` / `extension/setup-options.js` grouped by detected language with sample expressions, **Create `<Language>` workspace** (prefilling the workspace editor), **Save to Doc** (existing Doc selector), **Discard**, and a conditional `Needs Doc` queue counter.
- **Verified on Ubuntu (2026-12-10)**:
  - All 40 Python unit tests (including `test_auto_document_selection_and_needs_doc_queue`) passed.
  - Apps Script receiver suite (`tests/test_receiver_upgrade.js`) passed.
  - Rebuilt `extension`, `dist/french-scene-capture-browser`, and the Google Web OAuth Browser Edition (`dist/french-scene-capture-browser-google`, synced to `~/Downloads/archives/french-scene-capture-browser-google` and `.zip` plus the Windows VM shared folder). Chromium Playwright suites (`tests/test_browser_only.mjs`, `tests/test_multilang_platforms.mjs` including auto-routing Spanish while English is active, holding German in `needs_doc`, creating a German Doc to auto-flush, and assigning Italian to an existing Doc, `tests/test_browser_capture.mjs`, and `tests/test_browser_google_setup.mjs --web`) all passed.
  - Removed desktop companion instructions from `README.md`, `extension/README.md`, `ARCHITECTURE.md`, and `PROJECT_STATUS.md` per user request.
- **Pending verification**: Live Google Docs save with real Gemini `detected_language` output on a multi-language video in the reloaded `french-scene-capture-browser-google` extension.

## Auto-detect source language & auto-create dedicated Docs toggles — 2026-12-11

Added two user-facing toggles (both **ON by default**) and multi-document creation/routing support to the Apps Script receiver so new languages can automatically get their own dedicated Google Doc without repeating OAuth or `setup()` authorization:

- **Multi-doc receiver (`GoogleDocs.gs`)**: `doGet` now reports `multi_doc: true`. `doPost` accepts `{create_doc: true, title}` (using the existing `https://www.googleapis.com/auth/documents` scope via `DocumentApp.create(title)`) and optional `document_id` on writes/footer merges/layout markers. Single-Doc payloads omitting `document_id` remain 100% backward compatible.
- **Browser Edition toggles & auto-creation (`extension/browser-client.js`, `extension/languages.js`, `extension/browser-receiver.js`)**:
  - Added `sceneSettings` (`{autoDetectSource: true, autoCreateDocs: true}`) and `set_settings` operation, plus `suggestedLanguagesForDetected` (inherits active target languages while avoiding `source === target` duplicates).
  - When **Auto-detect source language** is ON and **Auto-create dedicated Docs** is ON, an unconfigured language automatically calls `create_doc: true` on the already-authorized `multi_doc` receiver, registers the new Doc + workspace (matching docs by `(endpoint, documentId)`), re-translates if target columns differ, and uploads immediately with `document_id`. Older receivers without `multi_doc: true` or failed `create_doc` calls fall back cleanly to the `needs_doc` waiting queue.
  - When **Auto-create dedicated Docs** is OFF, unconfigured languages wait in `needs_doc`. When **Auto-detect source language** is OFF, Auto-create is disabled and captures go straight to the active workspace's Doc.
- **Options UI (`extension/options.html`, `extension/options.css`, `extension/setup-options.js`)**:
  - Applied the **Anti-UI-Slop** (`uizze/uizze/skills/anti-ui-slop`) design contract, `count-finish.mjs` finish gate, and 3 separate-context critic rounds across desktop (light & dark) and 390px phone renders:
    - **Editorial Ink & Paper visual system**: warm stone neutral scale (single grey family), 1 locked accent hue (Editorial Cobalt `#2563eb` light / `#5b9bff` dark), locked corner radius scale (`6px`, `10px`, `999px`), flat hairline borders instead of nested cards, 0 gradients/glows/emoji.
    - **Two-surface flow**: focused 2-step onboarding (`1 · Connect Gemini AI` → `2 · First language & Google Doc`, hiding the redundant `Save notebook` button during Google-OAuth setup and demoting `Sign in with Google` to secondary until Step 1 finishes so strictly 1 primary CTA appears per viewport), transitioning automatically to a `Home | Advanced` segmented layout.
    - **Unified terminology & clean responsive layout**: unified all user-facing labels on **notebook** (`Notebooks`, `+ Add notebook`, `Create <Language> notebook`, `Save notebook`), plain typographic rows instead of pill tags, single-column `Advanced` panel (`AI provider` above a full-width 5-column hairline `Capture queue` strip), and true 390px phone stacking (`innerWidth: 390, scrollWidth: 390`).
  - **Verified on Ubuntu (2026-12-11)**:
    - `count-finish.mjs --radius 6,10,999 --fail-on warning`: 0 errors, 0 warnings, 0 off-scale radii.
    - 3 separate-context critic rounds completed (Round 1 fixed dual primary CTAs in onboarding; Round 2 fixed 2-column `.lower-grid`/`.queue` wrap and 390px render emulation; Round 3 unified `notebook`/`workspace`/`language` terminology).
    - 40 Python unit tests, `tests/test_receiver_upgrade.js`, and all 4 Chromium Playwright suites (`test_browser_only.mjs`, `test_multilang_platforms.mjs`, `test_browser_google_setup.mjs --web`, `test_browser_capture.mjs`) passed after rebuilding and syncing `dist/french-scene-capture-browser-google`, `~/Downloads/archives/french-scene-capture-browser-google` (+ `.zip`), and the Windows VM shared copy.
- **Verified on Ubuntu (2026-12-11)**:
  - 40 Python unit tests passed.
  - Apps Script receiver suite (`tests/test_receiver_upgrade.js`, including `create_doc` and `document_id` routing) passed.
  - Rebuilt and synced `dist/french-scene-capture-browser-google`, `~/Downloads/archives/french-scene-capture-browser-google` (+ `.zip`), and the Windows VM shared copy.
  - All 4 Chromium Playwright suites (`test_browser_only.mjs`, `test_multilang_platforms.mjs` including default-ON toggles, Japanese auto-created Doc + `document_id` upload, and auto-detect OFF routing, `test_browser_google_setup.mjs --web`, and `test_browser_capture.mjs`) passed.
- **Pending verification**: Live Google Apps Script deployment of the updated `multi_doc: true` `GoogleDocs.gs` and live auto-creation of a new Google Doc on a real multi-language video.

## Historical implementation notes

The entries below describe earlier versions and the original deployment. Dates, test results, and deployment observations apply to the snapshots described there.

# French subtitle shortcut — current state, 2026-10-25

## LIVE — layout 6 deployed and the Google document migrated (supersedes everything below)

Verified live on 2026-10-25 through the owner's normal signed-in browser session (in-app browser; no bypass):

- Account: the project and document belong to [Google account] (`/u/1`). The default `/u/0` account ([Google account]) is only a Viewer, so Manage deployments says "You do not have permission". This, not a browser policy, is why earlier attempts could not deploy.
- Configured deployment `...DxYOUR_DEPLOYMENT_ID/exec` was updated in place (same URL, Execute as me, Anyone access, Script properties/WRITE_TOKEN untouched; config.json unchanged). It is now Apps Script version 12. GET returns `{ok:true, service:"french-text-capture", schema_version:2, layout_version:6}`.
- Advanced Docs service (`Docs`, v1) is enabled. No new OAuth scope was requested; the documents scope was already granted.
- Live failure found and fixed: layout 5 used `TableCell.merge()`, which in real Apps Script deletes the cell without creating a span. The first live POSTs (version 9) converted the header and first row and then failed with "Unexpected expression block structure". Content was copied and verified before the old cells were removed. Captures stayed queued. Layout 6 pads/keeps three footer cells and merges them through Docs API `mergeTableCells` after saving. It also sets the empty spacer paragraphs beside nested tables to 1pt through the Docs API, because DocumentApp `setFontSize` cannot style empty text. Both steps are idempotent. Client MIN_LAYOUT_VERSION was raised to 6, so the broken layout-5 build is rejected.
- Pre-existing table indent of -57pt (Table options → Left indent -0.792 in) pushed the expression column off the page once margins became 36pt. It was set to 0 manually in Docs (not expressible through DocumentApp or the Docs API).
- Migration ran through the verified receiver: the first `--retry` attempt found the user's own shortcut capture running, and that capture flushed the queue against layout 6. Pending queue: four entries plus the new capture were uploaded and dequeued only after the POST confirmed layout 6. Two were deduplicated by expression. The queue is empty.
- Live HTML export check: 37 data rows, each one left expression cell plus a nested Arabic/English/explanation row and a `colspan=3` footer. No fifth column. All 33 legacy rows (none had links or timestamps before migration) show "Unavailable". Four real captures show e.g. "Open video · 00:08:07 · Lupin S01E05 Chapter 5 · movies2watch.watch" with the hyperlink on "Open video". The title came from captured browser metadata and was not invented. Content cells are 10pt Arial, line height 1.12, margins 36pt, outer column widths 107.6pt / 430.4pt, and the table indent is 0. Editor scroll height is about 6,475px at 100% zoom, roughly 6 Letter pages (an estimate, not a printed count); the historic 112-line bug produced about 150. Before this session the document was already a 4-column table with normal spacing.
- Two controlled duplicate POSTs re-sent the existing expression "Ça ne vaut pas le coup." with no source. Both returned `duplicate:true` and wrote nothing. They were used to run a temporary structure log (version 11; anonymous web-app executions keep no logs, so it was useless) and to apply the spacer pass (version 12). The temporary log code was removed in version 12.
- Editor "Run" is unusable in the agent's embedded browser (function list stuck on "Loading…" because the Monaco worker is CSP-blocked), so `formatDocument()` was not run manually. The receiver performed the same migration.
- Document sharing shows "Anyone with the link can view, no sign-in required". This was pre-existing and left unchanged; the user may want to restrict it.
- Screenshot of the live document after repair: outputs/french-subtitles/live-document-2026-10-25.png (top of document; the source-link rows are at the end and were verified through the HTML export, because the preview screenshot tool disconnected).
- Local tests: receiver suite (incl. new regression for the live merge failure and spacer styling, with a mock that models real `merge()` behaviour) and 19 Python tests pass.


## Handoff artifact

User requested a copyable handoff prompt for another agent. HANDOFF.md now records the current installed guard, local-only layout 5, actual cloud activation steps, exact document/editor/deployment identities, preservation and verification requirements, and the effective browser permission blocker. No new agent was contacted or created, no credentials were included, and no cloud state changed.


## Latest installed protection — unverified cloud layouts cannot receive uploads

User reported captures still restore/add a URL column instead of matching the illustrative screenshot. The previews and layout-5 source were LOCAL ONLY; cloud deployment was never completed. KDE desktop launcher was rechecked and targets ~/work/french-subtitles/capture. Private config still targets the prior endpoint ending YOUR_DEPLOYMENT_ID/exec. A live GET returned {ok:false,error:'POST only. No document content is exposed.'} with no schema/layout/service status. That GET alone cannot distinguish the old schema-2 code from older prepared sources with the same doGet; it does not prove the cloud source version. The user's column behavior is consistent with a legacy receiver. Do not claim the new layout is deployed or that any cloud formatting was fixed.

Installed capture.py and upgrade/capture.py now check the receiver using a read-only, token-free GET BEFORE EVERY BATCH OF POSTS. Require service=french-text-capture, schema_version=2 and integer layout_version>=5. Unknown, old, malformed or unreachable receivers are blocked before any POST. Successful translations stay in the private pending queue and the user gets the existing transient error notification explaining that the entry is kept locally and the layout update is required. No screenshot or source-capture timing changed. Empty queues need no network. POST replies must also confirm layout>=5 before dequeue. The same shortcut is unchanged. Once the correct receiver is deployed, captures/retry automatically resume uploading queued entries.

Prepared root/upgrade GoogleDocs.gs doGet now returns ONLY public service/schema/layout metadata and a no-document-content message. It never opens, formats, or saves the document. Its version remains layout 5; format/migration behavior is unchanged. Deploy the LATEST file including this new doGet. A previously copied file whose GET does not identify its version will deliberately remain blocked, even if its table formatter was otherwise current.

Six pipeline tests passed: capture/source ordering with status check before POST, legacy/unknown/wrong-service/old-layout rejection without POST, offline queue preservation, post-version confirmation before dequeue, compatible receiver dequeue, and no network for empty queues. Existing receiver migration/preservation/idempotence/failure-recovery/title/font tests passed; new health test proves GET does not save/mutate or expose contents. JavaScript syntax passed. A LIVE read-only verification using a synthetic row in a temporary directory and a network wrapper that forbids all POSTs confirmed the configured endpoint is blocked before any POST and the fixture stays queued. No real pending rows were opened or removed; installed pending count was 0, and no installed capture process was active at verification. No Google document mutation occurred.

Normal browser editor access was retried and explicitly denied by saved user/managed origin policy. Do not bypass via another browser, native automation, cookie/HTTP editing, or another surface. Cloud replacement/deployment and live document repair are still pending. REPAIR.md contains deployment-before-migration order. Local checks are NOT proof of actual Google Docs rendering.


## Current target — layout 5: source footer under the three detail columns (LOCAL ONLY)

This supersedes all older five-column/URL-column layout instructions below. User explicitly requested removing the separate fifth URL column. Each expression now has ONE left-hand cell, next to a right-hand block: Arabic | English | French explanation on its first row, then one merged URL/timestamp cell spanning ALL THREE detail columns. The source footer shares one line: small clickable “Open video” (8pt), normal-size HH:MM:SS (10pt), movie/page title when available (8pt), and website hostname (8pt). Four content fields are unchanged. Half-inch (36pt) page margins and 1.12-line spacing remain. The right-hand content takes 80% of page width, with more room for the explanation; the expression uses 20%.

Implementation uses a native two-column outer Google Docs table (expression, detail container), with a native three-column nested table on the right. The nested footer cells are merged horizontally; the left expression stays a single cell alongside both detail rows, matching the requested appearance without new API services or OAuth scopes. This is a deliberate visual equivalent of a vertical rowspan in the first column, not a fifth column or two separately repeated expressions.

Root and upgrade GoogleDocs.gs are layout_version 5; payload/schema_version remains 2 so the installed capture command remains compatible. Existing four-/five-column tables migrate row by row: deep-copy all three original rich content cells into a staging detail table; copy source URL/time to its footer; verify text and source key; only then remove the superseded old cells. First-column content is never rewritten. Failed copies remove only their staging cell and retain originals. Verified partial conversions after interrupted removals are resumable. Repeated formatDocument() runs do not duplicate rows. Unknown source text is retained when no link/time can be extracted. Layout marker is written only after saveAndClose succeeds. Routine uploads format only their appended block; duplicate updates touch only the source footer when supplied. No document records are truncated.

Local regression checks passed for: legacy four-/five-column and fresh documents; all four text fields; multiline content and rich hyperlinks; retained source URL/time; a three-column footer span and no fifth URL column; fonts, margins, corrected spacing; idempotence and duplicate handling; failed-copy preservation; interrupted-removal recovery; failed-save retries. Installed client pipeline tests also passed and JavaScript syntax was checked. Preview screenshot outputs/source-details-layout-preview.png was visually inspected; it is an illustrative LOCAL HTML preview, NOT the live Google Doc or a proof of actual Google Docs pagination. Google Apps Script execution/merged-table rendering is not verified in the cloud yet.

Active private config remains on the PRIOR schema-2/five-column snapshot ending YOUR_DEPLOYMENT_ID/exec, not this new layout. Browser editor access remains blocked by the saved user/managed origin denial established on the preceding requests. No alternate browser/HTTP/native route may be used to bypass it. No Google POST, document edit, or cloud deployment was performed for layout 5. Current cloud spacing damage is still unrepaired by the agent. Avoid misleading claims of live completion.

Pending activation: follow REPAIR.md. IMPORTANT ORDER: stop captures, replace bound source, UPDATE THE EXISTING CONFIGURED DEPLOYMENT TO THE NEW CODE FIRST, THEN run formatDocument (or the first new receiver upload will migrate automatically). Do not migrate the cloud table while the old five-column writer is still being used; it cannot read the new structure. Preserve the existing URL/token. Rollback after cloud migration requires restoring the pre-migration Google Docs version before restoring legacy receiver code; merely redeploying legacy code against the nested table is incompatible. Local pre-change source/tests are backed up as backups/GoogleDocs.before-source-footer.gs and backups/test_receiver.before-source-footer.js. Nothing in private config or credentials was copied to deliverables.


### Source title and useful context — latest refinement, local only

User approved the compact link/time footer and requested the movie name or other sensible details. Layout 5 now uses the title already captured in the source metadata; episode identifiers are retained when present there. It appends the actual website hostname derived from the stored URL. Example (illustrative): Open video · 00:41:08 · Lupin S01E05 Chapter 5 · example.com. No additional browser access or model request is introduced. Normal content stays 10pt; within the footer only the genuine playback timestamp is 10pt, while link/title/site are 8pt. Half-inch margins and two-row block structure remain.

Recognizable release filenames have separator/resolution/codec clutter removed. Visible titles are capped at 48 Unicode code points, with an ellipsis when shortened; host labels are capped at 32 characters. This is presentation cleanup, not identification of a film from an image. Titles are never invented. Migration extracts titles from old multiline source cells; compact entries that previously lost their title cannot recover it and display the known site/time only. Formatting layout-5 footers is idempotent; it does not append the same site/title again. Title changes do not change source deduplication identity (URL/time). An apparent clock in a movie title is not treated as the playback position.

Focused receiver tests passed for filename cleanup, title/site display, missing titles, title-only source metadata, Unicode-aware title length, repeated repairs, duplicate title updates, correct 8pt/10pt ranges and hyperlink range, plus all previous migration/preservation/failure-recovery checks. JavaScript syntax passed. The updated illustrative preview was visually inspected and saved as outputs/source-details-layout-preview.png. Root/upgrade/deliverable copies are synchronized; private config is unchanged. No cloud deployment, Google POST, or live Google Doc edit occurred. Browser editor restrictions remain unresolved. The current active receiver is still the previous schema-2 snapshot ending YOUR_DEPLOYMENT_ID/exec. Deployment ordering in REPAIR.md remains mandatory. Local prior-layout code/tests were saved in backups/GoogleDocs.source-footer-v4.gs and backups/test_receiver.source-footer-v4.js.

## Previous recovery state — superseded locally by layout 4

The user reported ~150 pages with one line per page after the last formatting update. Root cause confirmed against the official Apps Script Paragraph reference: setLineSpacing takes a NUMBER OF LINES (multiplier), not percent. Our layout-v1 code incorrectly used setLineSpacing(112); it must be 1.12. The earlier successful POST/save was NOT visual proof of a good layout; the claims of repaired formatting below are superseded by this recovery record.

Immediately changed private config.json back to the older schema-2 receiver (atomic mode 600; token unchanged):
https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec
That snapshot has no automatic whole-table formatting. This stops use of the destructive layout-v1 endpoint; it does NOT repair current cloud spacing. Do not POST to the layout-v1 endpoint YOUR_DEPLOYMENT_ID unless independently confirmed upgraded. No cloud request was sent during this recovery turn.

Root GoogleDocs.gs and upgrade/GoogleDocs.gs now use correct 1.12-line spacing on EVERY paragraph/list item in each cell. layout_version is 3. The first upload after this code is deployed repairs the old table once, guarded by script property TABLE_LAYOUT_VERSION_<DOCUMENT_ID>. This marker is written only after saveAndClose succeeds. Later uploads format only the appended row, not all old rows. formatDocument() still performs an explicit immediate repair, preserving the four content columns and source links/timestamps, and records the successful repair marker. Source link compaction and widths remain. The existing expanded pages should reflow after spacing is repaired; no expressions are deleted.

Focused Node regression test FIRST failed on actual=112, expected=1.12, then passed after the patch. It verifies every paragraph is repaired, including multiline cells; subsequent duplicate/new uploads don't reformat existing rows; new rows use 1.12; translations and source URL/time survive. JavaScript syntax is checked separately. This is local mocked proof; cloud repair and rendered page count have NOT been verified.

Normal browser navigation to the existing Apps Script editor was attempted for this recovery and again rejected by saved user/managed origin permission. No alternate interface was used to bypass it. Do not repeat earlier site-permission edits or native-control workarounds. User must perform the short editor/deployment handoff in REPAIR.md. To avoid another local URL change, UPDATE THE EXISTING deployment ending YOUR_DEPLOYMENT_ID/exec (the currently configured prior schema-2 endpoint) to this corrected source, rather than creating a new deployment. Run formatDocument once to repair immediately. After the user reports completion, a safe existing-sample POST can verify layout_version=3 and deduplication, then visually verify the document through normal authorized tools if permitted. Never claim the live document is fixed until this happens.

### Latest requested layout refinement — local only

User requested a smaller hyperlink, normal-size timing text, and reduced margins. Local layout version 3 now uses an 8pt clickable “Open video” label with the unchanged URL behind it; only that label is small. The timestamp beneath remains 10pt, matching the content columns. All four page margins are set to 36pt (half an inch), and table widths are calculated AFTER the margins are changed (538pt total on a 612pt page). Source formatting is applied on writeSource_ as well as row formatting so duplicate source updates retain the split font sizes. The 1.12-line spacing correction and one-time layout guard remain.

Focused receiver checks passed for 8pt label versus 10pt timestamp on appends, duplicate source updates, and explicit repairs; all four margins; fitting widths; all-paragraph spacing repair; original text/source preservation; no repeated whole-table styling. JavaScript syntax also passed. Root, upgrade, and deliverable copies are synchronized. No Google document changes or deployment were performed. Normal editor navigation was retried after the user's renewed request and still rejected by saved user/managed origin policy. The private config remains on the earlier schema-2 endpoint ending YOUR_DEPLOYMENT_ID/exec; no cloud POST was sent. Browser denials must not be bypassed through Chromium, native control, direct browser HTTP calls, or another surface.

## User request and accepted decisions

A laptop command that the user maps to a KDE shortcut. It captures a French movie subtitle and appends a native table row to an always-online Google document, in this order: French expression, Modern Standard Arabic translation, English translation, explanation in French. Use the existing ChatGPT/Codex subscription, no separate AI API key. Mobile support was explicitly deferred. Leave KDE key mapping to the user.

Project installed at `~/work/french-subtitles`. Future sessions must read this file and README.md first, and update this file after changes. The user specifically requested saved context so they do not need to explain the task again.

## Latest active state — source upgrade installed

The user manually installed KDE Plasma Integration and deployed the upgraded Google receiver, then supplied the NEW /exec URL. The old endpoint still ran schema v1; the new endpoint was authenticated and confirmed `ok=true`, `schema_version=2`, `duplicate=true` before local activation. Current deployment ID is `YOUR_DEPLOYMENT_ID`, URL https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec . The private config was updated atomically with mode 600; token unchanged and never displayed.

Installed `upgrade/capture.py`, `upgrade/browser_source.py`, and `upgrade/GoogleDocs.gs` to the project root. Same wrapper and KDE key binding. Backup of old capture.py is `backups/capture.before-source.py`. The four original columns are preserved, with Source / timestamp added in place. `captured_at`/playback source are recorded BEFORE screenshot and translation; source persists through retry. Receiver schema guard prevents silent metadata loss.

Official extension verified installed in Brave Work (Default profile), and its native helper process is running. A local browser test page with a real MP4 was opened through the normal authorized browser tool. Extension reported `http://127.0.0.1:8873/index.html`, title Source capture integration test, position 3.174 seconds. The installed source reader returned `00:00:03`, the same URL and official KDE player name. The fixture tab was closed afterward; no fixture URL was uploaded to the Google document.

Native Brave retained a stale paused YouTube title while KDE reported the newer test video. Updated selection to prefer the official integration with a page URL within the active/paused candidate pool. Native browser metadata is fallback only when enriched integration data is unavailable. Multiple unrelated native players remain ambiguous. 13 source tests, 2 pipeline tests, receiver migration/content-preservation/link/deduplication/auth tests, and compilation passed.

A live source-column upload used the existing synthetic `Ça ne vaut pas le coup.` sample, clearly labeling its source **Test technique — lien et horodatage (exemple)** with a public YouTube URL at 00:02:05. This is a technical example, not a claim that the phrase occurred in that video. No extra test phrase row was necessary. The receiver updates/enriches the existing example and preserves its original four cells. Actual post-upgrade command verification result is recorded in the final activation entry below.

Important limits: reload video tabs that predate extension installation once; source comes from the current/recent media player, not an active-tab screenshot binding, so concurrent background media can mismatch a different paused page. Readable scene text still comes from the screenshot. Unknown sites receive their page link plus manual playback time; only supported YouTube URL forms gain seeking parameters. Existing sample/source labels are deliberate diagnostics. Browser-tool denials remain; no denied site was accessed via alternate tooling. User handled cloud deployment manually.

The historical sections below describe earlier stages and blockers; the installed state above supersedes their pending-activation statements.

## Earlier outcome before source upgrade

**The Google connection is active and the installed command successfully uploaded a translated sample subtitle.** No activation step remains. Command:

```sh
~/work/french-subtitles/capture
```

Test sample row: `Ça ne vaut pas le coup.` (with all four AI-generated fields). It remains in the Google Doc as a useful real example. User maps the command in KDE and uses it while a subtitle is visible.

## Environment and implementation

Linux/KDE Wayland. Python `/usr/bin/python3`, Pillow, Spectacle `~/.local/bin/spectacle`, notify-send, Codex CLI `~/.local/bin/codex` (native standalone CLI) with ChatGPT login. CLI version tested: 0.164.0. Codex --version also worked under a minimal KDE-like PATH. Do not inspect/copy the Codex account credentials.

`capture` is the executable shell wrapper; it adds `~/.local/bin` to PATH. `capture.py` captures the current monitor immediately, crops the bottom 45%, passes the crop to Codex with a strict JSON schema, queues the four fields locally, then uploads via a token-authenticated Apps Script POST. Desktop notifications report results. Concurrent presses are rejected with a busy notice. `--retry` sends pending rows without capturing again. `--image PATH` uses a saved image. `--crop-top 0` uses the full monitor. Temporary screenshots are deleted on exit.

Private `config.json` is installed at the project root with mode 600, contains the live Google deployment URL and write token, and is gitignored. Never display or commit it. Queued translations are stored under private `pending/` and removed only after the receiver returns success. No pending rows remained after the test.

## Google document and receiver

Document name: **Mes expressions françaises**
Doc ID: `YOUR_DOCUMENT_ID`
Doc URL: https://docs.google.com/document/d/YOUR_DOCUMENT_ID/edit
Created and visually checked with a heading and native four-column header table before adding the sample; it showed Saved to Drive and Private to only me.

Bound Apps Script name: **French subtitle capture**
Script ID: `YOUR_SCRIPT_PROJECT_ID`
Script URL: https://script.google.com/u/0/home/projects/YOUR_SCRIPT_PROJECT_ID/edit

Deployment ID: `YOUR_DEPLOYMENT_ID`
Version 1 deployed October 24, 2026. Execution as owner; endpoint access Anyone, explicitly approved by user after it was explained. Endpoint:
https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec

Source copy: `GoogleDocs.gs`; cloud source is a compact equivalent. `setup` generated WRITE_TOKEN in Script properties and completed successfully. Google OAuth was completed by the user. Receiver opens only the fixed document, rejects invalid tokens, validates fields, locks concurrent requests, checks normalized French expressions for duplicates, appends native table cells, sets Arabic right-to-left, and saves/closes the Doc before returning success. GET exposes no document content.

Google Drive plugin was suggested but not needed for this implementation. Do not introduce that dependency.

## Verification completed

- Actual Spectacle current-monitor screenshot command succeeded; PNG dimensions were 1920×1080. The test screenshot was deleted without sending it to AI.
- Synthetic 1280×720 subtitle image was processed by the real Codex CLI using the existing ChatGPT subscription and produced the four structured fields.
- **Installed** `~/work/french-subtitles/capture --image .../sample.png` succeeded and printed `Saved to Google Docs: Ça ne vaut pas le coup.`. Receiver only returns success after saving/closing the document. Local pending queue cleared.
- Live unauthenticated GET returned the expected POST-only/no-content response.
- Live POST with an invalid token returned `Unauthorized` and wrote no row.
- Six focused Python tests passed: Unicode upload payload and successful dequeue, rejected-upload preservation, network-failure preservation, explicit missing config error, invalid-destination rejection, atomic Unicode writes.
- Python compiled; wrapper and Apps Script syntax checked.
- Codex CLI works with a minimal KDE-like PATH.

A final attempt to reopen the Google document visually was rejected because the browser origin approval gate reported user-declined access to docs.google.com. No alternative read or workaround was attempted. This does not negate the successful live upload, but do not claim post-upload visual inspection. User has not yet mapped/tested the physical KDE key; mapping was intentionally left to them.

## Authorization history — resolved

User approved activating the receiver (“go ahead”). When Google displayed an unverified-app warning, the user handled it themselves and said they granted access. A deployment attempt was initially rejected by automatic approval review because it did not yet have explicit public-endpoint authorization. After explaining Anyone endpoint access and the private token, the user explicitly said yes and to finish without further questions. Deployment then succeeded. Do not re-ask these approvals for continuing this already-authorized setup.

## Limits and future modifications

Full-monitor capture is now the default so text anywhere in the scene is included; full-screen movie recommended. Optional --crop-top 0.55 restores subtitle-region cropping. AI processing can take tens of seconds. AI translations may need corrections. Duplicate detection normalizes French text and skips an identical expression even if its contextual meaning differs. No mobile support or browser subtitle scraping.

If modifying cloud receiver code, update the existing deployment to a new version and keep the URL. Archive the deployment to revoke access. Rotate WRITE_TOKEN in Script properties and the local private config together when necessary. Keep document privacy unchanged unless the user requests otherwise.

## Notification feedback fix — 2026-10-24

User reported no feedback when using the shortcut. Investigation confirmed org.freedesktop.Notifications.Inhibited=true on the live KDE session; the original notify-send calls used default normal urgency. The KDE shortcut entry net.local.capture.desktop correctly targets this project's capture wrapper, so no shortcut mapping change was needed.

Updated only notification handling and completion call sites in capture.py. This tool's notifications now use critical urgency to remain eligible for display during notification inhibition. A single notification ID is reused within a run, so completion replaces the translating message. Success title is “Done — saved to Google Docs”; errors have a distinct title; success/error timeout is zero (persistent until dismissed). Ordinary status timeout is 8 seconds, subject to KDE's own urgency behavior. notify-send missing/failure/timeout cannot abort capture or turn a successful upload into an error. The global KDE Do Not Disturb setting was not changed.

Five focused notification regression tests passed (critical/persistent completion, progress replacement, timeout isolation, missing sender isolation, distinct persistent error). Python compiled. Live notify-send delivery was accepted by KDE and progress/completion reused notification ID 68. The completion test explicitly said no subtitle was added. No new Google upload was needed because only notification behavior changed. Visual display was not independently inspected; do not claim a screenshot proved visibility.

## Notification auto-dismiss — latest preference

User requested brief feedback rather than persistent popups. Notifications are now transient with a four-second expiration hint. Because KDE may ignore expiration for critical notifications, capture.py explicitly calls CloseNotification four seconds after the run's final message (including errors, no-subtitle results, and busy responses). Progress is still replaced by the final result. Critical urgency remains so feedback is visible during playback inhibition. This supersedes the prior persistent-notification preference. The command waits four seconds before exiting after its final message. Focused checks verified the transient flag, four-second delay and targeted close call; a live notification was sent and explicitly closed. No capture or Google data behavior changed.

## Read scene text anywhere — 2026-10-24

User expanded scope beyond subtitles to text on phones, paper, and other objects in a movie. capture.py now defaults --crop-top to 0 (the full current monitor). The model prompt explicitly includes subtitles, phone messages/screens, papers, letters, signs and books; it preserves readable original-language text, groups separate passages in reading order, and requests the same Arabic/English translations and French explanation. Unreadable words must not be guessed; player/browser controls, logos and watermarks are excluded. Existing four-field JSON schema and Google document/table receiver are unchanged. Generic notification messages now describe text/captures. Existing KDE binding and four-second auto-dismiss remain unchanged. README reflects full-image transmission to Codex and optional --crop-top 0.55 subtitle-only cropping.

Verification: Python compiled. The installed command was run with its new default on a synthetic image containing a paper/card with “Ça ne vaut pas le coup.” near the TOP of the frame, leaving the bottom subtitle region empty. Real Codex recognition and Google receiver processing succeeded (exit 0). This directly verifies text outside the old crop is read. The phrase already existed in the document, so existing receiver deduplication applies. This test is synthetic scene text, not a claim that tiny or blurred real phone screens will always be legible.

## Source link/timestamp upgrade — pending browser permissions

User explicitly requested implementation and installation so the SAME shortcut adds episode URL/playback timestamp in the SAME Google document, with no further setup questions unless technically required. The feature is prepared in upgrade/, not activated, so the proven four-column workflow remains intact. Read upgrade/README.md for exact implementation/activation order.

Investigated native MPRIS: current Brave reports episode title and playback microseconds but no xesam:url. KDE official plasma-browser-integration package 6.7.5 is installed; its official browser extension can supply the page URL. Prepared Brave's native host manifest from the system-installed KDE manifest, scoped to the official extension origin. Browser extension was NOT installed.

Browser restrictions: brave://extensions/ was rejected because only HTTP/HTTPS protocols are permitted. Did not retry or bypass that restriction. Switched to the materially different official Chrome Web Store installation route; chromewebstore.google.com was rejected with user-declined origin permission. The independent Apps Script update at script.google.com was rejected by a saved user/managed permission setting. Do not bypass either rejection through other interfaces, profile-file edits, raw browser commands, direct HTTP writes or other circumvention. The user was asked to allow these two origins in Codex browser permissions; reply is pending.

Prepared code: upgrade/browser_source.py local source reader, upgrade/capture.py source capture/queue/upload integration, upgrade/GoogleDocs.gs safe five-column migration with clickable source/time, and upgrade/README.md activation instructions. Source snapshot is taken before screenshot/model translation; timing is not inferred by AI. Unknown sites get page link plus manual timestamp, not fabricated seek URLs. Existing rows are preserved; missing source is explicit. Receiver schema-version check protects against silently losing metadata with the old cloud code.

Verification: 12 source tests and 2 pipeline tests passed; mocked Apps Script migration/content-preservation/source-link/deduplication/auth tests passed; Python and JS syntax passed; actual MPRIS timestamp/title read succeeded. Actual extension URL collection, cloud deployment and a five-column live upload are unverified and blocked by the browser permissions. Live capture.py and Google receiver were NOT modified by this upgrade preparation.

## Permission UI discrepancy — latest blocker

User supplied a screenshot of Website permissions showing chromewebstore.google.com (truncated in UI) and https://script.google.com with Browsing/Downloads set to Always allow. Both origins were retried once in response to this new evidence. Browser tool still rejected both due to saved user/managed origin permissions. Do not ask the user to repeat the same changes or bypass the browser rejection using native desktop/browser tools. The shown setting and the browser tool's effective permission disagree; a separate browser permission surface or stale/managed state may be involved, but cause is unverified. Upgrade remains staged and existing capture command unchanged.

## Native settings inspection after restart — confirmed

User restarted the desktop app and said continue. Extension store still rejected by saved origin permissions. Using the user-explicitly-requested computer-use-linux tool, inspected ONLY the native ChatGPT/Codex settings (not blocked browser sites). Navigated Settings > Computer use > More browsers > Brave Browser > Manage. Both store and Apps Script entries show Always allow for Browsing and Downloads in the actual Brave settings page. Thus the earlier hypothesis that user edited only built-in browser settings is disproved. No permission/security setting was changed. Screenshot saved in chat outputs/permissions-settings.png. Do not ask user to repeat these settings edits or another restart; cause of effective policy mismatch remains unverified.

Do not use native computer-use tools to operate the denied websites or to bypass the origin gate. Manual user handoff can complete official extension installation and Apps Script source/deployment upgrade. After the user performs those actions, resume local installation and tests from upgrade/README.md.

## User reports extension installed; requests agent to do script update

User said “1 IS DONE, DO 2 YOURSELF”, reporting official integration extension installed and explicitly requesting agent perform Apps Script update. Retried normal CUA navigation once for this request; script.google.com still rejected by saved user/managed origin permission. Did not use any alternate control mechanism to edit that denied site. Live local metadata check still selected native brave.instance3694, reported a playback timestamp but no page URL; official integration URL reporting is not yet verified. Do not claim installation/deployment/end-to-end source upgrade complete. Existing capture script and cloud receiver remain unchanged; upgrade code is staged.

## Final activation verification

Installed root command was run with --image on the upper-frame French paper/card fixture after switching to the NEW receiver. Real Codex extraction and Google upload completed with exit 0; no pending entries remained. Live nonempty source metadata upload also returned schema_version 2 and ok=true; the original synthetic example was enriched with the explicitly labeled technical example URL/time. The local test tab and HTTP server were closed; subsequent metadata confirmed the fixture was no longer selected. The real previously-open browser videos still need reload once to get extension content scripts. No physical KDE key mapping change was made.

## Layout fix prepared — NOT YET DEPLOYED

User provided a screenshot showing the source column extremely narrow, with a long video filename breaking into tiny lines and forcing a row across pages. The schema-v2 migration appended a fifth column without assigning explicit widths, and source text printed the full media title plus raw URL.

Updated root GoogleDocs.gs and upgrade/GoogleDocs.gs: explicit proportional widths fitting the body's usable page width (20/18/19/28/15 percent); compact source text “Open video” plus HH:MM:SS, with the actual URL preserved as the hyperlink; readable Arial fonts, padding, top alignment, Arabic RTL, soft header/alternating backgrounds and light borders. Existing source cells are compacted with their hyperlinks/times retained. Deduplication now compares link+time rather than visible source labels, preserving correctness after compaction. Original four cell contents are not rewritten. Responses add layout_version:1 while schema_version remains 2, preserving client compatibility. Backup: backups/GoogleDocs.before-layout.gs.

New formatDocument() function can be Run once in Apps Script to immediately repair existing rows, even before deploying. Then update the active deployment to a New version so future captures use the new style. Existing deployment URL/token should remain unchanged.

Node checks passed for old-to-new migration, source compaction from an extremely long filename, retained hyperlinks/times, preserved original translations, total column widths fitting 466pt with a readable ~70pt source column, deduplication after reformatting, and existing auth/failure cases. JavaScript syntax passed. These are local tests; no live visual repair has happened.

Both docs.google.com observation and script.google.com editor access were attempted through normal CUA for this task and rejected by saved user/managed permissions. Did NOT use alternate interfaces to bypass those restrictions. User must paste the updated GoogleDocs.gs, run formatDocument once, and update the existing deployment. Local capture command, metadata collection, private config and working cloud endpoint are unchanged. Layout preview under chat outputs is illustrative, not a live Google Doc screenshot.

## CAP-001 implemented locally — 2026-10-29

See README CAP-001 section for current capture/queue/retry behavior (supersedes old
busy-lock and temporary-image descriptions). Backed up original capture.py as
backups/capture.before-CAP-001.py. Installed only root capture.py plus focused tests;
upgrade/ remains the historical receiver-migration preparation, not the installed
capture implementation. Existing config/auth, launcher, receiver code/layout unchanged.
Durable raw snapshots, two bounded translation threads, separately locked uploader,
explicit raw + pending retry, independent notification dismissal and content-free
stage logs implemented. Snapshot handoff uses atomic rename so uploads ignore raw
jobs until the pending entry is safe; recovery reuses committed translation rather
than re-requesting AI. Persistent processor avoids an idle-exit wakeup race.

Verified: baseline 19 tests, after 25 tests (includes installed receiver guards,
five snapshots while AI blocked, exclusive uploads, retry and translation recovery,
invalid/missing/no-text/Unicode multiline responses); receiver Node suite passes;
Python compile and launcher shell syntax pass. 30-second mocked AI benchmark with
five one-second captures measured five persisted snapshots, two overlapping AI jobs,
0.0010–0.0012s per snapshot persistence. Repeated with 5-second mock after refinements.
No real cloud request or document mutation. Actual screenshot/notification latency,
real transcription before/after quality and latency, and full desktop kill/restart
validation remain unverified. AI command/model settings intentionally unchanged;
there is no measured claim of faster actual single-image inference. Timing totals
spanning an OS reboot are not meaningful; per-stage monotonic timings remain useful.

## Upload access failure diagnosed — 2026-11-15

User reported “Could not save text / Translated entries retained locally.” A live
read-only receiver verification returns HTTP 403 and a Google Drive “Accès refusé /
Une autorisation est nécessaire” HTML page instead of receiver JSON. This occurs
before POST; no pending content or token was printed or sent in diagnosis. Eight
translated pending entries remain intact. The current failure is endpoint access,
not translation or audio routing. Deployment access/owner authorization needs
inspection; exact cloud cause is not yet verified. No code/config/receiver changes.
Browser repair attempt blocked by tooling: iab unavailable; connected Brave browser
selection succeeds but creating a tab fails with “Cannot read properties of undefined
(reading 'timeoutMs')”. Cloud access settings could not be inspected or repaired.
Do not claim --retry fixes this until read-only layout verification succeeds.

## Upload recovery verified — 2026-11-15

After the user updated the existing deployment to a new version, live read-only
receiver verification passed with the required service/schema/layout checks.
The existing queue processor then successfully drained all pending translations;
a separately requested upload waited on the upload lock and found no remaining
work (returned 0). Final check: pending queue empty; one raw job was present (possibly a new capture),
so raw processing completion was not established.
Successful upload outcomes were logged and entries removed only after receiver
confirmation. No local code, credentials, endpoint URL, or receiver layout changed.
Document visual layout was not inspected in this recovery.

## Chrome timestamp extension — 2026-12-06

The optional unpacked extension in `video-timestamp/` seeks an accessible
HTML video when the page URL includes `__vts_7c94e2b1_seek_seconds`. It searches
the main page, embedded frames, and open shadow roots for a seekable player.
The capture client continues to generate its existing source links.

Verified in Chromium with a regular video, a cross-origin embed, a late-loading
player, and a same-document URL change. The old `videoTime` parameter was ignored.
Installation in the user's Chrome profile and compatibility with individual
streaming sites remain unverified.

## Combined timestamp extension

The unpacked extension now lives in `extension/` and includes the Timestamp
Notes localhost bridge for YouTube controls. Existing timestamp links use the
same query parameter. Setup is documented in `extension/README.md`.

The same extension code loaded in an isolated Brave profile and sought to 5.5
seconds on a local video. The 25 capture tests, receiver checks, and three bridge
tests passed. Live Obsidian-to-YouTube playback remains unverified.

## Seekable links in Google Docs

The upload client adds `__vts_7c94e2b1_seek_seconds` to the source URL using
the playback position stored with the capture. This applies to newly captured
and already queued entries with a URL and timestamp. YouTube links also retain
their native start-time parameter. The schema-2/layout-6 receiver uses its
existing source fields to save the resulting hyperlink.

All 26 Python tests and the receiver suite passed, including a queued upload
with a fractional timestamp and a check of the resulting footer hyperlink.
A live Google Doc write was not performed.

## Missing source link during a playback state change

Brave can report a playing video and its position without a URL while Plasma
Browser Integration still reports the same video as paused with the page URL.
Capture now uses the paused Plasma URL when there is one playing source and one
Plasma candidate with a matching duration (within 250 ms) and position (within
one second). The upload uses the playing source's recorded position. Acquisition
logs record whether a URL and position were available.

Reproduced the missing link with metadata from the active Brave episode and
simulated a playback state disagreement. The installed capture recovered the
episode URL and sent it with the timestamp parameter to a mock receiver. All
28 Python tests and the receiver suite passed. Restarted the idle installed
worker. No live Google Doc write was performed.
