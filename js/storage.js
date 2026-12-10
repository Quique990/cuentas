/*
 * Guardado de datos.
 *  - Modo GitHub: lee y escribe un archivo JSON en tu repositorio privado mediante la API de GitHub.
 *    El token se guarda cifrado con el PIN de la app (PBKDF2 + AES-GCM); sin el PIN no se puede usar.
 *    El PIN es el mismo en todos los dispositivos: su huella está en pin.json del repositorio privado.
 *  - Modo local: guarda los datos solo en este navegador (para probar).
 */
(function () {
  'use strict';
  const KEY_CFG = 'cuentas.config';
  const KEY_LOCAL = 'cuentas.datosLocales';
  const KEY_SES = 'cuentas.sesion';
  const API = 'https://api.github.com';
  const ITER = 310000;

  function b64enc(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64dec(b64) {
    const bin = atob(String(b64).replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  const u8ToB64 = u8 => { let s = ''; u8.forEach(b => { s += String.fromCharCode(b); }); return btoa(s); };
  const b64ToU8 = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));

  // ---------- Cifrado del token ----------
  async function derivarClave(pw, salt, iter) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function cifrar(texto, pw, iter) {
    iter = iter || ITER;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const clave = await derivarClave(pw, salt, iter);
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, clave, new TextEncoder().encode(texto)));
    return { v: 1, iter, salt: u8ToB64(salt), iv: u8ToB64(iv), data: u8ToB64(data) };
  }
  async function descifrar(enc, pw) {
    const clave = await derivarClave(pw, b64ToU8(enc.salt), enc.iter || ITER);
    try {
      const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToU8(enc.iv) }, clave, b64ToU8(enc.data));
      return new TextDecoder().decode(out);
    } catch (e) {
      throw new Error('Contraseña incorrecta');
    }
  }

  const Store = {
    sha: null,
    token: null, // token descifrado, solo en memoria mientras la app está desbloqueada

    getConfig() {
      try { return JSON.parse(localStorage.getItem(KEY_CFG)); } catch (e) { return null; }
    },
    setConfig(c) { localStorage.setItem(KEY_CFG, JSON.stringify(c)); },
    clearConfig() { localStorage.removeItem(KEY_CFG); this.lock(); this.sha = null; },
    isLocal() { const c = this.getConfig(); return !!c && c.mode === 'local'; },

    // ---------- Contraseña ----------
    // El token descifrado solo vive en memoria: al recargar o volver a abrir la app se pide la contraseña.
    setToken(t) { this.token = t; },
    lock() {
      this.token = null;
      try { sessionStorage.removeItem(KEY_SES); } catch (e) { /* nada */ }
    },
    async unlock(pw) {
      this.setToken(await descifrar(this.getConfig().enc, pw));
    },
    async checkPassword(pw) {
      await descifrar(this.getConfig().enc, pw);
    },
    async setPassword(pw, pinId) {
      if (!this.token) throw new Error('La app está bloqueada');
      const c = this.getConfig();
      c.enc = await cifrar(this.token, pw);
      c.enc.pin = /^\d+$/.test(pw);
      c.enc.len = pw.length;
      if (pinId) c.enc.pinId = pinId;
      delete c.nombre;
      delete c.token; // nunca se guarda el token sin cifrar
      this.setConfig(c);
    },

    // ---------- PIN compartido entre dispositivos ----------
    // pin.json en el repositorio privado (junto al archivo de datos): huella PBKDF2 del PIN, no el PIN.
    // Así todos los dispositivos usan el mismo PIN.
    pinPath() {
      const c = this.getConfig();
      const dir = c.path.includes('/') ? c.path.slice(0, c.path.lastIndexOf('/') + 1) : '';
      return `${this.repoPath()}/contents/${(dir + 'pin.json').split('/').map(encodeURIComponent).join('/')}`;
    },
    async huellaPin(pin, salt, iter) {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: b64ToU8(salt), iterations: iter, hash: 'SHA-256' }, base, 256);
      return u8ToB64(new Uint8Array(bits));
    },
    /* Devuelve {sha, pin: {id, len, salt, iter, hash}} o null si aún no hay PIN guardado. */
    async leerPin() {
      const r = await this.req(this.pinPath());
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('No se pudo leer el PIN (' + r.status + ')');
      const j = await r.json();
      return { sha: j.sha, pin: JSON.parse(b64dec(j.content)) };
    },
    async pinCoincide(pin, p) {
      return p && String(pin).length === p.len && await this.huellaPin(pin, p.salt, p.iter) === p.hash;
    },
    /* Guarda el PIN en el repo y cifra el token de este dispositivo con él. */
    async guardarPin(pin) {
      if (!this.token) throw new Error('La app está bloqueada');
      const salt = u8ToB64(crypto.getRandomValues(new Uint8Array(16)));
      const p = { id: Date.now().toString(36), len: pin.length, iter: ITER, salt, hash: await this.huellaPin(pin, salt, ITER) };
      const actual = await this.leerPin();
      const body = { message: 'PIN de la app', content: b64enc(JSON.stringify(p)) };
      if (actual) body.sha = actual.sha;
      const r = await this.req(this.pinPath(), { method: 'PUT', body });
      if (!r.ok) throw new Error('No se pudo guardar el PIN (' + r.status + ')');
      await this.setPassword(pin, p.id);
    },

    // ---------- GitHub ----------
    repoPath() {
      const c = this.getConfig();
      return `/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}`;
    },
    filePath() {
      const c = this.getConfig();
      return `${this.repoPath()}/contents/${c.path.split('/').map(encodeURIComponent).join('/')}`;
    },

    async req(path, opts) {
      opts = opts || {};
      if (!this.token) throw new Error('La app está bloqueada');
      const headers = {
        'Authorization': 'Bearer ' + this.token,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      };
      if (opts.body) headers['Content-Type'] = 'application/json';
      let r;
      try {
        r = await fetch(API + path, {
          method: opts.method || 'GET',
          cache: 'no-store',
          headers,
          body: opts.body ? JSON.stringify(opts.body) : undefined
        });
      } catch (e) {
        throw new Error('Sin conexión con GitHub');
      }
      if (r.status === 401) throw new Error('El token no es válido o ha caducado. Crea uno nuevo y vuelve a conectar.');
      return r;
    },

    async testConnection() {
      const r = await this.req(this.repoPath());
      const c = this.getConfig();
      const nom = `${c.owner}/${c.repo}`;
      if (r.status === 404 || r.status === 403) throw new Error(`No se encuentra el repositorio ${nom} o el token no tiene acceso a él. Revisa el usuario y el nombre del repositorio.`);
      if (!r.ok) throw new Error('Error de GitHub (' + r.status + ')');
      const j = await r.json();
      if (j.permissions && j.permissions.push === false) throw new Error(`El token no tiene permiso de escritura en ${nom}`);
      return { privado: !!j.private };
    },

    async load() {
      const c = this.getConfig();
      if (c.mode === 'local') {
        const s = localStorage.getItem(KEY_LOCAL);
        return s ? JSON.parse(s) : null;
      }
      const r = await this.req(this.filePath());
      if (r.status === 404) { this.sha = null; return null; }
      if (!r.ok) throw new Error('No se pudieron leer los datos (' + r.status + ')');
      const j = await r.json();
      this.sha = j.sha;
      let text;
      if (j.content) text = b64dec(j.content);
      else {
        // Archivos de más de 1 MB: se leen como blob
        const rb = await this.req(`${this.repoPath()}/git/blobs/${j.sha}`);
        if (!rb.ok) throw new Error('No se pudieron leer los datos (' + rb.status + ')');
        text = b64dec((await rb.json()).content);
      }
      return JSON.parse(text);
    },

    /* merge(remoto) se llama si alguien (la GitHub Action) cambió el archivo mientras tanto. */
    async save(data, merge) {
      const c = this.getConfig();
      if (c.mode === 'local') {
        localStorage.setItem(KEY_LOCAL, JSON.stringify(data));
        return;
      }
      for (let intento = 0; intento < 3; intento++) {
        const body = {
          message: 'Actualización desde la app ' + new Date().toISOString().slice(0, 16).replace('T', ' '),
          content: b64enc(JSON.stringify(data, null, 1))
        };
        if (this.sha) body.sha = this.sha;
        const r = await this.req(this.filePath(), { method: 'PUT', body });
        if (r.ok) { this.sha = (await r.json()).content.sha; return; }
        if (r.status === 409 || r.status === 422) {
          const remoto = await this.load();
          if (remoto && merge) merge(remoto);
          continue;
        }
        if (r.status === 403 || r.status === 404) throw new Error('El token no tiene permiso para escribir');
        throw new Error('Error al guardar (' + r.status + ')');
      }
      throw new Error('Conflicto al guardar; recarga la app');
    }
  };

  window.Store = Store;
})();
