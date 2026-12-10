# French scene-text capture architecture

The browser extension or KDE shortcut captures text from a film or show and saves it to the user's Google Doc as a French expression, Arabic and English translations, and a French explanation. The user can reopen the scene at the saved time or later look up the expression by meaning.

## Components and data flow

```mermaid
flowchart LR
    KDE["KDE shortcut / capture"] --> Acquire["Spectacle screenshot + MPRIS source metadata"]
    Acquire --> Jobs["Local jobs queue"]
    Browser["Chrome / Brave toolbar"] --> BrowserCapture["Active caption or cropped video frame"]
    BrowserCapture --> OCR["Local French OCR or vision fallback"]
    OCR -->|Text or frame via native messaging| Jobs
    Jobs --> Worker["Python translation workers"]
    Worker -->|Text or cropped image| Model["Codex CLI or Gemini API"]
    Model -->|Structured translation| Worker
    Worker --> Pending["Local pending uploads"]
    Pending --> Upload["Python uploader"]
    Upload -->|GET compatibility, then token-authenticated POST| Script["Apps Script receiver"]
    Script --> Doc["User's Google Doc"]
    Doc -->|Timestamp link| Extension["Chromium extension"]
    Extension -->|Seek| Video["HTML video player"]
    Doc -->|HTML export if link-view enabled| Lookup["retrouver-expression skill + local cache"]
```

### Desktop capture and delivery

- [capture](capture) is the KDE entry point. [desktop.py](desktop.py) is the browser native messaging host and accepts subtitle text or a cropped image with the original timestamp. [capture.py](capture.py) reads source metadata through [browser_source.py](browser_source.py) immediately before calling Spectacle. An explicit `--image` uses the supplied file without acquiring live playback metadata. Missing title, URL, or playback time stays missing.
- Each accepted capture is saved under `jobs/<id>/` with its text or image and original metadata. A singleton processor runs bounded translation workers and a separate uploader. Workers send text or the selected image area to the signed-in Codex CLI or configured Gemini API and validate the structured response. A successful translation goes to `pending/<id>.json` before its raw job is removed. A capture with no readable text completes locally.
- Uploads use the configured Apps Script HTTPS endpoint. The uploader verifies a read-only GET for service `french-text-capture`, schema 2, and layout 6 or higher before each batch. It deletes a pending entry only after the receiver confirms success and compatible versions. `capture --retry` requeues failed translations and pending uploads with the original metadata. A later capture or retry can restart the processor and recover interrupted jobs.

### Google Docs receiver

[GoogleDocs.gs](GoogleDocs.gs) validates the write token and four content fields, then serializes writes with an Apps Script lock. The receiver deduplicates by normalized expression and source information. The updated receiver stores the capture ID in a named range attached to the expression. If a reply is lost, the client can resend the row without appending another entry.

Layout 6 uses a two-column outer table. The expression is on the left. The right cell contains three translation and explanation columns above a merged source footer. The footer links to the original scene and includes playback time, captured title, and hostname when available. The receiver uses the Advanced Docs service to merge footer cells and style spacer paragraphs. Legacy table migration preserves existing fields and source data. See [repair history](REPAIR.md) for deployment and rollback order.

### Chromium extension

The [extension](extension/) is a Manifest V3 package. Its service worker handles scene capture and timestamp links.

- **Capture scene text.** The extension checks the visible player for active subtitle cues. With no cue, it extracts the video frame or crops a visible-tab screenshot. OCR runs in an offscreen extension page with bundled French recognition data and forwards clear subtitles as text. Ambiguous results forward the cropped image to the desktop companion.
- **Open a scene.** The uploader builds timestamp URLs using `__vts_7c94e2b1_seek_seconds` and adds native seek parameters on supported YouTube URLs. When opened in Chrome or Brave, [timestamp-content.js](extension/timestamp-content.js) reads the extension parameter and asks [timestamp-background.js](extension/timestamp-background.js) to find and seek the largest visible, seekable video across frames. It retries while the player loads, for up to one minute. The displayed timestamp in Docs still works as a manual reference.

The KDE shortcut gets capture-time metadata from MPRIS. The Chromium extension handles playback after a link is opened.

### Expression lookup

[retrouver-expression](skills/retrouver-expression/) reads the Google Doc HTML export, parses the expression tables, and caches entries for up to six hours. The skill uses the translations and explanation to match the user's description by meaning. The export needs link-view access. The capture client can write to a private Doc through its own authenticated receiver.

## User data and trust boundaries

- The desktop machine stores capture and retry state, the receiver URL, and its write token. The selected image goes to Codex. Translations and source metadata go to Apps Script and Google Docs.
- Each receiver is bound to the user's own Doc and stores its write token in Script properties. The status endpoint exposes service and version information only.
- The browser extension requests site access to find embedded players.
- The lookup skill stores a Doc reference and cached expressions under the user's home directory.

## External release boundary

The extension options connect the desktop companion, AI provider, and Google Doc. [google_setup.py](google_setup.py) uses a configured Desktop OAuth client to create a bound script and deployment under the user's account. The build needs live Google provisioning verification and clean installs on Windows and macOS. See [project context](CONTEXT.md) for verified and pending work.
