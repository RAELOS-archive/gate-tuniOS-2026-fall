// Learning OS static archive bridge (ARCHIVE-01, port of the reference engine's bridge).
//
// Loaded before the app bundle. It starts Python (Pyodide) in this page, runs the real Study Core
// FastAPI app on a frozen copy of the database, and answers every fetch to /api/v1/... from it.
// New play changes only this browser's copy, saved in IndexedDB; nothing is sent anywhere.
// Several course archives may share one site (one origin), so the saved copy lives in a database
// named after the course, and responses stay bytes so images and sounds survive.
(function () {
  'use strict';
  const M = window.__LOS_ARCHIVE_MANIFEST__;
  if (!M) return;
  const BASE = new URL('archive/', document.baseURI);
  const ROOT = new URL('.', document.baseURI).pathname;
  const DB_FILE = '/srv/data/learning.sqlite';
  const SAVE_KEY = 'db:' + M.build_id;
  const IDB_NAME = 'los-archive:' + (M.course || 'course');
  const nativeFetch = window.fetch.bind(window);

  // ---------------------------------------------------------------- loading screen
  let overlay = null;
  function status(text, failed) {
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.setAttribute('role', 'status');
      overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:grid;place-items:center;'
        + 'background:rgba(244,250,247,.96);color:#17364c;font:15px/1.6 system-ui,-apple-system,sans-serif;'
        + 'padding:24px;text-align:center';
      const attach = () => document.body && document.body.appendChild(overlay);
      if (document.body) attach(); else document.addEventListener('DOMContentLoaded', attach);
    }
    overlay.innerHTML = '';
    const box = document.createElement('div');
    box.style.maxWidth = '420px';
    const title = document.createElement('b');
    title.textContent = failed ? '存档没能启动' : '正在打开学习系统存档';
    const line = document.createElement('p');
    line.textContent = text;
    box.append(title, line);
    if (failed) {
      const retry = document.createElement('button');
      retry.textContent = '重新载入';
      retry.onclick = () => location.reload();
      box.append(retry);
    } else {
      const note = document.createElement('small');
      note.textContent = '第一次打开要下载约 25 MB，之后会快很多。';
      box.append(note);
    }
    overlay.append(box);
  }
  function done() {
    if (overlay) overlay.remove();
    overlay = null;
  }

  // ---------------------------------------------------------------- this browser's saved copy
  function idb() {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(IDB_NAME, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('files');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  }
  async function store(mode, action) {
    const db = await idb();
    try {
      return await new Promise((resolve, reject) => {
        const request = action(db.transaction('files', mode).objectStore('files'));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  }
  const load = (key) => store('readonly', (s) => s.get(key)).catch(() => undefined);
  const save = (key, value) => store('readwrite', (s) => s.put(value, key));
  const forget = (key) => store('readwrite', (s) => s.delete(key));
  const keys = () => store('readonly', (s) => s.getAllKeys()).catch(() => []);

  async function bytes(name) {
    const response = await nativeFetch(new URL(name, BASE), { cache: 'no-cache' });
    if (!response.ok) throw new Error(name + '：' + response.status);
    return new Uint8Array(await response.arrayBuffer());
  }
  async function gunzip(data) {
    if (data[0] !== 0x1f || data[1] !== 0x8b) return data;
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error('载入失败：' + src));
      document.head.append(script);
    });
  }

  // ---------------------------------------------------------------- start Python
  let py = null;
  let handler = null;
  const ready = (async () => {
    status('正在载入 Python 运行环境…');
    await loadScript(new URL('pyodide/pyodide.js', BASE).href);
    py = await window.loadPyodide({ indexURL: new URL('pyodide/', BASE).href });
    status('正在载入程序…');
    await py.loadPackage(M.packages, { messageCallback: () => {}, errorCallback: () => {} });
    const [app, data, boot] = await Promise.all([bytes('app.zip'), bytes('data.zip'),
      nativeFetch(new URL('boot.py', BASE)).then((r) => r.text())]);
    py.FS.mkdirTree('/srv/data');
    py.unpackArchive(app, 'zip', { extractDir: '/srv' });
    py.unpackArchive(data, 'zip', { extractDir: '/srv/data' });
    status('正在载入学习记录…');
    const saved = await load(SAVE_KEY);
    py.FS.writeFile(DB_FILE, saved instanceof Uint8Array ? saved : await gunzip(await bytes(M.database)));
    for (const key of await keys()) {
      if (typeof key === 'string' && key.startsWith('db:') && key !== SAVE_KEY) await forget(key).catch(() => {});
    }
    py.globals.set('ARCHIVE_ENV_JSON', JSON.stringify(M.env));
    await py.runPythonAsync(boot);
    handler = py.globals.get('handle_request');
    done();
  })().catch((error) => {
    status(String(error && error.message || error).split('\n').slice(-3).join(' '), true);
    throw error;
  });

  // ---------------------------------------------------------------- keep new play in this browser
  let timer = null;
  let saving = Promise.resolve();
  function flush() {
    if (!py) return saving;
    window.clearTimeout(timer);
    timer = null;
    const copy = py.FS.readFile(DB_FILE).slice();
    saving = saving.then(() => save(SAVE_KEY, copy)).catch(() => {});
    return saving;
  }
  function later() {
    window.clearTimeout(timer);
    timer = window.setTimeout(flush, 1200);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer) flush();
  });
  window.addEventListener('pagehide', () => { if (timer) flush(); });

  window.__LOS_ARCHIVE__ = {
    frozen_at: M.frozen_at,
    label: M.label,
    result: M.result,
    reset: async () => {
      window.clearTimeout(timer);
      timer = null;
      await saving;
      await forget(SAVE_KEY);
      location.reload();
    },
  };

  // ---------------------------------------------------------------- answer the app's API calls
  window.fetch = async function (input, init) {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input), document.baseURI);
    if (url.origin !== location.origin || !/\/api\/v1\/|\/health$/.test(url.pathname)) {
      return nativeFetch(input, init);
    }
    const options = init || {};
    const path = (url.pathname.startsWith(ROOT) ? '/' + url.pathname.slice(ROOT.length) : url.pathname) + url.search;
    const method = String(options.method || (request && request.method) || 'GET').toUpperCase();
    let body = options.body !== undefined ? options.body : request ? await request.clone().text() : '';
    if (body && typeof body !== 'string') body = await new Response(body).text();
    const headers = {};
    new Headers(options.headers || (request && request.headers) || {}).forEach((value, key) => { headers[key] = value; });
    await ready;
    const result = await handler(method, path, JSON.stringify(headers), body || '');
    const [code, headerJson, payload] = result && typeof result.toJs === 'function' ? result.toJs() : result;
    if (result && typeof result.destroy === 'function') result.destroy();
    if (method !== 'GET' && method !== 'HEAD') later();
    const empty = code === 204 || code === 304 || method === 'HEAD';
    return new Response(empty ? null : payload, { status: code, headers: JSON.parse(headerJson) });
  };
})();
