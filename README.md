# Scene-text capture

Capture subtitles or readable scene text in any language from Chrome, Edge, or Brave on Linux, Windows, and macOS. Configure source language (`X`), 1 or 2 target translations (`Y`, optional `Z`), and an optional explanation language, and save each entry with its video timestamp to your own Google Doc. The default preset (`French → Arabic + English + French explanation`) remains fully compatible with existing setups and the KDE shortcut.

See [project status](PROJECT_STATUS.md) for release scope and verified platforms.

## Browser-only setup

1. Extract the Browser Edition ZIP to a folder. On Windows, use **Extract All**. On the browser's extensions page, enable **Developer mode** and use **Load unpacked** to select the folder that directly contains `manifest.json`.
2. Open options and choose your **Languages**. The presets include up to two suggested translation languages based on your browser preferences. Review the sample entry and continue.
3. In **Translation**, keep **Gemini · Free tier available** for the free option. In [Google AI Studio](https://aistudio.google.com/api-keys), choose a Free Tier project without billing, copy or create a key, paste it and click **Connect Gemini**. [Google’s free limits](https://ai.google.dev/gemini-api/docs/pricing) apply. You can also [use your ChatGPT plan through Codex](extension/README.md#use-your-chatgpt-plan-with-codex), choose a [paid Gemini key and model](extension/README.md#use-a-paid-gemini-project), or connect a paid OpenAI or Claude API key.
4. Use **Sign in with Google** for Google Docs in a Google-enabled build, or connect a deployment with its `/exec` URL and write token. See the [browser setup guide](extension/README.md#capture-setup).
5. On a video tab, click the Browser Edition toolbar button. The options page shows queued work and provides a retry button. Settings and queued captures are stored in the browser profile. Leave the extension installed until queued entries are saved.

Run `npm ci` and `npm run build:browser` to build the unpacked Browser Edition in `dist/french-scene-capture-browser`. To build with Google Sign-in enabled, set `SCENE_BROWSER_GOOGLE_WEB_CLIENT_ID` before running `npm run build:browser` (outputs `dist/french-scene-capture-browser-google`).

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
node tests/test_multilang_platforms.mjs
```

The Chromium tests use Node.js 20+ and synthetic local video.

See [the CI workflow](.github/workflows/test.yml) for both simulated Google sign-in tests and desktop packaging checks. [CONTEXT.md](CONTEXT.md) records verification results and [REPAIR.md](REPAIR.md) covers migration and rollback.
