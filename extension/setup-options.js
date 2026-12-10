import {browserOnly, captureRequest} from './capture-client.js';
import {authorizeBrowserGoogle} from './browser-google-auth.js';
import {LANGUAGE_CATALOG, languageInfo, languageSpec, normalizeLanguages} from './languages.js';

const get = id => document.getElementById(id);
const provider = get('provider');
const langIds = ['source', 'target1', 'target2', 'explanation'];
const knownCodes = new Set(LANGUAGE_CATALOG.map(item => item.code));
const PRESETS = {
  'fr-ar-en': {source: 'fr', target1: 'ar', target2: 'en', explanation: 'fr'},
  'en-ar-en': {source: 'en', target1: 'ar', target2: '', explanation: 'en'},
  'es-en': {source: 'es', target1: 'en', target2: '', explanation: ''},
  'ja-en': {source: 'ja', target1: 'en', target2: '', explanation: 'en'}
};

let initialized = false;
let activeProvider;
let savedGeminiKey = false;
let replacingGeminiKey = false;
let googleSetupNeedsConsent = false;
let googleSetupAvailable = false;
let connectedDocs = [];
let activeDocId = '';
let savedConfigs = [];
let activeConfigId = '';
let editingConfigId = '';
let creatingNewConfig = false;
let editorOpen = false;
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

function langLabel(code) {
  if (!code) return '';
  if (code === 'auto') return 'Auto';
  if (code === 'source') return 'Source';
  return languageInfo(code)?.label || code;
}

function configSummary(languages) {
  const cfg = normalizeLanguages(languages);
  const targets = [langLabel(cfg.target1), cfg.target2 ? langLabel(cfg.target2) : ''].filter(Boolean).join(' + ');
  const expl = cfg.explanation ? ` · ${langLabel(cfg.explanation)} explanation` : '';
  return `${langLabel(cfg.source)} → ${targets}${expl}`;
}

function renderLangBadges(languages) {
  const cfg = normalizeLanguages(languages);
  const wrap = document.createElement('div');
  wrap.className = 'lang-badges';
  const tag = text => {
    const span = document.createElement('span');
    span.className = 'lang-tag';
    span.textContent = text;
    return span;
  };
  const arrow = document.createElement('span');
  arrow.className = 'lang-arrow';
  arrow.textContent = ' → ';
  wrap.append(tag(langLabel(cfg.source)), arrow, tag(langLabel(cfg.target1)));
  if (cfg.target2) {
    const plus = document.createElement('span');
    plus.className = 'lang-arrow';
    plus.textContent = ' + ';
    wrap.append(plus, tag(langLabel(cfg.target2)));
  }
  if (cfg.explanation) {
    const note = document.createElement('span');
    note.className = 'lang-note';
    note.textContent = `(${langLabel(cfg.explanation)} notes)`;
    wrap.append(note);
  }
  return wrap;
}

function renderMiniDocPreview(spec) {
  const container = get('doc-mini-preview');
  container.innerHTML = '';
  const detailCount = spec.details.length;
  const colTemplate = detailCount === 1 ? '1fr' : detailCount === 2 ? '42fr 58fr' : '27.5fr 27.5fr 45fr';

  const makeRow = (isHeader) => {
    const row = document.createElement('div');
    row.className = 'mini-doc-row';
    const expr = document.createElement('div');
    expr.className = 'mini-doc-expr';
    if (spec.expressionRtl) expr.style.direction = 'rtl';
    expr.textContent = isHeader ? spec.expressionHeader : spec.sampleText;
    const right = document.createElement('div');
    right.className = 'mini-doc-details';
    const cols = document.createElement('div');
    cols.className = 'mini-doc-cols';
    cols.style.gridTemplateColumns = colTemplate;
    spec.details.forEach(item => {
      const cell = document.createElement('div');
      cell.className = `mini-doc-col${isHeader ? ' head' : ''}${item.rtl ? ' rtl' : ''}`;
      cell.textContent = isHeader ? item.header
        : item.rtl ? 'الترجمة هنا…'
        : item.kind === 'explanation' ? 'Brief explanation…' : 'Translation here…';
      cols.append(cell);
    });
    right.append(cols);
    if (!isHeader) {
      const footer = document.createElement('div');
      footer.className = 'mini-doc-footer';
      footer.innerHTML = '<span>Open video</span> · 00:02:14 · Episode title · site.com';
      right.append(footer);
    }
    row.append(expr, right);
    return row;
  };
  container.append(makeRow(true), makeRow(false));
}

