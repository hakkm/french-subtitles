import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';

const profile = await mkdtemp(path.join(os.tmpdir(), 'scene-google-flow-'));
const brave = process.argv.includes('--brave');
const web = process.argv.includes('--web');
let context;
try {
  const extension = path.resolve('dist/french-scene-capture-browser-google');
  context = await chromium.launchPersistentContext(profile, {
    ...(brave ? {executablePath: '/usr/bin/brave-browser'} : {channel: 'chromium'}), headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await worker.evaluate(() => {
    const manifest = chrome.runtime.getManifest();
    if (!manifest.permissions.includes('identity') || manifest.permissions.includes('nativeMessaging')) {
      throw new Error('Wrong build variant');
    }
    globalThis.fixture = {calls: [], authorizedScript: false, manifest: null, manual: crypto.randomUUID()};
    const localFetch = fetch;
    globalThis.fetch = async (url, options = {}) => {
      const uri = new URL(url);
      const method = options.method || 'GET';
      if (uri.protocol === 'chrome-extension:') return localFetch(url, options);
      let body;
      if (options.body) body = JSON.parse(options.body);
      if (uri.hostname === 'generativelanguage.googleapis.com') {
        const key = options.headers['x-goog-api-key'];
        if (options.headers.Authorization || key !== fixture.manual) return new Response('', {status: 401});
        const row = {found: true, expression: 'Bonjour.', arabic: 'مرحبا', english: 'Hello.', explanation: 'Salutation.'};
        return Response.json({candidates: [{content: {parts: [{text: JSON.stringify(row)}]}}]});
      }
      if (uri.hostname.endsWith('.googleapis.com') && options.headers.Authorization !== 'Bearer mock-oauth') {
        throw new Error('OAuth credential missing.');
      }
      if (uri.hostname === 'docs.googleapis.com') {
        fixture.calls.push('docs');
        return Response.json({documentId: 'synthetic-doc'});
      }
      if (uri.hostname === 'script.googleapis.com') {
        if (method === 'PUT') {
          fixture.calls.push('content');
          fixture.manifest = JSON.parse(body.files[0].source);
          if (!body.files[1].source.includes('const DOCUMENT_ID = "synthetic-doc";')) {
            throw new Error('Script source lacks the new document ID.');
          }
          return Response.json({});
        }
        if (uri.pathname.endsWith('/versions')) {
          fixture.calls.push('version');
          return Response.json({versionNumber: 1});
        }
        if (uri.pathname.endsWith('/deployments')) {
          fixture.calls.push('deploy');
          return Response.json({entryPoints: [{entryPointType: 'WEB_APP',
            webApp: {url: 'https://script.google.com/macros/s/synthetic-receiver/exec'}}]});
        }
        if (body.parentId !== 'synthetic-doc') throw new Error('Unbound script request.');
        fixture.calls.push('project');
        return Response.json({scriptId: 'synthetic-script'});
      }
      if (uri.hostname !== 'script.google.com') throw new Error('Unexpected API destination.');
      if (method === 'POST' && body.capture_id) {
        if (fixture.calls.at(-1) !== 'GET' || body.expression !== 'Bonjour.' || body.english !== 'Hello.') {
          throw new Error('Invalid capture or missing receiver check.');
        }
        fixture.calls.push('capture');
        return Response.json({ok: true, service: 'french-text-capture', schema_version: 2, layout_version: 6});
      }
      if (method === 'POST' && (!body.check_connection || body.token?.length !== 64)) {
        throw new Error('Expected a write-token connection check.');
      }
      fixture.calls.push(method);
      if (!fixture.authorizedScript) return new Response('', {status: 403});
      return Response.json({ok: true, service: 'french-text-capture', schema_version: 2,
        layout_version: 6, connection_check: true});
    };
  });

  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(new URL('options.html', worker.url()).href);
  await page.evaluate(async web => {
    const {googleWebClientId} = await import('./browser-google-config.js');
    globalThis.rejectOAuth = true;
    globalThis.consentRequests = [];
    const checkConsent = (interactive, scopes) => {
      if (!interactive || !navigator.userActivation.isActive) throw new Error('Expected user-initiated consent.');
      consentRequests.push(scopes);
    };
    if (web) {
      chrome.identity.launchWebAuthFlow = async ({url, interactive}) => {
        const request = new URL(url);
        const params = request.searchParams;
        const granted = params.get('scope').split(' ');
        checkConsent(interactive, granted);
        const redirect = chrome.identity.getRedirectURL();
        if (request.origin !== 'https://accounts.google.com' ||
            params.get('redirect_uri') !== redirect || params.get('client_id') !== googleWebClientId ||
            params.get('response_type') !== 'token' || !params.get('state')) throw new Error('Invalid test OAuth request.');
        return redirect + '#' + new URLSearchParams({state: rejectOAuth ? 'stale-state' : params.get('state'),
          token_type: 'Bearer', access_token: 'mock-oauth', scope: granted.join(' ')});
      };
    } else {
      chrome.identity.getAuthToken = async ({interactive, scopes}) => {
        checkConsent(interactive, scopes);
        if (rejectOAuth) throw new Error('OAuth2 request failed: invalid_client');
        return {token: 'mock-oauth', grantedScopes: scopes};
      };
    }
  }, web);
  await page.click('#save-languages');
  const studio = page.getByRole('link', {name: 'Open Google AI Studio'});
  await studio.waitFor();
  assert.equal(await studio.getAttribute('href'), 'https://aistudio.google.com/api-keys');
  assert.equal(await studio.getAttribute('target'), '_blank');
  const key = page.getByLabel('Paste your Gemini API key');
  await key.fill(await worker.evaluate(() => fixture.manual));
  await page.getByRole('button', {name: /^1.*Languages$/}).click();
  await page.getByRole('heading', {name: 'Choose your languages'}).waitFor();
  await page.click('#save-languages');
  // The typed key must survive the round trip without being stored before validation.
  assert.ok(await worker.evaluate(async () => !(await chrome.storage.local.get('sceneGeminiKey')).sceneGeminiKey));
  await page.getByRole('button', {name: 'Connect Gemini'}).click();
  const signIn = page.getByRole('button', {name: 'Sign in with Google'});
  await signIn.waitFor();
  assert.deepEqual(await page.evaluate(() => consentRequests), []);
  await page.getByRole('button', {name: /^2.*Translation$/}).click();
  await page.getByText('Gemini connected.', {exact: true}).waitFor();
  await page.click('#provider-next');
  await signIn.click();
  await page.getByText(web ? /did not match this request/ : /invalid_client/).waitFor();
  assert.deepEqual(await page.evaluate(() => consentRequests), [[
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/script.projects',
    'https://www.googleapis.com/auth/script.deployments'
  ]]);
  assert.deepEqual(await worker.evaluate(() => fixture.calls), []);
  await page.evaluate(() => { globalThis.rejectOAuth = false; });
  await page.getByRole('button', {name: 'Sign in with Google'}).click();
  await page.getByText('Google account connected.', {exact: true}).waitFor();
  const editor = page.getByRole('link', {name: 'Open Apps Script editor'});
  assert.equal(await editor.getAttribute('href'), 'https://script.google.com/home/projects/synthetic-script/edit');
  assert.equal(await editor.getAttribute('target'), '_blank');
  assert.equal(await page.locator('#google-result').innerText(), '');
  assert.ok((await editor.boundingBox()).y < (await page.locator('#provision').boundingBox()).y);
  assert.deepEqual(await worker.evaluate(() => fixture.calls), ['docs', 'project', 'content', 'version', 'deploy', 'GET']);
  assert.deepEqual(await worker.evaluate(() => fixture.manifest.dependencies.enabledAdvancedServices),
    [{userSymbol: 'Docs', serviceId: 'docs', version: 'v1'}]);

  await page.reload();
  await editor.waitFor();
  await worker.evaluate(() => { fixture.authorizedScript = true; });
  await page.getByRole('button', {name: 'Resume Google setup'}).click();
  await page.getByText('Google Docs connected.', {exact: true}).waitFor();
  await page.getByRole('link', {name: 'Open Google Doc'}).waitFor();
  assert.deepEqual(await worker.evaluate(() => fixture.calls),
    ['docs', 'project', 'content', 'version', 'deploy', 'GET', 'GET', 'POST']);
  assert.ok(await worker.evaluate(async () => {
    const state = await chrome.storage.local.get(['sceneGoogleDraft', 'sceneDeployment']);
    return !state.sceneGoogleDraft && state.sceneDeployment.documentId === 'synthetic-doc';
  }));
  await worker.evaluate(() => chrome.storage.local.set({'sceneJob:sample': {
    state: 'queued', input: {text: 'Bonjour.'}, source: {title: 'Test film', playback_seconds: 12}
  }}));
  await page.click('#tab-advanced');
  await page.click('#retry');
  await page.getByText('Last capture saved to Google Docs.').waitFor();
  assert.deepEqual(await worker.evaluate(() => fixture.calls.slice(-2)), ['GET', 'capture']);
  console.log('Manual Gemini connection, setup navigation, Docs-only OAuth, resume and capture passed with simulated APIs.');
} finally {
  await context?.close();
  await rm(profile, {recursive: true, force: true});
}
