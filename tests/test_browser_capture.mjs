import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {cp, mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {tabCrop} from '../extension/scene-capture.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const scratch = await mkdtemp(path.join(os.tmpdir(), 'french-browser-test-'));
const extension = path.join(scratch, 'extension');
await cp(path.join(root, 'extension'), extension, {recursive: true});
const background = await readFile(path.join(extension, 'background.js'), 'utf8');
await writeFile(path.join(extension, 'background.js'), background +
  "\nimport {capture} from './capture-background.js';\nglobalThis.captureFixture = capture;\n");
const chromeManifest = JSON.parse(await readFile(path.join(extension, 'manifest.json'), 'utf8'));
// Directly invoking capture bypasses the toolbar's user-gesture grant.
chromeManifest.host_permissions.push('<all_urls>');
await writeFile(path.join(extension, 'manifest.json'), JSON.stringify(chromeManifest));
const extensionId = crypto.createHash('sha256').update(Buffer.from(chromeManifest.key, 'base64'))
  .digest('hex').slice(0, 32).replace(/./g, value => 'abcdefghijklmnop'[parseInt(value, 16)]);
const origin = `chrome-extension://${extensionId}/`;
const hostName = 'net.local.french_subtitles';
const host = path.join(scratch, 'test-native-host');
const messages = path.join(scratch, 'messages.jsonl');
const chromeConfig = path.join(scratch, 'config');

await writeFile(host, `#!/usr/bin/env python3
import json, struct, sys
source, sink = sys.stdin.buffer, sys.stdout.buffer
size = struct.unpack('=I', source.read(4))[0]
request = json.loads(source.read(size))
with open(${JSON.stringify(messages)}, 'a', encoding='utf-8') as log:
    log.write(json.dumps(request) + '\\n')
reply = json.dumps({'ok': True, 'id': '12345678', 'queue': {}}).encode()
sink.write(struct.pack('=I', len(reply)) + reply)
`, {mode: 0o700});
const profile = path.join(scratch, 'profile');
for (const userData of [profile, ...['google-chrome', 'google-chrome-for-testing', 'chromium']
  .map(name => path.join(chromeConfig, name))]) {
  const directory = path.join(userData, 'NativeMessagingHosts');
  await mkdir(directory, {recursive: true});
  await writeFile(path.join(directory, `${hostName}.json`), JSON.stringify({
    name: hostName, description: 'Capture test fixture', path: host, type: 'stdio', allowed_origins: [origin]
  }));
}

const fixture = `<!doctype html>
<title>French sample film</title>
<style>body {font: 28px sans-serif} video {display:block; max-width: 100%}</style>
<p>Unrelated text outside the player</p>
<video width="960" height="540" muted autoplay></video>
<script>
(async () => {
  const video = document.querySelector('video');
  const canvas = Object.assign(document.createElement('canvas'), {width: 960, height: 540});
  const context = canvas.getContext('2d');
  const draw = () => {
    context.fillStyle = '#233051';
    context.fillRect(0, 0, 960, 540);
    if (location.search.includes('burned')) {
      context.font = 'bold 52px sans-serif';
      context.textAlign = 'center';
      context.fillStyle = 'white';
      context.fillText('Ça ne vaut pas le coup.', 480, 475);
      context.font = 'bold 22px sans-serif';
      context.fillText('TV DEMO', 900, 520);
    }
  };
  draw();
  video.srcObject = canvas.captureStream(15);
  setInterval(draw, 60);
  await video.play();
  if (location.search.includes('seek_seconds')) {
    const recorder = new MediaRecorder(video.srcObject);
    const chunks = [];
    const done = new Promise(resolve => recorder.addEventListener('stop', resolve, {once: true}));
    recorder.addEventListener('dataavailable', event => chunks.push(event.data));
    recorder.start();
    await new Promise(resolve => setTimeout(resolve, 1500));
    recorder.stop();
    await done;
    video.autoplay = false;
    video.srcObject = null;
    video.src = URL.createObjectURL(new Blob(chunks, {type: recorder.mimeType}));
  }
  if (location.search.includes('cue')) {
    const track = video.addTextTrack('subtitles', 'French', 'fr');
    track.addCue(new VTTCue(0, 300, 'On y va.'));
    track.mode = 'showing';
  }
  document.title = 'French sample film ready';
})();
</script>`;
const server = http.createServer((req, res) => {
  res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
  res.end(fixture);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true, env: {...process.env, XDG_CONFIG_HOME: chromeConfig},
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  const service = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const page = await context.newPage();
  for (const type of ['cue', 'burned', 'fallback-burned', 'empty']) {
    const url = `http://127.0.0.1:${server.address().port}/?${type}`;
    await page.goto(url);
    await page.waitForFunction(() => document.title.endsWith('ready') && document.querySelector('video').readyState >= 2);
    if (type === 'cue') {
      await page.waitForFunction(() => document.querySelector('video').textTracks[0].activeCues.length > 0);
    }
    await page.bringToFront();
    await service.evaluate(async url => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find(tab => tab.url === url);
      if (url.includes('fallback')) {
        await chrome.scripting.executeScript({target: {tabId: tab.id}, func: () => {
          HTMLCanvasElement.prototype.toDataURL = function() {
            throw new DOMException('Simulated tainted frame', 'SecurityError');
          };
        }});
      }
      return globalThis.captureFixture(tab);
    }, url);
  }
  const submitted = (await readFile(messages, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
    .filter(message => message.operation === 'capture');
  assert.equal(submitted.length, 4);
  assert.deepEqual(submitted[0].input, {text: 'On y va.'});
  assert.equal(submitted[0].source.title, 'French sample film ready');
  assert.ok(submitted[0].source.playback_seconds >= 0);
  assert.match(submitted[1].input.text, /Ça ne vaut pas le coup/);
  assert.doesNotMatch(submitted[1].input.text, /TV DEMO/);
  assert.equal(submitted[1].input.image, undefined);
  assert.match(submitted[2].input.text, /Ça ne vaut pas le coup/);
  assert.doesNotMatch(submitted[2].input.text, /Unrelated text/);
  assert.match(submitted[3].input.image, /^data:image\/jpeg;base64,/);
  await page.goto(`http://127.0.0.1:${server.address().port}/?__vts_7c94e2b1_seek_seconds=0.8`);
  await page.waitForFunction(() => {
    const video = document.querySelector('video');
    return video.currentSrc.startsWith('blob:') && video.currentTime >= 0.8;
  }, undefined, {timeout: 5000});

  const embedded = {frameId: 1, result: {crop: {left: 0, top: 30, width: 400, height: 250,
    viewportWidth: 400, viewportHeight: 300}}};
  const top = {frameId: 0, result: {viewportWidth: 800, viewportHeight: 600,
    children: [{url: 'https://example.test/embed', left: 120, top: 80, width: 200, height: 150}]}};
  assert.deepEqual(tabCrop(embedded, [embedded, top],
    [{frameId: 1, parentFrameId: 0, url: 'https://example.test/embed'}]),
  {left: 120, top: 95, width: 200, height: 125, viewportWidth: 800, viewportHeight: 600});
  console.log('Chromium extension: captions, frame and tab OCR, vision fallback payload, timestamp reopening and native messaging passed.');
} finally {
  await context?.close();
  server.close();
  await rm(scratch, {recursive: true, force: true});
}
