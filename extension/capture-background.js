import {ocrText, readScene, selectScene, tabCrop} from './scene-capture.js';
import {browserOnly, captureRequest} from './capture-client.js';
import {enqueueBrowser} from './browser-client.js';
import {languageSpec} from './languages.js';

let offscreen;

async function processImage(image, crop, lang) {
  if (!offscreen) {
    offscreen = (async () => {
      try {
        await chrome.offscreen.createDocument({
          url: 'ocr.html', reasons: ['WORKERS', 'BLOBS'],
          justification: 'Crop the captured video and read subtitle text locally.'
        });
      } catch (error) {
        if (!error.message.includes('single offscreen document')) throw error;
      }
    })().catch(error => {
      offscreen = undefined;
      throw error;
    });
  }
  await offscreen;
  return chrome.runtime.sendMessage({target: 'ocr', image, crop, lang});
}

export async function capture(tab) {
  if (!tab?.id || !/^https?:/.test(tab.url || '')) throw new Error('Open a web video first.');
  const {sceneLanguages} = await chrome.storage.local.get('sceneLanguages');
  const spec = languageSpec(sceneLanguages);
  const results = await chrome.scripting.executeScript({
    target: {tabId: tab.id, allFrames: true}, func: readScene, args: [spec.trackLang]
  });
  const frame = selectScene(results);
  if (!frame) throw new Error('No visible video found.');
  const scene = frame.result;
  let text = scene.text;
  let image = scene.image;
  if (!text) {
    let crop;
    if (!image) {
      const navigation = frame.frameId === 0 ? [] : await chrome.webNavigation.getAllFrames({tabId: tab.id});
      crop = tabCrop(frame, results, navigation || []);
      if (!crop) throw new Error('This embedded player does not expose a capturable frame or crop.');
      const [active] = await chrome.tabs.query({active: true, windowId: tab.windowId});
      if (active?.id !== tab.id || active.url !== tab.url) throw new Error('The video tab changed during capture.');
      image = await chrome.tabs.captureVisibleTab(tab.windowId, {format: 'jpeg', quality: 90});
      const [after] = await chrome.tabs.query({active: true, windowId: tab.windowId});
      if (after?.id !== tab.id || after.url !== tab.url) throw new Error('The video tab changed during capture.');
    }
    const result = await processImage(image, crop, spec.ocrLang);
    if (!result?.image) throw new Error(result?.error || 'The browser returned no readable video frame.');
    text = spec.ocrLang ? ocrText(result.ocr) : '';
    image = result.image;
  }
  const request = {
    operation: 'capture',
    input: text ? {text} : {image},
    trackLang: scene.trackLang || '',
    source: {page_url: tab.url, title: tab.title || '', playback_seconds: scene.playback}
  };
  const reply = await (browserOnly ? enqueueBrowser(request) : captureRequest(request));
  if (!reply.ok) throw new Error(reply.error);
  return `Capture queued (${reply.id.slice(0, 8)}).`;
}

async function runCapture(tab) {
  await chrome.action.setBadgeText({text: '…', tabId: tab.id});
  let message;
  let captureStatus = null;
  try {
    message = await capture(tab);
  } catch (error) {
    message = error.message;
    captureStatus = {error: message};
  }
  await chrome.storage.local.set({captureStatus});
  await chrome.action.setTitle({title: message, tabId: tab.id});
  await chrome.action.setBadgeText({text: captureStatus ? '!' : '✓', tabId: tab.id});
}

chrome.action.onClicked.addListener(tab => { void runCapture(tab); });
chrome.runtime.onInstalled.addListener(({reason}) => {
  if (reason === 'install') void chrome.runtime.openOptionsPage();
});
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'capture-video' && tab?.id) void runCapture(tab);
});
