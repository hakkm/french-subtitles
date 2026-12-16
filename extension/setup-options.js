import {browserOnly, captureRequest} from './capture-client.js';
import {apiProviders, freeGeminiModel} from './browser-translation.js';
import {authorizeBrowserGoogle} from './browser-google-auth.js';
import {LANGUAGE_CATALOG, languageInfo, languageSpec, normalizeLanguages} from './languages.js';

const get = id => document.getElementById(id);
const provider = get('provider');
const langIds = ['source', 'target1', 'target2', 'explanation'];
const knownCodes = new Set(LANGUAGE_CATALOG.map(item => item.code));
const PRESETS = {
  'fr-en': {source: 'fr', target1: 'en', target2: '', explanation: 'fr'},
  'fr-ar-en': {source: 'fr', target1: 'ar', target2: 'en', explanation: 'fr'},
  'en-ar-en': {source: 'en', target1: 'ar', target2: '', explanation: 'en'},
  'es-en': {source: 'es', target1: 'en', target2: '', explanation: ''},
  'ja-en': {source: 'ja', target1: 'en', target2: '', explanation: 'en'}
};

let initialized = false;
let activeProvider;
let savedKeys = {};
let savedGeminiModel = '';
const model = get('gemini-model');
let replacingKey = false;
let googleSetupNeedsConsent = false;
let googleSetupAvailable = false;
let connectedDocs = [];
let activeDocId = '';
let savedConfigs = [];
let activeConfigId = '';
let waitingByLanguage = [];
let editingConfigId = '';
let creatingNewConfig = false;
let editorOpen = false;
let docNameEdited = false;
let wasSetupMode = null;
let currentTab = 'home';

let setupStep = '';
let providerReady = false;
let setupStarted = false;
let setupError = '';
const presetCards = document.querySelectorAll('.preset-card[data-preset]');
const browserCard = document.querySelector('[data-preset="browser"]');
const browserMark = get('browser-mark');
let preferredLanguages = browserLanguages();
let suggestedCard;

function showStep(step, focus = true) {
  setupStep = step;
  if (step) document.body.dataset.step = step;
  else delete document.body.dataset.step;
  for (const name of ['languages', 'provider', 'doc']) {
    const item = get('step-' + name);
    if (step === name) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }
  const languages = step === 'languages';
  const doc = step === 'doc';
  get('return-languages').disabled = step !== 'provider' && !(doc && !setupStarted);
  get('return-provider').disabled = !doc || setupStarted;
  get('workspaces-title').textContent = languages ? 'Choose your languages'
    : doc ? setupStarted ? 'Finish connecting Google Docs' : 'Connect Google Docs' : 'Notebooks';
  get('workspaces-subtitle').textContent = languages
    ? 'Choose the language you watch in and how you want each scene translated.'
    : doc ? setupError || (googleSetupAvailable
      ? 'Your notebook saves each expression, its translations and a link back to the scene.'
      : 'Enter the web app URL and write token from your Google Apps Script deployment.')
    : 'Pause on a subtitle or sign, then click Scene Capture in your browser toolbar.';
  get('provider-title').textContent = step ? 'Choose a translator' : 'AI provider';
  if (languages) get('save-languages').textContent = 'Continue to translation';
  get('save-languages').classList.toggle('secondary', !step && googleSetupAvailable);
  get('setup-back').hidden = setupStarted;
  get('enable-api').hidden = setupStarted;
  providerFields();
  if (focus) get(step === 'provider' ? 'provider-title' : 'workspaces-title').focus();
}

