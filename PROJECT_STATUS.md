# Project status

Updated 2026-12-10.

## Browser Edition beta

- The browser-only ZIP contains an unpacked extension with Google sign-in. It reads subtitles, runs French OCR locally when needed, uses Gemini for translation, and saves the result to Google Docs through the user's Apps Script receiver. Users supply a Gemini API key and grant Google access.
- Windows 11 Edge completed a live capture-to-Docs test without a desktop companion. The extension confirmed the save and the queue drained. The user also confirmed that the Browser Edition works in Chrome.
- Brave and Chrome on Linux reached Google's live sign-in page. Automated Chromium tests cover OAuth setup and resume, capture processing, retry with the original capture ID, and the receiver layout check before writes.
- The desktop companion and KDE launcher remain available for Codex-based capture. Linux companion registration and messaging have been verified. Native companion builds and clean installs on Windows and macOS remain unverified.

Download the browser ZIP from [GitHub Releases](https://github.com/hakkm/french-subtitles/releases). Extract it, open your browser's Extensions page, enable Developer mode, and choose the folder containing `manifest.json` with **Load unpacked**. See the [setup guide](README.md) and [verification history](CONTEXT.md).
