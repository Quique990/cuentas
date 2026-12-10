/*
 * Guardado de datos.
 *  - Modo GitHub: lee y escribe un archivo JSON en tu repositorio privado mediante la API de GitHub.
 *    El token se guarda cifrado con la contraseña de la app (PBKDF2 + AES-GCM); sin la contraseña no se puede usar.
 *  - Modo local: guarda los datos solo en este navegador (para probar).
 */
(function () {
  'use strict';
  const KEY_CFG = 'cuentas.config';
  const KEY_LOCAL = 'cuentas.datosLocales';
  const KEY_SES = 'cuentas.sesion';
  const API = 'https://api.github.com';
  const ITER = 310000;
  // Repositorio público de la app: aquí se guardan las cuentas (cifradas) para entrar desde otros dispositivos.
  const APP_REPO = 'Quique990/cuentas';
  const ITER_CUENTA = 600000; // el archivo es público: más iteraciones para frenar ataques de fuerza bruta
  const MIN_PASS = 8;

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
    async setPassword(pw) {
      if (!this.token) throw new Error('La app está bloqueada');
      const c = this.getConfig();
      c.enc = await cifrar(this.token, pw);
      c.enc.pin = /^\d+$/.test(pw);
      c.enc.len = pw.length;
      delete c.token; // nunca se guarda el token sin cifrar
      this.setConfig(c);
    },

    // ---------- Cuenta (nombre + contraseña) para entrar desde cualquier dispositivo ----------
    // Archivo público cuentas/<hash del nombre>.json en el repo de la app. Dentro, cifrado con la
    // contraseña: token, usuario de GitHub, repo y archivo de datos. El nombre no aparece en claro.
    MIN_PASS,
    async rutaCuenta(nombre) {
      const n = String(nombre).trim().toLowerCase();
      const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('mis-cuentas:' + n)));
      return `/repos/${APP_REPO}/contents/cuentas/${Array.from(h.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('')}.json`;
    },
    async leerCuenta(nombre) {
      let r;
      try {
        r = await fetch(API + await this.rutaCuenta(nombre), { cache: 'no-store', headers: { 'Accept': 'application/vnd.github+json' } });
      } catch (e) { throw new Error('Sin conexión con GitHub'); }
      if (r.status === 404) return null;
      if (r.status === 403 || r.status === 429) throw new Error('GitHub limita los intentos. Prueba dentro de un rato.');
      if (!r.ok) throw new Error('Error de GitHub (' + r.status + ')');
      const j = await r.json();
      return { sha: j.sha, cuenta: JSON.parse(b64dec(j.content)) };
    },
    /* Entrar con nombre y contraseña: deja el dispositivo conectado (falta elegir el PIN). */
    async iniciarSesion(nombre, pw) {
      const f = await this.leerCuenta(nombre);
      if (!f) throw new Error(`No existe ninguna cuenta «${String(nombre).trim()}». Créala primero en el dispositivo donde ya usas la app (te lo ofrece al entrar, o en Ajustes) o pulsa Registrarse.`);
      let datos;
      try { datos = JSON.parse(await descifrar(f.cuenta.enc, pw)); } catch (e) { throw new Error('Contraseña incorrecta'); }
      this.setConfig({ mode: 'github', owner: datos.owner, repo: datos.repo, path: datos.path, nombre: String(nombre).trim() });
      this.setToken(datos.token);
    },
    /* Crea o actualiza la cuenta con el token que hay en memoria. */
    async guardarCuenta(nombre, pw) {
      if (!this.token) throw new Error('La app está bloqueada');
      if (String(pw).length < MIN_PASS) throw new Error(`La contraseña debe tener al menos ${MIN_PASS} caracteres`);
      const c = this.getConfig();
      const enc = await cifrar(JSON.stringify({ token: this.token, owner: c.owner, repo: c.repo, path: c.path }), pw, ITER_CUENTA);
      const existente = await this.leerCuenta(nombre);
      const body = { message: 'Cuenta de acceso', content: b64enc(JSON.stringify({ v: 1, enc })) };
      if (existente) body.sha = existente.sha;
      const r = await this.req(await this.rutaCuenta(nombre), { method: 'PUT', body });
      if (r.status === 403 || r.status === 404) {
        throw new Error(`El token no puede escribir en el repositorio ${APP_REPO}. En GitHub, edita el token y añade ese repositorio con permiso Contents: Read and write.`);
      }
      if (!r.ok) throw new Error('No se pudo guardar la cuenta (' + r.status + ')');
      c.nombre = String(nombre).trim();
      this.setConfig(c);
    },
    existeCuenta: async function (nombre) { return !!(await this.leerCuenta(nombre)); },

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
