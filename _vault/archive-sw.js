// RAELOS archive vault: the service worker side (see references/static-archive.md, "The vault").
//
// Each sealed course folder has a two-line sw.js that sets self.LOS_VAULT_SW and imports this file.
// It does two things for pages in its folder:
//  - podcast audio: archive-audio/<episode>.m4a exists only encrypted (<episode>.m4a.enc). The
//    encrypted file is kept in Cache Storage once fetched (so an episode heard once, or downloaded
//    from the shelf, plays without the network), decrypted with the key this device remembered, and
//    answered with byte ranges so the player can seek (Safari asks for ranges);
//  - API requests made by elements (an <img> in a blog post) never pass the page's fetch, where the
//    archive's bridge answers the API. They are handed to the page and answered from there.
// Nothing here caches decrypted content on disk.
'use strict';
const CONFIG = self.LOS_VAULT_SW || {};
const SCOPE = new URL(self.registration.scope);
const VAULT_URL = new URL(CONFIG.vault || '../vault.json', SCOPE);
const AUDIO_DIR = new URL('archive-audio/', SCOPE).pathname;
const AUDIO_CACHE = 'los-vault-audio';
const MAGIC = [76, 79, 83, 86, 49]; // "LOSV1"
const plainCache = new Map();
const pending = new Map();
let vaultId = null;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  if (request.method !== 'GET' && request.method !== 'HEAD') return;
  if (url.pathname.startsWith(AUDIO_DIR) && /\.(m4a|mp3|aac|wav)$/i.test(url.pathname)) {
    event.respondWith(audio(request, url).catch(() => new Response('', { status: 500 })));
  } else if (url.pathname.includes('/api/v1/') && request.method === 'GET') {
    event.respondWith(forward(event, url));
  }
});

function idb() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('los-vault', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
async function currentKey() {
  if (!vaultId) vaultId = (await (await fetch(VAULT_URL, { cache: 'no-cache' })).json()).id;
  const db = await idb();
  try {
    const saved = await new Promise((resolve, reject) => {
      const request = db.transaction('keys', 'readonly').objectStore('keys').get(vaultId);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return saved && saved.key ? saved.key : null;
  } finally {
    db.close();
  }
}
async function decrypt(key, data) {
  if (data.length < 33 || MAGIC.some((b, i) => data[i] !== b)) throw new Error('not sealed');
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(5, 17) }, key, data.subarray(17));
}

async function encrypted(path) {
  const cache = await caches.open(AUDIO_CACHE);
  const address = new URL(path + '.enc', self.location.origin).href;
  let response = await cache.match(address);
  if (!response) {
    response = await fetch(address);
    if (!response.ok) return null;
    await cache.put(address, response.clone()).catch(() => {});
  }
  return new Uint8Array(await response.arrayBuffer());
}
function plain(path, key) {
  if (plainCache.has(path)) {
    const buffer = plainCache.get(path);
    plainCache.delete(path);
    plainCache.set(path, buffer);
    return Promise.resolve(buffer);
  }
  if (!pending.has(path)) {
    pending.set(path, (async () => {
      const data = await encrypted(path);
      if (!data) return null;
      const buffer = await decrypt(key, data);
      plainCache.set(path, buffer);
      while (plainCache.size > 3) plainCache.delete(plainCache.keys().next().value);
      return buffer;
    })().finally(() => pending.delete(path)));
  }
  return pending.get(path);
}
async function audio(request, url) {
  const key = await currentKey();
  if (!key) return new Response('存档已上锁', { status: 403 });
  const buffer = await plain(url.pathname, key);
  if (!buffer) return new Response('', { status: 404 });
  const size = buffer.byteLength;
  const type = /\.mp3$/i.test(url.pathname) ? 'audio/mpeg' : /\.wav$/i.test(url.pathname) ? 'audio/wav' : 'audio/mp4';
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (!range) {
    return new Response(request.method === 'HEAD' ? null : buffer, { status: 200, headers: { ...headers, 'Content-Length': String(size) } });
  }
  let start;
  let end;
  if (range[1] === '') {
    start = Math.max(0, size - Number(range[2] || 0));
    end = size - 1;
  } else {
    start = Number(range[1]);
    end = range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
  }
  if (start >= size || end < start) {
    return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
  }
  return new Response(request.method === 'HEAD' ? null : buffer.slice(start, end + 1), {
    status: 206,
    headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
  });
}

async function forward(event, url) {
  let client = event.clientId ? await self.clients.get(event.clientId) : null;
  if (!client) {
    const windows = await self.clients.matchAll({ type: 'window' });
    client = windows.find((item) => item.url.startsWith(SCOPE.href)) || null;
  }
  if (!client) return new Response('', { status: 503 });
  const channel = new MessageChannel();
  const reply = new Promise((resolve) => {
    channel.port1.onmessage = (message) => resolve(message.data);
    setTimeout(() => resolve(null), 60000);
  });
  client.postMessage({ type: 'los-vault-api', url: url.href }, [channel.port2]);
  const answer = await reply;
  if (!answer) return new Response('', { status: 504 });
  return new Response(answer.body, { status: answer.status, headers: answer.headers });
}
