# Video Timestamp for Chrome

Open a page with `?__vts_7c94e2b1_seek_seconds=90.5` to seek to 1 minute, 30.5 seconds. Use `&__vts_7c94e2b1_seek_seconds=90.5` if the URL already contains a query string. Put the parameter before any `#fragment`.

## Install

1. Open `chrome://extensions`.
2. Enable **Developer mode** and click **Load unpacked**.
3. Select this `video-timestamp` folder.

The extension uses site access to look inside HTTP and HTTPS pages and their embedded players. It picks the largest HTML video element by rendered area among players whose seekable range contains the requested time. It retries for up to one minute to give late-loading players time to appear. If Chrome blocks autoplay, press the player's Play button after the seek.

Chrome internal pages, players without an accessible HTML video element, and timestamps outside a live stream's seekable window fall outside this approach. A site can also override a seek or swap the underlying video, for example during an ad.
