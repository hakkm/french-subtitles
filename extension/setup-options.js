import {browserOnly, captureRequest} from './capture-client.js';
import {authorizeBrowserGoogle} from './browser-google-auth.js';
import {LANGUAGE_CATALOG, languageSpec, normalizeLanguages} from './languages.js';

const get = id => document.getElementById(id);
const provider = get('provider');
const langIds = ['source', 'target1', 'target2', 'explanation'];
const knownCodes = new Set(LANGUAGE_CATALOG.map(item => item.code));
let initialized = false;
let activeProvider;
let savedGeminiKey = false;
let replacingGeminiKey = false;
let googleSetupNeedsConsent = false;
let googleSetupAvailable = false;
let connectedDocs = [];
let activeDocId = '';
let docNameEdited = false;

async function call(operation, fields = {}) {
  const reply = await captureRequest({operation, ...fields});
  if (!reply?.ok) throw new Error(reply?.error || 'The capture service did not reply.');
  return reply;
}

function link(id, url) {
  const anchor = get(id);
  anchor.hidden = !url;
  if (url) anchor.href = url;
}

function sameLanguages(a, b) {
  const x = normalizeLanguages(a);
  const y = normalizeLanguages(b);
  return x.source === y.source && x.target1 === y.target1 &&
    x.target2 === y.target2 && x.explanation === y.explanation;
}

function langSummary(languages) {
  const cfg = normalizeLanguages(languages);
  const targets = [cfg.target1, cfg.target2].filter(Boolean).join('+');
  return cfg.explanation ? `${cfg.source} → ${targets} (${cfg.explanation})` : `${cfg.source} → ${targets}`;
}

function populateLanguageSelects() {
  const extras = {
    source: [{value: 'auto', label: 'Auto-detect'}],
    target1: [],
    target2: [{value: '', label: 'None'}],
    explanation: [{value: '', label: 'None'}, {value: 'source', label: 'Same as source language'}]
  };
  for (const field of langIds) {
    const select = get(`lang-${field}`);
    select.innerHTML = '';
    for (const item of extras[field]) {
      const option = document.createElement('option');
      option.value = item.value;
      option.textContent = item.label;
      select.append(option);
    }
    for (const item of LANGUAGE_CATALOG) {
      const option = document.createElement('option');
      option.value = item.code;
      option.textContent = item.label;
      select.append(option);
    }
    const custom = document.createElement('option');
    custom.value = '__custom__';
    custom.textContent = 'Custom…';
    select.append(custom);
  }
}

function setLanguageField(field, value) {
  const select = get(`lang-${field}`);
  const custom = get(`lang-${field}-custom`);
  const special = field === 'source' ? ['auto'] : field === 'target2' ? [''] : field === 'explanation' ? ['', 'source'] : [];
  if (special.includes(value) || knownCodes.has(value)) {
    select.value = value;
    custom.value = '';
    custom.hidden = true;
    custom.required = false;
  } else {
    select.value = '__custom__';
    custom.value = value;
    custom.hidden = false;
    custom.required = field === 'source' || field === 'target1';
  }
}

function readLanguageForm() {
  const values = {};
  for (const field of langIds) {
    const select = get(`lang-${field}`);
    const custom = get(`lang-${field}-custom`);
    values[field] = select.value === '__custom__' ? custom.value.trim() : select.value;
  }
  return normalizeLanguages(values);
}

function populateDocSelects() {
  const hasDocs = connectedDocs.length > 0;
  get('doc-selector').hidden = !hasDocs;
  get('lang-doc-row').hidden = !hasDocs;
  get('add-doc-for-lang').hidden = !googleSetupAvailable && !hasDocs;
  const activeSelect = get('active-doc');
  const langSelect = get('lang-doc');
  for (const select of [activeSelect, langSelect]) {
    select.innerHTML = '';
    for (const doc of connectedDocs) {
      const option = document.createElement('option');
      option.value = doc.id;
      option.textContent = `${doc.name} (${langSummary(doc.languages)})`;
      select.append(option);
    }
  }
  if (hasDocs && activeDocId) {
    activeSelect.value = activeDocId;
    const currentForm = readLanguageForm();
    const matching = connectedDocs.find(doc => sameLanguages(doc.languages, currentForm));
    langSelect.value = matching ? matching.id : activeDocId;
  }
}

function updateLanguagePreview() {
  for (const field of langIds) {
    const select = get(`lang-${field}`);
    const custom = get(`lang-${field}-custom`);
    const isCustom = select.value === '__custom__';
    custom.hidden = !isCustom;
    custom.required = isCustom && (field === 'source' || field === 'target1');
  }
  const current = readLanguageForm();
  const spec = languageSpec(current);
  const ocrMode = spec.ocrLang === 'fra' ? 'Local OCR (French) + AI fallback'
    : spec.ocrLang === 'eng' ? 'Local OCR (English) + AI fallback'
    : 'AI vision directly when no captions are found';
  get('lang-preview').textContent = `Columns: ${spec.headers.join(' | ')} · Image capture: ${ocrMode}.`;
  const nameInput = get('doc-name');
  if (!docNameEdited || !nameInput.value.trim()) {
    nameInput.value = spec.docTitle;
    docNameEdited = false;
  }
  if (connectedDocs.length > 0) {
    const matching = connectedDocs.find(doc => sameLanguages(doc.languages, current));
    if (matching) get('lang-doc').value = matching.id;
  }
}