function populateLanguageSelects() {
  const extras = {
    source: [{value: 'auto', label: 'Auto-detect'}],
    target1: [],
    target2: [{value: '', label: 'None'}],
    explanation: [{value: '', label: 'None'}, {value: 'source', label: 'Same as source'}]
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

function setEditorVisibility(open, {expandAdvanced = false} = {}) {
  editorOpen = open;
  get('workspace-editor').hidden = !open;
  if (open && expandAdvanced) get('advanced-drawer').open = true;
}

function syncPresetHighlights(current) {
  for (const card of document.querySelectorAll('.preset-card[data-preset]')) {
    const p = PRESETS[card.dataset.preset];
    const match = p && p.source === current.source && p.target1 === current.target1 &&
      p.target2 === current.target2 && p.explanation === current.explanation;
    card.classList.toggle('is-selected', Boolean(match));
  }
}

function loadConfigIntoForm(config, isNew = false) {
  creatingNewConfig = isNew;
  editingConfigId = isNew ? '' : (config?.id || activeConfigId);
  const langs = normalizeLanguages(config?.languages);
  for (const field of langIds) setLanguageField(field, langs[field]);
  docNameEdited = false;
  get('config-editor-title').textContent = isNew
    ? 'Add a new workspace'
    : `Edit workspace: ${configSummary(langs)}`;
  get('save-languages').textContent = isNew ? 'Add workspace' : 'Save workspace';
  if (connectedDocs.length > 0) {
    get('lang-doc').value = isNew ? '' : (config?.docId || '');
  }
  updateLanguagePreview();
}

function renderConfigsTable() {
  const tbody = get('configs-body');
  tbody.innerHTML = '';
  for (const config of savedConfigs) {
    const isActive = config.id === activeConfigId;
    const tr = document.createElement('tr');
    if (isActive) tr.className = 'is-active';
    tr.dataset.configId = config.id;

    const statusTd = document.createElement('td');
    if (isActive) {
      const pill = document.createElement('span');
      pill.className = 'active-pill';
      pill.textContent = 'Active';
      statusTd.append(pill);
    } else {
      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = 'secondary';
      useBtn.textContent = 'Use';
      useBtn.addEventListener('click', () => {
        void submit(useBtn, 'languages-result', async () => {
          const reply = await call('select_config', {configId: config.id});
          const saved = normalizeLanguages(reply.languages || config.languages);
          await chrome.storage.local.set({sceneLanguages: saved});
          loadConfigIntoForm({...config, languages: saved}, false);
          return `Active workspace: ${configSummary(saved)}.`;
        });
      });
      statusTd.append(useBtn);
    }
    tr.append(statusTd);

    const langTd = document.createElement('td');
    langTd.append(renderLangBadges(config.languages));
    tr.append(langTd);

    const docTd = document.createElement('td');
    const docWrap = document.createElement('div');
    docWrap.className = 'doc-cell';
    if (connectedDocs.length > 0) {
      const select = document.createElement('select');
      select.setAttribute('aria-label', `Google Doc for ${configSummary(config.languages)}`);
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = 'Not connected';
      select.append(noneOpt);
      for (const doc of connectedDocs) {
        const opt = document.createElement('option');
        opt.value = doc.id;
        opt.textContent = doc.name;
        select.append(opt);
      }
      select.value = config.docId || '';
      select.addEventListener('change', () => {
        void submit(select, 'languages-result', async () => {
          await call('set_config_doc', {configId: config.id, docId: select.value});
          const chosen = connectedDocs.find(d => d.id === select.value);
          return chosen ? `Assigned “${chosen.name}”.` : 'Unassigned Google Doc.';
        });
      });
      docWrap.append(select);
      const assigned = connectedDocs.find(d => d.id === config.docId);
      if (assigned?.document) {
        const a = document.createElement('a');
        a.href = assigned.document;
        a.target = '_blank';
        a.rel = 'noreferrer';
        a.textContent = 'Open';
        docWrap.append(a);
      }
    } else {
      const empty = document.createElement('span');
      empty.className = 'hint';
      empty.textContent = 'Not connected';
      docWrap.append(empty);
    }
    docTd.append(docWrap);
    tr.append(docTd);

    const actionsTd = document.createElement('td');
    const wrap = document.createElement('div');
    wrap.className = 'row-actions';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'secondary';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => {
      loadConfigIntoForm(config, false);
      setEditorVisibility(true, {expandAdvanced: true});
      get('lang-source').focus();
    });
    wrap.append(editBtn);
    if (savedConfigs.length > 1) {
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'ghost';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        void submit(removeBtn, 'languages-result', async () => {
          const reply = await call('delete_config', {configId: config.id});
          if (reply.languages) await chrome.storage.local.set({sceneLanguages: normalizeLanguages(reply.languages)});
          return 'Workspace removed.';
        });
      });
      wrap.append(removeBtn);
    }
    actionsTd.append(wrap);
    tr.append(actionsTd);
    tbody.append(tr);
  }
}

