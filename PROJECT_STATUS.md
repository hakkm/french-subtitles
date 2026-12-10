# Project status

Updated 2026-12-10.

## Multi-language Browser Edition & Desktop Companion

- **Configurable languages (`X → Y`, optional `Z`, optional `Explanation`)**: Choose any source language (or Auto-detect), 1 or 2 target translations, and an optional explanation language in the extension options. The default remains `French → Arabic + English + French explanation` so existing French Google Docs continue to work without changes.
- **Local OCR + AI vision fallback**: Bundles French (`fra`) and English (`eng`) Tesseract OCR locally. Other source languages and Auto-detect send cropped video frames directly to the selected AI vision provider when captions are unavailable.
- **Flexible Google Docs receiver (`layout_version: 7`)**: Supports 1, 2, or 3 detail columns with per-column RTL, dynamic headers, and a merged source footer spanning the detail columns. Legacy layout-6 French receivers remain compatible with the default French configuration.
- **Verified on Ubuntu**: 38 Python tests, the Apps Script receiver suite (1-, 2-, and 3-column layouts + migrations), and Playwright suites in Chromium and Brave covering YouTube, Netflix, Prime Video, multi-track HTML5 players, English/French local OCR, and Spanish vision fallback.
- **Windows & macOS**: The prior French Browser Edition ZIP was confirmed working live in Windows 11 Edge and Chrome. The updated multi-language Browser Edition ZIP is built and staged for Windows testing, and GitHub Actions CI covers Linux, Windows, and macOS builds.

Download the browser ZIP from [GitHub Releases](https://github.com/hakkm/french-subtitles/releases). Extract it, open your browser's Extensions page, enable Developer mode, and choose the folder containing `manifest.json` with **Load unpacked**. See the [setup guide](README.md) and [verification history](CONTEXT.md).
