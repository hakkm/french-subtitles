import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import './build-extension.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = path.join(root, 'extension');
const output = path.join(root, 'dist', 'scene-capture-cws');
const zipPath = path.join(root, 'dist', 'scene-capture-cws.zip');
const noGoogle = process.argv.includes('--no-google');

async function resolveWebClientId() {
  if (noGoogle) return '';
  const fromEnv = process.env.SCENE_BROWSER_GOOGLE_WEB_CLIENT_ID?.trim();
  if (fromEnv) return fromEnv;
  try {
    const existing = await readFile(
      path.join(root, 'dist', 'french-scene-capture-browser-google', 'browser-google-config.js'),
      'utf8'
    );
    const match = existing.match(/googleWebClientId\s*=\s*(['"])([^'"]+)\1/);
    return match?.[2]?.trim() || '';
  } catch {
    return '';
  }
}

const webClientId = await resolveWebClientId();
if (!noGoogle) {
  if (!webClientId) {
    throw new Error(
      'Set SCENE_BROWSER_GOOGLE_WEB_CLIENT_ID (or build with --no-google for manual Docs setup only).'
    );
  }
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(webClientId)) {
    throw new Error('SCENE_BROWSER_GOOGLE_WEB_CLIENT_ID must be a Google Cloud OAuth client ID.');
  }
}

const EXCLUDED_TOP_LEVEL = new Set(['manifest.json', 'README.md', 'package.json']);

await rm(output, {recursive: true, force: true});
await rm(zipPath, {force: true});
await mkdir(output, {recursive: true});

await cp(source, output, {
  recursive: true,
  filter: entry => {
    const rel = path.relative(source, entry);
    if (!rel) return true;
    const top = rel.split(path.sep)[0];
    return !EXCLUDED_TOP_LEVEL.has(top);
  }
});

const manifest = JSON.parse(await readFile(path.join(source, 'manifest.json'), 'utf8'));
manifest.name = 'Scene Capture – Video Subtitle Notes';
manifest.short_name = 'Scene Capture';
manifest.version = '1.2.0';
manifest.description =
  'Capture video subtitles or scene text, translate with AI, and save timestamped notes to your own Google Docs.';
delete manifest.key;
delete manifest.oauth2;

manifest.permissions = manifest.permissions.filter(p => p !== 'nativeMessaging');
if (!manifest.permissions.includes('alarms')) manifest.permissions.push('alarms');
manifest.optional_permissions = ['nativeMessaging'];

const receiverPath = path.join(output, 'google-receiver.gs');
if (webClientId) {
  if (!manifest.permissions.includes('identity')) manifest.permissions.push('identity');
  await writeFile(
    path.join(output, 'browser-google-config.js'),
    `export const googleWebClientId = ${JSON.stringify(webClientId)};\n`
  );
  await cp(path.join(root, 'GoogleDocs.gs'), receiverPath);
} else {
  await rm(receiverPath, {force: true});
}

await writeFile(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

execFileSync('zip', ['-qr', zipPath, '.'], {cwd: output, stdio: 'inherit'});
console.log(`Built Chrome Web Store package: ${zipPath} (googleSignIn=${Boolean(webClientId)})`);
