# French scene-text capture architecture

The browser extension or KDE shortcut captures text from a film or show and saves it to the user's Google Doc as a French expression, Arabic and English translations, and a French explanation. The user can reopen the scene at the saved time or later look up the expression by meaning.

## Components and data flow

```mermaid
flowchart LR
    KDE["KDE shortcut / capture"] --> Acquire["Spectacle screenshot + MPRIS source metadata"]
    Acquire --> Jobs["Local jobs queue"]
    Jobs --> Worker["Python translation workers (Codex CLI or selected API)"]
    Worker --> Pending["Local pending uploads"]
    Pending --> Upload["Python uploader"]
    Browser["Chrome / Edge / Brave toolbar"] --> BrowserCapture["Active caption or cropped video frame"]
    BrowserCapture --> OCR["Local French/English OCR or vision fallback"]
    OCR --> BrowserQueue["Browser durable queue + auto-doc router"]
    BrowserQueue -->|Text or cropped image| Provider["Gemini, OpenAI or Claude API"]
    Provider -->|Structured translation + detected_language| BrowserQueue
    BrowserQueue -->|Optional native messaging| Codex["Local companion and ChatGPT-signed-in Codex CLI"]
    Codex -->|Structured translation| BrowserQueue
    BrowserQueue -->|GET compatibility, then token-authenticated POST| Script["Apps Script receiver"]
    Upload -->|GET compatibility, then token-authenticated POST| Script
    Script --> Doc["User's Google Doc"]
    Doc -->|Timestamp link| Extension["Chromium extension"]
    Extension -->|Seek| Video["HTML video player"]
    Doc -->|HTML export if link-view enabled| Lookup["retrouver-expression skill + local cache"]
```

### Browser Edition (primary capture workflow)

- The [extension](extension/) is a Manifest V3 package built into `dist/french-scene-capture-browser` (or `dist/french-scene-capture-browser-google` with Google Web OAuth enabled). Its service worker handles scene capture, local OCR, translation API calls, automatic document selection by detected language, durable retry queues in `chrome.storage.local`, and timestamp links.
- **Capture scene text.** The extension reads active `<track>` cues or caption overlays (YouTube, Netflix, Prime Video, Video.js, JW Player, Shaka, Plyr, Vimeo). With no caption, it grabs a video frame or crops a visible-tab screenshot, runs bundled French/English OCR when applicable, and sends unclear or non-bundled languages to the selected vision provider.
- **Automatic document selection.** Captures whose detected language matches a connected workspace route directly to that workspace's Google Doc (re-translating text-only if the target columns differ). Captures in an unconfigured language are held in `needs_doc` until the user creates a matching workspace or assigns them to an existing Doc in Options.
- **Open a scene.** Timestamp URLs include `__vts_7c94e2b1_seek_seconds` (plus native seek parameters on YouTube). [timestamp-content.js](extension/timestamp-content.js) and [timestamp-background.js](extension/timestamp-background.js) find and seek the largest visible seekable video across frames.

### KDE shortcut capture (Linux)

- [capture](capture) is the standalone KDE entry point. [capture.py](capture.py) reads source metadata through [browser_source.py](browser_source.py) before calling Spectacle, queues jobs locally, translates with the signed-in Codex CLI or selected API, and uploads after verifying receiver compatibility (`layout_version >= 6`, or `7+` for custom languages).

### Google Docs receiver

[GoogleDocs.gs](GoogleDocs.gs) validates the write token and four content fields, then serializes writes with an Apps Script lock. The receiver deduplicates by normalized expression and source information. The updated receiver stores the capture ID in a named range attached to the expression. If a reply is lost, the client can resend the row without appending another entry.

Layout 6 uses a two-column outer table. The expression is on the left. The right cell contains three translation and explanation columns above a merged source footer. The footer links to the original scene and includes playback time, captured title, and hostname when available. The receiver uses the Advanced Docs service to merge footer cells and style spacer paragraphs. Legacy table migration preserves existing fields and source data. See [repair history](REPAIR.md) for deployment and rollback order.

## User data and trust boundaries

- Browser Edition stores capture queues, workspaces, API keys, and receiver credentials in `chrome.storage.local` (`TRUSTED_CONTEXTS`). Captures go to the selected provider, and structured translations/source metadata go to the user's bound Apps Script receiver and Google Doc.
- Each receiver is bound to the user's own Doc and stores its write token in Script properties. The status endpoint exposes service and version information only.
- The browser extension requests site access to find embedded players.
- The lookup skill stores a Doc reference and cached expressions under the user's home directory.

## External release boundary

The Browser Edition tests each API key before saving it in the browser profile. Free-tier Gemini and custom-model Gemini use separate credentials. Only Codex requests optional native messaging access. The companion checks the CLI's ChatGPT sign-in and translates in a temporary directory without changing desktop settings. No ChatGPT credentials or Google Docs settings are exchanged over the Codex bridge. Google OAuth is used only for Google Docs and Apps Script setup. See [project context](CONTEXT.md) for verified and pending work.
