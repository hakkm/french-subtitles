import {browserOnly, codexRequest} from './capture-client.js';
import {apiProviders, geminiModel, translate} from './browser-translation.js';
import {docUrl, googleSetupState, provisionGoogle} from './browser-google-setup.js';
import {captureSource, receiverPost, receiverStatus, validateDeployment} from './browser-receiver.js';
import {findMatchingConfig, languageInfo, languageSpec, normalizeDetectedLanguage, normalizeLanguages, suggestedLanguagesForDetected, toUploadPayload} from './languages.js';

const local = chrome.storage.local;
const jobPrefix = 'sceneJob:';
const alarm = 'scene-queue';
const DEFAULT_SETTINGS = Object.freeze({autoDetectSource: true, autoCreateDocs: true});
let active;
let running;
let connectingProvider = false;

const providerFields = ['sceneProvider', 'sceneGeminiModel', ...Object.values(apiProviders).map(api => api.keyField)];

async function translator() {
  // Profiles created before provider selection stored only sceneGeminiKey.
  const settings = await local.get(providerFields);
  const provider = settings.sceneProvider ?? 'gemini';
  if (provider === 'codex') return {provider};
  const key = settings[apiProviders[provider]?.keyField];
  return key ? {provider, key, model: settings.sceneGeminiModel} : null;
}

function normalizeSettings(input) {
  const value = input && typeof input === 'object' ? input : {};
  return {
    autoDetectSource: value.autoDetectSource !== false,
    autoCreateDocs: value.autoCreateDocs !== false
  };
}

function sameLanguages(a, b) {
  const x = normalizeLanguages(a);
  const y = normalizeLanguages(b);
  return x.source === y.source && x.target1 === y.target1 &&
    x.target2 === y.target2 && x.explanation === y.explanation;
}

