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

## Repository rename — 2026-12-14

- Updated local git `origin` remote to `git@github.com:hakkm/scene-capture.git` (verified reachable via `git ls-remote` matching `main` and `v1.2.0`).
- Updated GitHub Releases links in `PROJECT_STATUS.md` from `hakkm/french-subtitles` to `hakkm/scene-capture`.
- Left the local directory path `~/work/french-subtitles` unchanged so the existing KDE launcher and workspace stay intact.
- Pending: commit and push the updated docs if desired.

## Repository cleanup — 2026-12-14

The root client and receiver are the maintained versions. Git commit `e0092d2` retains the obsolete `backups/`, `upgrade/`, and `HANDOFF.md` files and the older deployment log (`git show e0092d2:CONTEXT.md`). See [REPAIR.md](REPAIR.md) for rollback order and the Advanced Docs requirement.

The source pipeline tests now exercise the current queue and uploader on every platform. Upload request construction is separate from batch verification. Each receiver must pass a read-only GET for the strictest layout in its batch before any POST. Added tests for mixed layouts and a second incompatible endpoint.

Local verification passed on Linux with 41 Python tests (40 before cleanup, one duplicate wrapper removed and two new tests), the receiver suite, launcher shell syntax, all four Chromium suites including both simulated Google OAuth variants, and a packaged companion status and registration test in a temporary profile. Existing distribution packages were left in place. Live AI, Google Docs writes, KDE capture and Windows/macOS installs were not retested.

## Browser language suggestions — 2026-12-14

Setup and the notebook editor suggest up to two translation languages in browser preference order. Regional variants count once, the source language is skipped, and languages outside the picker use their English names in the custom fields. **Use for translations** updates the draft and preview only. Browser preference changes never overwrite a notebook, its source or its explanation.

Rebuilt the manual Browser Edition. Chromium tests passed under Node 22 for browser-only setup, multilingual notebooks and both simulated Google OAuth variants (isolated builds). Checked regional duplicates, a custom target, source changes, no eligible targets and persistence across reload. A German-locale Chromium profile showed the German suggestion and updated preview; controls fit in light and dark options windows. Live services, other browsers and the desktop companion were not retested. Release ZIPs were not refreshed.

## Google-assisted Gemini setup — 2026-12-14

The Google-enabled Browser Edition offers **Continue with Google** alongside manual key entry. It requests broad Cloud permission only for the automatic route. Setup creates a dedicated project under the user's account without linking billing, enables the required services, and creates a service account and a Gemini-only authorization key. A successful test translation is required before switching keys. Initial Docs setup uses the same consent. Project verification in AI Studio and running Apps Script `setup()` may still require user action. The manual route retains Docs-only consent.

Rebuilt both unpacked Browser Editions. Node 22 Chromium tests passed for browser-only capture, multilingual notebooks and both Google OAuth variants with simulated APIs. Coverage included partial consent, manual fallback, existing-key conflict, rejected unrestricted key, verification and resume after reload, shared approval for Docs, and a guarded capture upload. The local Web OAuth build opened Google's live sign-in page in a clean Chromium profile. Checked the provider controls in light and dark layouts.

Pending: configure or confirm the OAuth client's Cloud APIs and consent scope as described in [the extension guide](extension/README.md#configure-browser-oauth). Live consent, Cloud resource creation, free-tier verification and capture with a generated key remain unverified. No live account was authorized. Release ZIPs were not refreshed.

## Mixed-version extension recovery — 2026-12-14

Options now checks whether the running background worker supports automatic Gemini setup before requesting Cloud consent. When an older worker is still running, **Open extensions** leads to the browser’s Reload control and manual key entry remains available.

Rebuilt both unpacked editions. The Chromium capture, browser-only, multilingual and both simulated Google OAuth test runs passed. In a separate unpacked Chromium profile, simulated an older worker, opened Extensions from the warning, used the developer-mode Reload button and reopened options. **Continue with Google** returned on the Translation step with the saved Spanish → English selection intact. The reported browser profile and live Google provisioning were not tested.

## Guided manual Gemini setup — 2026-12-14

