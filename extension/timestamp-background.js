function findPlayer(seconds, apply) {
  const roots = [document];
  let best;
  let score = 0;

  for (const root of roots) {
    for (const element of root.querySelectorAll('*')) {
      if (element.shadowRoot) roots.push(element.shadowRoot);
      if (!(element instanceof HTMLVideoElement) || element.readyState < 1) continue;

      const ranges = element.seekable;
      let canSeek = false;
      for (let i = 0; i < ranges.length; i++) {
        if (seconds >= ranges.start(i) && seconds <= ranges.end(i)) {
          canSeek = true;
          break;
        }
      }
      if (!canSeek) continue;

      const { width, height } = element.getBoundingClientRect();
      const area = width * height;
      if (area > score) {
        best = element;
        score = area;
      }
    }
  }

  if (!apply) return score;
  if (!best) return false;
  best.currentTime = seconds;
  if (best.paused) best.play().catch(() => {});
  return true;
}

async function seek(tabId, url, seconds) {
  if ((await chrome.tabs.get(tabId)).url !== url) return false;
  const frames = await chrome.webNavigation.getAllFrames({ tabId });
  const candidates = await Promise.allSettled(frames.map(({ documentId }) =>
    chrome.scripting.executeScript({
      target: { tabId, documentIds: [documentId] },
      func: findPlayer,
      args: [seconds, false],
    })));
  const player = candidates
    .flatMap(candidate => candidate.status === 'fulfilled' ? candidate.value : [])
    .reduce((best, frame) => frame.result > (best?.result ?? 0) ? frame : best, null);
  if (!player || (await chrome.tabs.get(tabId)).url !== url) return false;

  const [response] = await chrome.scripting.executeScript({
    target: { tabId, documentIds: [player.documentId] },
    func: findPlayer,
    args: [seconds, true],
  });
  return response?.result === true;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'seek-from-url') return;
  const { seconds, url } = message;
  if (sender.frameId !== 0 || sender.tab?.id === undefined ||
      typeof url !== 'string' || !Number.isFinite(seconds) || seconds < 0) return;

  seek(sender.tab.id, url, seconds).then(respond, () => respond(false));
  return true;
});
