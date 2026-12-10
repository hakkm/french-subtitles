import {cp, mkdir, readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const modules = path.join(root, 'node_modules');
const vendor = path.join(root, 'extension/vendor');
await mkdir(path.join(vendor, 'core'), {recursive: true});
await mkdir(path.join(vendor, 'lang'), {recursive: true});
for (const name of ['tesseract.min.js', 'worker.min.js']) {
  await cp(path.join(modules, 'tesseract.js/dist', name), path.join(vendor, name));
}
const core = path.join(modules, 'tesseract.js-core');
for (const name of await readdir(core)) {
  if (name.endsWith('.wasm.js') || name.endsWith('.wasm')) {
    await cp(path.join(core, name), path.join(vendor, 'core', name));
  }
}
for (const [pkg, file] of [['fra', 'fra.traineddata.gz'], ['eng', 'eng.traineddata.gz']]) {
  await cp(path.join(modules, `@tesseract.js-data/${pkg}/4.0.0_best_int`, file),
    path.join(vendor, 'lang', file));
}
await cp(path.join(modules, 'tesseract.js/LICENSE.md'), path.join(vendor, 'Tesseract-LICENSE.md'));
await cp(path.join(core, 'LICENSE'), path.join(vendor, 'Tesseract-core-LICENSE'));
