# French Scene Capture and Video Timestamp

Capture subtitles and video frames in Chrome or Brave and reopen timestamped video links.

## Install

1. Run `npm ci` and `npm run build:extension` from the repository root, or unpack the extension artifact. Open `chrome://extensions` in Chrome or `brave://extensions` in Brave.
2. Enable **Developer mode**, select **Load unpacked**, and choose this repository’s `extension` folder.
3. Reload any video tabs that were already open.

If installing from a ZIP, extract it first. Select the folder that directly contains `manifest.json` in **Load unpacked**. On Windows Edge, open `edge://extensions` to access these controls.

## Capture setup

**Browser Edition:** Connect a Gemini API key and an existing Apps Script deployment from the options page. The browser handles capture, translation, and retries. To create a receiver from Chrome or Brave, use a build with Google Web OAuth configured. You can also follow the [manual Google Docs setup](../README.md#connect-a-manually-deployed-google-docs-receiver).

**Desktop edition:** Install the desktop companion and follow the extension options to connect an AI provider and Google Docs.

Click the toolbar button while the video is visible to capture the current subtitle or frame. Open options to see the latest result, inspect queued work, or retry. See the [repository quick start](../README.md).

The desktop edition uses a fixed browser ID. An install that uses a separately assigned extension ID can register the host with `desktop --install --extension-id ID`.

## Configure browser OAuth

1. In the project's Google Cloud Console, enable the Google Docs and Apps Script APIs. Configure the consent screen and add allowed test users if the app is in testing.
2. In **Google Auth Platform → Clients**, create a **Web application** OAuth client. Set its **Authorized redirect URI** to `https://bcjmlpcjkjhiblkmfjpieidppjkkjiml.chromiumapp.org/`, including the trailing slash.
3. Set `SCENE_BROWSER_GOOGLE_WEB_CLIENT_ID` to the public client ID and run `npm run build:browser`. Load the generated `dist/french-scene-capture-browser-google` folder. This package includes the public client ID and a stable extension ID, and installs separately from the manual-connect package with its own settings and queue.
4. In options, click **Sign in with Google**. Enable Apps Script API access for that Google account. If prompted after deployment, open the new script editor, run `setup()`, approve access, and click **Resume Google setup**.

The Web client uses the browser's OAuth popup and keeps its access token in memory during setup. The receiver checks schema 2 and layout 6 or higher. A configured build still needs live consent testing. Builds that set only `SCENE_BROWSER_GOOGLE_CLIENT_ID` use the Chrome profile's identity API and require a **Chrome Extension** client registered with Item ID `bcjmlpcjkjhiblkmfjpieidppjkkjiml`.

## Configure automatic Google setup with the desktop companion

1. In a Google Cloud project, enable the Google Docs and Apps Script APIs. Create a Desktop app OAuth client. Configure the OAuth consent screen and add the staging account to the allowed test users if the app is in testing.
2. Save the downloaded Desktop client JSON as `google-oauth.json` in the companion’s data folder, then refresh the extension options. On Linux, use `$XDG_DATA_HOME/french-scene-capture` or `~/.local/share/french-scene-capture`. On Windows, use `%LOCALAPPDATA%\french-scene-capture`. On macOS, use `~/Library/Application Support/french-scene-capture`. A source checkout can also read the file from the repository root, and a maintainer can include it there before packaging. The companion uses a localhost redirect and PKCE and keeps the OAuth access token in memory during setup.
3. In the options page, the user opens Google Apps Script settings to allow API access, and starts **Create Google Doc and deploy script**. The companion creates the Doc, attaches the script, uploads the receiver and its manifest, and creates a deployment. If Google requires the owner to authorize the deployed script, open the provided Apps Script editor, run `setup()`, and then select **Resume Google setup**.
4. Setup completes after a version check and a token-authenticated connection check. Use a real video capture to verify an entry and timestamp in the Doc.

The app ships the existing Apps Script receiver. Keep its Docs advanced service enabled. The receiver checks a write token even though its web app URL can be reached without signing in. The Google OAuth configuration and initial cloud authorization need a live staging run before distributing this setup flow.

## Open a video at a timestamp

Add `?__vts_7c94e2b1_seek_seconds=90.5` to a video page URL to seek to 1 minute, 30.5 seconds. Use `&` when the URL already has a query string and put the parameter before any fragment.

The extension uses HTTP and HTTPS site access to inspect embedded players. It picks the largest visible HTML video that can seek to the requested time and retries for up to a minute while the player loads. If the browser blocks autoplay, press the player’s Play button after the seek.
