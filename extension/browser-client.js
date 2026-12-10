import {browserOnly} from './capture-client.js';
import {translate} from './browser-gemini.js';
import {googleSetupState, provisionGoogle} from './browser-google-setup.js';
import {captureSource, receiverPost, receiverStatus, validateDeployment} from './browser-receiver.js';
import {languageSpec, normalizeLanguages, toUploadPayload} from './languages.js';

const local = chrome.storage.local;
const jobPrefix = 'sceneJob:';
const alarm = 'scene-queue';
let active;
let running;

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
  const {sceneGeminiKey, sceneDeployment, sceneLanguages} =
    await local.get(['sceneGeminiKey', 'sceneDeployment', 'sceneLanguages']);
  let verifiedMinLayout = 0;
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
    if (!sceneDeployment) continue;
    try {
      if (verifiedMinLayout < spec.minLayoutVersion) {
        const status = await receiverStatus(sceneDeployment.endpoint, spec.minLayoutVersion);
        verifiedMinLayout = status.layout_version;
      }
      const payload = toUploadPayload(job.row, jobLanguages);
      await receiverPost(sceneDeployment.endpoint, {...payload, token: sceneDeployment.key,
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
    job.state === 'pending' && sceneDeployment))) {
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
  const id = crypto.randomUUID().replaceAll('-', '');
  await local.set({[jobPrefix + id]: {state: 'queued', input,
    languages: normalizeLanguages(sceneLanguages),
    source: captureSource(source), created: Date.now()}});
  await chrome.alarms.create(alarm, {delayInMinutes: 1});
  void runQueue();
  return {ok: true, id};
}

async function activateDeployment(deployment) {
  if (running) await running;
  await local.set({sceneDeployment: deployment});
  await local.remove('sceneUpload');
  for (const {key, job} of await jobs()) {
    if (job.state === 'pending') await local.set({[key]: {...job, blocked: false, after: 0}});
  }
  void runQueue();
}

async function command(request) {
  const {sceneGeminiKey, sceneDeployment, sceneLatest, sceneUpload, sceneLanguages} =
    await local.get(['sceneGeminiKey', 'sceneDeployment', 'sceneLatest', 'sceneUpload', 'sceneLanguages']);
  const languages = normalizeLanguages(sceneLanguages);
  const spec = languageSpec(languages);
  switch (request.operation) {
    case 'status': {
      const queue = {queued: 0, processing: 0, pending: 0, failed: 0};
      for (const {key, job} of await jobs()) queue[key === active ? 'processing' : job.state]++;
      return {...await googleSetupState(sceneDeployment), provider: 'gemini', geminiConnected: Boolean(sceneGeminiKey),
        googleConnected: Boolean(sceneDeployment), languages, queue, latest: sceneLatest,
        upload: sceneUpload || (queue.pending && !sceneDeployment
          ? {message: 'Connect Google Docs to upload queued captures.'} : null)};
    }
    case 'set_languages': {
      const next = normalizeLanguages(request.languages);
      await local.set({sceneLanguages: next});
      return {languages: next};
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
      const {endpoint, key} = request;
      validateDeployment(endpoint, key);
      const status = await receiverStatus(endpoint, spec.minLayoutVersion);
      if (status.connection_check === true) {
        await receiverPost(endpoint, {token: key, check_connection: true}, spec.minLayoutVersion);
      }
      await activateDeployment({endpoint, key});
      return {checked: status.connection_check === true};
    }
    case 'provision_google':
      await provisionGoogle(activateDeployment, request.accessToken, languages);
      return {};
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
