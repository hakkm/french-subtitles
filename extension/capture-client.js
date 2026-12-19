export const browserOnly = !chrome.runtime.getManifest().permissions.includes('nativeMessaging');
export const codexSupported = !browserOnly;
const host = 'net.local.french_subtitles';

export function captureRequest(request) {
  return browserOnly
    ? chrome.runtime.sendMessage({target: 'scene-browser-client', ...request})
    : chrome.runtime.sendNativeMessage(host, request);
}
