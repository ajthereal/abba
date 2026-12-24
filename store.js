// What he writes, kept on this device: a tiny IndexedDB key/value store, AES-GCM encrypted with a key
// derived from the device token. Readable only while unlocked. Every call rejects (never throws
// synchronously) when storage is unavailable, so the app keeps working without it.
const enc = new TextEncoder();
let key = null, dbP = null, chain = Promise.resolve();

function db() {
  if (!dbP) {
    dbP = new Promise((res, rej) => {
      const slow = setTimeout(() => rej(new Error('storage did not answer')), 3000);
      const r = indexedDB.open('abba', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { clearTimeout(slow); r.result.onclose = () => { dbP = null; }; res(r.result); };
      r.onerror = () => { clearTimeout(slow); rej(r.error); };
    });
    dbP.catch(() => { dbP = null; });
  }
  return dbP;
}

async function tx(mode, fn, again = true) {
  try {
    const d = await db();
    return await new Promise((res, rej) => {
      const t = d.transaction('kv', mode); const q = fn(t.objectStore('kv'));
      t.oncomplete = () => res(q.result);
      t.onerror = t.onabort = () => rej(t.error || new Error('storage failed'));
    });
  } catch (e) {
    if (!again) throw e;
    dbP = null; // iOS can drop the connection while the app is in the background
    return tx(mode, fn, false);
  }
}

const queue = (job) => { chain = chain.catch(() => {}).then(job); return chain; };

export async function open(token) {
  const base = await crypto.subtle.importKey('raw', enc.encode(token), 'HKDF', false, ['deriveKey']);
  key = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode('abba-store-v1') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export const close = () => { key = null; };

// null or undefined removes the entry, so has() tells what is waiting without the key.
export function put(name, value) {
  const k = key;
  if (!k) return Promise.reject(new Error('locked'));
  const text = value == null ? null : JSON.stringify(value);
  return queue(async () => {
    if (text === null) return tx('readwrite', (s) => s.delete(name));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(text));
    return tx('readwrite', (s) => s.put({ iv, ct }, name));
  });
}
export async function get(name) {
  const k = key;
  if (!k) throw new Error('locked');
  await chain.catch(() => {});
  const r = await tx('readonly', (s) => s.get(name));
  if (!r) return null;
  try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: r.iv }, k, r.ct))); }
  catch { return null; } // written under an earlier device key
}
export const has = (name) => tx('readonly', (s) => s.count(name)).then((n) => n > 0);
export const clear = () => queue(() => tx('readwrite', (s) => s.clear()));
