// RAELOS archive vault: the page side (see references/static-archive.md, "The vault").
//
// A sealed course archive keeps its question bank, database, private texts and podcasts encrypted
// (AES-GCM, key from the learner's archive password with PBKDF2). This script is the only one the
// course page loads at first. It asks for the password (or finds the key this device remembered),
// then decrypts the private manifest, makes the sealed files readable to the archive's own bridge,
// and only then starts the frozen bridge and app bundle, unchanged. The app keeps the look it had
// when it was frozen; this script adds nothing inside it.
(function () {
  'use strict';
  const P = window.__LOS_VAULT_PAGE__;
  if (!P) return;
  const nativeFetch = window.fetch.bind(window);
  const VAULT_URL = new URL(P.vault || '../vault.json', document.baseURI);
  const SHELF_URL = new URL(P.shelf || '../', document.baseURI);
  const OPEN_FLAG = 'los-vault-open';
  const MAGIC = [76, 79, 83, 86, 49]; // "LOSV1"

  // ---------------------------------------------------------------- key store (this device only)
  function idb() {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('los-vault', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('keys');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  }
  async function keyStore(mode, action) {
    const db = await idb();
    try {
      return await new Promise((resolve, reject) => {
        const request = action(db.transaction('keys', mode).objectStore('keys'));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  }

  // ---------------------------------------------------------------- crypto
  const bytesOf = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  async function derive(password, vault) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt: bytesOf(vault.kdf.salt), iterations: vault.kdf.iterations },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  }
  async function decrypt(key, data) {
    if (data.length < 33 || MAGIC.some((b, i) => data[i] !== b)) throw new Error('不是存档保险箱里的文件');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(5, 17) }, key, data.subarray(17));
    return new Uint8Array(plain);
  }
  async function fits(key, vault) {
    try {
      return new TextDecoder().decode(await decrypt(key, bytesOf(vault.check))) === 'los-vault-check';
    } catch {
      return false;
    }
  }
  async function sealed(name) {
    const response = await nativeFetch(new URL(name, document.baseURI), { cache: 'no-cache' });
    if (!response.ok) throw new Error(name + '：' + response.status);
    return new Uint8Array(await response.arrayBuffer());
  }

  // ---------------------------------------------------------------- the password page
  function css() {
    const style = document.createElement('style');
    style.textContent = `
      .los-vault{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:24px;
        background:#f5f6f8;color:#1d2733;font:16px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Segoe UI",sans-serif}
      .los-vault form{width:min(380px,100%);display:grid;gap:12px;padding:26px 24px;border-radius:18px;
        background:#fff;box-shadow:0 18px 40px rgba(20,30,50,.10);border:1px solid #e3e6ec}
      .los-vault h1{margin:0;font-size:21px}.los-vault p{margin:0;color:#56616f;font-size:14px}
      .los-vault input[type=password]{width:100%;box-sizing:border-box;padding:12px;border-radius:10px;
        border:1px solid #cdd3dc;font:inherit;background:#fafbfc}
      .los-vault label.remember{display:flex;gap:8px;align-items:center;font-size:14px;color:#3b4654}
      .los-vault button{padding:12px;border:0;border-radius:10px;background:#2c3e57;color:#fff;font:inherit;font-weight:600}
      .los-vault button:disabled{opacity:.6}.los-vault .error{color:#a3333d;font-size:14px;min-height:1em}
      .los-vault a{color:#56616f;font-size:14px}.los-vault small{color:#7a8491;font-size:12px}`;
    document.head.append(style);
  }
  function ask(vault) {
    return new Promise((resolve) => {
      css();
      const shell = document.createElement('div');
      shell.className = 'los-vault';
      shell.innerHTML = `<form autocomplete="on">
          <h1></h1>
          <p class="when"></p>
          <p>输入存档密码。内容在这台设备上解开，不会发到任何地方。</p>
          <input type="text" name="username" autocomplete="username" value="学习系统存档" hidden>
          <input type="password" name="password" autocomplete="current-password" placeholder="存档密码" required>
          <label class="remember"><input type="checkbox" checked> 在这台设备上记住</label>
          <div class="error" role="alert"></div>
          <button type="submit">打开</button>
          <a class="back">← 回到书架</a>
          <small>忘了密码：网上这份打不开，Mac 上的备份还在，可以换密码重新封存。</small>
        </form>`;
      shell.querySelector('h1').textContent = P.title || '学习系统存档';
      shell.querySelector('.when').textContent = P.frozen_label || '';
      shell.querySelector('.back').href = SHELF_URL.href;
      const form = shell.querySelector('form');
      const input = shell.querySelector('input[type=password]');
      const remember = shell.querySelector('input[type=checkbox]');
      const error = shell.querySelector('.error');
      const button = shell.querySelector('button');
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        button.disabled = true;
        button.textContent = '正在解开…';
        error.textContent = '';
        const key = await derive(input.value, vault).catch(() => null);
        if (!key || !(await fits(key, vault))) {
          button.disabled = false;
          button.textContent = '打开';
          error.textContent = '密码不对，再试一次。';
          input.select();
          return;
        }
        await keyStore('readwrite', (s) => s.put({ key, remember: remember.checked, at: new Date().toISOString() }, vault.id))
          .catch(() => {});
        shell.remove();
        resolve(key);
      });
      const attach = () => { document.body.append(shell); input.focus(); };
      if (document.body) attach(); else document.addEventListener('DOMContentLoaded', attach);
    });
  }

  async function lock() {
    try {
      const vault = await (await nativeFetch(VAULT_URL, { cache: 'no-cache' })).json();
      await keyStore('readwrite', (s) => s.delete(vault.id));
    } catch { /* the reload still asks again in this tab */ }
    sessionStorage.removeItem(OPEN_FLAG);
    location.reload();
  }

  // ---------------------------------------------------------------- start the frozen archive
  function loadScript(src, module) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      if (module) { script.type = 'module'; script.crossOrigin = ''; }
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error('载入失败：' + src));
      document.head.append(script);
    });
  }
  async function serviceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.addEventListener('message', async (event) => {
      const message = event.data;
      const port = event.ports && event.ports[0];
      if (!message || message.type !== 'los-vault-api' || !port) return;
      // An <img> (or other element) asked the API: answer it from the archive's bridge.
      try {
        const response = await window.fetch(message.url);
        const body = await response.arrayBuffer();
        port.postMessage({ status: response.status, headers: [...response.headers], body }, [body]);
      } catch {
        port.postMessage({ status: 502, headers: [], body: null });
      }
    });
    navigator.serviceWorker.startMessages();
    try {
      await navigator.serviceWorker.register('./sw.js');
    } catch {
      return;
    }
    if (navigator.serviceWorker.controller) return;
    await new Promise((resolve) => {
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
      window.setTimeout(resolve, 4000);
    });
  }
  function prefetchOnOpen(audioIndex) {
    // Opening an episode page starts its download, so play is usually ready at once.
    const pattern = P.episode_hash ? new RegExp(P.episode_hash) : null;
    if (!pattern) return;
    const started = new Set();
    const look = async () => {
      const match = pattern.exec(location.hash);
      if (!match || started.has(match[1])) return;
      started.add(match[1]);
      const files = await audioIndex;
      const file = files.find((item) => item.name.startsWith(match[1] + '.'));
      if (file) nativeFetch(new URL('archive-audio/' + file.name, document.baseURI), { headers: { Range: 'bytes=0-1' } }).catch(() => {});
    };
    window.addEventListener('hashchange', look);
    look();
  }

  (async () => {
    const vault = await (await nativeFetch(VAULT_URL, { cache: 'no-cache' })).json();
    const saved = await keyStore('readonly', (s) => s.get(vault.id)).catch(() => undefined);
    let key = null;
    if (saved && saved.key && (saved.remember || sessionStorage.getItem(OPEN_FLAG) === vault.id) && await fits(saved.key, vault)) {
      key = saved.key;
    } else {
      key = await ask(vault);
    }
    sessionStorage.setItem(OPEN_FLAG, vault.id);

    const files = new Set(P.sealed.map((name) => new URL(name, document.baseURI).pathname));
    window.fetch = async function (input, init) {
      const url = new URL(input instanceof Request ? input.url : String(input), document.baseURI);
      if (url.origin === location.origin && files.has(url.pathname)) {
        const plain = await decrypt(key, await sealed(url.pathname + '.enc'));
        return new Response(plain, { status: 200, headers: { 'content-type': 'application/octet-stream' } });
      }
      return nativeFetch(input, init);
    };
    window.__LOS_VAULT__ = { lock };

    if (P.gate) {
      // The frozen app still has its own access gate. The vault is the lock now, so the gate opens
      // with a marker sealed into the bundle, and the app's "lock again" locks the vault.
      localStorage.setItem(P.gate.key, P.gate.marker);
      const removeItem = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (name) {
        removeItem.call(this, name);
        if (this === window.localStorage && name === P.gate.key) window.setTimeout(lock, 30);
      };
    }

    const privateFields = JSON.parse(new TextDecoder().decode(await decrypt(key, await sealed(P.private))));
    window.__LOS_ARCHIVE_MANIFEST__ = Object.assign({}, P.manifest, privateFields);
    await serviceWorker();
    const audioIndex = nativeFetch(new URL('archive-audio/index.json', document.baseURI))
      .then((r) => (r.ok ? r.json() : { files: [] })).then((index) => index.files || []).catch(() => []);
    prefetchOnOpen(audioIndex);
    if (P.bridge) await loadScript(new URL(P.bridge, document.baseURI).href, false);
    for (const src of P.modules || []) await loadScript(new URL(src, document.baseURI).href, true);
  })().catch((error) => {
    document.body.innerHTML = '';
    const box = document.createElement('p');
    box.style.cssText = 'margin:40px auto;max-width:420px;font:16px/1.6 system-ui,sans-serif;padding:0 20px';
    box.textContent = '存档没能打开：' + String(error && error.message || error);
    document.body.append(box);
    throw error;
  });
})();
