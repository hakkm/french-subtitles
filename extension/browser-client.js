import {browserOnly} from './capture-client.js';
import {translate} from './browser-gemini.js';
import {docUrl, googleSetupState, provisionGoogle} from './browser-google-setup.js';
import {captureSource, receiverPost, receiverStatus, validateDeployment} from './browser-receiver.js';
import {languageSpec, normalizeLanguages, toUploadPayload} from './languages.js';

const local = chrome.storage.local;
const jobPrefix = 'sceneJob:';
const alarm = 'scene-queue';
let active;
let running;

function sameLanguages(a, b) {
  const x = normalizeLanguages(a);
  const y = normalizeLanguages(b);
  return x.source === y.source && x.target1 === y.target1 &&
    x.target2 === y.target2 && x.explanation === y.explanation;
}

async function loadDocs() {
  const {sceneDocs, sceneActiveDocId, sceneDeployment, sceneLanguages} =
    await local.get(['sceneDocs', 'sceneActiveDocId', 'sceneDeployment', 'sceneLanguages']);
  let docs = Array.isArray(sceneDocs) ? sceneDocs.filter(item => item && item.id && item.endpoint && item.key) : [];
  if (!docs.length && sceneDeployment?.endpoint && sceneDeployment?.key) {
    const languages = normalizeLanguages(sceneDeployment.languages || sceneLanguages);
    docs = [{
      id: sceneDeployment.id || 'default',
      name: sceneDeployment.name || languageSpec(languages).docTitle,
      endpoint: sceneDeployment.endpoint,
      key: sceneDeployment.key,
      documentId: sceneDeployment.documentId || '',
      languages
    }];
  }
  const activeDoc = docs.find(item => item.id === sceneActiveDocId) || docs[0] || null;
  return {docs, activeDoc};
}

function publicDocs(docs) {
  return docs.map(item => ({
    id: item.id,
    name: item.name,
    documentId: item.documentId || '',
    document: docUrl(item.documentId),
    languages: normalizeLanguages(item.languages)
  }));
}

async function jobs() {
  const records = await local.get(null);
  return Object.entries(records).filter(([key]) => key.startsWith(jobPrefix))
    .map(([key, job]) => ({key, job})).sort((a, b) => a.job.created - b.job.created);
}

function runQueue() {
  if (running) return running;
  running = processQueue().catch(() => local.set({sceneUpload: {
    message: 'The capture queue could not be processed. Use Retry queued work.'
  }})).finally(() => {
    active = undefined;
    running = undefined;
  });
  return running;
}

async function processQueue() {
  const {sceneGeminiKey, sceneLanguages} = await local.get(['sceneGeminiKey', 'sceneLanguages']);
  const {docs, activeDoc} = await loadDocs();
  const verifiedByEndpoint = new Map();
  const now = Date.now();
  for (const {key, job} of await jobs()) {
    if (job.state === 'failed' || job.blocked || job.after > now) continue;
    const jobLanguages = normalizeLanguages(job.languages || sceneLanguages);
    const spec = languageSpec(jobLanguages);
    if (job.state === 'queued') {
      if (!sceneGeminiKey) continue;
      active = key;
      try {
        const row = await translate(sceneGeminiKey, job.input, jobLanguages);
        if (!row) {
          await finish(key, 'no_text');
          continue;
        }
        job.row = row;
        job.languages = jobLanguages;
        job.state = 'pending';
        delete job.input;
        delete job.after;
        await local.set({[key]: job});
      } catch (error) {
        await local.set({[key]: {...job, state: error.retryable ? 'queued' : 'failed',
          after: error.retryable ? Date.now() + 60000 : 0}, sceneUpload: {
          message: error.message, retrying: Boolean(error.retryable)
        }});
        continue;
      } finally {
        active = undefined;
      }
    }
    const targetDoc = (job.docId && docs.find(item => item.id === job.docId)) || activeDoc;
    if (!targetDoc) continue;
    try {
      const verifiedLayout = verifiedByEndpoint.get(targetDoc.endpoint) || 0;
      if (verifiedLayout < spec.minLayoutVersion) {
        const status = await receiverStatus(targetDoc.endpoint, spec.minLayoutVersion);
        verifiedByEndpoint.set(targetDoc.endpoint, status.layout_version);
      }
      const payload = toUploadPayload(job.row, jobLanguages);
      await receiverPost(targetDoc.endpoint, {...payload, token: targetDoc.key,
        capture_id: key.slice(jobPrefix.length), source: job.source}, spec.minLayoutVersion);
      await finish(key, 'saved');
    } catch (error) {
      await local.set({[key]: {...job, blocked: !error.retryable, after: Date.now() + 60000}, sceneUpload: {
        message: error.message, retrying: Boolean(error.retryable)
      }});
      break;
    }
  }
  const remaining = await jobs();
  if (!remaining.length) await local.remove('sceneUpload');
  if (remaining.some(({job}) => !job.blocked && (job.state === 'queued' ? sceneGeminiKey :
    job.state === 'pending' && Boolean((job.docId && docs.find(item => item.id === job.docId)) || activeDoc)))) {
    // A one-shot alarm survives the worker going idle, and rechecks interrupted work.
    await chrome.alarms.create(alarm, {delayInMinutes: 1});
  }
}

