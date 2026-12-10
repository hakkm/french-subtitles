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

async function loadState() {
  const {sceneDocs, sceneActiveDocId, sceneDeployment, sceneLanguages, sceneConfigs, sceneActiveConfigId} =
    await local.get(['sceneDocs', 'sceneActiveDocId', 'sceneDeployment', 'sceneLanguages', 'sceneConfigs', 'sceneActiveConfigId']);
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
  let configs = Array.isArray(sceneConfigs)
    ? sceneConfigs.filter(item => item && item.id).map(item => ({
      id: item.id,
      languages: normalizeLanguages(item.languages),
      docId: typeof item.docId === 'string' && docs.some(d => d.id === item.docId) ? item.docId : ''
    }))
    : [];
  if (!configs.length) {
    const initialLanguages = normalizeLanguages(sceneLanguages);
    const initialDoc = docs.find(d => d.id === sceneActiveDocId) || docs[0] || null;
    configs = [{id: 'default', languages: initialLanguages, docId: initialDoc?.id || ''}];
    for (const doc of docs) {
      if (doc.id !== initialDoc?.id && !configs.some(c => sameLanguages(c.languages, doc.languages))) {
        configs.push({id: `cfg-${doc.id}`, languages: normalizeLanguages(doc.languages), docId: doc.id});
      }
    }
  }
  const activeConfig = configs.find(item => item.id === sceneActiveConfigId) || configs[0];
  const activeDoc = (activeConfig.docId && docs.find(item => item.id === activeConfig.docId)) ||
    docs.find(item => item.id === sceneActiveDocId) || docs[0] || null;
  return {docs, configs, activeConfig, activeDoc};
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

async function persistActive(docs, configs, activeConfig) {
  const activeDoc = (activeConfig.docId && docs.find(item => item.id === activeConfig.docId)) || null;
  const updates = {
    sceneDocs: docs,
    sceneConfigs: configs,
    sceneActiveConfigId: activeConfig.id,
    sceneLanguages: normalizeLanguages(activeConfig.languages),
    sceneActiveDocId: activeDoc?.id || ''
  };
  if (activeDoc) {
    updates.sceneDeployment = activeDoc;
  } else {
    await local.remove('sceneDeployment');
  }
  await local.set(updates);
  return activeDoc;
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
  const {sceneGeminiKey} = await local.get('sceneGeminiKey');
  const {docs, activeConfig, activeDoc} = await loadState();
  const verifiedByEndpoint = new Map();
  const now = Date.now();
  for (const {key, job} of await jobs()) {
    if (job.state === 'failed' || job.blocked || job.after > now) continue;
    const jobLanguages = normalizeLanguages(job.languages || activeConfig.languages);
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
  const {sceneGeminiKey} = await local.get('sceneGeminiKey');
  if (!sceneGeminiKey) throw new Error('Connect Gemini in the extension options first.');
  const {activeConfig, activeDoc} = await loadState();
  const id = crypto.randomUUID().replaceAll('-', '');
  await local.set({[jobPrefix + id]: {state: 'queued', input,
    languages: normalizeLanguages(activeConfig.languages),
    docId: activeConfig.docId || activeDoc?.id || '',
    source: captureSource(source), created: Date.now()}});
  await chrome.alarms.create(alarm, {delayInMinutes: 1});
  void runQueue();
  return {ok: true, id};
}

async function activateDeployment(deployment, targetConfigId = '') {
  if (running) await running;
  const {docs, configs, activeConfig} = await loadState();
  const languages = normalizeLanguages(deployment.languages || activeConfig.languages);
  const name = (typeof deployment.name === 'string' && deployment.name.trim().slice(0, 120)) ||
    languageSpec(languages).docTitle;
  const existing = docs.find(item => item.endpoint === deployment.endpoint);
  let savedDoc;
  if (existing) {
    savedDoc = {...existing, ...deployment, name, languages,
      documentId: deployment.documentId || existing.documentId || ''};
    docs[docs.indexOf(existing)] = savedDoc;
  } else {
    savedDoc = {
      id: deployment.id || crypto.randomUUID(),
      name,
      endpoint: deployment.endpoint,
      key: deployment.key,
      documentId: deployment.documentId || '',
      languages
    };
    docs.push(savedDoc);
  }
  let targetConfig = targetConfigId
    ? configs.find(c => c.id === targetConfigId)
    : configs.find(c => sameLanguages(c.languages, languages));
  if (targetConfig) {
    targetConfig.languages = languages;
    targetConfig.docId = savedDoc.id;
  } else if (configs.length === 1 && !configs[0].docId) {
    configs[0].languages = languages;
    configs[0].docId = savedDoc.id;
    targetConfig = configs[0];
  } else {
    targetConfig = {id: crypto.randomUUID(), languages, docId: savedDoc.id};
    configs.push(targetConfig);
  }
  await persistActive(docs, configs, targetConfig);
  await local.remove('sceneUpload');
  for (const {key, job} of await jobs()) {
    if (job.state === 'pending' && (!job.docId || job.docId === savedDoc.id)) {
      await local.set({[key]: {...job, blocked: false, after: 0}});
    }
  }
  void runQueue();
  return {doc: savedDoc, config: targetConfig};
}

async function command(request) {
  const {sceneGeminiKey, sceneLatest, sceneUpload} =
    await local.get(['sceneGeminiKey', 'sceneLatest', 'sceneUpload']);
  const {docs, configs, activeConfig, activeDoc} = await loadState();
  const languages = normalizeLanguages(activeConfig.languages);
  const spec = languageSpec(languages);
  switch (request.operation) {
    case 'status': {
      const queue = {queued: 0, processing: 0, pending: 0, failed: 0};
      for (const {key, job} of await jobs()) queue[key === active ? 'processing' : job.state]++;
      return {...await googleSetupState(activeDoc), provider: 'gemini', geminiConnected: Boolean(sceneGeminiKey),
        googleConnected: Boolean(activeDoc), docs: publicDocs(docs), activeDocId: activeDoc?.id || '',
        configs, activeConfigId: activeConfig.id,
        languages, queue, latest: sceneLatest,
        upload: sceneUpload || (queue.pending && !activeDoc
          ? {message: 'Connect Google Docs to upload queued captures.'} : null)};
    }
    case 'save_config': {
      const next = normalizeLanguages(request.languages);
      const validDocId = typeof request.docId === 'string' && docs.some(d => d.id === request.docId) ? request.docId : '';
      let target = request.configId ? configs.find(c => c.id === request.configId) : null;
      if (target) {
        target.languages = next;
        if ('docId' in request) target.docId = validDocId;
      } else {
        target = {id: crypto.randomUUID(), languages: next, docId: validDocId};
        configs.push(target);
      }
      await persistActive(docs, configs, target);
      return {config: target, configs, activeConfigId: target.id, languages: next, activeDocId: target.docId};
    }
    case 'select_config': {
      const target = configs.find(c => c.id === request.configId);
      if (!target) throw new Error('Selected configuration was not found.');
      const doc = await persistActive(docs, configs, target);
      await local.remove('sceneUpload');
      void runQueue();
      return {activeConfigId: target.id, activeDocId: doc?.id || '', languages: target.languages};
    }
    case 'set_config_doc': {
      const target = configs.find(c => c.id === request.configId);
      if (!target) throw new Error('Selected configuration was not found.');
      target.docId = typeof request.docId === 'string' && docs.some(d => d.id === request.docId) ? request.docId : '';
      const active = target.id === activeConfig.id ? target : activeConfig;
      const doc = await persistActive(docs, configs, active);
      await local.remove('sceneUpload');
      void runQueue();
      return {configs, activeConfigId: active.id, activeDocId: doc?.id || ''};
    }
    case 'delete_config': {
      if (configs.length <= 1) throw new Error('Keep at least one language configuration.');
      const index = configs.findIndex(c => c.id === request.configId);
      if (index === -1) throw new Error('Configuration not found.');
      configs.splice(index, 1);
      const nextActive = configs.find(c => c.id === activeConfig.id) || configs[0];
      const doc = await persistActive(docs, configs, nextActive);
      return {configs, activeConfigId: nextActive.id, activeDocId: doc?.id || '', languages: nextActive.languages};
    }
    case 'set_languages': {
      const next = normalizeLanguages(request.languages);
      const validDocId = typeof request.docId === 'string' && docs.some(d => d.id === request.docId)
        ? request.docId
        : (docs.find(item => sameLanguages(item.languages, next))?.id || activeConfig.docId || '');
      activeConfig.languages = next;
      if (validDocId) activeConfig.docId = validDocId;
      const doc = await persistActive(docs, configs, activeConfig);
      return {languages: next, activeDocId: doc?.id || '', activeConfigId: activeConfig.id};
    }
    case 'select_doc': {
      const chosen = docs.find(item => item.id === request.docId);
      if (!chosen) throw new Error('Selected Google Doc was not found.');
      let target = configs.find(c => c.docId === chosen.id) || activeConfig;
      target.docId = chosen.id;
      if (request.syncLanguages && chosen.languages) {
        target.languages = normalizeLanguages(chosen.languages);
      }
      await persistActive(docs, configs, target);
      await local.remove('sceneUpload');
      void runQueue();
      return {activeDocId: chosen.id, activeConfigId: target.id, languages: target.languages};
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
      const {endpoint, key, name, configId} = request;
      const docLanguages = normalizeLanguages(request.languages || languages);
      const docSpec = languageSpec(docLanguages);
      validateDeployment(endpoint, key);
      const status = await receiverStatus(endpoint, docSpec.minLayoutVersion);
      if (status.connection_check === true) {
        await receiverPost(endpoint, {token: key, check_connection: true}, docSpec.minLayoutVersion);
      }
      const {doc, config} = await activateDeployment({endpoint, key, name, languages: docLanguages}, configId);
      return {checked: status.connection_check === true, docId: doc.id, configId: config.id};
    }
    case 'provision_google': {
      const docLanguages = normalizeLanguages(request.languages || languages);
      await provisionGoogle(deployment => activateDeployment(deployment, request.configId),
        request.accessToken, docLanguages, request.name);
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
