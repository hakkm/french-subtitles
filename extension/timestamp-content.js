function findTimestamp() {
  const value = new URL(location.href).searchParams.get('__vts_7c94e2b1_seek_seconds');
  if (value === null || !/^\d+(?:\.\d+)?$/.test(value)) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) ? seconds : null;
}

let previousURL;
let request;
setInterval(async () => {
  if (location.href !== previousURL) {
    previousURL = location.href;
    const seconds = findTimestamp();
    request = seconds === null ? null : {
      seconds,
      url: previousURL,
      expires: Date.now() + 60_000,
      busy: false,
    };
  }

  const current = request;
  if (!current || current.busy || Date.now() > current.expires) return;
  current.busy = true;
  try {
    const applied = await chrome.runtime.sendMessage({
      type: 'seek-from-url',
      seconds: current.seconds,
      url: current.url,
    });
    if (applied && request === current) request = null;
  } catch {
    // Chrome can invalidate the script when the extension is reloaded.
  } finally {
    current.busy = false;
  }
}, 500);