async function finish(key, outcome) {
  await local.set({sceneLatest: {outcome}});
  await local.remove(key);
}

export async function enqueueBrowser({input, source}) {
  const {sceneGeminiKey, sceneLanguages} = await local.get(['sceneGeminiKey', 'sceneLanguages']);
  if (!sceneGeminiKey) throw new Error('Connect Gemini in the extension options first.');
  const {activeDoc} = await loadDocs();
  const id = crypto.randomUUID().replaceAll('-', '');
  await local.set({[jobPrefix + id]: {state: 'queued', input,
    languages: normalizeLanguages(sceneLanguages),
    docId: activeDoc?.id || '',
    source: captureSource(source), created: Date.now()}});
  await chrome.alarms.create(alarm, {delayInMinutes: 1});
  void runQueue();
  return {ok: true, id};
}

async function activateDeployment(deployment) {
  if (running) await running;
  const {docs} = await loadDocs();
  const languages = normalizeLanguages(deployment.languages);
  const name = (typeof deployment.name === 'string' && deployment.name.trim().slice(0, 120)) ||
    languageSpec(languages).docTitle;
  const existing = docs.find(item => item.endpoint === deployment.endpoint);
  let activeDoc;
  if (existing) {
    activeDoc = {...existing, ...deployment, name, languages,
      documentId: deployment.documentId || existing.documentId || ''};
    docs[docs.indexOf(existing)] = activeDoc;
  } else {
    activeDoc = {
      id: deployment.id || crypto.randomUUID(),
      name,
      endpoint: deployment.endpoint,
      key: deployment.key,
      documentId: deployment.documentId || '',
      languages
    };
    docs.push(activeDoc);
  }
  await local.set({sceneDocs: docs, sceneActiveDocId: activeDoc.id, sceneDeployment: activeDoc});
  await local.remove('sceneUpload');
  for (const {key, job} of await jobs()) {
    if (job.state === 'pending' && (!job.docId || job.docId === activeDoc.id)) {
      await local.set({[key]: {...job, blocked: false, after: 0}});
    }
  }
  void runQueue();
  return activeDoc;
}

