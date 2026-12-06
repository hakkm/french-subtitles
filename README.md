# French scene-text capture

Capture French subtitles or other readable text from a movie scene on KDE. The client uses your signed-in Codex CLI to extract the text, translate it into Arabic and English, and explain it in French. It saves the result to your Google Doc with the source link, playback time, and title when available.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the capture pipeline, Google Docs receiver, and combined browser extension.

## Set up your Google Doc

1. Open your own Google Doc and choose **Extensions → Apps Script**. Copy in [GoogleDocs.gs](GoogleDocs.gs) and replace `YOUR_DOCUMENT_ID` with the ID between `/document/d/` and `/edit` in your document URL.
2. Add the **Google Docs API** advanced service with identifier `Docs`. Run `setup()` and authorize it as the owner. Copy `WRITE_TOKEN` from **Project Settings → Script properties**.
3. Deploy as a web app that executes as you with access set to **Anyone** so the client can reach it. Writes require the token. For an existing installation, update the deployment in place to keep its URL.
4. Run `install -m 600 config.example.json config.json` and fill in your deployment URL and token. The client checks for schema 2 and layout 6 or newer before it uploads.

The receiver accepts fresh documents and migrates older four- or five-column tables into a layout with one expression cell on the left and a merged video footer below the three detail cells on the right. See [REPAIR.md](REPAIR.md) for migration history and rollback order.

## Capture on KDE

Use Linux with KDE Plasma, Spectacle, Python 3 with Pillow, `notify-send`, and the Codex CLI signed in with your ChatGPT account. KDE Plasma Integration provides browser playback metadata where available.

Point your KDE shortcut at the absolute path to `capture`. A [KDE launcher template](kde/net.local.capture.desktop) is included. Replace its `Exec` path if you use it.

- `./capture` captures the current monitor and queues it for background processing.
- `./capture --image PATH` processes an existing image.
- `./capture --crop-top 0.55` reads only the bottom 45% of the monitor.
- `./capture --retry` retries failed captures and pending uploads with their original source information.

Raw jobs and translated rows are held locally until their next stage succeeds. Notifications dismiss after four seconds.

## Browser extension

When the capture has both a video URL and a playback position, the **Open video** link in Google Docs includes `__vts_7c94e2b1_seek_seconds` with the position recorded when you pressed the shortcut. The optional combined extension opens timestamp links in Chrome or Brave and lets the Timestamp Notes Obsidian plugin control YouTube playback through its localhost bridge. See the [extension setup guide](extension/README.md).

## Find an expression by meaning

Install [retrouver-expression](skills/retrouver-expression) in `~/.agents/skills/`. For OpenClaw, copy the skill to `~/.openclaw/skills/` and adjust the script path in its instructions. It asks for a Google Doc link at first use and caches the exported expressions locally. Its unauthenticated export requires link-view access to the document. The capture app can write to a private document independently of the lookup skill.

## Validate locally

```sh
python3 -m unittest discover -s tests
node tests/test_receiver_upgrade.js
```

[CONTEXT.md](CONTEXT.md), [HANDOFF.md](HANDOFF.md), [backups/](backups/), and [upgrade/](upgrade/) record earlier versions and deployment history. Use the root client and receiver for setup.