async function loadState() {
  const {sceneDocs, sceneActiveDocId, sceneDeployment, sceneLanguages, sceneConfigs, sceneActiveConfigId, sceneSettings} =
    await local.get(['sceneDocs', 'sceneActiveDocId', 'sceneDeployment', 'sceneLanguages', 'sceneConfigs', 'sceneActiveConfigId', 'sceneSettings']);
  const settings = normalizeSettings(sceneSettings);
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
  return {docs, configs, activeConfig, activeDoc, settings};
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

function buildWaitingSummary(allJobs) {
  const groups = new Map();
  for (const {key, job} of allJobs) {
    if (job.state !== 'needs_doc') continue;
    const lang = normalizeDetectedLanguage(job.detectedLanguage) || 'unknown';
    let group = groups.get(lang);
    if (!group) {
      group = {
        language: lang,
        label: lang === 'unknown' ? 'Unknown language' : (languageInfo(lang)?.label || lang),
        count: 0,
        samples: [],
        jobIds: []
      };
      groups.set(lang, group);
    }
    group.count++;
    group.jobIds.push(key.slice(jobPrefix.length));
    const expr = typeof job.row?.expression === 'string' ? job.row.expression.trim() : '';
    if (expr && group.samples.length < 3 && !group.samples.includes(expr)) {
      group.samples.push(expr.slice(0, 80));
    }
  }
  return [...groups.values()];
}

async function promoteWaitingJobs(docs, configs, activeConfig) {
  let promoted = 0;
  for (const {key, job} of await jobs()) {
    if (job.state !== 'needs_doc') continue;
    const {match} = findMatchingConfig(configs, docs, job.detectedLanguage, activeConfig.id);
    if (!match || !match.docId || !docs.some(d => d.id === match.docId)) continue;
    const targetLanguages = normalizeLanguages(match.languages);
    if (sameLanguages(job.languages, targetLanguages) && job.row) {
      await local.set({[key]: {...job, state: 'pending', docId: match.docId, configId: match.id,
        languages: targetLanguages, blocked: false, after: 0}});
      promoted++;
    } else if (job.row?.expression) {
      const next = {...job, state: 'queued', input: {text: job.row.expression},
        languages: targetLanguages, docId: match.docId, configId: match.id,
        assignedDocId: match.docId, blocked: false, after: 0};
      delete next.row;
      await local.set({[key]: next});
      promoted++;
    }
  }
  return promoted;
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

async function autoCreateDocForLanguage(detected, docs, configs, activeConfig, activeDoc, verifiedByEndpoint) {
  const hostDoc = activeDoc || docs[0];
  if (!hostDoc) return null;
  const newLanguages = suggestedLanguagesForDetected(detected, activeConfig.languages);
  const newSpec = languageSpec(newLanguages);
  let statusInfo = verifiedByEndpoint.get(hostDoc.endpoint);
  if (!statusInfo || statusInfo.layout < newSpec.minLayoutVersion) {
    const status = await receiverStatus(hostDoc.endpoint, newSpec.minLayoutVersion);
    statusInfo = {layout: status.layout_version, multiDoc: status.multi_doc === true};
    verifiedByEndpoint.set(hostDoc.endpoint, statusInfo);
  }
  if (!statusInfo.multiDoc) return null;
  const created = await receiverPost(hostDoc.endpoint, {
    token: hostDoc.key,
    create_doc: true,
    title: newSpec.docTitle
  }, newSpec.minLayoutVersion);
  if (typeof created?.document_id !== 'string' || !/^[\w-]+$/.test(created.document_id)) return null;
  const newDoc = {
    id: crypto.randomUUID(),
    name: newSpec.docTitle,
    endpoint: hostDoc.endpoint,
    key: hostDoc.key,
    documentId: created.document_id,
    languages: newLanguages
  };
  docs.push(newDoc);
  let targetConfig = configs.find(c =>
    normalizeLanguages(c.languages).source.toLowerCase() === newLanguages.source.toLowerCase() && !c.docId);
  if (targetConfig) {
    targetConfig.languages = newLanguages;
    targetConfig.docId = newDoc.id;
  } else {
    targetConfig = {id: crypto.randomUUID(), languages: newLanguages, docId: newDoc.id};
    configs.push(targetConfig);
  }
  await local.set({sceneDocs: docs, sceneConfigs: configs});
  return {doc: newDoc, config: targetConfig, languages: newLanguages};
}

async function processQueue() {
  const selected = await translator();
  const {docs, configs, activeConfig, activeDoc, settings} = await loadState();
  const verifiedByEndpoint = new Map();
  const now = Date.now();
  for (const {key, job} of await jobs()) {
    if (job.state === 'failed' || job.state === 'needs_doc' || job.blocked || job.after > now) continue;
    let jobLanguages = normalizeLanguages(job.languages || activeConfig.languages);
    if (job.state === 'queued') {
      if (!selected) continue;
      active = key;
      try {
        let row = await translate(selected, job.input, jobLanguages);
        if (!row) {
          await finish(key, 'no_text');
          continue;
        }
        const detected = normalizeDetectedLanguage(row.detectedLanguage) || normalizeDetectedLanguage(job.detectedLanguage);
        if (detected) job.detectedLanguage = detected;
        if (settings.autoDetectSource && !job.assignedDocId && detected && docs.length) {
          const {match} = findMatchingConfig(configs, docs, detected, activeConfig.id);
          if (match && match.docId && docs.some(d => d.id === match.docId)) {
            const matchedLanguages = normalizeLanguages(match.languages);
            if (!sameLanguages(jobLanguages, matchedLanguages)) {
              // Persist extracted text before re-translating so a transient retry never loses the expression.
              job.input = {text: row.expression};
              job.languages = matchedLanguages;
              job.docId = match.docId;
              job.configId = match.id;
              job.assignedDocId = match.docId;
              row = await translate(selected, job.input, matchedLanguages);
              if (!row) {
                await finish(key, 'no_text');
                continue;
              }
            }
            jobLanguages = matchedLanguages;
            job.docId = match.docId;
            job.configId = match.id;
          } else {
            let autoCreated = null;
            if (settings.autoCreateDocs) {
              try {
                autoCreated = await autoCreateDocForLanguage(
                  detected, docs, configs, activeConfig, activeDoc, verifiedByEndpoint);
              } catch {
                autoCreated = null;
              }
            }
            if (autoCreated) {
              const matchedLanguages = autoCreated.languages;
              if (!sameLanguages(jobLanguages, matchedLanguages)) {
                job.input = {text: row.expression};
                job.languages = matchedLanguages;
                job.docId = autoCreated.doc.id;
                job.configId = autoCreated.config.id;
                job.assignedDocId = autoCreated.doc.id;
                row = await translate(selected, job.input, matchedLanguages);
                if (!row) {
                  await finish(key, 'no_text');
                  continue;
                }
              }
              jobLanguages = matchedLanguages;
              job.docId = autoCreated.doc.id;
              job.configId = autoCreated.config.id;
            } else {
              job.row = row;
              job.languages = jobLanguages;
              job.docId = '';
              job.state = 'needs_doc';
              delete job.input;
              delete job.after;
              const label = languageInfo(detected)?.label || detected;
              await local.set({
                [key]: job,
                sceneLatest: {outcome: 'needs_doc', language: detected, label}
              });
              continue;
            }
          }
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
    const spec = languageSpec(jobLanguages);
    const targetDoc = (job.docId && docs.find(item => item.id === job.docId)) || activeDoc;
    if (!targetDoc) continue;
    try {
      const verified = verifiedByEndpoint.get(targetDoc.endpoint);
      if (!verified || verified.layout < spec.minLayoutVersion) {
        const status = await receiverStatus(targetDoc.endpoint, spec.minLayoutVersion);
        verifiedByEndpoint.set(targetDoc.endpoint, {layout: status.layout_version, multiDoc: status.multi_doc === true});
      }
      const payload = toUploadPayload(job.row, jobLanguages);
      await receiverPost(targetDoc.endpoint, {
        ...payload,
        ...(targetDoc.documentId ? {document_id: targetDoc.documentId} : {}),
        token: targetDoc.key,
        capture_id: key.slice(jobPrefix.length),
        source: job.source
      }, spec.minLayoutVersion);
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
  if (remaining.some(({job}) => !job.blocked && (job.state === 'queued' ? selected :
    job.state === 'pending' && Boolean((job.docId && docs.find(item => item.id === job.docId)) || activeDoc)))) {
    // A one-shot alarm survives the worker going idle, and rechecks interrupted work.
    await chrome.alarms.create(alarm, {delayInMinutes: 1});
  }
}

async function finish(key, outcome) {
  await local.set({sceneLatest: {outcome}});
  await local.remove(key);
}

export async function enqueueBrowser({input, source, trackLang = ''}) {
  const selected = await translator();
  if (!selected) throw new Error('Connect a translation provider in the extension options first.');
  const {docs, configs, activeConfig, activeDoc, settings} = await loadState();
  const detectedHint = settings.autoDetectSource ? normalizeDetectedLanguage(trackLang) : '';
  let targetConfig = activeConfig;
  let targetDocId = activeConfig.docId || activeDoc?.id || '';
  if (detectedHint && docs.length) {
    const {match} = findMatchingConfig(configs, docs, detectedHint, activeConfig.id);
    if (match && match.docId && docs.some(d => d.id === match.docId)) {
      targetConfig = match;
      targetDocId = match.docId;
    }
  }
  const id = crypto.randomUUID().replaceAll('-', '');
  await local.set({[jobPrefix + id]: {state: 'queued', input,
    languages: normalizeLanguages(targetConfig.languages),
    docId: targetDocId,
    configId: targetConfig.id,
    detectedLanguage: detectedHint,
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
  const existing = docs.find(item =>
    item.endpoint === deployment.endpoint && (item.documentId || '') === (deployment.documentId || ''));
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
  await promoteWaitingJobs(docs, configs, targetConfig);
  for (const {key, job} of await jobs()) {
    if (job.state === 'pending' && (!job.docId || job.docId === savedDoc.id)) {
      await local.set({[key]: {...job, blocked: false, after: 0}});
    }
  }
  void runQueue();
  return {doc: savedDoc, config: targetConfig};
}

async function command(request) {
  const {sceneLatest, sceneUpload} = await local.get(['sceneLatest', 'sceneUpload']);
  const {docs, configs, activeConfig, activeDoc, settings} = await loadState();
  const languages = normalizeLanguages(activeConfig.languages);
  const spec = languageSpec(languages);
  switch (request.operation) {
    case 'status': {
      const allJobs = await jobs();
      const queue = {queued: 0, processing: 0, pending: 0, needs_doc: 0, failed: 0};
      for (const {key, job} of allJobs) {
        const bucket = key === active ? 'processing' : job.state;
        if (bucket in queue) queue[bucket]++;
      }
      const saved = await local.get(providerFields);
      const savedKeys = Object.fromEntries(Object.entries(apiProviders).map(([id, api]) => [id, Boolean(saved[api.keyField])]));
      return {...await googleSetupState(activeDoc), provider: saved.sceneProvider ?? 'gemini', savedKeys,
        geminiModel: saved.sceneGeminiModel || '',
        googleConnected: Boolean(activeDoc), docs: publicDocs(docs), activeDocId: activeDoc?.id || '',
        configs, activeConfigId: activeConfig.id, settings,
        languages, queue, waitingByLanguage: buildWaitingSummary(allJobs), latest: sceneLatest,
        upload: sceneUpload || (queue.pending && !activeDoc
          ? {message: 'Connect Google Docs to upload queued captures.'} : null)};
    }
    case 'set_settings': {
      const next = normalizeSettings({...settings, ...request.settings});
      await local.set({sceneSettings: next});
      return {settings: next};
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
      if (target.docId && await promoteWaitingJobs(docs, configs, target)) void runQueue();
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
      if (target.docId) await promoteWaitingJobs(docs, configs, active);
      void runQueue();
      return {configs, activeConfigId: active.id, activeDocId: doc?.id || ''};
    }
    case 'assign_waiting': {
      const targetLang = normalizeDetectedLanguage(request.language) || (request.language === 'unknown' ? 'unknown' : '');
      const chosenDoc = docs.find(item => item.id === request.docId);
      if (!targetLang || !chosenDoc) throw new Error('Choose a connected Google Doc for the waiting captures.');
      const docConfig = configs.find(c => c.docId === chosenDoc.id);
      const targetLanguages = normalizeLanguages(docConfig?.languages || chosenDoc.languages || activeConfig.languages);
      let assigned = 0;
      for (const {key, job} of await jobs()) {
        if (job.state !== 'needs_doc') continue;
        const jobLang = normalizeDetectedLanguage(job.detectedLanguage) || 'unknown';
        if (jobLang.toLowerCase() !== targetLang.toLowerCase()) continue;
        if (sameLanguages(job.languages, targetLanguages) && job.row) {
          await local.set({[key]: {...job, state: 'pending', docId: chosenDoc.id, assignedDocId: chosenDoc.id,
            languages: targetLanguages, blocked: false, after: 0}});
          assigned++;
        } else if (job.row?.expression) {
          const next = {...job, state: 'queued', input: {text: job.row.expression},
            languages: targetLanguages, docId: chosenDoc.id, assignedDocId: chosenDoc.id,
            blocked: false, after: 0};
          delete next.row;
          await local.set({[key]: next});
          assigned++;
        }
      }
      if (assigned) {
        await local.remove('sceneUpload');
        void runQueue();
      }
      return {assigned, docName: chosenDoc.name};
    }
    case 'discard_waiting': {
      const targetLang = normalizeDetectedLanguage(request.language) || (request.language === 'unknown' ? 'unknown' : '');
      if (!targetLang) throw new Error('Specify a language to discard.');
      let discarded = 0;
      for (const {key, job} of await jobs()) {
        if (job.state !== 'needs_doc') continue;
        const jobLang = normalizeDetectedLanguage(job.detectedLanguage) || 'unknown';
        if (jobLang.toLowerCase() !== targetLang.toLowerCase()) continue;
        await local.remove(key);
        discarded++;
      }
      if (discarded && sceneLatest?.outcome === 'needs_doc' &&
        (sceneLatest.language || '').toLowerCase() === targetLang.toLowerCase()) {
        await local.remove('sceneLatest');
      }
      return {discarded};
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
      const {provider} = request;
      if (provider !== 'codex' && !Object.hasOwn(apiProviders, provider)) throw new Error('Choose a supported translation provider.');
      if (connectingProvider) throw new Error('Provider setup is already running.');
      connectingProvider = true;
      try {
        const updates = {sceneProvider: provider};
        if (provider === 'codex') {
          await codexRequest({operation: 'check_codex'});
        } else {
          const {keyField, name} = apiProviders[provider];
          const key = request.key || (await local.get(keyField))[keyField];
          if (typeof key !== 'string' || !/^[!-~]+$/.test(key)) {
            throw new Error(`Paste your ${name} API key as a single line without spaces.`);
          }
          if (provider === 'gemini_paid') updates.sceneGeminiModel = geminiModel(request.model);
          await translate({provider, key, model: updates.sceneGeminiModel}, {text: spec.sampleText}, languages);
          updates[keyField] = key;
        }
        await local.set(updates);
        void runQueue();
        return {};
      } finally {
        connectingProvider = false;
      }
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
      return provisionGoogle(deployment => activateDeployment(deployment, request.configId),
        request.accessToken, docLanguages, request.name);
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
