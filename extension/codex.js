import {localCodexRequest} from './capture-client.js';

const worker = chrome.runtime.connect();
worker.onDisconnect.addListener(() => window.close());
worker.onMessage.addListener(async request => {
  try {
    worker.postMessage(await localCodexRequest(request));
  } catch (error) {
    worker.postMessage({ok: false, error: error.message});
  }
});