After the reported Cloud project creation failure, removed automatic Gemini provisioning, its Cloud permission and the associated worker-version prompt. Translation now shows an illustrated guide to opening AI Studio, copying a key and pasting it into Scene Capture. Existing saved keys still work. Google sign-in is only for Docs and Apps Script. Previously completed steps are clickable until a Docs deployment is underway. Returning to **1 Languages** from Translation preserves the selection and keeps an unsubmitted key in the form, not in storage.

Rebuilt both unpacked Browser Editions. All five Chromium runs passed: browser-only, multilingual, capture and both simulated Docs OAuth variants. Verified that Gemini setup requests no Google consent, a typed key survives back navigation, and the Docs-only consent, resume and capture flows work with simulated APIs. Checked the guide and controls in light and dark Chromium windows, keyboard navigation back to the selected preset, and the AI Studio link opening Google's sign-in page in a separate tab. Live key creation, translation and Docs saves were not tested. Release ZIPs were not refreshed.

## Browser suggestions in language presets

The browser suggestion now appears as a language card with a small browser icon and the usual selection highlight. Matching pairs reuse an existing card; there is no separate suggestion row. Selecting the marked card preserves the source and explanation.

Rebuilt both unpacked editions. Browser-only, multilingual and both simulated OAuth runs passed. Checked the preset layout in dark and light Chromium windows, selection with the keyboard, duplicate pairs, custom explanations and the case where only the source language is preferred. Other browsers and release ZIPs were not tested or updated.

## Persistent French → English preset

French → English stays available when another source is selected. Refreshed both unpacked Browser Editions. The Chromium browser-only test passed, including switching to Japanese and back and checking the French explanation. Release ZIPs were not refreshed.

Removed the visible browser icon from language presets while retaining the screen-reader label. Refreshed both unpacked editions; Chromium browser-only tests passed. ZIPs unchanged.

## Google Docs authorization guidance

After browser sign-in, pending script authorization shows a Google account confirmation and numbered instructions with the editor link before Resume, rather than an error. Refreshed both unpacked Browser Editions. Chromium browser-only and simulated Web and Chrome OAuth tests passed, including link placement, reload, resume and capture. Live Google authorization and release ZIPs were not checked.

## Capture queue visibility

Settings & queue now owns queue counts and retries. Notebooks shows Review queue for failures requiring action, not automatic retries. Old queued messages no longer appear beside a successful save. Both unpacked editions refreshed. Chromium browser-only, simulated Web OAuth and capture tests passed, including blocked upload, automatic retry, successful save and tab visibility. Live services and release ZIPs not tested.

## Translation provider choice — 2026-12-14

Both Browser Editions offer Gemini, OpenAI and Claude during Translation and in Settings & queue. Gemini remains the browser default and the guide explains how to choose a Free Tier project without billing. Existing Gemini keys work without re-entry. Each provider uses its own saved key; a test translation must succeed before changing providers or replacing a key. There is no automatic paid fallback. The desktop client offers the same API choices and retains Codex CLI sign-in as its default.

Rebuilt both unpacked Browser Editions. All 27 targeted Python tests and five Chromium runs passed (browser-only, multilingual, capture, simulated Chrome and Web OAuth). Checked text and image requests, rejected credentials, switching back to a saved key, existing Gemini profiles, receiver checks and timestamped saves with simulated services. Checked the rendered provider controls and key links in light and dark Chromium windows. Live API calls, live Docs writes and packaged desktop installs were not tested. Release ZIPs unchanged.

## Codex subscription and paid Gemini model selection — 2026-12-14

Browser Edition now offers **OpenAI Codex · ChatGPT subscription** through an optional local companion. The registration command in Options includes the current extension ID and retains the desktop edition’s access. The companion checks for a ChatGPT login rather than an API-key login. Browser queues and Google Docs remain independent of the desktop provider. When Chromium grants permission without enabling native messaging in the running worker, a temporary extension tab handles the connection until that worker restarts.

**Gemini · Paid key & custom model** stores its key and tested model separately from the original free-tier option. Editing the model can reuse the saved paid key. Google determines billing for each project.

Rebuilt both unpacked Browser Editions. All 30 targeted Python tests and five Chromium runs passed. Checked paid model changes, invalid IDs, failed replacements, switching back to the free key, denied desktop permission, API-key login rejection, and text and image routing with simulated translations. Checked the provider forms in light and dark modes. In an isolated Linux Chrome for Testing profile, approved the real native permission prompt, connected the registered source companion to the installed CLI’s ChatGPT sign-in, and verified the temporary tab closed and setup reached Google Docs. No live translations or Docs writes were submitted. Packaged desktop builds, other platforms and release ZIPs were not refreshed or tested.

