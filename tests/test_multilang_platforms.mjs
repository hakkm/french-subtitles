import assert from 'node:assert/strict';
import http from 'node:http';
import {appendFile, cp, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const extensionPath = path.join(root, 'dist/french-scene-capture-browser');
const executable = process.argv.includes('--brave') ? '/usr/bin/brave-browser'
  : process.argv.includes('--chrome') ? '/usr/bin/google-chrome'
  : undefined;
const browserLabel = process.argv.includes('--brave') ? 'Brave'
  : process.argv.includes('--chrome') ? 'Chrome' : 'Chromium';

const pages = {
  '/youtube': `<!doctype html><title>YouTube English Clip</title>
    <div class="html5-video-player">
      <video id="v" width="640" height="360" style="width:640px;height:360px;background:#111"></video>
      <div class="ytp-caption-segment">Break a leg tonight!</div>
    </div>`,
  '/netflix': `<!doctype html><title>Netflix Spanish Drama</title>
    <video id="v" width="640" height="360" style="width:640px;height:360px;background:#111"></video>
    <div class="player-timedtext-text-container">¡Mucho gusto!</div>`,
  '/prime': `<!doctype html><title>Prime Video Series</title>
    <video id="v" width="640" height="360" style="width:640px;height:360px;background:#111"></video>
    <div class="atvwebplayersdk-captions-text">Piece of cake.</div>`,
  '/german': `<!doctype html><title>German Film</title>
    <div class="html5-video-player">
      <video id="v" width="640" height="360" style="width:640px;height:360px;background:#111"></video>
      <div class="ytp-caption-segment">Guten Tag!</div>
    </div>`,
  '/italian': `<!doctype html><title>Italian Film</title>
    <div class="html5-video-player">
      <video id="v" width="640" height="360" style="width:640px;height:360px;background:#111"></video>
      <div class="ytp-caption-segment">Ciao bella!</div>
    </div>`,
  '/japanese': `<!doctype html><title>Japanese Anime</title>
    <div class="html5-video-player">
      <video id="v" width="640" height="360" style="width:640px;height:360px;background:#111"></video>
      <div class="ytp-caption-segment">お疲れ様です</div>
    </div>`,
  '/multitrack': `<!doctype html><title>Bilingual HTML5 Player</title>
    <video id="v" width="640" height="360" muted autoplay style="width:640px;height:360px;background:#111"></video>
    <script>
      const canvas = document.createElement('canvas');
      canvas.width = 640; canvas.height = 360;
      const ctx = canvas.getContext('2d');
      setInterval(() => { ctx.fillStyle = '#222'; ctx.fillRect(0, 0, 640, 360); }, 50);
      const v = document.getElementById('v');
      v.srcObject = canvas.captureStream(15);
      v.play();
      const fr = v.addTextTrack('subtitles', 'French', 'fr');
      fr.mode = 'showing';
      fr.addCue(new VTTCue(0, 60, 'Coup de foudre.'));
      const en = v.addTextTrack('subtitles', 'English', 'en');
      en.mode = 'showing';
      en.addCue(new VTTCue(0, 60, 'Love at first sight.'));
    </script>`,
  '/ocr-english': `<!doctype html><title>Burned-in English Subtitle</title>
    <video id="v" width="960" height="540" autoplay muted playsinline></video>
    <script>
      const canvas = document.createElement('canvas');
      canvas.width = 960; canvas.height = 540;
      const ctx = canvas.getContext('2d');
      function draw() {
        ctx.fillStyle = '#182026';
        ctx.fillRect(0, 0, 960, 540);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 44px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Better late than never', 480, 465);
      }
      draw();
      setInterval(draw, 50);
      const v = document.getElementById('v');
      v.srcObject = canvas.captureStream(15);
      v.play();
    </script>`,
  '/ocr-spanish': `<!doctype html><title>Burned-in Spanish Subtitle</title>
    <video id="v" width="960" height="540" autoplay muted playsinline></video>
    <script>
      const canvas = document.createElement('canvas');
      canvas.width = 960; canvas.height = 540;
      const ctx = canvas.getContext('2d');
      function draw() {
        ctx.fillStyle = '#182026';
        ctx.fillRect(0, 0, 960, 540);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 44px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Más vale tarde que nunca', 480, 465);
      }
      draw();
      setInterval(draw, 50);
      const v = document.getElementById('v');
      v.srcObject = canvas.captureStream(15);
      v.play();
    </script>`
};

const server = http.createServer((req, res) => {
  const html = pages[req.url];
  if (!html) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
  res.end(html);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const work = await mkdtemp(path.join(os.tmpdir(), 'scene-multilang-'));
const tempExt = path.join(work, 'extension');
await cp(extensionPath, tempExt, {recursive: true});
await appendFile(path.join(tempExt, 'background.js'),
  "\nimport {capture} from './capture-background.js';\nglobalThis.captureFixture = capture;\n");
const fixtureManifest = JSON.parse(await readFile(path.join(tempExt, 'manifest.json'), 'utf8'));
fixtureManifest.host_permissions.push('<all_urls>');
await writeFile(path.join(tempExt, 'manifest.json'), JSON.stringify(fixtureManifest));
const launchOptions = executable
  ? {
      headless: false,
      executablePath: executable,
      env: {...process.env, XDG_CONFIG_HOME: work},
      args: [
        '--headless=new',
        `--disable-extensions-except=${tempExt}`,
        `--load-extension=${tempExt}`,
        '--no-sandbox'
      ]
    }
  : {
      channel: 'chromium',
      headless: true,
      env: {...process.env, XDG_CONFIG_HOME: work},
      args: [
        `--disable-extensions-except=${tempExt}`,
        `--load-extension=${tempExt}`,
        '--no-sandbox'
      ]
    };
const context = await chromium.launchPersistentContext(path.join(work, 'profile'), launchOptions);

try {
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent('serviceworker');
  const extensionId = new URL(worker.url()).host;

  let receiverLayout = 7;
  const geminiCalls = [];
  const receiverPosts = [];

  await context.route('https://generativelanguage.googleapis.com/**', async route => {
    const body = JSON.parse(route.request().postData());
    const parts = body.contents[0].parts;
    const schema = body.generationConfig.responseJsonSchema;
    const hasImage = parts.some(p => p.inlineData);
    geminiCalls.push({prompt: parts[0].text, hasImage, required: schema.required});
    const prompt = parts[0].text;
    const required = schema.required.filter(k => k !== 'found' && k !== 'detected_language');
    let reply;
    if (prompt.includes('お疲れ様です')) {
      reply = {found: true, detected_language: 'ja', expression: 'お疲れ様です', target1: 'يعطيك العافية', explanation: 'Polite Japanese expression of appreciation.'};
    } else if (prompt.includes('Guten Tag!')) {
      reply = required.includes('explanation')
        ? {found: true, detected_language: 'de', expression: 'Guten Tag!', target1: 'مرحباً!', explanation: 'German greeting.'}
        : {found: true, detected_language: 'de', expression: 'Guten Tag!', target1: 'Good day!'};
    } else if (prompt.includes('Ciao bella!')) {
      reply = required.includes('explanation')
        ? {found: true, detected_language: 'it', expression: 'Ciao bella!', target1: 'مرحباً يا جميلة!', explanation: 'Italian greeting.'}
        : {found: true, detected_language: 'it', expression: 'Ciao bella!', target1: 'Hello beautiful!'};
    } else if (prompt.includes('¡Mucho gusto!')) {
      reply = required.includes('explanation')
        ? {found: true, detected_language: 'es', expression: '¡Mucho gusto!', target1: 'تشرفت بمعرفتك!', explanation: 'Spanish greeting.'}
        : {found: true, detected_language: 'es', expression: '¡Mucho gusto!', target1: 'Nice to meet you!'};
    } else if (required.includes('explanation') && !required.includes('target2')) {
      reply = {found: true, detected_language: 'en', expression: 'Break a leg tonight!', target1: 'حظاً موفقاً الليلة!',
        explanation: 'An idiom wishing good luck before a performance.'};
    } else if (required.length === 2 && required.includes('target1')) {
      reply = {found: true, detected_language: 'es', expression: hasImage ? 'Más vale tarde que nunca' : '¡Mucho gusto!',
        target1: hasImage ? 'Better late than never' : 'Nice to meet you!'};
    } else {
      reply = {found: true, expression: 'Hello.', target1: 'مرحباً.', target2: 'Hello.', explanation: 'Greeting.'};
    }
    await route.fulfill({status: 200, contentType: 'application/json',
      body: JSON.stringify({candidates: [{content: {parts: [{text: JSON.stringify(reply)}]}}]})});
  });

  const createdDocs = [];
  let multiDocEnabled = false;
  await context.route('https://script.google.com/macros/s/*/exec', async route => {
    const endpoint = route.request().url();
    if (route.request().method() === 'GET') {
      await route.fulfill({status: 200, contentType: 'application/json',
        body: JSON.stringify({ok: true, service: 'french-text-capture', schema_version: 2,
          layout_version: receiverLayout, connection_check: true, flexible_columns: true,
          multi_doc: multiDocEnabled})});
      return;
    }
    const body = JSON.parse(route.request().postData());
    if (body.check_connection) {
      await route.fulfill({status: 200, contentType: 'application/json',
        body: JSON.stringify({ok: true, schema_version: 2, layout_version: receiverLayout, multi_doc: multiDocEnabled})});
      return;
    }
    if (body.create_doc) {
      const id = `auto-doc-${createdDocs.length + 1}`;
      createdDocs.push({id, title: body.title, endpoint});
      await route.fulfill({status: 200, contentType: 'application/json',
        body: JSON.stringify({ok: true, schema_version: 2, layout_version: receiverLayout,
          document_id: id, document_url: `https://docs.google.com/document/d/${id}/edit`})});
      return;
    }
    receiverPosts.push({...body, _endpoint: endpoint});
    await route.fulfill({status: 200, contentType: 'application/json',
      body: JSON.stringify({ok: true, duplicate: false, schema_version: 2, layout_version: receiverLayout})});
  });

  // 1. Configure English -> Arabic + English explanation in Options UI
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.getByText('Browser-only capture', {exact: true}).waitFor();
  await options.selectOption('#lang-source', 'en');
  await options.selectOption('#lang-target1', 'ar');
  await options.selectOption('#lang-target2', '');
  await options.selectOption('#lang-explanation', 'en');
  const preview = await options.textContent('#lang-preview');
  assert(preview.includes('English expression | الترجمة العربية | Explanation in English'), preview);
  assert(preview.includes('Local OCR (English)'), preview);
  assert.equal(await options.inputValue('#doc-name'), 'English expressions (Arabic · English)');
  await options.click('#save-languages');
  await options.waitForFunction(() => document.getElementById('languages-result').textContent.includes('saved'));

  // Connect Gemini
  await options.fill('#gemini-key', 'test-gemini-key');
  await options.click('#connect-provider');
  await options.waitForFunction(() => document.getElementById('provider-result').textContent.includes('connected'));

  // Verify layout-6 receiver is rejected for custom English -> Arabic + English config
  receiverLayout = 6;
  await options.fill('#deployment', 'https://script.google.com/macros/s/test-multilang/exec');
  await options.fill('#write-token', 't'.repeat(40));
  await options.click('#google-form button[type="submit"]');
  await options.waitForFunction(() => document.getElementById('google-result').textContent.includes('layout 7'));

  // Upgrade receiver to layout 7 and connect
  receiverLayout = 7;
  await options.fill('#write-token', 't'.repeat(40));
  await options.click('#google-form button[type="submit"]');
  await options.waitForFunction(() => document.getElementById('google-result').textContent.includes('verified'));

  async function capturePage(urlPath) {
    const page = await context.newPage();
    await page.goto(base + urlPath);
    if (urlPath.startsWith('/ocr-') || urlPath === '/multitrack') {
      await page.waitForFunction(() => {
        const v = document.getElementById('v');
        return v.readyState >= 2 && v.videoWidth > 0 && v.currentTime > 0.1;
      });
    }
    const beforePosts = receiverPosts.length;
    await worker.evaluate(async url => {
      const [tab] = await chrome.tabs.query({url});
      return globalThis.captureFixture(tab);
    }, base + urlPath);
    const deadline = Date.now() + 20000;
    while (receiverPosts.length === beforePosts && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 150));
    }
    await page.close();
    assert.equal(receiverPosts.length, beforePosts + 1, `Expected capture upload for ${urlPath}`);
    return receiverPosts[receiverPosts.length - 1];
  }

  // 2. YouTube caption capture (English -> Arabic + English explanation)
  const ytPost = await capturePage('/youtube');
  assert.equal(ytPost.expression, 'Break a leg tonight!');
  assert.equal(ytPost.details.length, 2);
  assert.deepEqual(ytPost.headers, ['English expression', 'الترجمة العربية', 'Explanation in English']);
  assert.deepEqual(ytPost.column_rtl, [false, true, false]);
  assert.equal(ytPost.source_locale, 'en');

  // 3. Prime Video caption overlay capture
  const primePost = await capturePage('/prime');
  assert.equal(primePost.expression, 'Piece of cake.');

  // 4. Multi-track HTML5 video picks English track when source=en
  const multiEn = await capturePage('/multitrack');
  assert.equal(multiEn.expression, 'Love at first sight.');

  // 5. Burned-in English subtitle runs local English OCR (no image sent to Gemini)
  const beforeOcrCalls = geminiCalls.length;
  const ocrEnPost = await capturePage('/ocr-english');
  assert(ocrEnPost.expression.toLowerCase().includes('better late'), ocrEnPost.expression);
  assert.equal(geminiCalls[beforeOcrCalls].hasImage, false, 'English burned-in subtitle should use bundled eng OCR');

  // 6. Add a SECOND config row (Spanish -> English only) via "+ New language config" and connect a second Doc!
  await options.click('#new-config-btn');
  await options.selectOption('#lang-source', 'es');
  await options.selectOption('#lang-target1', 'en');
  await options.selectOption('#lang-target2', '');
  await options.selectOption('#lang-explanation', '');
  assert.equal(await options.inputValue('#doc-name'), 'Spanish expressions (English)');
  await options.click('#save-languages');
  await options.waitForFunction(() => document.querySelectorAll('#configs-body tr').length === 2);

  // Connect a second Google Doc for the Spanish config row and verify table shows both configs & Docs
  await options.fill('#deployment', 'https://script.google.com/macros/s/test-spanish/exec');
  await options.fill('#write-token', 's'.repeat(40));
  await options.click('#google-form button[type="submit"]');
  await options.waitForFunction(() => document.getElementById('active-doc').options.length === 2);
  const tableRows = await options.locator('#configs-body tr').allTextContents();
  assert.equal(tableRows.length, 2);
  assert(tableRows[0].includes('English → Arabic') && tableRows[0].includes('English expressions (Arabic · English)'), tableRows[0]);
  assert(tableRows[1].includes('Spanish → English') && tableRows[1].includes('Spanish expressions (English)'), tableRows[1]);

  // 7. Netflix caption overlay capture (Spanish -> English, 1 detail column -> routed to Spanish Doc!)
  const nfPost = await capturePage('/netflix');
  assert.equal(nfPost.expression, '¡Mucho gusto!');
  assert.equal(nfPost.details.length, 1);
  assert.equal(nfPost._endpoint, 'https://script.google.com/macros/s/test-spanish/exec');
  assert.deepEqual(nfPost.headers, ['Spanish expression', 'English translation']);
  assert.deepEqual(nfPost.column_rtl, [false, false]);

  // 8. Burned-in Spanish subtitle skips local OCR and sends cropped frame to Gemini vision
  const beforeEsCalls = geminiCalls.length;
  const esVisionPost = await capturePage('/ocr-spanish');
  assert.equal(geminiCalls[beforeEsCalls].hasImage, true, 'Non-bundled language should send cropped frame directly to AI vision');
  assert.equal(esVisionPost.expression, 'Más vale tarde que nunca');
  assert.equal(esVisionPost.details.length, 1);

  // 9. Switch back to the first English config row by clicking "Use" in the configs table
  await options.locator('#configs-body tr').first().getByRole('button', {name: 'Use'}).click();
  await options.waitForFunction(() => document.getElementById('lang-source').value === 'en');
  const ytAgain = await capturePage('/youtube');
  assert.equal(ytAgain._endpoint, 'https://script.google.com/macros/s/test-multilang/exec');

  // 10. Automatic document selection: Spanish subtitle captured while English is active auto-routes to Spanish Doc!
  const autoEsPost = await capturePage('/netflix');
  assert.equal(autoEsPost._endpoint, 'https://script.google.com/macros/s/test-spanish/exec');
  assert.equal(autoEsPost.expression, '¡Mucho gusto!');
  assert.equal(autoEsPost.details.length, 1);

  // 11. Unconfigured language (German): held in needs_doc, shown in Options, and auto-flushed when German Doc is connected!
  const beforeDePosts = receiverPosts.length;
  const dePage = await context.newPage();
  await dePage.goto(base + '/german', {waitUntil: 'load'});
  await worker.evaluate(async url => {
    const [tab] = await chrome.tabs.query({url});
    return globalThis.captureFixture(tab);
  }, base + '/german');
  await options.waitForSelector('#waiting-docs:not([hidden]) [data-waiting-lang="de"]');
  assert.equal(receiverPosts.length, beforeDePosts, 'German capture must not upload to wrong Doc');
  assert.equal(await options.textContent('#needs-doc-count'), '1');
  await dePage.close();

  // Click "Create German workspace" -> prefills source=de, then connect German Doc -> waiting German capture auto-uploads!
  await options.locator('[data-waiting-lang="de"]').getByRole('button', {name: 'Create German notebook'}).click();
  assert.equal(await options.inputValue('#lang-source'), 'de');
  await options.fill('#deployment', 'https://script.google.com/macros/s/test-german/exec');
  await options.fill('#write-token', 'g'.repeat(40));
  await options.click('#google-form button[type="submit"]');
  const deDeadline = Date.now() + 20000;
  while (receiverPosts.length === beforeDePosts && Date.now() < deDeadline) {
    await new Promise(r => setTimeout(r, 150));
  }
  assert.equal(receiverPosts.length, beforeDePosts + 1);
  assert.equal(receiverPosts[receiverPosts.length - 1]._endpoint, 'https://script.google.com/macros/s/test-german/exec');
  assert.equal(receiverPosts[receiverPosts.length - 1].expression, 'Guten Tag!');
  await options.waitForSelector('#waiting-docs', {state: 'hidden'});

  // 12. Unconfigured language (Italian): assign to existing Doc via "Save to Doc"
  const beforeItPosts = receiverPosts.length;
  const itPage = await context.newPage();
  await itPage.goto(base + '/italian', {waitUntil: 'load'});
  await worker.evaluate(async url => {
    const [tab] = await chrome.tabs.query({url});
    return globalThis.captureFixture(tab);
  }, base + '/italian');
  await options.waitForSelector('#waiting-docs:not([hidden]) [data-waiting-lang="it"]');
  await itPage.close();
  await options.locator('[data-waiting-lang="it"]').getByRole('button', {name: 'Save to Doc'}).click();
  const itDeadline = Date.now() + 20000;
  while (receiverPosts.length === beforeItPosts && Date.now() < itDeadline) {
    await new Promise(r => setTimeout(r, 150));
  }
  assert.equal(receiverPosts.length, beforeItPosts + 1);
  assert.equal(receiverPosts[receiverPosts.length - 1].expression, 'Ciao bella!');
  await options.waitForSelector('#waiting-docs', {state: 'hidden'});

  // 13. Auto-create dedicated Docs (ON by default): with multi_doc receiver, Japanese auto-creates a dedicated Doc & saves!
  assert.equal(await options.isChecked('#opt-auto-detect'), true);
  assert.equal(await options.isChecked('#opt-auto-create'), true);
  multiDocEnabled = true;
  const jaPost = await capturePage('/japanese');
  assert.equal(createdDocs.length, 1);
  assert(createdDocs[0].title.includes('Japanese'), createdDocs[0].title);
  assert.equal(jaPost.document_id, 'auto-doc-1');
  assert.equal(jaPost.expression, 'お疲れ様です');

  // 14. Auto-detect OFF: disables Auto-create and routes Spanish to the currently active workspace (German) instead of Spanish Doc
  await options.uncheck('#opt-auto-detect');
  await options.waitForFunction(() => document.getElementById('opt-auto-create').disabled === true);
  const noAutoPost = await capturePage('/netflix');
  assert.equal(noAutoPost._endpoint, 'https://script.google.com/macros/s/test-german/exec');

  console.log(`${browserLabel}: multi-language (1/2-col), auto-detect + auto-create toggles, needs-doc waiting queue & resolution, configs-to-Docs table, YouTube/Netflix/Prime/HTML5 multi-track, bundled English OCR, and vision fallback passed.`);
} finally {
  await context.close();
  server.close();
  await rm(work, {recursive: true, force: true});
}
