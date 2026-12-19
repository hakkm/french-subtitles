import {cp, mkdir, readdir, readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const modules = path.join(root, 'node_modules');
const vendor = path.join(root, 'extension/vendor');

function replaceExact(source, target, replacement, label) {
  if (!source.includes(target)) {
    throw new Error(`Expected Tesseract bundle pattern not found for ${label}.`);
  }
  return source.replaceAll(target, replacement);
}

function sanitizeTesseractMain(source) {
  let out = source;
  // Remove remote jsDelivr fallback URL; callers must pass local workerPath.
  out = replaceExact(
    out,
    'workerPath:"https://cdn.jsdelivr.net/npm/tesseract.js@v".concat(c,"/dist/worker.min.js")',
    'workerPath:""',
    'tesseract.min.js default workerPath CDN URL'
  );
  // Remove dynamic Blob worker + importScripts shim (we always pass workerBlobURL: false).
  out = replaceExact(
    out,
    'if(Blob&&URL&&n){var o=new Blob([\'importScripts("\'.concat(e,\'");\')],{type:"application/javascript"});r=new Worker(URL.createObjectURL(o))}else r=new Worker(e);',
    'r=new Worker(e);',
    'tesseract.min.js Blob importScripts worker shim'
  );
  // Remove Function() fallback for regeneratorRuntime (globalThis is always present in Chrome 109+).
  out = replaceExact(
    out,
    '"object"===("undefined"==typeof globalThis?"undefined":n(globalThis))?globalThis.regeneratorRuntime=o:Function("r","regeneratorRuntime = r")(o)',
    'globalThis.regeneratorRuntime=o',
    'tesseract.min.js regeneratorRuntime Function fallback'
  );
  return out;
}

function sanitizeTesseractWorker(source) {
  let out = source;
  // Remove remote jsDelivr tesseract.js-core URL and replace dynamic importScripts(c)
  // with static literal local relative paths inside extension/vendor/core/.
  out = replaceExact(
    out,
    'if(h="loading tesseract core",u.progress({status:h,progress:0}),"js"!==(f=o||"https://cdn.jsdelivr.net/npm/tesseract.js-core@v".concat(s.substring(1))).slice(-2)){t.next=8;break}c=f,t.next=12;break;case 8:return t.next=10,a();case 10:l=t.sent,c="".concat(f.replace(/\\/$/,""),l?e?"/tesseract-core-simd-lstm.wasm.js":"/tesseract-core-simd.wasm.js":e?"/tesseract-core-lstm.wasm.js":"/tesseract-core.wasm.js");case 12:if(r.g.importScripts(c),',
    'h="loading tesseract core",u.progress({status:h,progress:0});case 8:return t.next=10,a();case 10:l=t.sent,l?e?importScripts("./core/tesseract-core-simd-lstm.wasm.js"):importScripts("./core/tesseract-core-simd.wasm.js"):e?importScripts("./core/tesseract-core-lstm.wasm.js"):importScripts("./core/tesseract-core.wasm.js");case 12:if(',
    'worker.min.js core CDN URL and dynamic importScripts'
  );
  // Remove remote jsDelivr traineddata CDN fallback URL; require local langPath.
  out = replaceExact(
    out,
    'b=s||"https://cdn.jsdelivr.net/npm/@tesseract.js-data/".concat(i,m?"/4.0.0_best_int":"/4.0.0")',
    'b=s||""',
    'worker.min.js langPath CDN URL'
  );
  // Remove Function() fallback for regeneratorRuntime.
  out = replaceExact(
    out,
    '"object"===("undefined"==typeof globalThis?"undefined":n(globalThis))?globalThis.regeneratorRuntime=i:Function("r","regeneratorRuntime = r")(i)',
    'globalThis.regeneratorRuntime=i',
    'worker.min.js regeneratorRuntime Function fallback'
  );
  // Remove webpack new Function("return this")() globalThis shim.
  out = replaceExact(
    out,
    'r.g=function(){if("object"==typeof globalThis)return globalThis;try{return this||new Function("return this")()}catch(t){if("object"==typeof window)return window}}()',
    'r.g=globalThis',
    'worker.min.js webpack new Function globalThis shim'
  );
  return out;
}

await mkdir(path.join(vendor, 'core'), {recursive: true});
await mkdir(path.join(vendor, 'lang'), {recursive: true});

const rawMain = await readFile(path.join(modules, 'tesseract.js/dist/tesseract.min.js'), 'utf8');
await writeFile(path.join(vendor, 'tesseract.min.js'), sanitizeTesseractMain(rawMain), 'utf8');

const rawWorker = await readFile(path.join(modules, 'tesseract.js/dist/worker.min.js'), 'utf8');
await writeFile(path.join(vendor, 'worker.min.js'), sanitizeTesseractWorker(rawWorker), 'utf8');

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