async function command(request) {
  const {sceneGeminiKey, sceneLatest, sceneUpload, sceneLanguages} =
    await local.get(['sceneGeminiKey', 'sceneLatest', 'sceneUpload', 'sceneLanguages']);
  const {docs, activeDoc} = await loadDocs();
  const languages = normalizeLanguages(sceneLanguages);
  const spec = languageSpec(languages);
  switch (request.operation) {
    case 'status': {
      const queue = {queued: 0, processing: 0, pending: 0, failed: 0};
      for (const {key, job} of await jobs()) queue[key === active ? 'processing' : job.state]++;
      return {...await googleSetupState(activeDoc), provider: 'gemini', geminiConnected: Boolean(sceneGeminiKey),
        googleConnected: Boolean(activeDoc), docs: publicDocs(docs), activeDocId: activeDoc?.id || '',
        languages, queue, latest: sceneLatest,
        upload: sceneUpload || (queue.pending && !activeDoc
          ? {message: 'Connect Google Docs to upload queued captures.'} : null)};
    }
    case 'set_languages': {
      const next = normalizeLanguages(request.languages);
      const updates = {sceneLanguages: next};
      let nextDoc = activeDoc;
      if (typeof request.docId === 'string' && request.docId) {
        const chosen = docs.find(item => item.id === request.docId);
        if (chosen) nextDoc = chosen;
      } else {
        const matching = docs.find(item => sameLanguages(item.languages, next));
        if (matching) nextDoc = matching;
      }
      if (nextDoc) {
        updates.sceneActiveDocId = nextDoc.id;
        updates.sceneDeployment = nextDoc;
      }
      await local.set(updates);
      return {languages: next, activeDocId: nextDoc?.id || ''};
    }
    case 'select_doc': {
      const chosen = docs.find(item => item.id === request.docId);
      if (!chosen) throw new Error('Selected Google Doc was not found.');
      const updates = {sceneActiveDocId: chosen.id, sceneDeployment: chosen};
      if (request.syncLanguages && chosen.languages) {
        updates.sceneLanguages = normalizeLanguages(chosen.languages);
      }
      await local.set(updates);
      await local.remove('sceneUpload');
      void runQueue();
      return {activeDocId: chosen.id, languages: updates.sceneLanguages || languages};
    }
    case 'set_provider': {
      const key = request.key || sceneGeminiKey;
      if (typeof key !== 'string' || !/^[!-~]+$/.test(key)) {
        throw new Error('Paste your Gemini API key from Google AI Studio.');
      }
      await translate(key, {text: spec.sampleText}, languages);
      await local.set({sceneGeminiKey: key});
      void runQueue();
      return {};
    }
    case 'connect_google': {
      const {endpoint, key, name} = request;
      const docLanguages = normalizeLanguages(request.languages || languages);
      const docSpec = languageSpec(docLanguages);
      validateDeployment(endpoint, key);
      const status = await receiverStatus(endpoint, docSpec.minLayoutVersion);
      if (status.connection_check === true) {
        await receiverPost(endpoint, {token: key, check_connection: true}, docSpec.minLayoutVersion);
      }
      const saved = await activateDeployment({endpoint, key, name, languages: docLanguages});
      return {checked: status.connection_check === true, docId: saved.id};
    }
    case 'provision_google': {
      const docLanguages = normalizeLanguages(request.languages || languages);
      await provisionGoogle(activateDeployment, request.accessToken, docLanguages, request.name);
      return {};
    }
    case 'retry':
      if (running) await running;
      await local.remove('sceneUpload');
      for (const {key, job} of await jobs()) {
        await local.set({[key]: {...job, state: job.state === 'failed' ? 'queued' : job.state, blocked: false, after: 0}});
      }
      void runQueue();
      return {};
    default:
      throw new Error('Unknown browser capture operation.');
  }
}

if (browserOnly) {
  // Content scripts capture public page data. Keys and queued jobs belong to privileged contexts.
  void local.setAccessLevel({accessLevel: 'TRUSTED_CONTEXTS'});
  chrome.alarms.onAlarm.addListener(event => {
    if (event.name === alarm) void runQueue();
  });
  chrome.runtime.onStartup.addListener(() => { void runQueue(); });
  chrome.runtime.onMessage.addListener((request, sender, reply) => {
    if (request?.target !== 'scene-browser-client' || sender.url !== chrome.runtime.getURL('options.html')) return;
    command(request).then(result => reply({ok: true, ...result}),
      error => reply({ok: false, error: error.message}));
    return true;
  });
}