function providerFields() {
  const gemini = provider.value === 'gemini';
  const active = savedGeminiKey && activeProvider === 'gemini';
  const enterKey = gemini && (!savedGeminiKey || replacingGeminiKey);
  const key = get('gemini-key');
  get('gemini-help').hidden = !gemini;
  get('codex-help').hidden = gemini;
  get('gemini-key-entry').hidden = !enterKey;
  key.disabled = !enterKey;
  key.required = enterKey;
  get('replace-gemini-key').hidden = !gemini || !savedGeminiKey || replacingGeminiKey;
  get('cancel-gemini-key').hidden = !gemini || !replacingGeminiKey;
  feedback('gemini-state', active ? 'Gemini connected.' : savedGeminiKey ? 'Gemini key saved.' : '',
    active ? 'success' : '');
  const submit = get('connect-provider');
  submit.hidden = gemini && active && !replacingGeminiKey;
  submit.textContent = replacingGeminiKey ? 'Save new key'
    : gemini && savedGeminiKey ? 'Use saved Gemini key' : 'Connect provider';
}

function feedback(id, message, tone = '') {
  const element = get(id);
  element.dataset.tone = tone;
  element.textContent = message;
}

async function refresh() {
  const {captureStatus} = await chrome.storage.local.get('captureStatus');
  get('capture-result').textContent = captureStatus || '';
  try {
    const state = await call('status');
    googleSetupNeedsConsent = state.googleSetupNeedsConsent === true;
    googleSetupAvailable = state.googleSetupAvailable === true;
    activeProvider = state.provider;
    savedGeminiKey = state.geminiConnected;
    connectedDocs = Array.isArray(state.docs) ? state.docs : [];
    activeDocId = state.activeDocId || '';
    const languages = normalizeLanguages(state.languages);
    await chrome.storage.local.set({sceneLanguages: languages});
    if (!initialized) {
      provider.value = state.provider;
      for (const field of langIds) setLanguageField(field, languages[field]);
      updateLanguagePreview();
      if (browserOnly && !state.googleSetupAvailable && !state.googleConnected) get('google-deployment').open = true;
      initialized = true;
    }
    populateDocSelects();
    providerFields();
    feedback('companion', browserOnly ? 'Browser-only capture' : 'Desktop companion connected.', 'success');
    // Keep auto-setup visible even after connecting a Doc so users can add new Docs for other language configs.
    get('auto-setup').hidden = !state.googleSetupAvailable;
    get('provision').textContent = state.googleSetupStarted ? 'Resume Google setup'
      : state.googleConnected ? 'Add new Google Doc'
      : browserOnly ? 'Sign in with Google' : 'Create Google Doc and deploy script';
    const activeDoc = connectedDocs.find(doc => doc.id === activeDocId);
    const googleMessage = state.googleConnected ? 'Google Docs connected.'
      : state.googleSetupAvailable ? 'Create a Doc and connect it to the capture app.'
      : state.googleSetupError || (browserOnly ? 'Google sign-in needs a build configured with a Google OAuth client. You can connect an existing deployment below.'
        : 'Add a Google Cloud Desktop OAuth client to create a Doc automatically, or connect an existing deployment below.');
    feedback('google-state', googleMessage, state.googleConnected ? 'success' : state.googleSetupError ? 'error' : '');
    link('document-link', state.document || activeDoc?.document);
    link('script-link', state.script);
    for (const name of ['queued', 'processing', 'pending', 'failed']) {
      get(`${name}-count`).textContent = state.queue[name];
    }
    get('queue').hidden = false;
    const outcome = state.latest?.outcome;
    const last = {saved: 'Last capture saved to Google Docs.', no_text: 'No readable text in the last capture.',
      retained_for_retry: 'Last capture kept for retry.'}[outcome] || '';
    const detail = state.upload?.message || (state.queue.failed ? 'A capture could not be processed. Retry queued work.' : last);
    feedback('queue-status', [detail, state.upload?.retrying ? 'Will retry automatically.' : ''].filter(Boolean).join(' '),
      state.upload?.message || state.queue.failed ? 'error' : outcome === 'saved' ? 'success' : '');
  } catch (error) {
    const service = browserOnly ? 'Capture service' : 'Desktop companion';
    feedback('companion', `${service} unavailable: ${error.message}`, 'error');
  }
}

async function submit(button, result, action) {
  button.disabled = true;
  feedback(result, 'Working…');
  try {
    feedback(result, await action(), 'success');
  } catch (error) {
    feedback(result, error.message, 'error');
  } finally {
    button.disabled = false;
    await refresh();
  }
}

