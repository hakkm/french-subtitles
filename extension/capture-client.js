export const browserOnly = !chrome.runtime.getManifest().permissions.includes('nativeMessaging');

export function captureRequest(request) {
  return browserOnly
    ? chrome.runtime.sendMessage({target: 'scene-browser-client', ...request})
    : chrome.runtime.sendNativeMessage('net.local.french_subtitles', request);
}
