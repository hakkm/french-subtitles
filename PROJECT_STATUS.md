# Project status

Updated 2026-12-12.

## Multi-Language Scene Capture (`main` / `v1.2.0`)

- **Configurable languages (`X → Y`, optional `Z`, optional `Explanation`)**: Choose any source language (or Auto-detect), 1 or 2 target translations, and an optional explanation language. The default preset remains `French → Arabic + English + French explanation` for backward compatibility with existing French Google Docs.
- **Automatic document selection & auto-creation (ON by default)**: Captures detect the source language and route automatically to the matching notebook's Google Doc. When a new language appears, **Auto-create dedicated Docs** creates a new Google Doc automatically through the already-authorized `multi_doc` Apps Script receiver (no repeated OAuth or `setup()` runs), or holds the capture in a non-blocking waiting queue (`needs_doc`) when Auto-create is turned off or on older single-Doc deployments.
- **Minimalist two-surface Options UI**: Focused 2-step onboarding (`1 · Connect Gemini AI` → `2 · First language & Google Doc`) that transitions into a clean `Home | Advanced` view (Editorial Ink & Paper design system, unified **notebook** terminology, pill toggles for Auto-detect and Auto-create, and collapsible disclosures for custom languages, live layout preview, and manual Apps Script deployment).
- **Local OCR + AI vision fallback**: Bundles French (`fra`) and English (`eng`) Tesseract OCR locally. Other source languages and Auto-detect send cropped video frames directly to Gemini vision when captions are unavailable.
- **Video platform captions**: Matches `<track>` cues to the configured source language and reads caption overlays on YouTube, Netflix, Prime Video, Video.js, JW Player, Shaka, Plyr, and Vimeo.
- **Flexible multi-doc Google Docs receiver (`layout_version: 7`, `multi_doc: true`)**: Supports 1, 2, or 3 detail columns with per-column RTL, custom headers, dynamic footer spans, column-count mismatch protection, `create_doc: true`, and `document_id` routing. Legacy layout-6 French receivers remain compatible with the default French configuration.

## Verification status

- **Ubuntu (local)**: 40 Python unit tests, the Apps Script receiver suite (1-, 2-, and 3-column layouts, legacy migrations, `create_doc`, and `document_id` routing), `count-finish.mjs` (0 errors, 0 warnings), 3 separate-context UI critique rounds across desktop (light/dark) and 390px phone renders, and all 4 Chromium Playwright suites (`test_browser_only.mjs`, `test_multilang_platforms.mjs`, `test_browser_google_setup.mjs --web`, `test_browser_capture.mjs`) pass.
- **Releases**: [`v1.2.0`](https://github.com/hakkm/french-subtitles/releases/tag/v1.2.0) ships the flat Google Sign-in Browser Edition ZIP (`french-scene-capture-browser-google.zip`).

Download the browser ZIP from [GitHub Releases](https://github.com/hakkm/french-subtitles/releases). Extract it, open your browser's Extensions page, enable Developer mode, and choose the folder containing `manifest.json` with **Load unpacked**. See the [setup guide](README.md) and [verification history](CONTEXT.md).