## Chrome Web Store packaging & publishing kit — 2026-12-16

Prepared the extension for Chrome Web Store (Unlisted launch first) with Google Sign-in enabled:

- **Icons (`extension/icons/icon-{16,32,48,128}.png`)**: Generated via `tools/generate-icons.py` in the options palette (`#285646` Forest Green badge with warm paper subtitle frame; 128×128 uses CWS-standard 96×96 artwork with 16px transparent margin). Wired `"icons"` and `"action.default_icon"` into `extension/manifest.json` and whitelisted `!extension/icons/*.png` in `.gitignore`.
- **Store build (`tools/build-cws.mjs` / `npm run build:cws`)**: Produces `dist/scene-capture-cws/` and flat archive `dist/scene-capture-cws.zip` (14.33 MB) named **Scene Capture – Video Subtitle Notes** (`version: 1.2.0`), omitting `manifest.key`, `manifest.oauth2`, `README.md`, and `package.json`, while keeping `identity`, `optional_permissions: ["nativeMessaging"]`, `google-receiver.gs`, and the configured Google Web OAuth client ID (resolved from `SCENE_BROWSER_GOOGLE_WEB_CLIENT_ID` or the existing local `dist/french-scene-capture-browser-google/browser-google-config.js`).
- **Privacy policy & store assets**: Added `PRIVACY.md` at the repo root (accurate to local OCR, `chrome.storage.local`, direct AI provider requests, Google Docs/Apps Script scopes, and Google API Limited Use policy). Rendered 3 24-bit RGB `1280×800` screenshots, `440×280` small promo tile, `128×128` store icon, and copy-paste `SUBMISSION_GUIDE.md` in `dist/cws-assets/` via `tools/generate-cws-assets.py`.

**Verified on Ubuntu (2026-12-16)**:
- `npm run build:cws` produced a flat 14.33 MB ZIP passing automated CWS manifest/icon/asset checks (MV3, no `key`, valid icon sizes, Web OAuth client ID present).
- Smoke-loaded `dist/scene-capture-cws` in headless Google Chrome (`--load-extension`) and confirmed the service worker (`background.js`) registered cleanly.
- Visually inspected generated icons, 3 `1280×800` screenshots, and `440×280` promo tile.
- `npm run build:browser`, all 45 Python unit tests (`python3 -m unittest discover -s tests`), and the Node Apps Script receiver suite (`node tests/test_receiver_upgrade.js`) passed. Playwright JS suites were not rerun here because the active shell has Node 18 (Playwright requires Node 20+).

**Pending user actions**:
- Wait for Chrome Web Store review approval on Unlisted item `beioiolnbiicmnlkacebkihllelnmdfm` (submitted 2026-12-16, currently `Pending review`; broad host permissions `*://*/*` triggered the standard in-depth review notice).
- Once approved, install from the Unlisted Chrome Web Store link (`https://chromewebstore.google.com/detail/beioiolnbiicmnlkacebkihllelnmdfm`) and verify live **Sign in with Google** works with the newly registered redirect URI (`https://beioiolnbiicmnlkacebkihllelnmdfm.chromiumapp.org/`, already added and saved on the `Extension` Web OAuth client in Google Cloud project `scene-capture`).
- Before switching from **Unlisted** to **Public** for general users, move the Google Cloud OAuth consent screen to **In production** and complete Google OAuth verification (using `https://github.com/hakkm/scene-capture/blob/main/PRIVACY.md`).

## Chrome Web Store MV3 remote-code fix and API-keys-only Browser Edition — 2026-12-19

Chrome Web Store rejected Unlisted item `beioiolnbiicmnlkacebkihllelnmdfm` version `1.2.0` on 2026-12-18 for **Content Policies — Including remotely hosted code in a Manifest V3 item**. Static audit of the submitted ZIP identified `tesseract.js@6.0.1`’s prebuilt vendor bundles (`extension/vendor/tesseract.min.js` and `extension/vendor/worker.min.js`) as the cause: even though `extension/ocr.js` passed local `chrome.runtime.getURL(...)` paths at runtime, the verbatim vendor files still contained hardcoded `cdn.jsdelivr.net` fallback URLs, a dynamic `new Blob(['importScripts(...)'])` worker shim, dynamic `importScripts(c)`, and `Function(...)` / `new Function("return this")()` fallbacks.

