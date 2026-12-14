import {googleScopes} from './browser-google-scopes.js';
import {googleWebClientId} from './browser-google-config.js';

function signInError(error) {
  const message = String(error?.message || '');
  const code = message.match(/\b(?:invalid_client|unauthorized_client|invalid_scope|access_denied|admin_policy_enforced|org_internal|invalid_grant|unsupported_response_type|redirect_uri_mismatch)\b/i)?.[0];
  if (code) return `Google declined the sign-in request (${code.toLowerCase()}).`;
  if (/invalid oauth2 client id/i.test(message)) return 'Chrome rejected the OAuth client ID for this extension.';
  if (/not signed in|only the primary user|browser sign-in/i.test(message)) {
    return 'Chrome could not use the primary Google account. Check the account in the Chrome profile menu.';
  }
  if (/not granted or revoked|did not approve/i.test(message)) {
    return 'Google permissions were not granted. Reopen sign-in and approve the requested permissions.';
  }
  if (/user inactivity|create a browser window|authorization page|consent result|could not load/i.test(message)) {
    return 'The browser could not open or complete the Google consent window. Keep the extension options in focus and try again.';
  }
  if (/OAuth2 request failed:/.test(message)) {
    return 'Chrome could not get an OAuth token from Google. Check the OAuth client registration and consent-screen test user access.';
  }
  return 'Chrome could not complete Google sign-in. Check for a Google consent window or a Chrome profile sign-in prompt.';
}

async function authorizeWebGoogle() {
  const redirect = chrome.identity.getRedirectURL();
  const state = crypto.randomUUID();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({client_id: googleWebClientId, redirect_uri: redirect,
    response_type: 'token', state, scope: googleScopes.join(' '), prompt: 'select_account'});
  let response;
  try {
    response = await chrome.identity.launchWebAuthFlow({url: url.href, interactive: true});
  } catch (error) {
    throw new Error(signInError(error));
  }
  if (!response) throw new Error('The Google consent window closed before sign-in finished.');
  const callback = new URL(response);
  const payload = new URLSearchParams(callback.hash.slice(1));
  callback.hash = '';
  if (callback.href !== redirect || payload.get('state') !== state) {
    throw new Error('The Google sign-in response did not match this request.');
  }
  if (payload.has('error')) throw new Error(signInError({message: payload.get('error')}));
  const granted = new Set((payload.get('scope') || '').split(' '));
  if (!payload.get('access_token') || payload.get('token_type')?.toLowerCase() !== 'bearer' ||
      googleScopes.some(scope => !granted.has(scope))) {
    throw new Error('Approve all requested Google permissions to continue.');
  }
  return payload.get('access_token');
}

export async function authorizeBrowserGoogle() {
  if (googleWebClientId) return authorizeWebGoogle();
  let result;
  try {
    result = await chrome.identity.getAuthToken({interactive: true, enableGranularPermissions: true, scopes: googleScopes});
  } catch (error) {
    throw new Error(signInError(error));
  }
  if (!result?.token || (result.grantedScopes && googleScopes.some(scope => !result.grantedScopes.includes(scope)))) {
    throw new Error('Approve all requested Google permissions to continue.');
  }
  return result.token;
}
