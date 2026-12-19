import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import './build-extension.mjs';
import {googleScopes} from '../extension/browser-google-scopes.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = path.join(root, 'extension');
const clientId = process.env.SCENE_BROWSER_GOOGLE_CLIENT_ID?.trim();
const webClientId = process.env.SCENE_BROWSER_GOOGLE_WEB_CLIENT_ID?.trim();
for (const id of [clientId, webClientId]) {
  if (id && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) {
    throw new Error('Use a Google Cloud OAuth client ID.');
  }
}
const googleEnabled = Boolean(clientId || webClientId);
const packageName = googleEnabled ? 'french-scene-capture-browser-google' : 'french-scene-capture-browser';
const output = path.join(root, 'dist', packageName);
const EXCLUDED_TOP_LEVEL = new Set(['manifest.json', 'codex.html', 'codex.js']);
await rm(output, {recursive: true, force: true});
await mkdir(output, {recursive: true});
await cp(source, output, {
  recursive: true,
  filter: entry => {
    const rel = path.relative(source, entry);
    if (!rel) return true;
    return !EXCLUDED_TOP_LEVEL.has(rel.split(path.sep)[0]);
  }
});
const manifest = JSON.parse(await readFile(path.join(source, 'manifest.json'), 'utf8'));
manifest.name = googleEnabled ? 'French Scene Capture · Google Sign-in' : 'French Scene Capture · Browser Edition';
manifest.description = 'Capture video text, translate with Gemini, OpenAI, or Claude API keys, and save to Google Docs.';
delete manifest.key;
manifest.permissions = manifest.permissions.filter(permission => permission !== 'nativeMessaging');
manifest.permissions.push('alarms');
delete manifest.optional_permissions;
const receiverPath = path.join(output, 'google-receiver.gs');
if (googleEnabled) {
  manifest.key = (await readFile(path.join(root, 'tools/browser-oauth-public-key.txt'), 'utf8')).trim();
  manifest.permissions.push('identity');
  if (clientId) manifest.oauth2 = {client_id: clientId, scopes: googleScopes};
  if (webClientId) await writeFile(path.join(output, 'browser-google-config.js'),
    `export const googleWebClientId = ${JSON.stringify(webClientId)};\n`);
  await cp(path.join(root, 'GoogleDocs.gs'), receiverPath);
} else {
  await rm(receiverPath, {force: true});
}
await writeFile(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