function setActiveTab(tab) {
  currentTab = tab === 'advanced' ? 'advanced' : 'home';
  document.body.dataset.tab = currentTab;
  get('tab-home').classList.toggle('is-active', currentTab === 'home');
  get('tab-home').setAttribute('aria-pressed', String(currentTab === 'home'));
  get('tab-advanced').classList.toggle('is-active', currentTab === 'advanced');
  get('tab-advanced').setAttribute('aria-pressed', String(currentTab === 'advanced'));
}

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
  wrap.className = 'lang-summary';
  const pair = document.createElement('span');
  pair.className = 'lang-pair';
  const targets = [langLabel(cfg.target1), cfg.target2 ? langLabel(cfg.target2) : ''].filter(Boolean).join(' + ');
  pair.textContent = `${langLabel(cfg.source)} → ${targets}`;
  wrap.append(pair);
  if (cfg.explanation) {
    const note = document.createElement('span');
    note.className = 'lang-meta';
    note.textContent = `${langLabel(cfg.explanation)} notes`;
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
        : item.kind === 'explanation' ? ({French: 'Salutation de jour.', English: 'A greeting.'}[item.language] || '…')
        : LANGUAGE_CATALOG.find(lang => (lang.promptName || lang.label) === item.language)?.sample || '…';
      cols.append(cell);
    });
    right.append(cols);
    if (!isHeader) {
      const footer = document.createElement('div');
      footer.className = 'mini-doc-footer';
      footer.innerHTML = 'Open video · <span>00:02:14</span>';
      right.append(footer);
    }
    row.append(expr, right);
    return row;
  };
  container.append(makeRow(true), makeRow(false));
}

function browserLanguages() {
  const tags = navigator.languages?.length ? navigator.languages : [navigator.language];
  const names = new Intl.DisplayNames('en', {type: 'language', fallback: 'none'});
  const languages = new Set();
  for (const tag of tags) {
    // Regional and script variants share one notebook language.
    const code = tag?.split(/[-_]/, 1)[0].toLowerCase();
    if (!/^[a-z]{2,3}$/.test(code) || ['und', 'mul', 'zxx'].includes(code)) continue;
    const base = new Intl.Locale(code).language;
    const language = knownCodes.has(base) ? base : names.of(base);
    if (language) languages.add(language);
    // At most one preference can be excluded as the source.
    if (languages.size === 3) break;
  }
  return [...languages];
}

function browserTargets(source) {
  const excluded = source.toLowerCase();
  return preferredLanguages.filter(lang => lang.toLowerCase() !== excluded).slice(0, 2);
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

function syncPresets(current) {
  const targets = browserTargets(current.source);
  const [target1, target2 = ''] = targets;
  suggestedCard = target1 ? browserCard : null;
  for (const card of presetCards) {
    if (card === browserCard) continue;
    const preset = PRESETS[card.dataset.preset];
    if (preset.source === current.source && preset.target1 === target1 && preset.target2 === target2) {
      suggestedCard = card;
    }
    const selected = preset.source === current.source && preset.target1 === current.target1 &&
      preset.target2 === current.target2 && (card === suggestedCard || preset.explanation === current.explanation);
    setPresetSelected(card, selected);
  }
  browserCard.hidden = suggestedCard !== browserCard;
  if (!browserCard.hidden) {
    get('browser-source').textContent = langLabel(current.source);
    get('browser-targets').textContent = `→ ${targets.map(langLabel).join(' + ')}`;
  }
  setPresetSelected(browserCard, !browserCard.hidden && current.target1 === target1 && current.target2 === target2);
  browserMark.toggleAttribute('hidden', !suggestedCard);
  if (suggestedCard && !suggestedCard.contains(browserMark)) {
    suggestedCard.append(browserMark);
  }
}

function setPresetSelected(card, selected) {
  card.classList.toggle('is-selected', selected);
  card.setAttribute('aria-pressed', String(selected));
}

function loadConfigIntoForm(config, isNew = false) {
  creatingNewConfig = isNew;
  editingConfigId = isNew ? '' : (config?.id || activeConfigId);
  const langs = normalizeLanguages(config?.languages);
  for (const field of langIds) setLanguageField(field, langs[field]);
  docNameEdited = false;
  get('config-editor-title').textContent = isNew
    ? 'Add a notebook'
    : `Edit notebook: ${configSummary(langs)}`;
  get('save-languages').textContent = isNew ? 'Add notebook' : 'Save notebook';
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
      pill.className = 'active-label';
      pill.textContent = 'Active';
      statusTd.append(pill);
    } else {
      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = 'ghost';
      useBtn.textContent = 'Use';
      useBtn.addEventListener('click', () => {
        void submit(useBtn, 'languages-result', async () => {
          const reply = await call('select_config', {configId: config.id});
          const saved = normalizeLanguages(reply.languages || config.languages);
          await chrome.storage.local.set({sceneLanguages: saved});
          loadConfigIntoForm({...config, languages: saved}, false);
          return `Active notebook: ${configSummary(saved)}.`;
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
    editBtn.className = 'ghost';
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
          return 'Notebook removed.';
        });
      });
      wrap.append(removeBtn);
    }
    actionsTd.append(wrap);
    tr.append(actionsTd);
    tbody.append(tr);
  }
}

