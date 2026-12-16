# French Scene Capture and Video Timestamp

Capture subtitles and video frames in Chrome or Brave and reopen timestamped video links.

## Install

1. Run `npm ci` and `npm run build:browser` from the repository root (set `SCENE_BROWSER_GOOGLE_WEB_CLIENT_ID` for the Google Sign-in build), or extract the Browser Edition ZIP.
2. Open `chrome://extensions` in Chrome, `brave://extensions` in Brave, or `edge://extensions` in Edge.
3. Enable **Developer mode**, select **Load unpacked**, and choose the folder that directly contains `manifest.json` (`dist/french-scene-capture-browser` or `dist/french-scene-capture-browser-google`).
4. Reload any video tabs that were already open.

After replacing files in an unpacked extension, click **Reload** on the Scene Capture card on your browser’s extensions page, then reopen options. Reloading preserves saved settings; removing the extension does not.

## Capture setup

1. Choose your languages. You can return to **1 Languages** from **Translation** without losing the key you typed.
2. For the free option, keep **Gemini** selected. In [Google AI Studio](https://aistudio.google.com/api-keys) use an existing key or choose **Create API key** for a Free Tier project without billing. [Usage limits and data terms](https://ai.google.dev/gemini-api/docs/pricing) apply. Alternatively, use [your ChatGPT plan](#use-your-chatgpt-plan-with-codex), a [paid Gemini project](#use-a-paid-gemini-project), [OpenAI API](https://platform.openai.com/api-keys) or [Claude API](https://platform.claude.com/settings/keys).
3. Click **Connect** for your provider. For API providers, paste the matching key first. The browser saves each key separately after a successful test translation. A failed test leaves the previous provider and key in place.
4. For Google Docs, turn on the [Apps Script API](https://script.google.com/home/usersettings) and use **Sign in with Google** in the Google-enabled build, or [connect an existing deployment](../README.md#connect-a-manually-deployed-google-docs-receiver). When prompted, open the Apps Script editor, run `setup()`, approve access and click **Resume Google setup**.

Click the toolbar button while the video is visible to capture the current subtitle or frame. Open options to see the latest result, inspect queued or waiting captures, or retry. See the [repository quick start](../README.md).

Switch providers under **Settings & queue → AI provider**. Choose a provider and connect a new key or use its saved key. Captions, recognized text or video frames that need translation go to the active provider, including on retry. Scene Capture never switches to a paid service automatically. Google sign-in for Docs is separate.

## Use your ChatGPT plan with Codex

1. Install the [Codex CLI](https://developers.openai.com/codex/cli/) and run `codex login`. Choose **Sign in with ChatGPT**. An API-key login does not use subscription credits and is not accepted here.
2. Select **OpenAI Codex · ChatGPT subscription**. Run the registration command shown for your extension ID. Use the updated desktop companion from `dist/desktop` (build with `python tools/build-companion.py` after installing Pillow and PyInstaller) or, on Linux and macOS, use the source command with Python 3 and Pillow installed. Register again if your extension ID changes.
3. Click **Connect Codex** and allow the extension to communicate with local programs. The companion checks the CLI sign-in. ChatGPT plan limits apply. No OpenAI API key or ChatGPT token goes into the extension.

The companion translates text and frames only. The Browser Edition still manages the capture queue, notebooks and Google Docs. Other providers do not need the companion or desktop permission. **OpenAI · Paid API** is billed separately from ChatGPT.

## Use a paid Gemini project

Select **Gemini · Paid key & custom model**, enter the ID of a [model](https://ai.google.dev/gemini-api/docs/models) that accepts text and images and supports structured output, and paste an API key from a billing-enabled AI Studio project. The model ID can include the `models/` prefix. Google may bill for the connection test and captures. Selecting this option does not enable billing on a project.

To change the model without replacing the paid key, edit **Gemini model ID** and click **Test and save model**. To return to the original key and Flash-Lite model, select **Gemini · Free tier available** and use its saved key. Google determines the actual tier for each key.

## Configure browser OAuth

1. In the project's Google Cloud Console, enable the Google Docs and Apps Script APIs. Configure the consent screen and add allowed test users if the app is in testing.
2. In **Google Auth Platform → Clients**, create a **Web application** OAuth client. Set its **Authorized redirect URI** to `https://bcjmlpcjkjhiblkmfjpieidppjkkjiml.chromiumapp.org/`, including the trailing slash.
3. Set `SCENE_BROWSER_GOOGLE_WEB_CLIENT_ID` to the public client ID and run `npm run build:browser`. Load the generated `dist/french-scene-capture-browser-google` folder. This package includes the public client ID and a stable extension ID, and installs separately from the manual-connect package with its own settings and queue.

The Web client uses the browser's OAuth popup and keeps its access token in memory during setup. The receiver checks schema 2 and layout 6 or higher (layout 7+ for non-French custom languages). Builds that set only `SCENE_BROWSER_GOOGLE_CLIENT_ID` use the Chrome profile's identity API and require a **Chrome Extension** client registered with Item ID `bcjmlpcjkjhiblkmfjpieidppjkkjiml`.

## Open a video at a timestamp

Add `?__vts_7c94e2b1_seek_seconds=90.5` to a video page URL to seek to 1 minute, 30.5 seconds. Use `&` when the URL already has a query string and put the parameter before any fragment.

The extension uses HTTP and HTTPS site access to inspect embedded players. It picks the largest visible HTML video that can seek to the requested time and retries for up to a minute while the player loads. If the browser blocks autoplay, press the player’s Play button after the seek.
