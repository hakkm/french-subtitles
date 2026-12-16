import assert from 'node:assert/strict';
import {appendFile, cp, mkdtemp, rm} from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';

const root = await mkdtemp(path.join(os.tmpdir(), 'scene-browser-only-'));
const extension = path.join(root, 'extension');
await cp('dist/french-scene-capture-browser', extension, {recursive: true});
await appendFile(path.join(extension, 'background.js'),
  "\nimport {capture} from './capture-background.js';\nglobalThis.captureFixture = capture;\n" +
  "import {enqueueBrowser} from './browser-client.js';\nglobalThis.enqueueFixture = enqueueBrowser;\n");
const server = http.createServer((req, res) => {
  res.writeHead(200, {'Content-Type': 'text/html'});
  res.end(`<title>Sample film</title><video width="640" height="360" muted></video>
    <script>
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 360;
    const ctx = canvas.getContext('2d');
    setInterval(() => ctx.fillRect(0, 0, 640, 360), 40);
    const video = document.querySelector('video');
    video.srcObject = canvas.captureStream(15);
    video.play();
    const track = video.addTextTrack('subtitles', 'French', 'fr');
    track.addCue(new VTTCue(0, 60, 'On y va.'));
    track.mode = 'showing';
    </script>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let context;
try {
  context = await chromium.launchPersistentContext(path.join(root, 'profile'), {
    channel: 'chromium', headless: true, env: {...process.env, XDG_CONFIG_HOME: root},
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const options = await context.newPage();
  options.setDefaultTimeout(8000);
  await options.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', {configurable: true, value: ['fr-CA', 'pt-BR', 'pt-PT', 'pl-PL', 'de']});
  });
  await options.goto(new URL('options.html', worker.url()).href);
  await options.locator('[data-step="languages"]').waitFor();
  const suggestion = options.getByRole('button', {name: /Suggested by your browser/});
  assert.deepEqual(await suggestion.locator('span.preset-title, .preset-sub').allInnerTexts(),
    ['French', '→ Portuguese + Polish']);
  assert.equal(await options.inputValue('#lang-target1'), 'ar');
  await suggestion.click();
  assert.equal(await options.inputValue('#lang-source'), 'fr');
  assert.equal(await options.inputValue('#lang-target1'), 'pt');
  assert.equal(await options.inputValue('#lang-target2-custom'), 'Polish');
  assert.equal(await options.inputValue('#lang-explanation'), 'fr');
  assert.equal(await options.inputValue('#doc-name'), 'French expressions (Portuguese + Polish · French)');
  assert.equal(await suggestion.getAttribute('aria-pressed'), 'true');
  await options.click('[data-preset="en-ar-en"]');
  assert.deepEqual(await suggestion.locator('span.preset-title, .preset-sub').allInnerTexts(),
    ['English', '→ French + Portuguese']);
  assert.equal(await options.inputValue('#lang-target1'), 'ar');
  await options.evaluate(() => {
    Object.defineProperty(navigator, 'languages', {value: ['en-US', 'en-GB']});
    window.dispatchEvent(new Event('languagechange'));
  });
  assert.equal(await suggestion.isVisible(), false);
  await options.click('[data-preset="es-en"]');
  assert.equal(await suggestion.getAttribute('data-preset'), 'es-en');
  assert.equal(await options.getByRole('button', {name: /Spanish.*English/}).count(), 1);
  await options.click('[data-preset="fr-ar-en"]');
  await suggestion.click();
  assert.equal(await suggestion.getAttribute('data-preset'), 'fr-en');
  await options.click('[data-preset="ja-en"]');
  assert.equal(await options.inputValue('#lang-source'), 'ja');
  await options.click('[data-preset="fr-en"]');
  assert.equal(await options.inputValue('#lang-source'), 'fr');
  assert.equal(await options.inputValue('#lang-explanation'), 'fr');
  assert.equal(await suggestion.getAttribute('aria-pressed'), 'true');
  assert.equal(await options.inputValue('#lang-target1'), 'en');
  assert.equal(await options.inputValue('#lang-target2'), '');
  await options.click('#save-languages');
  await options.locator('[data-step="provider"]').waitFor();
  await options.emulateMedia({colorScheme: 'dark'});
  await options.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await options.selectOption('#theme', 'light');
  await options.reload();
  await options.click('#provider-back');
  assert.equal(await options.inputValue('#lang-target1'), 'en');
  assert.equal(await options.inputValue('#lang-target2'), '');
  assert.equal(await options.inputValue('#theme'), 'light');
  assert.equal(await options.evaluate(() => getComputedStyle(document.body).colorScheme), 'light');
  await options.selectOption('#theme', 'dark');
  await options.emulateMedia({colorScheme: 'light'});
  assert.equal(await options.evaluate(() => getComputedStyle(document.body).colorScheme), 'dark');
  await options.selectOption('#theme', 'system');
  await options.click('[data-preset="es-en"]');
  await options.click('#save-languages');
  await options.click('#return-languages');
  assert.equal(await options.getAttribute('[data-preset="es-en"]', 'aria-pressed'), 'true');
  await options.click('[data-preset="fr-ar-en"]');
  await options.click('#save-languages');
  const provider = options.getByLabel('Provider', {exact: true});
  assert.equal(await provider.inputValue(), 'gemini');
  assert.match(await provider.locator('option:checked').innerText(), /free tier/i);
  await provider.selectOption('codex');
  assert.equal(await options.locator('#api-key').isVisible(), false);
  assert.ok((await options.innerText('#codex-command')).endsWith(new URL(worker.url()).hostname));
  await options.evaluate(() => {
    chrome.permissions.request = async ({permissions}) => {
      if (permissions.join() !== 'nativeMessaging') throw new Error('Unexpected permission');
      return false;
    };
  });
  await options.click('#connect-provider');
  await options.getByText(/Codex needs permission/).waitFor();
  await provider.selectOption('gemini');
  await options.getByLabel('Gemini API key').fill('unsubmitted');
  await provider.selectOption('openai');
  assert.equal(await options.getByLabel('OpenAI API key').inputValue(), '');
  assert.equal(await options.locator('#gemini-guide').isVisible(), false);
  await provider.selectOption('gemini');
  await options.getByText(/For free usage/).waitFor();
  assert.ok(await worker.evaluate(() => !chrome.runtime.getManifest().permissions.includes('nativeMessaging')));
  await worker.evaluate(() => {
    globalThis.fixture = {layout: 6, fail: false, calls: []};
    globalThis.fetch = async (url, options) => {
      const {hostname} = new URL(url);
      if (hostname === 'generativelanguage.googleapis.com') {
        const path = new URL(url).pathname;
        const paid = ['/v1beta/models/gemini-test-pro:generateContent', '/v1beta/models/gemini-test-flash:generateContent'].includes(path);
        const valid = paid ? ['paid.test'] : path === '/v1beta/models/gemini-3.5-flash-lite:generateContent'
          ? ['test.gemini.key', 'new.test.gemini.key'] : [];
        fixture.calls.push({kind: paid ? 'Paid Gemini' : 'Gemini', path, body: JSON.parse(options.body)});
        if (!valid.includes(options.headers['x-goog-api-key'])) {
          return new Response('', {status: 403});
        }
        return Response.json({candidates: [{content: {parts: [{text: JSON.stringify({
          found: true, expression: 'intentionally different', arabic: 'هيا', english: 'Let’s go.',
          explanation: 'Invitation à partir.'
        })}]}}]});
      }
      if (hostname === 'api.openai.com' || hostname === 'api.anthropic.com') {
        const body = JSON.parse(options.body);
        const openai = hostname === 'api.openai.com';
        const headers = options.headers;
        const valid = openai
          ? headers.Authorization === 'Bearer test.openai' && !headers['x-api-key']
          : headers['x-api-key'] === 'test.anthropic' && !headers.Authorization && headers['anthropic-version'];
        if (!valid || headers['x-goog-api-key']) return new Response('', {status: 401});
        const content = body.messages[0].content;
        const schema = openai ? body.response_format.json_schema.schema : body.output_config.format.schema;
        const image = openai ? content[1]?.image_url.url : content[1]?.source.data;
        fixture.calls.push({kind: openai ? 'OpenAI' : 'Claude', image: Boolean(image), required: schema.required});
        const text = JSON.stringify({found: true, detected_language: 'fr', expression: 'Bonjour.',
          target1: 'مرحبا', target2: 'Hello.', explanation: 'Salutation.'});
        return Response.json(openai ? {choices: [{message: {content: text}}]} : {content: [{type: 'text', text}]});
      }
      if (hostname !== 'script.google.com') throw new Error('Unexpected API destination');
      const method = options.method || 'GET';
      fixture.calls.push({kind: method, body: options.body && JSON.parse(options.body)});
      if (method === 'POST' && fixture.fail) return new Response('', {status: 503});
      return Response.json({ok: true, service: 'french-text-capture', schema_version: 2,
        layout_version: fixture.layout, connection_check: true});
    };
  });
  await options.getByLabel('Gemini API key').fill('test.gemini.key');
  await options.getByRole('button', {name: 'Connect Gemini'}).click();
  await options.locator('[data-step=doc]').waitFor();
  assert.equal(await suggestion.isVisible(), false);
  await options.reload();
  await options.click('#setup-back');
  await options.getByText('Gemini connected.', {exact: true}).waitFor();
  assert.equal(await options.getByLabel('Gemini API key').isVisible(), false);
  await options.getByRole('button', {name: 'Replace Gemini key'}).click();
  await options.getByLabel('Gemini API key').fill('rejected.test.key');
  await options.getByRole('button', {name: 'Save new key'}).click();
  await options.getByText(/Gemini rejected the request/).waitFor();
  assert.ok(await worker.evaluate(async () =>
    (await chrome.storage.local.get('sceneGeminiKey')).sceneGeminiKey === 'test.gemini.key'));
  await options.getByLabel('Gemini API key').fill('new.test.gemini.key');
  await options.getByRole('button', {name: 'Save new key'}).click();
  await options.getByText('Gemini key replaced.').waitFor();
  assert.ok(await worker.evaluate(async () =>
    (await chrome.storage.local.get('sceneGeminiKey')).sceneGeminiKey === 'new.test.gemini.key'));
  await options.click('#provider-next');
  await options.getByLabel('Deployment URL').fill('https://script.google.com/macros/s/mock-receiver/exec');
  await options.getByLabel('Write token').fill('x'.repeat(32));
  await options.getByRole('button', {name: 'Connect deployment'}).click();
  await options.getByText('Google Docs connection verified.').waitFor();
  assert.deepEqual(await worker.evaluate(() => fixture.calls.map(call => call.kind)), ['Gemini', 'Gemini', 'Gemini', 'GET', 'POST']);

  const video = await context.newPage();
  const url = `http://127.0.0.1:${server.address().port}/?film=example#scene`;
  await video.goto(url);
  await video.waitForFunction(() => document.querySelector('video').textTracks[0].activeCues.length > 0);
  await worker.evaluate(async url => {
    fixture.calls.length = 0;
    fixture.layout = 5;
    await chrome.storage.local.set({captureStatus: 'Capture queued (12345678).'});
    const tabs = await chrome.tabs.query({});
    await globalThis.captureFixture(tabs.find(tab => tab.url === url));
  }, url);
  const warning = options.getByRole('button', {name: 'Review queue'});
  await warning.waitFor();
  assert.equal(await options.locator('#capture-panel').isVisible(), false);
  await warning.click();
  await options.getByText(/needs a compatible receiver/).waitFor();
  assert.deepEqual(await worker.evaluate(() => fixture.calls.map(call => call.kind)), ['Gemini', 'GET']);
  assert.equal(await options.locator('#pending-count').textContent(), '1');

  await worker.evaluate(() => { fixture.layout = 6; fixture.fail = true; });
  await options.getByRole('button', {name: 'Retry queued work'}).click();
  await options.getByText(/receiver is unavailable/).waitFor();
  await options.click('#tab-home');
  assert.equal(await warning.isVisible(), false);
  assert.equal(await options.locator('#capture-panel').isVisible(), false);
  await options.click('#tab-advanced');
  await worker.evaluate(() => { fixture.fail = false; });
  await options.getByRole('button', {name: 'Retry queued work'}).click();
  await options.getByText('Last capture saved to Google Docs.').waitFor();
  assert.equal(await options.locator('#capture-result').innerText(), '');
  const calls = await worker.evaluate(() => fixture.calls);
  assert.deepEqual(calls.map(call => call.kind), ['Gemini', 'GET', 'GET', 'POST', 'GET', 'POST']);
  const failed = calls[3].body;
  const saved = calls[5].body;
  assert.equal(failed.capture_id, saved.capture_id);
  assert.equal(saved.expression, 'On y va.');
  assert.ok(saved.arabic && saved.english && saved.explanation);
  assert.equal(saved.source.title, 'Sample film');
  assert.ok(saved.source.playback_seconds >= 0);
  assert.equal(new URL(saved.source.page_url).searchParams.get('__vts_7c94e2b1_seek_seconds'),
    String(saved.source.playback_seconds));
  assert.equal(new URL(saved.source.page_url).hash, '#scene');
  assert.equal(await options.locator('#pending-count').textContent(), '0');
  await options.click('#tab-home');
  assert.equal(await options.locator('#capture-panel').isVisible(), false);
  assert.equal(await warning.isVisible(), false);
  // An existing Gemini-only installation has no explicit provider selection.
  await worker.evaluate(() => chrome.storage.local.remove('sceneProvider'));
  await options.reload();
  await options.click('#tab-advanced');
  await options.getByText('Gemini connected.', {exact: true}).waitFor();
  await provider.selectOption('openai');
  await options.getByLabel('OpenAI API key').fill('invalid');
  await options.click('#connect-provider');
  await options.getByText(/OpenAI rejected/).waitFor();
  await options.reload();
  await options.click('#tab-advanced');
  assert.equal(await provider.inputValue(), 'gemini');
  const image = await options.evaluate(() => document.createElement('canvas').toDataURL('image/jpeg'));
  for (const [id, name] of [['openai', 'OpenAI'], ['anthropic', 'Claude']]) {
    await provider.selectOption(id);
    await options.getByLabel(`${name} API key`).fill(`test.${id}`);
    await options.getByRole('button', {name: `Connect ${name}`}).click();
    await options.getByText(`${name} connected.`, {exact: true}).waitFor();
    await options.reload();
    await options.click('#tab-advanced');
    assert.equal(await provider.inputValue(), id);
    await options.getByText(`${name} connected.`, {exact: true}).waitFor();
    for (const input of [{text: 'Salut.'}, {image}]) {
      const {id: jobId} = await worker.evaluate(input => {
        fixture.calls.length = 0;
        return enqueueFixture({input, source: {title: 'Film', playback_seconds: 12}});
      }, input);
      await options.waitForFunction(async id => !(await chrome.storage.local.get(id))[id], `sceneJob:${jobId}`);
      const result = await worker.evaluate(() => fixture.calls);
      assert.deepEqual(result.map(call => call.kind), [name, 'GET', 'POST']);
      assert.equal(result[0].image, Boolean(input.image));
      assert.ok(result[0].required.includes('detected_language'));
      assert.equal(result[2].body.expression, input.text || 'Bonjour.');
      assert.equal(result[2].body.english, 'Hello.');
      assert.equal(result[2].body.source.playback_seconds, 12);
    }
  }
  for (const [id, name] of [['openai', 'OpenAI'], ['gemini', 'Gemini']]) {
    await provider.selectOption(id);
    await options.getByRole('button', {name: `Use saved ${name} key`}).click();
    await options.getByText(`${name} connected.`, {exact: true}).waitFor();
  }
  await provider.selectOption('gemini_paid');
  const model = options.getByLabel('Gemini model ID');
  const paidKey = options.getByLabel('Paid Gemini API key');
  assert.equal(await paidKey.inputValue(), '');
  await paidKey.fill('paid.test');
  await model.fill('gemini-test/../../other?key=bad');
  await options.click('#connect-provider');
  await options.getByText(/Enter a Gemini model ID/).waitFor();
  await model.fill('models/gemini-test-pro');
  await options.click('#connect-provider');
  await options.getByText('Paid Gemini connected: gemini-test-pro.').waitFor();
  await model.fill('gemini-unavailable');
  await options.click('#connect-provider');
  await options.getByText(/Paid Gemini rejected/).waitFor();
  await options.reload();
  await options.click('#tab-advanced');
  assert.equal(await model.inputValue(), 'gemini-test-pro');
  await model.fill('gemini-test-flash');
  await options.getByRole('button', {name: 'Test and save model'}).click();
  await options.getByText('Paid Gemini connected: gemini-test-flash.').waitFor();
  const captureWith = async input => {
    const {id} = await worker.evaluate(input => {
      fixture.calls.length = 0;
      return enqueueFixture({input, source: {title: 'Film', playback_seconds: 12}});
    }, input);
    await options.waitForFunction(async key => !(await chrome.storage.local.get(key))[key], `sceneJob:${id}`);
    return worker.evaluate(() => fixture.calls.map(({kind}) => kind));
  };
  assert.deepEqual(await captureWith({image}), ['Paid Gemini', 'GET', 'POST']);
  assert.equal(await worker.evaluate(() => fixture.calls[0].path), '/v1beta/models/gemini-test-flash:generateContent');
  await provider.selectOption('codex');
  await options.evaluate(() => { chrome.permissions.request = async () => true; });
  await worker.evaluate(() => {
    chrome.permissions.contains = async () => true;
    chrome.runtime.connectNative = () => {
      let reply;
      return {
        onDisconnect: {addListener() {}}, disconnect() {},
        onMessage: {addListener(listener) { reply = listener; }},
        postMessage(request) {
          if (request.operation === 'check_codex') return reply({ok: true});
          if (request.operation !== 'translate_codex' || Object.keys(request).sort().join() !== 'input,languages,operation') {
            throw new Error('Unexpected data sent to the companion');
          }
          fixture.calls.push({kind: request.input.image ? 'Codex image' : 'Codex text'});
          reply({ok: true, row: {found: true, expression: 'Salut.', arabic: 'مرحبا',
            english: 'Hi!', explanation: 'Salutation.', detected_language: 'fr'}});
        }
      };
    };
  });
  await options.click('#connect-provider');
  await options.getByText('Codex connected.', {exact: true}).waitFor();
  await options.reload();
  await options.click('#tab-advanced');
  assert.equal(await provider.inputValue(), 'codex');
  assert.deepEqual(await captureWith({text: 'Salut.'}), ['Codex text', 'GET', 'POST']);
  assert.deepEqual(await captureWith({image}), ['Codex image', 'GET', 'POST']);
  await provider.selectOption('gemini');
  await options.getByRole('button', {name: 'Use saved Gemini key'}).click();
  await options.getByText('Gemini connected.', {exact: true}).waitFor();
  assert.deepEqual(await captureWith({text: 'Bonjour.'}), ['Gemini', 'GET', 'POST']);
  console.log('Browser edition: free and custom Gemini, Codex, OpenAI, Claude, vision, key isolation, retries and timestamped saves passed.');
} finally {
  await context?.close();
  server.close();
  await rm(root, {recursive: true, force: true});
}
