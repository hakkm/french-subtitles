# French Scene Capture and Video Timestamp

Capture subtitles and video frames in Chrome or Brave and reopen timestamped video links.

## Install

1. Run `npm ci` and `npm run build:browser` from the repository root (set `SCENE_BROWSER_GOOGLE_WEB_CLIENT_ID` for the Google Sign-in build), or extract the Browser Edition ZIP.
2. Open `chrome://extensions` in Chrome, `brave://extensions` in Brave, or `edge://extensions` in Edge.
3. Enable **Developer mode**, select **Load unpacked**, and choose the folder that directly contains `manifest.json` (`dist/french-scene-capture-browser` or `dist/french-scene-capture-browser-google`).
4. Reload any video tabs that were already open.

## Capture setup

Connect a Gemini API key and either use **Sign in with Google** (in a Google OAuth build) or connect an existing Apps Script deployment from the options page. The browser handles capture, local OCR (French and English), Gemini translation/vision, automatic document selection by detected language, and durable retries. You can also follow the [manual Google Docs setup](../README.md#connect-a-manually-deployed-google-docs-receiver).

Click the toolbar button while the video is visible to capture the current subtitle or frame. Open options to see the latest result, inspect queued or waiting captures, or retry. See the [repository quick start](../README.md).

## Configure browser OAuth

1. In the project's Google Cloud Console, enable the Google Docs and Apps Script APIs. Configure the consent screen and add allowed test users if the app is in testing.
2. In **Google Auth Platform → Clients**, create a **Web application** OAuth client. Set its **Authorized redirect URI** to `https://bcjmlpcjkjhiblkmfjpieidppjkkjiml.chromiumapp.org/`, including the trailing slash.
3. Set `SCENE_BROWSER_GOOGLE_WEB_CLIENT_ID` to the public client ID and run `npm run build:browser`. Load the generated `dist/french-scene-capture-browser-google` folder. This package includes the public client ID and a stable extension ID, and installs separately from the manual-connect package with its own settings and queue.
4. In options, click **Sign in with Google**. Enable Apps Script API access for that Google account. If prompted after deployment, open the new script editor, run `setup()`, approve access, and click **Resume Google setup**.

The Web client uses the browser's OAuth popup and keeps its access token in memory during setup. The receiver checks schema 2 and layout 6 or higher (layout 7+ for non-French custom languages). Builds that set only `SCENE_BROWSER_GOOGLE_CLIENT_ID` use the Chrome profile's identity API and require a **Chrome Extension** client registered with Item ID `bcjmlpcjkjhiblkmfjpieidppjkkjiml`.

## Open a video at a timestamp

Add `?__vts_7c94e2b1_seek_seconds=90.5` to a video page URL to seek to 1 minute, 30.5 seconds. Use `&` when the URL already has a query string and put the parameter before any fragment.

The extension uses HTTP and HTTPS site access to inspect embedded players. It picks the largest visible HTML video that can seek to the requested time and retries for up to a minute while the player loads. If the browser blocks autoplay, press the player’s Play button after the seek.