async function runProvision(button, resultId) {
  await submit(button, resultId, async () => {
    const currentLanguages = readLanguageForm();
    const docName = get('doc-name').value.trim() || languageSpec(currentLanguages).docTitle;
    await call('set_languages', {languages: currentLanguages});
    await chrome.storage.local.set({sceneLanguages: currentLanguages});
    // Start consent from the options click so Chrome receives the user gesture.
    const fields = {
      name: docName,
      languages: currentLanguages,
      ...(browserOnly && googleSetupNeedsConsent ? {accessToken: await authorizeBrowserGoogle()} : {})
    };
    await call('provision_google', fields);
    docNameEdited = false;
    return `Google Doc and Apps Script connected (${docName}).`;
  });
}

populateLanguageSelects();
for (const field of langIds) {
  get(`lang-${field}`).addEventListener('change', () => {
    feedback('languages-result', '');
    updateLanguagePreview();
  });
  get(`lang-${field}-custom`).addEventListener('input', updateLanguagePreview);
}
get('doc-name').addEventListener('input', () => {
  docNameEdited = Boolean(get('doc-name').value.trim());
});
get('languages-form').addEventListener('submit', event => {
  event.preventDefault();
  void submit(event.submitter, 'languages-result', async () => {
    const next = readLanguageForm();
    const chosenDoc = connectedDocs.length ? get('lang-doc').value : '';
    const reply = await call('set_languages', {languages: next, docId: chosenDoc});
    const saved = normalizeLanguages(reply.languages || next);
    await chrome.storage.local.set({sceneLanguages: saved});
    for (const field of langIds) setLanguageField(field, saved[field]);
    updateLanguagePreview();
    return 'Language settings saved.';
  });
});
get('add-doc-for-lang').addEventListener('click', event => {
  if (googleSetupAvailable) {
    void runProvision(event.currentTarget, 'google-result');
  } else {
    get('google-deployment').open = true;
    get('doc-name').focus();
  }
});
get('active-doc').addEventListener('change', event => {
  const docId = event.currentTarget.value;
  void submit(event.currentTarget, 'google-result', async () => {
    const reply = await call('select_doc', {docId, syncLanguages: true});
    if (reply.languages) {
      const saved = normalizeLanguages(reply.languages);
      await chrome.storage.local.set({sceneLanguages: saved});
      for (const field of langIds) setLanguageField(field, saved[field]);
      docNameEdited = false;
      updateLanguagePreview();
    }
    const chosen = connectedDocs.find(doc => doc.id === docId);
    return chosen ? `Switched active Doc to “${chosen.name}”.` : 'Switched active Google Doc.';
  });
});

provider.addEventListener('change', () => {
  replacingGeminiKey = false;
  get('gemini-key').value = '';
  feedback('provider-result', '');
  providerFields();
});
if (browserOnly) {
  provider.querySelector('[value="codex"]').remove();
  get('provider-choice').hidden = true;
  providerFields();
}
get('provider-form').addEventListener('submit', event => {
  event.preventDefault();
  void submit(event.submitter, 'provider-result', async () => {
    const selected = provider.value;
    const replaced = replacingGeminiKey;
    await call('set_provider', {provider: selected, key: get('gemini-key').value.trim()});
    get('gemini-key').value = '';
    replacingGeminiKey = false;
    activeProvider = selected;
    if (selected === 'gemini') {
      savedGeminiKey = true;
      providerFields();
      if (provider.value === 'gemini') get('replace-gemini-key').focus();
    }
    return replaced ? 'Gemini key replaced.' : 'AI provider connected.';
  });
});
get('replace-gemini-key').addEventListener('click', () => {
  replacingGeminiKey = true;
  feedback('provider-result', '');
  providerFields();
  get('gemini-key').focus();
});
get('cancel-gemini-key').addEventListener('click', () => {
  replacingGeminiKey = false;
  get('gemini-key').value = '';
  feedback('provider-result', '');
  providerFields();
  get('replace-gemini-key').focus();
});
get('provision').addEventListener('click', event => {
  void runProvision(event.currentTarget, 'google-result');
});
get('google-form').addEventListener('submit', event => {
  event.preventDefault();
  void submit(event.submitter, 'google-result', async () => {
    const currentLanguages = readLanguageForm();
    const docName = get('doc-name').value.trim() || languageSpec(currentLanguages).docTitle;
    const reply = await call('connect_google', {
      endpoint: get('deployment').value.trim(),
      key: get('write-token').value.trim(),
      name: docName,
      languages: currentLanguages
    });
    get('write-token').value = '';
    docNameEdited = false;
    return reply.checked ? `Google Docs connection verified. (${docName})` : 'Receiver version verified. Try a capture to confirm access.';
  });
});
get('retry').addEventListener('click', event => {
  void submit(event.currentTarget, 'queue-result', async () => {
    await call('retry');
    return 'Retry requested.';
  });
});
get('refresh').addEventListener('click', () => { void refresh(); });
chrome.storage.onChanged.addListener(changes => {
  if ('captureStatus' in changes || (browserOnly && Object.keys(changes).some(
    key => key.startsWith('sceneJob:') || ['sceneGeminiKey', 'sceneDeployment', 'sceneDocs', 'sceneActiveDocId', 'sceneLatest', 'sceneUpload', 'sceneLanguages'].includes(key)))) void refresh();
});
void refresh();