function renderWaitingDocs() {
  const box = get('waiting-docs');
  const list = get('waiting-docs-list');
  list.innerHTML = '';
  const hasWaiting = waitingByLanguage.length > 0;
  get('new-config-btn').classList.toggle('secondary', hasWaiting);
  if (!hasWaiting) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const activeCfg = savedConfigs.find(c => c.id === activeConfigId) || savedConfigs[0];
  const activeLangs = normalizeLanguages(activeCfg?.languages);
  for (const group of waitingByLanguage) {
    const row = document.createElement('div');
    row.className = 'waiting-row';
    row.dataset.waitingLang = group.language;

    const meta = document.createElement('div');
    meta.className = 'waiting-meta';
    const title = document.createElement('div');
    title.className = 'waiting-title';
    const badge = document.createElement('span');
    badge.className = 'waiting-lang-name';
    badge.textContent = group.label;
    const count = document.createElement('span');
    count.className = 'waiting-count';
    count.textContent = `${group.count} capture${group.count === 1 ? '' : 's'} waiting`;
    title.append(badge, count);
    meta.append(title);
    if (group.samples?.length) {
      const samples = document.createElement('div');
      samples.className = 'waiting-samples';
      samples.textContent = group.samples.map(s => `“${s}”`).join(' · ');
      meta.append(samples);
    }

    const actions = document.createElement('div');
    actions.className = 'waiting-actions';

    if (group.language !== 'unknown') {
      const createBtn = document.createElement('button');
      createBtn.type = 'button';
      createBtn.textContent = `Create ${group.label} notebook`;
      createBtn.addEventListener('click', () => {
        const inheritedExpl = activeLangs.explanation === activeLangs.source
          ? group.language
          : activeLangs.explanation;
        const suggested = normalizeLanguages({
          source: group.language,
          target1: activeLangs.target1,
          target2: activeLangs.target2,
          explanation: inheritedExpl
        });
        const existingUnconnected = savedConfigs.find(c =>
          normalizeLanguages(c.languages).source.toLowerCase() === group.language.toLowerCase() && !c.docId);
        if (existingUnconnected) {
          loadConfigIntoForm(existingUnconnected, false);
        } else {
          loadConfigIntoForm({languages: suggested, docId: ''}, true);
        }
        setEditorVisibility(true, {expandAdvanced: true});
        if (!googleSetupAvailable) get('google-deployment').open = true;
        get('doc-name').focus();
      });
      actions.append(createBtn);
    }

    if (connectedDocs.length > 0) {
      const select = document.createElement('select');
      select.setAttribute('aria-label', `Existing Google Doc for waiting ${group.label} captures`);
      for (const doc of connectedDocs) {
        const opt = document.createElement('option');
        opt.value = doc.id;
        opt.textContent = doc.name;
        select.append(opt);
      }
      if (activeDocId) select.value = activeDocId;
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'secondary';
      saveBtn.textContent = 'Save to Doc';
      saveBtn.addEventListener('click', () => {
        void submit(saveBtn, 'languages-result', async () => {
          const reply = await call('assign_waiting', {language: group.language, docId: select.value});
          return `Queued ${reply.assigned || group.count} ${group.label} capture${group.count === 1 ? '' : 's'} for “${reply.docName || 'Google Doc'}”.`;
        });
      });
      actions.append(select, saveBtn);
    }

    const discardBtn = document.createElement('button');
    discardBtn.type = 'button';
    discardBtn.className = 'ghost';
    discardBtn.textContent = 'Discard';
    discardBtn.addEventListener('click', () => {
      void submit(discardBtn, 'languages-result', async () => {
        await call('discard_waiting', {language: group.language});
        return `Discarded waiting ${group.label} captures.`;
      });
    });
    actions.append(discardBtn);

    row.append(meta, actions);
    list.append(row);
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
  syncPresets(current);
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
  const selected = provider.value;
  const api = apiProviders[selected];
  const name = api?.name || 'Codex';
  const active = providerReady && selected === activeProvider;
  const saved = savedKeys[selected];
  const enterKey = Boolean(api && (!saved || replacingKey));
  const paidGemini = selected === 'gemini_paid';
  model.disabled = !paidGemini;
  model.required = paidGemini;
  const modelChanged = paidGemini && saved && model.value.trim() !== savedGeminiModel;
  const key = get('api-key');
  get('codex-help').hidden = Boolean(api);
  get('key-entry').hidden = !enterKey;
  for (const id of Object.keys(apiProviders)) get(`${id}-guide`).hidden = selected !== id;
  get('key-step').hidden = get('gemini-terms').hidden = selected !== 'gemini';
  get('key-label').textContent = `Paste your ${name} API key`;
  key.disabled = !enterKey;
  key.required = enterKey;
  get('replace-key').hidden = !saved || replacingKey;
  get('replace-key').textContent = `Replace ${name} key`;
  get('cancel-key').hidden = !replacingKey;
  const current = apiProviders[activeProvider]?.name || 'Codex';
  feedback('provider-state', active && paidGemini ? `${name} connected: ${savedGeminiModel}.` :
    active && (api || browserOnly) ? `${name} connected.` :
    providerReady && !active ? `${current} is still active until you connect ${name}.` : '',
    active ? 'success' : '');
  const canContinue = active && !replacingKey && !modelChanged;
  get('provider-next').hidden = !canContinue;
  const submitBtn = get('connect-provider');
  submitBtn.hidden = canContinue && (Boolean(api) || setupStep === 'provider');
  submitBtn.textContent = replacingKey ? 'Save new key' : modelChanged ? 'Test and save model'
    : saved ? `Use saved ${name} key` : `Connect ${name}`;
}

function feedback(id, message, tone = '') {
  const element = get(id);
  element.dataset.tone = tone;
  element.textContent = message;
}

async function refresh() {
  const {captureStatus} = await chrome.storage.local.get('captureStatus');
  get('capture-result').textContent = captureStatus?.error || '';
  try {
    const state = await call('status');
    googleSetupNeedsConsent = state.googleSetupNeedsConsent === true;
    googleSetupAvailable = state.googleSetupAvailable === true;
    activeProvider = state.provider;
    savedKeys = state.savedKeys;
    savedGeminiModel = state.geminiModel || '';
    if (!savedKeys) throw new Error('Reload the extension or update the desktop companion to choose a provider.');
    connectedDocs = Array.isArray(state.docs) ? state.docs : [];
    activeDocId = state.activeDocId || '';
    savedConfigs = Array.isArray(state.configs) && state.configs.length
      ? state.configs
      : [{id: 'default', languages: normalizeLanguages(state.languages), docId: activeDocId}];
    activeConfigId = state.activeConfigId || savedConfigs[0].id;
    waitingByLanguage = Array.isArray(state.waitingByLanguage) ? state.waitingByLanguage : [];
    const autoDetect = state.settings?.autoDetectSource !== false;
    const autoCreate = state.settings?.autoCreateDocs !== false;
    get('opt-auto-detect').checked = autoDetect;
    get('opt-auto-create').checked = autoCreate;
    get('opt-auto-create').disabled = !autoDetect;
    get('auto-create-wrap').classList.toggle('is-disabled', !autoDetect);
    const languages = normalizeLanguages(state.languages);
    await chrome.storage.local.set({sceneLanguages: languages});
    providerReady = activeProvider === 'codex' || Boolean(savedKeys[activeProvider]);
    const docReady = Boolean(state.googleConnected);
    const setupMode = !providerReady || (!docReady && !connectedDocs.length);
    setupStarted = Boolean(state.googleSetupStarted);
    setupError = state.googleSetupError || '';
    const manualOnly = !googleSetupAvailable;
    if (!initialized) {
      provider.value = state.provider;
      model.value = savedGeminiModel || freeGeminiModel;
      const activeCfg = savedConfigs.find(c => c.id === activeConfigId) || savedConfigs[0];
      loadConfigIntoForm(activeCfg, false);
      if (manualOnly && !docReady) get('google-deployment').open = true;
      setEditorVisibility(setupMode || setupStarted);
      initialized = true;
    } else if (wasSetupMode === true && !setupMode) {
      setEditorVisibility(false);
      localStorage.removeItem('sceneLanguagesChosen');
      setActiveTab('home');
    } else if (setupMode && !editorOpen) {
      setEditorVisibility(true, {expandAdvanced: manualOnly});
    }
    const firstStep = docReady || (setupStarted && !providerReady) ? 'provider'
      : setupStarted ? 'doc' : localStorage.getItem('sceneLanguagesChosen') ? (providerReady ? 'doc' : 'provider') : 'languages';
    const nextStep = setupMode ? setupStep || firstStep : '';
    showStep(nextStep, wasSetupMode !== null && setupStep !== nextStep);
    wasSetupMode = setupMode;
    get('reconnect').hidden = true;
    get('options-flow').hidden = false;

    document.body.classList.toggle('is-setup', setupMode);
    document.body.classList.toggle('is-ready', !setupMode);

    get('view-tabs').hidden = setupMode;
    if (!document.body.dataset.tab) setActiveTab(currentTab);
    get('setup-stepper').hidden = !setupMode;
    populateDocSelects();
    renderConfigsTable();
    renderWaitingDocs();
    providerFields();
    feedback('companion', browserOnly ? 'Browser-only capture' : 'Desktop companion connected.', 'success');
    get('auto-setup').hidden = !state.googleSetupAvailable;
    get('auto-setup-hint').hidden = !state.googleSetupAvailable || setupStarted;
    const authorize = Boolean(state.googleSetupAvailable && state.script &&
      (!browserOnly || !state.googleSetupNeedsConsent));
    get('authorize-script').hidden = !authorize;
    get('new-doc-name-row').hidden = authorize;
    get('provision').classList.toggle('secondary', authorize);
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
    const needsDocCount = state.queue.needs_doc || 0;
    const activeWorkCount = state.queue.queued + state.queue.processing + state.queue.pending + state.queue.failed;
    const needsAttention = captureStatus?.error || state.queue.failed ||
      (activeWorkCount && state.upload?.message && !state.upload.retrying);
    get('queue-warning').hidden = setupMode || !needsAttention;
    get('needs-doc-count').textContent = needsDocCount;
    get('needs-doc-stat').hidden = needsDocCount === 0;
    get('queue').hidden = false;
    const outcome = state.latest?.outcome;
    const last = {
      saved: 'Last capture saved to Google Docs.',
      no_text: 'No readable text in the last capture.',
      retained_for_retry: 'Last capture kept for retry.',
      needs_doc: `Detected ${state.latest?.label || state.latest?.language || 'a new language'} (no matching Google Doc). Choose or create one above.`
    }[outcome] || '';
    const detail = state.upload?.message ||
      (needsDocCount ? `${needsDocCount} capture${needsDocCount === 1 ? '' : 's'} waiting for a Google Doc.` : '') ||
      (state.queue.failed ? 'A capture could not be processed. Retry queued work.' : last);
    feedback('queue-status', [detail, state.upload?.retrying ? 'Will retry automatically.' : ''].filter(Boolean).join(' '),
      state.upload?.message || state.queue.failed ? 'error' : outcome === 'saved' && !needsDocCount ? 'success' : '');
  } catch (error) {
    const service = browserOnly ? 'Capture service' : 'Desktop companion';
    get('reconnect').hidden = false;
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
    const result = await call('provision_google', fields);
    if (result.needsAuthorization) {
      return setupStarted ? 'Google is still waiting for approval. Run setup in the editor before resuming.' : '';
    }
    docNameEdited = false;
    return `Google Doc and Apps Script connected (${docName}).`;
  });
}

