const bundledLanguages = new Set(['fra', 'eng']);
const workers = new Map();

async function recognize(canvas, lang) {
  if (!bundledLanguages.has(lang)) return null;
  if (!workers.has(lang)) {
    const promise = (async () => {
      await import('./vendor/tesseract.min.js');
      return globalThis.Tesseract.createWorker(lang, 1, {
        workerPath: chrome.runtime.getURL('vendor/worker.min.js'),
        corePath: chrome.runtime.getURL('vendor/core'),
        langPath: chrome.runtime.getURL('vendor/lang'),
        workerBlobURL: false
      });
    })().catch(error => {
      workers.delete(lang);
      throw error;
    });
    workers.set(lang, promise);
  }
  const engine = await workers.get(lang);
  const top = Math.floor(canvas.height * 0.63);
  const bottom = await engine.recognize(canvas, {rectangle: {
    top, left: 0, width: canvas.width, height: canvas.height - top
  }}, {text: true, blocks: true});
  const lines = (bottom.data.blocks || []).flatMap(block => block.paragraphs)
    .flatMap(paragraph => paragraph.lines)
    .filter(line => {
      const center = (line.bbox.x0 + line.bbox.x1) / 2 / canvas.width;
      return center >= 0.35 && center <= 0.65 && line.words.length >= 2;
    })
    .sort((a, b) => a.bbox.y0 - b.bbox.y0);
  if (!lines.length || lines.length > 2) return {text: '', confidence: 0};
  if (lines.length === 2 && lines[1].bbox.y0 - lines[0].bbox.y1 > canvas.height * 0.05) {
    return {text: '', confidence: 0};
  }
  return {text: lines.map(line => line.text.trim()).join('\n'),
    confidence: Math.min(...lines.map(line => line.confidence))};
}

async function process({image, crop, lang}) {
  const bitmap = await createImageBitmap(await (await fetch(image)).blob());
  const scaleX = crop ? bitmap.width / crop.viewportWidth : 1;
  const scaleY = crop ? bitmap.height / crop.viewportHeight : 1;
  const width = crop ? crop.width * scaleX : bitmap.width;
  const height = crop ? crop.height * scaleY : bitmap.height;
  const scale = Math.min(1, 1440 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', {willReadFrequently: true});
  context.drawImage(bitmap, (crop?.left || 0) * scaleX, (crop?.top || 0) * scaleY,
    width, height, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  if (!pixels.some((value, index) => index % 4 !== 3 && value > 12)) {
    return {error: 'The browser returned a blank video frame.'};
  }
  const cropped = canvas.toDataURL('image/jpeg', 0.82);
  let ocr = null;
  if (lang && bundledLanguages.has(lang)) {
    try {
      const result = await recognize(canvas, lang);
      if (result) ocr = result;
    } catch {
      // The capture can still be processed by the chosen vision provider.
    }
  }
  return {image: cropped, ocr};
}

// Tesseract workers handle one recognition at a time.
let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message.target !== 'ocr') return false;
  const request = queue.then(() => process(message));
  queue = request.catch(() => {});
  request.then(respond, error => respond({error: error.message}));
  return true;
});
