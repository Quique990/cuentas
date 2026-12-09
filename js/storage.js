/*
 * Guardado de datos.
 *  - Modo GitHub: lee y escribe un archivo JSON en tu repositorio privado mediante la API de GitHub.
 *  - Modo local: guarda los datos solo en este navegador (para probar).
 */
(function () {
  'use strict';
  const KEY_CFG = 'cuentas.config';
  const KEY_LOCAL = 'cuentas.datosLocales';
  const API = 'https://api.github.com';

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

  const Store = {
    sha: null,

    getConfig() {
      try { return JSON.parse(localStorage.getItem(KEY_CFG)); } catch (e) { return null; }
    },
    setConfig(c) { localStorage.setItem(KEY_CFG, JSON.stringify(c)); },
    clearConfig() { localStorage.removeItem(KEY_CFG); this.sha = null; },
    isLocal() { const c = this.getConfig(); return !!c && c.mode === 'local'; },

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
      const c = this.getConfig();
      const headers = {
        'Authorization': 'Bearer ' + c.token,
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
      if (r.status === 401) throw new Error('El token no es válido o ha caducado');
      return r;
    },

    async testConnection() {
      const r = await this.req(this.repoPath());
      if (r.status === 404 || r.status === 403) throw new Error('No se encuentra el repositorio o el token no tiene acceso a él');
      if (!r.ok) throw new Error('Error de GitHub (' + r.status + ')');
      const j = await r.json();
      if (j.permissions && j.permissions.push === false) throw new Error('El token no tiene permiso de escritura en el repositorio');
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