get('reconnect').addEventListener('click', () => void refresh());
for (const id of ['return-languages', 'provider-back']) {
  get(id).addEventListener('click', () => showStep('languages'));
}
for (const id of ['return-provider', 'setup-back']) {
  get(id).addEventListener('click', () => showStep('provider'));
}
get('provider-next').addEventListener('click', () => showStep('doc'));
populateLanguageSelects();
window.addEventListener('languagechange', () => {
  preferredLanguages = browserLanguages();
  syncPresets(readLanguageForm());
});
for (const field of langIds) {
  get(`lang-${field}`).addEventListener('change', () => {
    feedback('languages-result', '');
    updateLanguagePreview();
  });
  get(`lang-${field}-custom`).addEventListener('input', updateLanguagePreview);
}
for (const card of presetCards) {
  card.addEventListener('click', () => {
    if (card === suggestedCard) {
      const [target1, target2 = ''] = browserTargets(readLanguageForm().source);
      setLanguageField('target1', target1);
      setLanguageField('target2', target2);
    } else {
      const preset = PRESETS[card.dataset.preset];
      for (const field of langIds) setLanguageField(field, preset[field]);
      docNameEdited = false;
    }
    feedback('languages-result', '');
    updateLanguagePreview();
  });
}
get('doc-name').addEventListener('input', () => {
  docNameEdited = Boolean(get('doc-name').value.trim());
});
get('tab-home').addEventListener('click', () => setActiveTab('home'));
get('tab-advanced').addEventListener('click', () => setActiveTab('advanced'));
get('review-queue').addEventListener('click', () => {
  setActiveTab('advanced');
  get('capture-title').focus();
});
get('opt-auto-detect').addEventListener('change', event => {
  const checked = event.currentTarget.checked;
  void submit(event.currentTarget, 'languages-result', async () => {
    await call('set_settings', {settings: {autoDetectSource: checked}});
    return checked ? 'Auto-detect source language enabled.' : 'Auto-detect disabled — captures will use the active notebook.';
  });
});
get('opt-auto-create').addEventListener('change', event => {
  const checked = event.currentTarget.checked;
  void submit(event.currentTarget, 'languages-result', async () => {
    await call('set_settings', {settings: {autoCreateDocs: checked}});
    return checked ? 'Auto-create dedicated Docs enabled.' : 'Auto-create disabled — new languages will wait for you to pick or create a Doc.';
  });
});
get('new-config-btn').addEventListener('click', () => {
  const manualOnly = browserOnly && !googleSetupAvailable;
  loadConfigIntoForm({languages: {source: 'en', target1: 'ar', target2: '', explanation: 'en'}, docId: ''}, true);
  setEditorVisibility(true, {expandAdvanced: manualOnly});
  if (manualOnly) get('google-deployment').open = true;
  get('workspace-editor').querySelector('.preset-card:not([hidden])').focus();
});
get('cancel-new-config').addEventListener('click', () => {
  const activeCfg = savedConfigs.find(c => c.id === activeConfigId) || savedConfigs[0];
  loadConfigIntoForm(activeCfg, false);
  setEditorVisibility(false);
});
get('languages-form').addEventListener('submit', event => {
  event.preventDefault();
  if (setupStep === 'doc') return;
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
    if (setupStep === 'languages') {
      editingConfigId = reply.activeConfigId || editingConfigId;
      localStorage.setItem('sceneLanguagesChosen', 'yes');
      showStep('provider');
      return 'Languages saved.';
    }
    loadConfigIntoForm(reply.config || {id: reply.activeConfigId, languages: saved, docId: reply.activeDocId}, false);
    return wasNew ? 'New notebook added.' : 'Notebook saved.';
  });
});
get('add-doc-for-lang').addEventListener('click', () => {
  get('google-deployment').open = true;
  get('deployment').focus();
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

get('codex-register').hidden = !browserOnly;
const windows = navigator.platform.startsWith('Win');
get('codex-command').textContent = `${windows ? '.\\desktop.exe' : './desktop'} --install --codex-extension-id ${chrome.runtime.id}`;
get('codex-source-command').textContent = `python3 tools/install-companion.py --codex-extension-id ${chrome.runtime.id}`;
model.addEventListener('input', () => {
  feedback('provider-result', '');
  providerFields();
});
provider.addEventListener('change', () => {
  replacingKey = false;
  model.value = savedGeminiModel || freeGeminiModel;
  get('api-key').value = '';
  feedback('provider-result', '');
  providerFields();
});
get('provider-form').addEventListener('submit', async event => {
  event.preventDefault();
  const selected = provider.value;
  const replaced = replacingKey;
  const key = get('api-key');
  provider.disabled = model.readOnly = key.readOnly = get('cancel-key').disabled = true;
  try {
    await submit(event.submitter, 'provider-result', async () => {
      if (browserOnly && selected === 'codex' &&
          !await chrome.permissions.request({permissions: ['nativeMessaging']})) {
        throw new Error('Codex needs permission to talk to the local companion. Your provider has not changed.');
      }
      const settings = {provider: selected};
      if (!key.disabled) settings.key = key.value.trim();
      if (selected === 'gemini_paid') settings.model = model.value.trim();
      await call('set_provider', settings);
      if (settings.model) {
        savedGeminiModel = settings.model.replace(/^models\//, '');
        model.value = savedGeminiModel;
      }
      key.value = '';
      replacingKey = false;
      activeProvider = selected;
      providerReady = true;
      if (apiProviders[selected]) savedKeys[selected] = true;
      providerFields();
      if (setupStep === 'provider' && !replaced && !connectedDocs.length) {
        showStep('doc');
      } else if (apiProviders[selected]) {
        get('replace-key').focus();
      }
      return replaced ? `${apiProviders[selected].name} key replaced.` : 'AI provider connected.';
    });
  } finally {
    provider.disabled = model.readOnly = key.readOnly = get('cancel-key').disabled = false;
  }
});
get('replace-key').addEventListener('click', () => {
  replacingKey = true;
  feedback('provider-result', '');
  providerFields();
  get('api-key').focus();
});
get('cancel-key').addEventListener('click', () => {
  replacingKey = false;
  model.value = savedGeminiModel || freeGeminiModel;
  get('api-key').value = '';
  feedback('provider-result', '');
  providerFields();
  get('replace-key').focus();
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
    key => key.startsWith('sceneJob:') || ['sceneProvider', 'sceneGeminiModel', 'sceneDeployment', 'sceneDocs', 'sceneActiveDocId', 'sceneConfigs', 'sceneActiveConfigId', 'sceneSettings', 'sceneLatest', 'sceneUpload', 'sceneLanguages'].includes(key)))) void refresh();
});
void refresh();
