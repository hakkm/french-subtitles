# Scene-text capture

Capture subtitles or readable scene text in any language from Chrome, Edge, or Brave on Linux, Windows, and macOS. Configure source language (`X`), 1 or 2 target translations (`Y`, optional `Z`), and an optional explanation language, and save each entry with its video timestamp to your own Google Doc. The default preset (`French → Arabic + English + French explanation`) remains fully compatible with existing setups and the KDE shortcut.

See [project status](PROJECT_STATUS.md) for release scope and verified platforms.

## Browser-only setup with Gemini

1. Extract the Browser Edition ZIP to a folder. On Windows, use **Extract All**. On the browser's extensions page, enable **Developer mode** and use **Load unpacked** to select the folder that directly contains `manifest.json`.
2. Open the extension options, choose your **Languages** (e.g. `English → Arabic + English explanation`, or keep the default French preset), and connect your Gemini API key.
3. Connect an existing Apps Script deployment with its `/exec` URL and write token. With a build configured with a Google Web OAuth client, use **Sign in with Google** to create a new Doc and deployment in Chrome or Brave. See the [browser OAuth setup guide](extension/README.md#configure-browser-oauth).
4. On a video tab, click the Browser Edition toolbar button. The options page shows queued work and provides a retry button. Settings and queued captures are stored in the browser profile. Leave the extension installed until queued entries are saved.

Run `npm ci` and `npm run build:browser` to build the unpacked Browser Edition in `dist/french-scene-capture-browser`. Use a separate browser profile to test it alongside the desktop edition if you want to keep capture shortcuts and queues separate.

## Browser setup with the desktop companion

1. Build the extension with `npm ci` and `npm run build:extension`, or unpack the extension artifact from CI. In Chrome or Brave, open the extensions page, enable Developer mode, and load the `extension` directory.
2. Extract the full desktop companion archive for your OS. In the extracted `desktop` directory, run `./desktop --install` (`.\desktop.exe --install` in Windows PowerShell). Keep the entire folder, including `_internal`, in place after registration. If you built the companion locally, run `./dist/desktop/desktop --install` from the repository root (`.\dist\desktop\desktop.exe --install` in PowerShell). PyInstaller's `build/desktop` directory contains intermediate files. For a Linux or macOS source checkout, you can also install Python 3 and Pillow and run `python3 tools/install-companion.py`.
3. Open the extension options. Choose local Codex sign-in or connect a Gemini API key. Create and connect a Google Doc, or connect an existing Apps Script deployment. Click the extension toolbar button on a web video to try a capture. You can also assign the capture command a browser shortcut in the extensions keyboard shortcuts page.

The extension reads the current subtitle if available. Otherwise it grabs the current HTML video frame or crops a browser tab screenshot to the player. Bundled French OCR runs on the local image. Clear subtitle text goes to the AI provider as text. If recognition is unclear, the selected AI provider analyzes the cropped frame. Some protected players return blank frames.

First-run Google provisioning requires a Google Cloud Desktop OAuth client. You can add the client to an installed companion. It can resume after authorization, and a user can always connect a compatible existing deployment. See the [extension setup guide](extension/README.md).

## Connect a manually deployed Google Docs receiver

1. Open your own Google Doc and choose **Extensions → Apps Script**. Copy in [GoogleDocs.gs](GoogleDocs.gs) and replace `YOUR_DOCUMENT_ID` with the ID between `/document/d/` and `/edit` in your document URL.
2. Add the **Google Docs API** advanced service with identifier `Docs`. Run `setup()` and authorize it as the owner. Copy `WRITE_TOKEN` from **Project Settings → Script properties**.
3. Deploy as a web app that executes as you with access set to **Anyone** so the client can reach it. Writes require the token. For an existing installation, update the deployment in place to keep its URL.
4. Run `install -m 600 config.example.json config.json` and fill in your deployment URL and token, or enter both values in the extension options. The client checks for schema 2 and layout 6 or newer before it uploads.

The receiver accepts fresh documents and migrates older four- or five-column tables into a layout with one expression cell on the left and a merged video footer below the three detail cells on the right. See [REPAIR.md](REPAIR.md) for migration history and rollback order.

## Capture on KDE

Use Linux with KDE Plasma, Spectacle, Python 3 with Pillow, `notify-send`, and the Codex CLI signed in with your ChatGPT account. KDE Plasma Integration provides browser playback metadata where available.

Point your KDE shortcut at the absolute path to `capture`. A [KDE launcher template](kde/net.local.capture.desktop) is included. Replace its `Exec` path if you use it.

- `./capture` captures the current monitor and queues it for background processing.
- `./capture --image PATH` processes an existing image.
- `./capture --crop-top 0.55` reads only the bottom 45% of the monitor.
- `./capture --retry` retries failed captures and pending uploads with their original source information.

Raw jobs and translated rows are held locally until their next stage succeeds. Notifications dismiss after four seconds.

## Reopen a scene

When the capture has both a video URL and a playback position, the **Open video** link in Google Docs includes `__vts_7c94e2b1_seek_seconds` with the position recorded when you pressed the shortcut. The extension opens these timestamp links in Chrome or Brave. See the [extension setup guide](extension/README.md).

## Find an expression by meaning

Install [retrouver-expression](skills/retrouver-expression) in `~/.agents/skills/`. For OpenClaw, copy the skill to `~/.openclaw/skills/` and adjust the script path in its instructions. It asks for a Google Doc link at first use and caches the exported expressions locally. Its unauthenticated export requires link-view access to the document. The capture app can write to a private document independently of the lookup skill.

## Validate locally

```sh
python3 -m unittest discover -s tests
node tests/test_receiver_upgrade.js
npm ci
npm run build:extension
npx playwright install chromium
node tests/test_browser_capture.mjs
npm run build:browser
node tests/test_browser_only.mjs
```

The Chromium test uses Node.js 22 and synthetic local video. Build a desktop package on the target OS with Python 3, Pillow, and PyInstaller installed, then run `python tools/build-companion.py` and `python tests/smoke_packaged.py`.

[CONTEXT.md](CONTEXT.md), [HANDOFF.md](HANDOFF.md), [backups/](backups/), and [upgrade/](upgrade/) record earlier versions and deployment history. Use the root client and receiver for setup.