function populateDocSelects() {
  const hasDocs = connectedDocs.length > 0;
  get('doc-selector').hidden = !hasDocs;
  get('lang-doc-row').hidden = !hasDocs;
  get('add-doc-for-lang').hidden = googleSetupAvailable || !hasDocs;
  const activeSelect = get('active-doc');
  const langSelect = get('lang-doc');
  activeSelect.innerHTML = '';
  langSelect.innerHTML = '';
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = 'None — create or connect a new Doc';
  langSelect.append(noneOpt);
  for (const doc of connectedDocs) {
    const o1 = document.createElement('option');
    o1.value = doc.id;
    o1.textContent = doc.name;
    activeSelect.append(o1);
    const o2 = document.createElement('option');
    o2.value = doc.id;
    o2.textContent = doc.name;
    langSelect.append(o2);
  }
  if (hasDocs) {
    if (activeDocId) activeSelect.value = activeDocId;
    const editing = creatingNewConfig ? null : savedConfigs.find(c => c.id === (editingConfigId || activeConfigId));
    langSelect.value = editing?.docId || '';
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
  syncPresetHighlights(current);
  const spec = languageSpec(current);
  const ocrMode = spec.ocrLang === 'fra' ? 'Local OCR (French) + AI fallback'
    : spec.ocrLang === 'eng' ? 'Local OCR (English) + AI fallback'
    : 'AI vision directly when no captions are found';
  get('lang-preview').textContent = `${spec.headers.join(' | ')} · ${ocrMode}`;
  renderMiniDocPreview(spec);
  const nameInput = get('doc-name');
  if (!docNameEdited || !nameInput.value.trim()) {
    nameInput.value = spec.docTitle;
    docNameEdited = false;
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
  const submitBtn = get('connect-provider');
  submitBtn.hidden = gemini && active && !replacingGeminiKey;
  submitBtn.textContent = replacingGeminiKey ? 'Save new key'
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
    savedConfigs = Array.isArray(state.configs) && state.configs.length
      ? state.configs
      : [{id: 'default', languages: normalizeLanguages(state.languages), docId: activeDocId}];
    activeConfigId = state.activeConfigId || savedConfigs[0].id;
    const languages = normalizeLanguages(state.languages);
    await chrome.storage.local.set({sceneLanguages: languages});
    if (!initialized) {
      provider.value = state.provider;
      const activeCfg = savedConfigs.find(c => c.id === activeConfigId) || savedConfigs[0];
      loadConfigIntoForm(activeCfg, false);
      const manualOnly = browserOnly && !state.googleSetupAvailable;
      if (manualOnly && !state.googleConnected) get('google-deployment').open = true;
      // Show the editor immediately only for first-time setup or manual-only builds; keep it calm once connected.
      setEditorVisibility(!state.googleConnected || state.googleSetupStarted || manualOnly, {expandAdvanced: manualOnly});
      initialized = true;
    }
    populateDocSelects();
    renderConfigsTable();
    providerFields();
    feedback('companion', browserOnly ? 'Browser-only capture' : 'Desktop companion connected.', 'success');
    get('auto-setup').hidden = !state.googleSetupAvailable;
    get('auto-setup-hint').hidden = !state.googleSetupAvailable;
    get('provision').textContent = state.googleSetupStarted ? 'Resume Google setup'
      : state.googleConnected ? 'Add new Google Doc'
      : browserOnly ? 'Sign in with Google' : 'Create Google Doc and deploy script';
    const activeDoc = connectedDocs.find(doc => doc.id === activeDocId);
    const googleMessage = state.googleConnected ? 'Google Docs connected.'
      : state.googleSetupAvailable ? 'Create a Doc and connect it to the capture app.'
      : state.googleSetupError || (browserOnly ? 'Connect an existing deployment below.'
        : 'Add a Google Cloud Desktop OAuth client or connect a deployment below.');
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
    const saved = await call('save_config', {
      configId: creatingNewConfig ? '' : editingConfigId,
      languages: currentLanguages,
      docId: connectedDocs.length ? get('lang-doc').value : ''
    });
    const targetConfigId = saved.activeConfigId || '';
    creatingNewConfig = false;
    editingConfigId = targetConfigId;
    await chrome.storage.local.set({sceneLanguages: currentLanguages});
    // Start consent from the options click so Chrome receives the user gesture.
    const fields = {
      name: docName,
      languages: currentLanguages,
      configId: targetConfigId,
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
for (const card of document.querySelectorAll('.preset-card[data-preset]')) {
  card.addEventListener('click', () => {
    const preset = PRESETS[card.dataset.preset];
    if (!preset) return;
    for (const field of langIds) setLanguageField(field, preset[field]);
    docNameEdited = false;
    feedback('languages-result', '');
    updateLanguagePreview();
  });
}
get('doc-name').addEventListener('input', () => {
  docNameEdited = Boolean(get('doc-name').value.trim());
});
get('new-config-btn').addEventListener('click', () => {
  const manualOnly = browserOnly && !googleSetupAvailable;
  loadConfigIntoForm({languages: {source: 'en', target1: 'ar', target2: '', explanation: 'en'}, docId: ''}, true);
  setEditorVisibility(true, {expandAdvanced: manualOnly});
});
get('cancel-new-config').addEventListener('click', () => {
  const activeCfg = savedConfigs.find(c => c.id === activeConfigId) || savedConfigs[0];
  loadConfigIntoForm(activeCfg, false);
  setEditorVisibility(false);
});
get('languages-form').addEventListener('submit', event => {
  event.preventDefault();
  void submit(event.submitter, 'languages-result', async () => {
    const next = readLanguageForm();
    const chosenDoc = connectedDocs.length ? get('lang-doc').value : '';
    const reply = await call('save_config', {
      configId: creatingNewConfig ? '' : editingConfigId,
      languages: next,
      docId: chosenDoc
    });
    const saved = normalizeLanguages(reply.languages || next);
    await chrome.storage.local.set({sceneLanguages: saved});
    const wasNew = creatingNewConfig;
    loadConfigIntoForm(reply.config || {id: reply.activeConfigId, languages: saved, docId: reply.activeDocId}, false);
    return wasNew ? 'New workspace added.' : 'Workspace saved.';
  });
});
get('add-doc-for-lang').addEventListener('click', () => {
  get('google-deployment').open = true;
  get('doc-name').focus();
});
get('active-doc').addEventListener('change', event => {
  const docId = event.currentTarget.value;
  void submit(event.currentTarget, 'google-result', async () => {
    const reply = await call('select_doc', {docId, syncLanguages: true});
    if (reply.languages) {
      const saved = normalizeLanguages(reply.languages);
      await chrome.storage.local.set({sceneLanguages: saved});
      loadConfigIntoForm({id: reply.activeConfigId, languages: saved, docId}, false);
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
      languages: currentLanguages,
      configId: creatingNewConfig ? '' : editingConfigId
    });
    get('write-token').value = '';
    docNameEdited = false;
    creatingNewConfig = false;
    if (reply.configId) editingConfigId = reply.configId;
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
    key => key.startsWith('sceneJob:') || ['sceneGeminiKey', 'sceneDeployment', 'sceneDocs', 'sceneActiveDocId', 'sceneConfigs', 'sceneActiveConfigId', 'sceneLatest', 'sceneUpload', 'sceneLanguages'].includes(key)))) void refresh();
});
void refresh();
