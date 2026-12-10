# Project status

Updated 2026-12-10.

## Multi-Language Scene Capture (`main` / `v1.1.0`)

- **Configurable languages (`X → Y`, optional `Z`, optional `Explanation`)**: Choose any source language (or Auto-detect), 1 or 2 target translations, and an optional explanation language. The default preset remains `French → Arabic + English + French explanation` for backward compatibility with existing French Google Docs.
- **Multiple connected Google Docs (Language Workspaces)**: Store multiple language configurations, each paired with its own Google Doc (with auto-suggested default Doc names), switch active workspaces in one click from the **Language workspaces** table, or add a new Doc at initial setup or when updating any configuration.
- **Progressive Options UI**: Layered into a calm everyday view (workspaces table + AI provider + capture queue), a simple newcomer Quick Setup with 4 one-click language preset cards, and collapsible Advanced drawers for all 4 language selectors, custom languages, auto-suggested Doc name override, a live miniature Google Doc layout preview (with per-column RTL), and manual Apps Script deployment.
- **Local OCR + AI vision fallback**: Bundles French (`fra`) and English (`eng`) Tesseract OCR locally. Other source languages and Auto-detect send cropped video frames directly to the selected AI vision provider when captions are unavailable.
- **Video platform captions**: Matches `<track>` cues to the configured source language and reads caption overlays on YouTube, Netflix, Prime Video, Video.js, JW Player, Shaka, Plyr, and Vimeo.
- **Flexible Google Docs receiver (`layout_version: 7`)**: Supports 1, 2, or 3 detail columns with per-column RTL, custom headers, dynamic footer spans, and column-count mismatch protection. Legacy layout-6 French receivers remain compatible with the default French configuration.

## Verification status

- **Ubuntu (local)**: 39 Python unit tests, the Apps Script receiver suite (1-, 2-, and 3-column layouts + legacy migrations), and Playwright suites in Chromium and Brave covering YouTube, Netflix, Prime Video, multi-track HTML5 players, bundled English/French OCR, Spanish vision fallback, workspaces table switching, and Google OAuth setup/resume all pass.
- **Cross-OS CI (GitHub Actions)**: Python tests, Apps Script receiver tests, PyInstaller companion builds, and packaged smoke tests pass across `ubuntu-22.04`, `windows-latest` (including `--register`), and `macos-latest`.
- **Windows live testing**: The prior French Browser Edition ZIP was confirmed working live in Windows 11 Edge and Chrome. The latest multi-language + workspaces Browser Edition ZIP is built at `dist/french-scene-capture-browser-google.zip` and staged in the Windows VM shared folder for live non-French and multi-Doc testing.
- **Releases**: [`v1.1.0`](https://github.com/hakkm/french-subtitles/releases/tag/v1.1.0) is published as Latest (multi-language build). The newest Language Workspaces + progressive UI updates are on `main` and ready for a follow-up release (`v1.2.0`) once verified live.

Download the browser ZIP from [GitHub Releases](https://github.com/hakkm/french-subtitles/releases). Extract it, open your browser's Extensions page, enable Developer mode, and choose the folder containing `manifest.json` with **Load unpacked**. See the [setup guide](README.md) and [verification history](CONTEXT.md).
