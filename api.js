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
    if (e.name === 'AbortError') throw new ApiError('the server took too long to answer', 'timeout');
    throw new ApiError(navigator.onLine === false ? 'you are offline' : 'could not reach the server', 'network');
  } finally { clearTimeout(timer); }
  let body;
  try { body = await res.json(); }
  catch { throw new ApiError(`the server sent something unexpected (HTTP ${res.status}). Check the web app URL and that it is deployed for "Anyone".`, 'bad-response'); }
  if (!body.ok) throw new ApiError(body.error || 'unknown error', body.code);
  return body.data;
}

export const call = (action, payload, timeoutMs) => rawCall(base, action, payload, tokenGetter(), timeoutMs);
