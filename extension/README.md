# Video Timestamp and Notes Bridge

One Chromium extension combines timestamp links for web videos with YouTube playback controls from Timestamp Notes.

## Install

1. Open `chrome://extensions` in Chrome or `brave://extensions` in Brave.
2. Enable **Developer mode**, select **Load unpacked**, and choose this repository’s `extension` folder.
3. Disable any installed standalone copies of Video Timestamp and Timestamp Notes Browser Bridge and reload any video tabs that were already open.

## Open a video at a timestamp

Add `?__vts_7c94e2b1_seek_seconds=90.5` to a video page URL to seek to 1 minute, 30.5 seconds. Use `&` when the URL already has a query string and put the parameter before any fragment.

The extension uses HTTP and HTTPS site access to inspect embedded players. It picks the largest visible HTML video that can seek to the requested time and retries for up to a minute while the player loads. If the browser blocks autoplay, press the player’s Play button after the seek.

## Connect Timestamp Notes

1. Enable the Timestamp Notes plugin in Obsidian. The plugin starts the localhost bridge when it loads.
2. Open **Extension options** for the combined extension and enter the localhost endpoint and token from Timestamp Notes settings. The combined extension has its own storage, so existing bridge users need to enter these values again.
3. To bind the YouTube fullscreen command, open the browser’s extension keyboard shortcuts page and assign a shortcut to **Toggle fullscreen for the active YouTube video**.
