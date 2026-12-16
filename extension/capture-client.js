export const browserOnly = !chrome.runtime.getManifest().permissions.includes('nativeMessaging');
const host = 'net.local.french_subtitles';

export function localCodexRequest(request) {
  return portRequest(chrome.runtime.connectNative(host), request);
}

export function captureRequest(request) {
  return browserOnly
    ? chrome.runtime.sendMessage({target: 'scene-browser-client', ...request})
    : chrome.runtime.sendNativeMessage(host, request);
}

// Chromium may leave already-running contexts without native bindings after an
// optional permission grant. Use a fresh extension page until this worker sleeps.
async function freshCodexPort() {
  const url = chrome.runtime.getURL(`codex.html?${crypto.randomUUID()}`);
  let listener, timer;
  const ready = new Promise((resolve, reject) => {
    listener = port => {
      if (port.sender?.url === url) resolve(port);
    };
    chrome.runtime.onConnect.addListener(listener);
    timer = setTimeout(() => reject(new Error('The Codex connection page did not open.')), 10000);
  });
  try {
    const [port] = await Promise.all([ready, chrome.tabs.create({url, active: false})]);
    return port;
  } finally {
    clearTimeout(timer);
    chrome.runtime.onConnect.removeListener(listener);
  }
}

export async function codexRequest(request) {
  if (!await chrome.permissions.contains({permissions: ['nativeMessaging']})) {
    throw new Error('Reconnect Codex in Settings & queue to allow desktop access.');
  }
  if (chrome.runtime.connectNative) return localCodexRequest(request);
  return portRequest(await freshCodexPort(), request);
}

function portRequest(port, request) {
  return new Promise((resolve, reject) => {
    port.onDisconnect.addListener(() => {
      const error = chrome.runtime.lastError;
      reject(new Error(error ? 'Could not reach the desktop companion. Register it for this extension and try again.'
        : 'The desktop companion closed before Codex replied.'));
    });
    port.onMessage.addListener(reply => {
      if (reply.ok) resolve(reply);
      else reject(new Error(reply.error || 'Codex did not reply.'));
      port.disconnect();
    });
    port.postMessage(request);
  });
}
