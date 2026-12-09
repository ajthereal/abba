// Talks to the Apps Script backend. Every failure becomes a plain Error with a readable message.
let base = '';
let tokenGetter = () => null;

export function configure(url, getToken) { base = url; tokenGetter = getToken; }

export class ApiError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

export async function rawCall(url, action, payload = {}, token = null, timeoutMs = 90000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token, ...payload }),
      signal: ctl.signal,
      redirect: 'follow'
    });
  } catch (e) {
    if (e.name === 'AbortError') throw new ApiError('The server took too long to answer. Try again in a moment.', 'timeout');
    throw new ApiError(navigator.onLine === false ? 'You are offline. Check your connection and try again.' : "Couldn't reach the server. Check your connection and try again.", 'network');
  } finally { clearTimeout(timer); }
  let body;
  try { body = await res.json(); }
  catch { throw new ApiError(`The server sent something unexpected (HTTP ${res.status}). Try again in a moment.`, 'bad-response'); }
  if (!body.ok) throw new ApiError(body.error || 'unknown error', body.code);
  return body.data;
}

export const call = (action, payload, timeoutMs) => rawCall(base, action, payload, tokenGetter(), timeoutMs);
