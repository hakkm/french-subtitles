# Privacy Policy — Scene Capture – Video Subtitle Notes

Effective date: 2026-12-16

**Scene Capture – Video Subtitle Notes** ("Scene Capture") is an open-source browser extension (`https://github.com/hakkm/scene-capture`). The developer operates **no backend servers**, collects **no analytics or telemetry**, shows **no advertisements**, and **never sells, rents, or shares** user data with third parties.

All processing happens locally in your browser or directly between your browser and the AI and Google services you explicitly configure.

---

## 1. Data the extension handles

Scene Capture accesses page and video information **only** in two situations:

1. **When you trigger a capture** (clicking the extension toolbar button or pressing the capture keyboard shortcut):
   - Active subtitle or caption text from the current video player, or a cropped JPEG image of the video frame when captions are unavailable.
   - The active tab's page URL, page title, and current video playback timestamp so your saved note can link back to the exact scene.
2. **When you open a saved timestamp link**:
   - The content script inspects the page URL only for Scene Capture's `__vts_7c94e2b1_seek_seconds` query parameter so it can seek the page's video player to your saved moment. Pages without that parameter are ignored and never recorded or transmitted.

---

## 2. Local storage and OCR

- **On-device OCR**: Bundled French and English Tesseract WebAssembly OCR runs locally inside an offscreen browser page. Images processed locally are not uploaded unless AI vision translation is needed.
- **Browser profile storage (`chrome.storage.local`)**: Your language notebook settings, API keys you enter, your Google Apps Script receiver URL and write token, and any queued captures waiting for retry are stored locally in your browser profile.
- **Temporary Google OAuth tokens**: When you use optional **Sign in with Google** during Google Docs setup, the OAuth access token is kept only in memory for that setup session and is never sent to any developer server.

---

## 3. Third-party services you choose to connect

Scene Capture sends data **only** to services you explicitly configure in Options:

- **AI translation provider (user-selected)**:
  - **Google Gemini API** (`https://generativelanguage.googleapis.com`)
  - **OpenAI API** (`https://api.openai.com`)
  - **Anthropic Claude API** (`https://api.anthropic.com`)
  - **Optional local Codex desktop companion** via Chrome Native Messaging (`nativeMessaging`, an optional permission requested only if you choose Codex).
  - Only the captured subtitle text (or cropped video frame when text is unavailable) and your selected language settings are sent to the active provider to generate translations and explanations.
- **Your own Google Docs & Google Apps Script**:
  - If you use **Sign in with Google**, Scene Capture requests the Google OAuth scopes `drive.file`, `script.projects`, and `script.deployments` to create a Google Doc and bound Apps Script Web App in your own Google account (`https://docs.googleapis.com` and `https://script.googleapis.com`).
  - Translated expressions, explanations, and timestamped video links are posted directly to your own Apps Script deployment (`https://script.google.com` / `https://script.googleusercontent.com`) authenticated with your generated write token.

Your use of Gemini, OpenAI, Claude, or Google Docs is governed by the respective provider's privacy policy and terms of service.

---

## 4. Google API Services User Data Policy (Limited Use)

Scene Capture's use and transfer to any other app of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. Google API access is used solely to create and connect the user's own Scene Capture Google Doc and Apps Script receiver, and is never used for advertising, profiling, or training generalized AI/ML models.

---

## 5. Data retention and deletion

- **Local data**: You can remove individual notebooks, replace or clear API keys in Options, or uninstall the extension at any time to delete all locally stored settings, keys, and queued captures.
- **Google account data**: Created Google Docs and Apps Script projects live in your own Google Drive / Apps Script account and can be edited or deleted directly by you. You can revoke Scene Capture's Google OAuth permissions at any time from your Google Account security settings (`https://myaccount.google.com/permissions`).

---

## 6. Contact

For privacy questions or support, open an issue at `https://github.com/hakkm/scene-capture/issues`.