- **Sanitized Tesseract vendor bundles (`tools/build-extension.mjs`, `extension/ocr.html`, `extension/ocr.js`)**:
  - Exact-match build-time sanitization strips all 3 `https://cdn.jsdelivr.net/...` fallback URLs, removes the `new Blob(['importScripts(...)'])` worker shim, replaces `Function("r","regeneratorRuntime = r")` and `new Function("return this")()` with `globalThis`, and replaces dynamic `r.g.importScripts(c)` in `worker.min.js` with static literal relative calls (`./core/tesseract-core-{simd-lstm,simd,lstm,}.wasm.js`).
  - Switched `extension/ocr.html` / `extension/ocr.js` from dynamic `await import('./vendor/tesseract.min.js')` to a static `<script src="vendor/tesseract.min.js"></script>` tag.
- **API-keys-only Browser Edition & Chrome Web Store build (`extension/capture-client.js`, `extension/browser-client.js`, `extension/browser-translation.js`, `extension/setup-options.js`, `extension/options.html`, `tools/build-browser-only.mjs`, `tools/build-cws.mjs`, `PRIVACY.md`, `extension/README.md`, `README.md`, `dist/cws-assets/SUBMISSION_GUIDE.md`)**:
  - Removed the ChatGPT subscription / Codex provider option, `optional_permissions: ["nativeMessaging"]`, `codex.html`, and `codex.js` from Browser Edition and Chrome Web Store builds, leaving only API-key providers (**Gemini · Free tier available**, **Gemini · Paid key & custom model**, **OpenAI · Paid API**, **Claude by Anthropic · Paid API**).
  - Preserved the existing KDE/Desktop Edition Codex CLI subscription authentication (`capture.py`, `desktop.py`, `extension/manifest.json` with `nativeMessaging`).
- **Build-time MV3 compliance gate (`tools/build-cws.mjs`)**: Bumped CWS version to `1.2.1` and added a post-build audit that fails the build if any forbidden CDN/script host, `eval(`, `Function(`, `new Function`, Blob `importScripts`, dynamic `import(`, non-allowlisted `importScripts`, or `nativeMessaging` permission appears in `dist/scene-capture-cws`.

**Verified on Ubuntu (2026-12-19)**:
- Rebuilt `dist/french-scene-capture-browser`, `dist/french-scene-capture-browser-google`, and `dist/scene-capture-cws.zip` (`version=1.2.1`, `mv3Audit=PASS`).
- Independent ZIP archive audit confirmed 44 files, zero forbidden remote-code/dynamic-eval patterns, zero `codex.html`/`codex.js`, and no `nativeMessaging` in `manifest.json`.
- Loaded `dist/scene-capture-cws` live in headless Brave/Chromium (`--load-extension`), created the real offscreen `ocr.html` document from the service worker, and ran end-to-end local OCR via `chrome.runtime.sendMessage({target: 'ocr'})`: recognized French (`"Bonjour tout le monde"`, confidence 96) and English (`"Hello world today"`, confidence 96) with **0 external network requests**. Confirmed `options.html` loaded with zero exceptions and rendered only `['gemini', 'gemini_paid', 'openai', 'anthropic']` with no Codex UI.
- All 45 Python unit tests (`python3 -m unittest discover -s tests`) and `node tests/test_receiver_upgrade.js` passed.

**Pending user actions**:
- Commit and push these changes (including updated `PRIVACY.md`) to `origin/main` on GitHub so the public privacy policy matches the API-keys-only CWS package.
- Upload `dist/scene-capture-cws.zip` (`version 1.2.1`) on the Chrome Web Store **Package** tab, update the **Store listing** description and **Privacy** (`tabs` justification; `nativeMessaging` disappears automatically) from `dist/cws-assets/SUBMISSION_GUIDE.md`, and resubmit for review.
- Rerun Playwright JS suites (`tests/test_browser_only.mjs`, etc.) under Node 20+ (e.g., via GitHub Actions CI after pushing).
