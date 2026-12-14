const receiverMessage = 'The Google Docs receiver is unavailable. Check the deployment URL and access settings.';
const layoutMessage = minLayout => `Google Docs needs a compatible receiver (layout ${minLayout} or newer). Captures stay in the queue.`;

export async function jsonRequest(url, options, message) {
  let response;
  try {
    response = await fetch(url, {...options, credentials: 'omit', cache: 'no-store',
      signal: AbortSignal.timeout(25000)});
  } catch {
    throw new RequestError(message, true);
  }
  if (!response.ok) {
    throw new RequestError(message, response.status === 408 || response.status === 429 || response.status >= 500,
      response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new RequestError(message, false);
  }
}

export class RequestError extends Error {
  constructor(message, retryable, status) {
    super(message);
    this.retryable = retryable;
    this.status = status;
  }
}

function current(result, minLayout = 6) {
  return result?.ok === true && result.schema_version === 2 &&
    Number.isInteger(result.layout_version) && result.layout_version >= minLayout;
}

export async function receiverStatus(endpoint, minLayout = 6) {
  const status = await jsonRequest(endpoint, {headers: {Accept: 'application/json'}}, receiverMessage);
  if (!current(status, minLayout) || status.service !== 'french-text-capture') throw new Error(layoutMessage(minLayout));
  return status;
}

export async function receiverPost(endpoint, payload, minLayout = 6) {
  const result = await jsonRequest(endpoint, {method: 'POST',
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)}, receiverMessage);
  if (result?.retryable === true || result?.error === 'Busy; retry later') {
    throw new RequestError('Google Docs is busy. The capture will be retried.', true);
  }
  if (result?.error === 'Unauthorized') throw new RequestError('The receiver rejected the write token.', false, 401);
  if (result?.ok !== true) throw new Error(result?.error || 'The receiver rejected the request. Check the deployment and Docs authorization.');
  if (!current(result, minLayout)) throw new Error(layoutMessage(minLayout));
  return result;
}

export function validateDeployment(endpoint, key) {
  if (!/^https:\/\/script\.google\.com\/(?:macros\/s|a\/macros\/[\w.-]+\/s)\/[\w-]+\/exec$/.test(endpoint || '')) {
    throw new Error('Enter the Apps Script deployment URL ending in /exec.');
  }
  if (typeof key !== 'string' || key.length < 32 || key.length > 256) {
    throw new Error('Enter the write token from the Apps Script deployment.');
  }
}

export function captureSource({page_url, title, playback_seconds}) {
  const source = {};
  if (typeof title === 'string' && title.trim()) source.title = title.trim().slice(0, 1000);
  const timed = Number.isFinite(playback_seconds) && playback_seconds >= 0 && playback_seconds < 1e9;
  if (timed) source.playback_seconds = playback_seconds;
  if (typeof page_url !== 'string' || page_url.length > 8192) return source;
  let url;
  try {
    url = new URL(page_url);
  } catch {
    return source;
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return source;
  source.page_url = page_url;
  if (!timed) return source;
  const embed = url.pathname.startsWith('/embed/');
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(url.hostname) &&
      (embed || url.pathname === '/watch' || url.pathname.startsWith('/shorts/') || url.hostname === 'youtu.be')) {
    url.searchParams.delete('t');
    url.searchParams.delete('start');
    url.searchParams.set(embed ? 'start' : 't', Math.floor(playback_seconds));
  }
  const parameter = '__vts_7c94e2b1_seek_seconds';
  if (url.searchParams.has(parameter)) url.searchParams.delete(parameter);
  // Keep existing query bytes intact on non-YouTube sites when adding the timestamp.
  const seconds = playback_seconds.toLocaleString('en-US', {useGrouping: false, maximumFractionDigits: 20});
  url.search += (url.search ? '&' : '?') + parameter + '=' + seconds;
  if (url.href.length <= 8192) {
    source.page_url = url.href;
    source.link = url.href;
  }
  return source;
}
