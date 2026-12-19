import {cp, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises';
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

const EXCLUDED_TOP_LEVEL = new Set(['manifest.json', 'README.md', 'package.json', 'codex.html', 'codex.js']);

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
manifest.version = '1.2.1';
manifest.description =
  'Capture video subtitles or scene text, translate with AI, and save timestamped notes to your own Google Docs.';
delete manifest.key;
delete manifest.oauth2;

manifest.permissions = manifest.permissions.filter(p => p !== 'nativeMessaging');
if (!manifest.permissions.includes('alarms')) manifest.permissions.push('alarms');
delete manifest.optional_permissions;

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

async function walk(dir) {
  const entries = await readdir(dir, {withFileTypes: true});
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else files.push(full);
  }
  return files;
}

const ALLOWED_IMPORT_SCRIPTS = new Set([
  '"./core/tesseract-core-simd-lstm.wasm.js"',
  '"./core/tesseract-core-simd.wasm.js"',
  '"./core/tesseract-core-lstm.wasm.js"',
  '"./core/tesseract-core.wasm.js"'
]);

const FORBIDDEN_PATTERNS = [
  {name: 'remote CDN/script host', regex: /(?:cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|raw\.githubusercontent\.com|tessdata\.projectnaptha\.com)/i},
  {name: 'eval() call', regex: /\beval\s*\(/},
  {name: 'new Function()', regex: /\bnew\s+Function\b/},
  {name: 'Function() constructor', regex: /(?<![\w.$])Function\s*\(/},
  {name: 'Blob importScripts worker', regex: /new\s+Blob\s*\([^)]*importScripts/},
  {name: 'dynamic import()', regex: /\bimport\s*\(/},
  {name: 'remote script tag', regex: /<script[^>]+src\s*=\s*["']https?:/i}
];

const violations = [];
if (manifest.permissions?.includes('nativeMessaging') || manifest.optional_permissions?.includes('nativeMessaging')) {
  violations.push('manifest.json: nativeMessaging must not be declared in CWS build');
}
for (const file of await walk(output)) {
  if (!/\.(?:js|mjs|html|json)$/i.test(file)) continue;
  const rel = path.relative(output, file);
  const content = await readFile(file, 'utf8');
  for (const rule of FORBIDDEN_PATTERNS) {
    const match = rule.regex.exec(content);
    if (match) {
      violations.push(`${rel}: forbidden ${rule.name} (${match[0].slice(0, 80)})`);
    }
  }
  for (const match of content.matchAll(/\bimportScripts\s*\(([^)]*)\)/g)) {
    const arg = match[1].trim();
    if (!ALLOWED_IMPORT_SCRIPTS.has(arg)) {
      violations.push(`${rel}: non-allowlisted importScripts(${arg})`);
    }
  }
}
if (violations.length) {
  throw new Error(`MV3 compliance audit failed:\n- ${violations.join('\n- ')}`);
}

execFileSync('zip', ['-qr', zipPath, '.'], {cwd: output, stdio: 'inherit'});
console.log(`Built Chrome Web Store package: ${zipPath} (version=${manifest.version}, googleSignIn=${Boolean(webClientId)}, mv3Audit=PASS)`);
