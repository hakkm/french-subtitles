import {googleWebClientId} from './browser-google-config.js';
import {jsonRequest, receiverPost, receiverStatus, validateDeployment} from './browser-receiver.js';
import {languageSpec, normalizeLanguages} from './languages.js';

const docs = 'https://docs.googleapis.com/v1/documents';
const scripts = 'https://script.googleapis.com/v1/projects';
const draftKey = 'sceneGoogleDraft';
const idPattern = /^[\w-]+$/;
const googleSetupConfigured = Boolean(googleWebClientId || chrome.runtime.getManifest().oauth2?.client_id);
const braveMessage = 'Brave setup needs a build with a Google Web OAuth client. You can connect an existing deployment below.';
let provisioning = false;

async function usesBrave() {
  return navigator.userAgentData?.brands.some(({brand}) => brand === 'Brave') ||
    (await navigator.brave?.isBrave?.()) === true;
}

export function docUrl(docId) {
  return idPattern.test(docId || '') ? `https://docs.google.com/document/d/${docId}/edit` : '';
}

export async function googleSetupState(deployment) {
  const {[draftKey]: draft} = await chrome.storage.local.get(draftKey);
  const doc = draft?.documentId || deployment?.documentId;
  const script = draft?.scriptId;
  const blocked = googleSetupConfigured && !googleWebClientId && await usesBrave();
  return {googleSetupAvailable: googleSetupConfigured && !blocked,
    googleSetupError: blocked ? braveMessage : '', googleSetupStarted: Boolean(draft),
    googleSetupNeedsConsent: googleSetupConfigured && !blocked && !draft?.endpoint,
    document: docUrl(doc),
    script: idPattern.test(script || '') ? `https://script.google.com/home/projects/${script}/edit` : ''};
}

export async function provisionGoogle(connect, accessToken, languages, customName = '') {
  if (!googleSetupConfigured) throw new Error('This build has no Google OAuth client.');
  if (!googleWebClientId && await usesBrave()) throw new Error(braveMessage);
  if (provisioning) throw new Error('Google setup is already running.');
  provisioning = true;
  try {
    const local = chrome.storage.local;
    const {[draftKey]: draft = {}} = await local.get(draftKey);
    const save = () => local.set({[draftKey]: draft});
    const activeLanguages = normalizeLanguages(draft.languages || languages);
    const spec = languageSpec(activeLanguages);
    const title = (typeof customName === 'string' && customName.trim().slice(0, 120)) ||
      (typeof draft.name === 'string' && draft.name.trim()) || spec.docTitle;
    if (!draft.endpoint) {
      if (typeof accessToken !== 'string' || !accessToken) throw new Error('Click Sign in with Google to authorize setup.');
      const request = (method, url, body) => jsonRequest(url, {method,
        headers: {Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json'}, body: JSON.stringify(body)},
        url.startsWith(scripts) ? 'Apps Script setup failed. Check Apps Script API access and try again.'
          : 'Google Docs setup failed. Check the Docs API and try again.');
      if (!draft.documentId) {
        const result = await request('POST', docs, {title});
        if (!idPattern.test(result.documentId || '')) throw new Error('Google did not return a document ID.');
        draft.documentId = result.documentId;
        draft.name = title;
        draft.languages = activeLanguages;
        draft.key = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
        await save();
      }
      if (!draft.scriptId) {
        const result = await request('POST', scripts, {title: 'Scene Capture', parentId: draft.documentId});
        if (!idPattern.test(result.scriptId || '')) throw new Error('Google did not return a script ID.');
        draft.scriptId = result.scriptId;
        await save();
      }
      const url = `${scripts}/${encodeURIComponent(draft.scriptId)}`;
      if (!draft.version) {
        const template = await fetch(chrome.runtime.getURL('google-receiver.gs'));
        if (!template.ok) throw new Error('This build is missing its Apps Script receiver.');
        const source = (await template.text())
          .replace("'YOUR_DOCUMENT_ID'", JSON.stringify(draft.documentId))
          .replace("const PROVISIONED_WRITE_TOKEN = '';",
            `const PROVISIONED_WRITE_TOKEN = ${JSON.stringify(draft.key)};`)
          .replace(/const HEADERS = \[[^\n]*\];/, `const HEADERS = ${JSON.stringify(spec.headers)};`)
          .replace(/const COLUMN_RTL = \[[^\n]*\];/, `const COLUMN_RTL = ${JSON.stringify(spec.columnRtl)};`)
          .replace(/const SOURCE_LOCALE = '[^']*';/, `const SOURCE_LOCALE = ${JSON.stringify(spec.sourceLocale)};`);
        const manifest = {timeZone: 'Etc/UTC', runtimeVersion: 'V8',
          dependencies: {enabledAdvancedServices: [{userSymbol: 'Docs', serviceId: 'docs', version: 'v1'}]},
          oauthScopes: ['https://www.googleapis.com/auth/documents'],
          webapp: {access: 'ANYONE_ANONYMOUS', executeAs: 'USER_DEPLOYING'}};
        await request('PUT', url + '/content', {files: [
          {name: 'appsscript', type: 'JSON', source: JSON.stringify(manifest)},
          {name: 'Code', type: 'SERVER_JS', source}
        ]});
        const version = await request('POST', url + '/versions', {description: 'Scene Capture'});
        if (!Number.isInteger(version.versionNumber) || version.versionNumber < 1) {
          throw new Error('Google did not return a script version.');
        }
        draft.version = version.versionNumber;
        await save();
      }
      const deployment = await request('POST', url + '/deployments', {versionNumber: draft.version,
        manifestFileName: 'appsscript', description: 'Scene Capture'});
      const endpoint = deployment.entryPoints?.find(point => point.entryPointType === 'WEB_APP')?.webApp?.url;
      validateDeployment(endpoint, draft.key);
      draft.endpoint = endpoint;
      await save();
    }
    validateDeployment(draft.endpoint, draft.key);
    try {
      const status = await receiverStatus(draft.endpoint, spec.minLayoutVersion);
      if (status.connection_check !== true) throw new Error('Connection verification unavailable.');
      await receiverPost(draft.endpoint, {token: draft.key, check_connection: true}, spec.minLayoutVersion);
    } catch (error) {
      // setup() grants access and initializes the newly deployed receiver's write token.
      if (error.status === 401 || error.status === 403) return {needsAuthorization: true};
      throw error;
    }
    await connect({endpoint: draft.endpoint, key: draft.key, documentId: draft.documentId,
      name: draft.name || title, languages: draft.languages || activeLanguages});
    await local.remove(draftKey);
    return {needsAuthorization: false};
  } finally {
    provisioning = false;
  }
}
