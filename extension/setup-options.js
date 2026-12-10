import {browserOnly, captureRequest} from './capture-client.js';
import {authorizeBrowserGoogle} from './browser-google-auth.js';

const get = id => document.getElementById(id);
const provider = get('provider');
let initialized = false;
let activeProvider;
let savedGeminiKey = false;
let replacingGeminiKey = false;
let googleSetupNeedsConsent = false;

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
    activeProvider = state.provider;
    savedGeminiKey = state.geminiConnected;
    if (!initialized) {
      provider.value = state.provider;
      if (browserOnly && !state.googleSetupAvailable && !state.googleConnected) get('google-deployment').open = true;
      initialized = true;
    }
    providerFields();
    feedback('companion', browserOnly ? 'Browser-only capture' : 'Desktop companion connected.', 'success');
    get('auto-setup').hidden = !state.googleSetupAvailable || state.googleConnected;
    get('provision').textContent = state.googleSetupStarted || state.document ? 'Resume Google setup'
      : browserOnly ? 'Sign in with Google' : 'Create Google Doc and deploy script';
    const googleMessage = state.googleConnected ? 'Google Docs connected.'
      : state.googleSetupAvailable ? 'Create a Doc and connect it to the capture app.'
      : state.googleSetupError || (browserOnly ? 'Google sign-in needs a build configured with a Google OAuth client. You can connect an existing deployment below.'
        : 'Add a Google Cloud Desktop OAuth client to create a Doc automatically, or connect an existing deployment below.');
    feedback('google-state', googleMessage, state.googleConnected ? 'success' : state.googleSetupError ? 'error' : '');
    link('document-link', state.document);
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
  void submit(event.currentTarget, 'google-result', async () => {
    // Start consent from the options click so Chrome receives the user gesture.
    const fields = browserOnly && googleSetupNeedsConsent ? {accessToken: await authorizeBrowserGoogle()} : {};
    await call('provision_google', fields);
    return 'Google Doc and Apps Script connected.';
  });
});
get('google-form').addEventListener('submit', event => {
  event.preventDefault();
  void submit(event.submitter, 'google-result', async () => {
    const reply = await call('connect_google', {endpoint: get('deployment').value.trim(),
      key: get('write-token').value.trim()});
    get('write-token').value = '';
    return reply.checked ? 'Google Docs connection verified.' : 'Receiver version verified. Try a capture to confirm access.';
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
    key => key.startsWith('sceneJob:') || ['sceneGeminiKey', 'sceneDeployment', 'sceneLatest', 'sceneUpload'].includes(key)))) void refresh();
});
void refresh();
