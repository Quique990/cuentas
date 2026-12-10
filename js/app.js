(function () {
  'use strict';
  const APP_VERSION = 9; // igual que el ?v= de index.html
  const C = window.Core;
  const S = window.Store;

  // ======================================================================
  // Utilidades
  // ======================================================================
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const EUR = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
  const NUM2 = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = v => EUR.format(C.round2(v) || 0);
  const signed = v => (v > 0.004 ? '+' : '') + money(v);
  const pct = v => (v > 0.004 ? '+' : '') + NUM2.format(C.round2(v) || 0) + ' %';
  const cls = v => (v > 0.004 ? 'pos' : v < -0.004 ? 'neg' : '');
  const fdate = s => { if (!s) return ''; const [y, m, d] = s.split('-'); return `${+d}/${+m}/${y}`; };
  const numTxt = v => (v === '' || v == null ? '' : String(C.round2(v)).replace('.', ','));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const compact = v => (Math.abs(v) >= 1000 ? NUM2.format(v / 1000).replace(/,00$/, '') + ' k€' : Math.round(v) + ' €');

  function num(s) {
    if (s == null) return NaN;
    s = String(s).trim().replace(/\s|€/g, '');
    if (s === '') return NaN;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    return /^-?\d*\.?\d+$/.test(s) ? parseFloat(s) : NaN;
  }
  function fail(msg) { throw new Error(msg); }
  function reqMoney(v, label, o) {
    o = o || {};
    const n = num(v);
    if (isNaN(n)) fail(`${label}: escribe un importe válido`);
    if (n < 0) fail(`${label} no puede ser negativo`);
    if (!o.allowZero && n === 0) fail(`${label} debe ser mayor que 0`);
    return C.round2(n);
  }
  function optMoney(v, label) {
    const n = num(v);
    if (isNaN(n)) return 0;
    if (n < 0) fail(`${label || 'El importe'} no puede ser negativo`);
    return C.round2(n);
  }
  function reqDate(v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) fail('Escribe una fecha válida');
    return v;
  }
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

  // Campos de formulario
  const opt = (value, label, sel) => `<option value="${esc(value)}"${value === sel ? ' selected' : ''}>${esc(label)}</option>`;
  const F = {
    text: (name, label, val, attrs) => `<label class="field"><span>${label}</span><input name="${name}" value="${esc(val == null ? '' : val)}" ${attrs || ''}></label>`,
    money: (name, label, val) => `<label class="field"><span>${label}</span><span class="money-in"><input name="${name}" value="${esc(typeof val === 'number' ? numTxt(val) : (val || ''))}" inputmode="decimal" autocomplete="off" placeholder="0,00"><i>€</i></span></label>`,
    date: (name, label, val) => `<label class="field"><span>${label}</span><input type="date" name="${name}" value="${esc(val || '')}"></label>`,
    color: (name, label, val) => `<label class="field"><span>${label}</span><input type="color" name="${name}" value="${esc(val)}"></label>`,
    select: (name, label, opts) => `<label class="field"><span>${label}</span><select name="${name}">${opts}</select></label>`,
    check: (name, label, checked) => `<label class="check"><input type="checkbox" name="${name}"${checked ? ' checked' : ''}><span>${label}</span></label>`,
    row: (...f) => `<div class="row">${f.join('')}</div>`
  };
  const btn = (action, label, data, extra) =>
    `<button type="button" class="btn small ${extra || ''}" data-action="${action}" ${Object.entries(data || {}).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${label}</button>`;

  // ======================================================================
  // Estado
  // ======================================================================
  let D = null;
  const ui = {
    view: localStorage.getItem('cuentas.vista') || 'inicio',
    invTipo: 'variable',
    invChart: 'evolucion',
    txTipo: 'gasto',
    txDe: null,
    txA: null,
    txFiltro: '',
    pagaTodas: false,
    abiertas: {}
  };
  const charts = {};
  const TX_LABEL = { ingreso: 'Ingreso', gasto: 'Gasto', transferencia: 'Transferencia' };
  const MOV_LABEL = { aportacion: 'Aportación', retirada: 'Retirada', interes: 'Intereses cobrados', valor: 'Actualización de valor', venta: 'Venta' };
  const VIEW_TITLE = { inicio: 'Mis cuentas', inversiones: 'Inversiones', transacciones: 'Transacciones', paga: 'Paga' };

  // Bolsas
  const bolsa = id => D.bolsas.find(b => b.id === id);
  const activas = () => D.bolsas.filter(b => !b.archivada);
  const principales = () => activas().filter(b => !b.padre);
  const hijosDe = id => activas().filter(b => b.padre === id);
  function bolsaNombre(id) {
    const b = bolsa(id);
    if (!b) return '(bolsa eliminada)';
    const p = b.padre ? bolsa(b.padre) : null;
    return (p ? p.nombre + ' › ' : '') + b.nombre + (b.archivada ? ' (archivada)' : '');
  }
  /* Opciones de bolsa para un desplegable. Nunca incluye "Inversiones" (se gestiona sola). */
  function bolsaOpts(sel) {
    let html = '';
    for (const b of principales()) {
      if (b.id === C.INV_ID) continue;
      html += opt(b.id, b.nombre, sel);
      for (const h of hijosDe(b.id)) html += opt(h.id, '   ↳ ' + h.nombre, sel);
    }
    if (sel && bolsa(sel) && bolsa(sel).archivada) html += opt(sel, bolsaNombre(sel), sel);
    return html;
  }
  const invById = id => D.inversiones.find(i => i.id === id);

  // ======================================================================
  // Guardado
  // ======================================================================
  let guardando = false, pendiente = false;
  function setStatus(s, msg) {
    const el = $('#status');
    el.className = 'status ' + s;
    el.textContent = { ok: '', saving: 'Guardando…', loading: 'Cargando…', error: '⚠ Sin guardar' }[s] || '';
    el.title = msg || '';
  }
  function mergeRemoto(remoto) {
    // Lo único que puede escribir otro (la GitHub Action) son las fotos del histórico.
    (remoto.historico || []).forEach(h => {
      if (!D.historico.some(x => x.id === h.id || (h.periodo && x.periodo === h.periodo))) D.historico.push(h);
    });
    D.historico.sort(C.byFecha);
  }
  async function persist() {
    if (guardando) { pendiente = true; return; }
    guardando = true;
    setStatus('saving');
    try {
      do { pendiente = false; await S.save(D, mergeRemoto); } while (pendiente);
      setStatus('ok');
    } catch (e) {
      setStatus('error', e.message);
      toast('No se pudo guardar: ' + e.message, true);
    } finally {
      guardando = false;
    }
  }
  function commit() { render(); persist(); }

  // ======================================================================
  // Avisos y ventanas
  // ======================================================================
  let toastT;
  function toast(msg, err) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast' + (err ? ' err' : '');
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => { t.hidden = true; }, err ? 4500 : 2600);
  }

  /*
   * onSubmit(valores, form): lanza Error para mostrar un mensaje, devuelve false para no cerrar,
   * o devuelve una función que se ejecuta después de cerrar (p. ej. volver a otra ventana).
   */
  function modal(o) {
    const root = $('#modal-root');
    root.innerHTML = `<div class="modal-backdrop"><form class="modal" novalidate autocomplete="off">
      <header><h2>${esc(o.title)}</h2><button type="button" class="icon-btn" data-close aria-label="Cerrar">×</button></header>
      <div class="modal-body"><div class="form-error" hidden></div>${o.body}</div>
      ${o.onSubmit ? `<footer>${o.extra || ''}<span class="spacer"></span><button type="button" class="btn ghost" data-close>Cancelar</button><button type="submit" class="btn primary">${o.submitText || 'Guardar'}</button></footer>` : ''}
    </form></div>`;
    const form = $('form', root);
    $$('[data-close]', root).forEach(b => { b.onclick = closeModal; });
    $('.modal-backdrop', root).addEventListener('mousedown', e => { if (e.target.classList.contains('modal-backdrop')) closeModal(); });
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!o.onSubmit) return;
      const vals = {};
      new FormData(form).forEach((v, k) => { vals[k] = v; });
      try {
        const r = o.onSubmit(vals, form);
        if (r === false) return;
        closeModal();
        if (typeof r === 'function') r();
      } catch (err) {
        const box = $('.form-error', form);
        box.textContent = err.message;
        box.hidden = false;
        $('.modal-body', form).scrollTop = 0;
      }
    });
    if (o.onOpen) o.onOpen(form);
    return form;
  }
  function closeModal() { $('#modal-root').innerHTML = ''; }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

  // ======================================================================
  // Gráficas
  // ======================================================================
  function chart(id, cfg) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!window.Chart) { el.parentNode.innerHTML = '<div class="chart-empty">No se pudo cargar la librería de gráficas (¿sin conexión?).</div>'; return; }
    Chart.defaults.color = cssVar('--muted');
    Chart.defaults.borderColor = cssVar('--border');
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    charts[id] = new Chart(el, cfg);
  }
  function chartEmpty(id, msg) {
    const el = document.getElementById(id);
    if (el) el.parentNode.innerHTML = `<div class="chart-empty">${msg}</div>`;
  }

  // ======================================================================
  // Render general
  // ======================================================================
  const VIEWS = {};
  function render() {
    Object.keys(charts).forEach(k => { charts[k].destroy(); delete charts[k]; });
    if (!VIEWS[ui.view]) ui.view = 'inicio';
    $$('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.view === ui.view));
    $('#title').textContent = VIEW_TITLE[ui.view];
    $('#view').innerHTML = VIEWS[ui.view].html();
    if (VIEWS[ui.view].after) VIEWS[ui.view].after();
  }

  const A = {}; // acciones (data-action)
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el || !A[el.dataset.action]) return;
    e.preventDefault();
    A[el.dataset.action](el.dataset, el, e);
  });

  A.tab = d => {
    ui.view = d.view;
    localStorage.setItem('cuentas.vista', ui.view);
    render();
    window.scrollTo(0, 0);
  };
  A.reintentar = () => { if ($('#status').classList.contains('error')) persist(); };

  // ======================================================================
  // INICIO
  // ======================================================================
  VIEWS.inicio = {
    html() {
      const bal = C.balances(D);
      const tops = principales().map(b => ({ b, v: bal.total[b.id] || 0 })).sort((a, b) => b.v - a.v);
      const total = tops.reduce((s, x) => s + x.v, 0);
      const inv = bal.total[C.INV_ID] || 0;
      const positivo = tops.filter(x => x.v > 0).reduce((s, x) => s + x.v, 0);
      const vacio = !D.transacciones.length && !D.inversiones.length && !Object.keys(D.paga).length;
      return `
        <section class="card hero">
          <div class="label">Patrimonio total</div>
          <div class="big">${money(total)}</div>
          <div class="stats two">
            <div><span>Líquido</span><b>${money(total - inv)}</b></div>
            <div><span>Invertido (valor actual)</span><b>${money(inv)}</b></div>
          </div>
        </section>
        ${vacio ? `<section class="card"><h2>Primeros pasos</h2><p class="hint" style="margin:0">Crea tus bolsas con <b>+ Bolsa</b> y pon su saldo inicial. Todo tu dinero debe estar repartido entre bolsas. Después registra tus inversiones (puedes marcarlas como «previas» si ya estaban invertidas).</p></section>` : ''}
        <section class="card">
          <div class="card-head"><h2>Bolsas</h2><div class="acts">${btn('nueva-bolsa', '+ Bolsa')}${btn('gestionar-bolsas', 'Gestionar', null, 'ghost')}</div></div>
          <div class="pie-wrap"><canvas id="pie" aria-label="Reparto del dinero por bolsas"></canvas></div>
          <ul class="bolsas">${tops.map(x => bolsaRow(x.b, x.v, positivo, bal)).join('')}</ul>
          ${tops.some(x => x.v < -0.004) ? '<p class="hint">Las bolsas en negativo no aparecen en la gráfica.</p>' : ''}
        </section>
        <section class="card">
          <div class="card-head"><h2>Histórico</h2></div>
          <div class="chart-wrap"><canvas id="hist" aria-label="Evolución del dinero por bolsa"></canvas></div>
          <div class="btn-row">${btn('foto', 'Guardar foto ahora')}${btn('punto-manual', 'Añadir punto', null, 'ghost')}${btn('ver-puntos', `Ver puntos (${D.historico.length})`, null, 'ghost')}</div>
          <p class="hint">Se guarda una foto automática los días 1 y 15 de cada mes. Toca una serie en la leyenda para ocultarla.</p>
        </section>`;
    },
    after() {
      $$('details[data-bolsa]').forEach(d => d.addEventListener('toggle', () => { ui.abiertas[d.dataset.bolsa] = d.open; }));
      const bal = C.balances(D);
      const tops = principales().map(b => ({ b, v: bal.total[b.id] || 0 })).filter(x => x.v > 0.004).sort((a, b) => b.v - a.v);
      const sum = tops.reduce((s, x) => s + x.v, 0);
      if (!tops.length) chartEmpty('pie', 'Aún no hay dinero en ninguna bolsa.');
      else chart('pie', {
        type: 'doughnut',
        data: { labels: tops.map(x => x.b.nombre), datasets: [{ data: tops.map(x => C.round2(x.v)), backgroundColor: tops.map(x => x.b.color), borderColor: cssVar('--card'), borderWidth: 2 }] },
        options: {
          maintainAspectRatio: false, cutout: '58%',
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${c.label}: ${money(c.raw)} (${NUM2.format(c.raw / sum * 100)} %)` } } }
        }
      });

      const H = D.historico.slice().sort(C.byFecha);
      if (!H.length) { chartEmpty('hist', 'Aún no hay puntos. Pulsa «Guardar foto ahora» o espera a la próxima foto automática.'); return; }
      const series = principales();
      chart('hist', {
        type: 'line',
        data: {
          labels: H.map(h => fdate(h.fecha)),
          datasets: [{ label: 'Total', data: H.map(h => h.total), borderColor: cssVar('--text'), backgroundColor: cssVar('--text'), borderWidth: 3, tension: .25, pointRadius: 3 }]
            .concat(series.map(b => ({
              label: b.nombre, data: H.map(h => (h.valores && h.valores[b.id] != null ? h.valores[b.id] : null)),
              borderColor: b.color, backgroundColor: b.color, borderWidth: 2, tension: .25, pointRadius: 2, spanGaps: true
            })))
        },
        options: {
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true } },
            tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${money(c.raw)}` } }
          },
          scales: { y: { ticks: { callback: compact } } }
        }
      });
    }
  };

  function bolsaRow(b, v, positivo, bal) {
    const kids = hijosDe(b.id).map(h => ({ h, v: bal.total[h.id] || 0 })).sort((x, y) => y.v - x.v);
    const p = positivo > 0 && v > 0 ? (v / positivo) * 100 : 0;
    const head = `<span class="dot" style="background:${esc(b.color)}"></span>
      <span class="name">${esc(b.nombre)}</span>
      <span class="pct">${NUM2.format(p).replace(/,(\d)0$/, ',$1')} %</span>
      <span class="amt ${v < -0.004 ? 'neg' : ''}">${money(v)}</span>`;
    if (!kids.length) return `<li><div class="bolsa-row">${head}</div></li>`;
    const suelto = bal.own[b.id] || 0;
    return `<li><details data-bolsa="${b.id}"${ui.abiertas[b.id] ? ' open' : ''}><summary class="bolsa-row">${head}</summary>
      <ul class="sub">
        ${kids.map(k => `<li class="bolsa-row sub-row"><span class="name">${esc(k.h.nombre)}</span><span class="amt ${k.v < -0.004 ? 'neg' : ''}">${money(k.v)}</span></li>`).join('')}
        ${Math.abs(suelto) > 0.004 ? `<li class="bolsa-row sub-row"><span class="name muted">Dinero suelto</span><span class="amt ${suelto < 0 ? 'neg' : ''}">${money(suelto)}</span></li>` : ''}
      </ul></details></li>`;
  }

  // ---------- Bolsas ----------
  A['nueva-bolsa'] = () => {
    const padres = principales().filter(b => b.id !== C.INV_ID);
    const color = C.PALETTE[D.bolsas.length % C.PALETTE.length];
    modal({
      title: 'Nueva bolsa',
      body: F.text('nombre', 'Nombre', '', 'maxlength="40" placeholder="Ej. Viaje"') +
        F.select('padre', 'Tipo', '<option value="">Bolsa principal</option>' + padres.map(b => opt(b.id, 'Subbolsa de ' + b.nombre)).join('')) +
        F.color('color', 'Color', color) +
        F.row(F.money('saldo', 'Saldo inicial (opcional)'), F.date('fecha', 'Fecha', C.today())) +
        '<p class="hint">El saldo inicial se registra como un ingreso. Si el dinero viene de otra bolsa, déjalo vacío y haz una transferencia.</p>',
      submitText: 'Crear',
      onSubmit(v) {
        const nombre = (v.nombre || '').trim() || fail('Pon un nombre a la bolsa');
        if (activas().some(b => b.nombre.toLowerCase() === nombre.toLowerCase() && (b.padre || '') === (v.padre || ''))) fail('Ya existe una bolsa con ese nombre');
        const saldo = optMoney(v.saldo, 'El saldo inicial');
        const fecha = saldo > 0 ? reqDate(v.fecha) : null;
        const b = { id: C.uid(), nombre, padre: v.padre || null, color: v.color || color };
        D.bolsas.push(b);
        if (saldo > 0) D.transacciones.push({ id: C.uid(), tipo: 'ingreso', fecha, importe: saldo, a: b.id, concepto: 'Saldo inicial' });
        commit();
        toast('Bolsa creada');
      }
    });
  };

  A['gestionar-bolsas'] = () => {
    const bal = C.balances(D);
    const item = (b, sub) => `<li class="list-item${sub ? ' sub' : ''}">
        ${sub ? '' : `<span class="dot" style="background:${esc(b.color)}"></span>`}
        <div class="grow"><b>${esc(b.nombre)}${b.sistema ? ' <span class="tag">fija</span>' : ''}</b></div>
        <span class="amt">${money(bal.total[b.id])}</span>
        ${b.archivada ? btn('restaurar-bolsa', 'Restaurar', { id: b.id }, 'ghost') : btn('editar-bolsa', 'Editar', { id: b.id }, 'ghost')}
      </li>`;
    let html = '<ul class="list">';
    principales().forEach(b => { html += item(b); hijosDe(b.id).forEach(h => { html += item(h, true); }); });
    html += '</ul>';
    const arch = D.bolsas.filter(b => b.archivada);
    if (arch.length) html += `<h3>Archivadas</h3><ul class="list">${arch.map(b => item(b, false)).join('')}</ul>`;
    html += `<div class="btn-row">${btn('nueva-bolsa', '+ Nueva bolsa', null, 'primary')}</div>`;
    modal({ title: 'Gestionar bolsas', body: html });
  };

  A['editar-bolsa'] = ({ id }) => {
    const b = bolsa(id);
    const bal = C.balances(D);
    const tieneHijos = hijosDe(id).length > 0;
    const puedeMover = !b.sistema && !tieneHijos;
    const puedeArchivar = !b.sistema && !tieneHijos && Math.abs(bal.total[id] || 0) < 0.005;
    const padres = principales().filter(x => x.id !== C.INV_ID && x.id !== id);
    let body = F.text('nombre', 'Nombre', b.nombre, 'maxlength="40"');
    if (puedeMover) body += F.select('padre', 'Tipo', '<option value="">Bolsa principal</option>' + padres.map(p => opt(p.id, 'Subbolsa de ' + p.nombre, b.padre)).join(''));
    if (!b.padre) body += F.color('color', 'Color', b.color);
    if (b.id === C.INV_ID) body += '<p class="hint">Esta bolsa se calcula sola con el valor actual de tus inversiones activas.</p>';
    else if (!b.sistema && !puedeArchivar) body += '<p class="hint">Para archivar una bolsa tiene que estar a 0 € y sin subbolsas.</p>';
    modal({
      title: 'Editar bolsa',
      body,
      extra: puedeArchivar ? btn('archivar-bolsa', 'Archivar', { id }, 'ghost danger') : '',
      onSubmit(v) {
        const nombre = (v.nombre || '').trim() || fail('Pon un nombre a la bolsa');
        b.nombre = nombre;
        if (v.color) b.color = v.color;
        if (puedeMover) b.padre = v.padre || null;
        commit();
        return () => A['gestionar-bolsas']();
      }
    });
  };
  A['archivar-bolsa'] = ({ id }) => {
    if (!confirm('¿Archivar esta bolsa? Dejará de aparecer, pero se conserva su historial.')) return;
    bolsa(id).archivada = true;
    commit();
    A['gestionar-bolsas']();
  };
  A['restaurar-bolsa'] = ({ id }) => {
    const b = bolsa(id);
    b.archivada = false;
    if (b.padre && bolsa(b.padre)) bolsa(b.padre).archivada = false;
    commit();
    A['gestionar-bolsas']();
  };

  // ---------- Histórico ----------
  const sortH = () => D.historico.sort(C.byFecha);
  A.foto = () => {
    D.historico.push(C.snapshot(D, C.today(), false));
    sortH();
    commit();
    toast('Foto guardada en el histórico');
  };

  A['punto-manual'] = ({ id }) => {
    const p = id ? D.historico.find(h => h.id === id) : null;
    const series = principales();
    const inputs = vals => series.map(b => F.money('v_' + b.id, esc(b.nombre), vals && vals[b.id] != null ? vals[b.id] : '')).join('');
    const calc = f => C.balances(D, f).total;
    const fecha = p ? p.fecha : C.today();
    modal({
      title: p ? 'Editar punto del histórico' : 'Añadir punto al histórico',
      body: F.date('fecha', 'Fecha', fecha) +
        `<p class="hint">${p ? '' : 'Se rellena con lo que la app calcula para esa fecha; cámbialo si no coincide. '}El total se calcula solo.</p>` +
        `<div id="punto-vals">${inputs(p ? p.valores : calc(fecha))}</div>`,
      onOpen(form) {
        if (!p) form.elements.fecha.addEventListener('change', () => {
          if (form.elements.fecha.value) $('#punto-vals', form).innerHTML = inputs(calc(form.elements.fecha.value));
        });
      },
      onSubmit(v) {
        const f = reqDate(v.fecha);
        const valores = p ? Object.assign({}, p.valores) : {};
        let total = 0;
        for (const b of series) {
          const n = num(v['v_' + b.id]);
          valores[b.id] = isNaN(n) ? 0 : C.round2(n);
          total += valores[b.id];
        }
        if (p) Object.assign(p, { fecha: f, valores, total: C.round2(total) });
        else D.historico.push({ id: C.uid(), fecha: f, auto: false, periodo: null, valores, total: C.round2(total) });
        sortH();
        commit();
        toast('Punto guardado');
        return p ? () => A['ver-puntos']() : null;
      }
    });
  };

  A['ver-puntos'] = () => {
    const H = D.historico.slice().sort(C.byFecha).reverse();
    const body = H.length ? `<ul class="list">${H.map(h => `<li class="list-item">
        <div class="grow"><b>${fdate(h.fecha)}</b><span class="muted small">${h.auto ? 'Automático' : 'Manual'}</span></div>
        <span class="amt">${money(h.total)}</span>
        ${btn('punto-manual', 'Editar', { id: h.id }, 'ghost')}${btn('borrar-punto', '×', { id: h.id }, 'ghost danger')}
      </li>`).join('')}</ul>` : '<p class="empty">No hay puntos todavía.</p>';
    modal({ title: 'Puntos del histórico', body: body + `<div class="btn-row">${btn('punto-manual', '+ Añadir punto', null, 'primary')}</div>` });
  };
  A['borrar-punto'] = ({ id }) => {
    const h = D.historico.find(x => x.id === id);
    if (!h || !confirm(`¿Borrar el punto del ${fdate(h.fecha)}?`)) return;
    D.historico = D.historico.filter(x => x.id !== id);
    commit();
    A['ver-puntos']();
  };

  // ======================================================================
  // INVERSIONES
  // ======================================================================
  const segBtn = (action, val, label, cur) => `<button type="button" class="${val === cur ? 'on' : ''}" data-action="${action}" data-val="${val}">${label}</button>`;
  A['inv-tipo'] = d => { ui.invTipo = d.val; render(); };
  A['inv-chart'] = d => { ui.invChart = d.val; render(); };

  VIEWS.inversiones = {
    html() {
      const all = D.inversiones.map(i => ({ i, s: C.invState(i) }));
      const act = all.filter(x => !x.s.cerrada), cer = all.filter(x => x.s.cerrada);
      const sum = (arr, k) => arr.reduce((t, x) => t + x.s[k], 0);
      const ben = sum(all, 'beneficio'), aport = sum(all, 'aportado');
      const lista = all.filter(x => x.i.tipo === ui.invTipo);
      const activasL = lista.filter(x => !x.s.cerrada).sort((a, b) => b.s.valor - a.s.valor);
      const hist = lista.filter(x => x.s.cerrada).sort((a, b) => (b.i.fecha || '').localeCompare(a.i.fecha || ''));
      return `
        <section class="card hero">
          <div class="label">Rentabilidad total de tus inversiones</div>
          <div class="big ${cls(ben)}">${signed(ben)}</div>
          <div class="sub">${pct(aport ? (ben / aport) * 100 : 0)} sobre ${money(aport)} aportados en total</div>
          <div class="stats">
            <div><span>Valor actual</span><b>${money(sum(act, 'valor'))}</b></div>
            <div><span>Latente (activas)</span><b class="${cls(sum(act, 'beneficio'))}">${signed(sum(act, 'beneficio'))}</b></div>
            <div><span>Realizado (vendidas)</span><b class="${cls(sum(cer, 'beneficio'))}">${signed(sum(cer, 'beneficio'))}</b></div>
          </div>
        </section>
        <section class="card">
          <div class="card-head"><h2>¿Gano o pierdo?</h2>
            <div class="seg small">${segBtn('inv-chart', 'evolucion', 'Evolución', ui.invChart)}${segBtn('inv-chart', 'barras', 'Por inversión', ui.invChart)}</div>
          </div>
          <div class="chart-wrap" id="inv-chart-wrap"><canvas id="invchart" aria-label="Beneficio de las inversiones"></canvas></div>
        </section>
        <div class="seg wide">${segBtn('inv-tipo', 'fija', 'Renta fija', ui.invTipo)}${segBtn('inv-tipo', 'variable', 'Renta variable', ui.invTipo)}</div>
        <section class="card">
          <div class="card-head"><h2>Activas</h2>${btn('nueva-inv', '+ Nueva', null, 'primary')}</div>
          ${activasL.length ? activasL.map(invCard).join('') : '<p class="empty">No hay inversiones activas.</p>'}
        </section>
        <section class="card">
          <div class="card-head"><h2>Vendidas / vencidas</h2></div>
          ${hist.length ? hist.map(invCard).join('') : '<p class="empty">Aún no hay inversiones cerradas.</p>'}
        </section>`;
    },
    after() {
      if (!D.inversiones.length) { chartEmpty('invchart', 'Cuando añadas inversiones verás aquí si ganas o pierdes dinero.'); return; }
      const pos = cssVar('--pos'), neg = cssVar('--neg');
      if (ui.invChart === 'evolucion') {
        const ser = C.invProfitSeries(D);
        chart('invchart', {
          type: 'line',
          data: {
            labels: ser.map(p => fdate(p.fecha)),
            datasets: [{
              label: 'Beneficio acumulado', data: ser.map(p => p.beneficio), borderColor: cssVar('--accent'), borderWidth: 2,
              tension: .2, pointRadius: 2, fill: { target: 'origin', above: pos + '33', below: neg + '33' }
            }]
          },
          options: {
            maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ' Beneficio acumulado: ' + signed(c.raw) } } },
            scales: { y: { ticks: { callback: compact } } }
          }
        });
      } else {
        const arr = D.inversiones.map(i => ({ i, s: C.invState(i) })).sort((a, b) => b.s.beneficio - a.s.beneficio);
        $('#inv-chart-wrap').style.height = Math.max(220, arr.length * 30 + 50) + 'px';
        chart('invchart', {
          type: 'bar',
          data: {
            labels: arr.map(x => x.i.nombre + (x.s.cerrada ? ' (vendida)' : '')),
            datasets: [{ data: arr.map(x => x.s.beneficio), backgroundColor: arr.map(x => (x.s.beneficio >= 0 ? pos : neg)), borderRadius: 4 }]
          },
          options: {
            indexAxis: 'y', maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${signed(c.raw)} (${pct(arr[c.dataIndex].s.porcentaje)})` } } },
            scales: { x: { ticks: { callback: compact } } }
          }
        });
      }
    }
  };

  function diasHasta(f) {
    const d = Math.round((C.parseISO(f) - C.parseISO(C.today())) / 86400000);
    return d > 0 ? ` (en ${d} días)` : d === 0 ? ' (hoy)' : ' (ya vencida)';
  }

  function invCard({ i, s }) {
    const rent = i.tipo === 'fija' && (i.rentEsperada != null || i.vencimiento)
      ? `<div class="inv-meta">${i.rentEsperada != null ? `Rentab. esperada ${NUM2.format(i.rentEsperada)} %` : ''}${i.rentEsperada != null && i.vencimiento ? ' · ' : ''}${i.vencimiento ? `Vence ${fdate(i.vencimiento)}${s.cerrada ? '' : diasHasta(i.vencimiento)}` : ''}</div>` : '';
    if (s.cerrada) {
      return `<div class="inv-card" data-action="inv-detalle" data-id="${i.id}">
        <div class="inv-top"><strong>${esc(i.nombre)}</strong><span class="amt ${cls(s.beneficio)}">${signed(s.beneficio)}</span></div>
        <div class="inv-meta">${fdate(i.fecha)} → ${fdate(s.fechaCierre)} · <span class="${cls(s.beneficio)}">${pct(s.porcentaje)}</span></div>
        <div class="inv-meta">Aportado ${money(s.aportado)} · Recuperado ${money(C.invRecuperado(i))}</div>
        ${rent}
      </div>`;
    }
    const acciones = (i.tipo === 'variable'
      ? btn('inv-mov', 'Actualizar valor', { id: i.id, tipo: 'valor' }, 'ghost')
      : btn('inv-mov', 'Cobrar intereses', { id: i.id, tipo: 'interes' }, 'ghost')) +
      btn('inv-mov', '+ Dinero', { id: i.id, tipo: 'aportacion' }, 'ghost');
    return `<div class="inv-card" data-action="inv-detalle" data-id="${i.id}">
      <div class="inv-top"><strong>${esc(i.nombre)}</strong><span class="amt">${money(s.valor)}</span></div>
      <div class="inv-meta">Aportado ${money(s.aportado)} · <span class="${cls(s.beneficio)}">${signed(s.beneficio)} (${pct(s.porcentaje)})</span></div>
      ${rent}
      <div class="inv-actions">${acciones}</div>
    </div>`;
  }

  // ---------- Nueva inversión ----------
  A['nueva-inv'] = () => {
    const t = ui.invTipo;
    modal({
      title: 'Nueva inversión',
      body:
        F.select('tipo', 'Tipo', opt('fija', 'Renta fija', t) + opt('variable', 'Renta variable', t)) +
        F.text('nombre', 'Nombre', '', 'maxlength="60" placeholder="Ej. Fondo indexado MSCI World"') +
        F.select('origen', '¿De qué bolsa sale el dinero?', bolsaOpts(C.CORTO_ID)) +
        F.row(F.money('cantidad', 'Cantidad invertida'), F.money('comision', 'Comisiones', 0)) +
        F.date('fecha', 'Fecha de compra', C.today()) +
        `<div data-show="fija">${F.row(F.text('rent', 'Rentabilidad esperada (%)', '', 'inputmode="decimal" placeholder="Ej. 3,2"'), F.date('venc', 'Vencimiento', ''))}</div>` +
        `<details class="avanzadas"><summary>Opciones avanzadas</summary>` +
        F.check('previa', 'Inversión previa: el dinero ya estaba invertido, no lo restes de ninguna bolsa') +
        F.check('vendida', 'Ya está vendida o vencida (solo para el histórico)') +
        `<div data-show="vendida">
          ${F.row(F.date('fventa', 'Fecha de venta', ''), F.money('iventa', 'Importe de venta'))}
          ${F.row(F.money('cventa', 'Comisión de salida', t === 'variable' ? 1 : 0), `<div data-show="fija">${F.money('intereses', 'Intereses cobrados (total)', 0)}</div>`)}
        </div></details>` +
        '<p class="hint" id="inv-hint"></p>',
      submitText: 'Crear',
      onOpen(form) {
        const el = form.elements;
        let tipoPrev = el.tipo.value;
        const upd = () => {
          const tipo = el.tipo.value, vend = el.vendida.checked;
          if (tipo !== tipoPrev) { el.cventa.value = tipo === 'variable' ? '1' : '0'; tipoPrev = tipo; }
          $$('[data-show="fija"]', form).forEach(e => { e.hidden = tipo !== 'fija'; });
          $('[data-show="vendida"]', form).hidden = !vend;
          if (vend) el.previa.checked = true;
          el.previa.disabled = vend;
          $('#inv-hint', form).textContent = vend
            ? 'No moverá dinero de ninguna bolsa: solo se guarda en el histórico con su rentabilidad.'
            : el.previa.checked
              ? 'No se restará dinero ahora. Las siguientes aportaciones sí saldrán de la bolsa elegida, y al vender el dinero irá a ella.'
              : 'Se restará la cantidad + las comisiones de la bolsa elegida y pasará a la bolsa Inversiones.';
        };
        form.addEventListener('change', upd);
        upd();
      },
      onSubmit(v) {
        const tipo = v.tipo;
        const nombre = (v.nombre || '').trim() || fail('Pon un nombre a la inversión');
        const origen = v.origen || fail('Elige la bolsa de origen');
        const fecha = reqDate(v.fecha);
        const cantidad = reqMoney(v.cantidad, 'La cantidad');
        const comision = optMoney(v.comision, 'La comisión');
        const vendida = !!v.vendida;
        const previa = vendida || !!v.previa;
        let rentEsperada = null;
        if (tipo === 'fija' && (v.rent || '').trim()) { rentEsperada = num(v.rent); if (isNaN(rentEsperada)) fail('Rentabilidad esperada no válida'); }
        const inv = {
          id: C.uid(), tipo, nombre, bolsaOrigen: origen, fecha,
          rentEsperada, vencimiento: tipo === 'fija' && v.venc ? v.venc : null,
          movimientos: [{ id: C.uid(), tipo: 'aportacion', fecha, importe: cantidad, comision, externo: previa }]
        };
        if (vendida) {
          const fv = reqDate(v.fventa);
          if (fv < fecha) fail('La fecha de venta es anterior a la de compra');
          const intereses = tipo === 'fija' ? optMoney(v.intereses, 'Los intereses') : 0;
          if (intereses > 0) inv.movimientos.push({ id: C.uid(), tipo: 'interes', fecha: fv, importe: intereses, comision: 0, externo: true });
          inv.movimientos.push({ id: C.uid(), tipo: 'venta', fecha: fv, importe: reqMoney(v.iventa, 'El importe de venta', { allowZero: true }), comision: optMoney(v.cventa, 'La comisión de salida'), externo: true });
        } else if (!previa) {
          const disp = C.balances(D).own[origen] || 0;
          if (disp < cantidad + comision - 0.004 && !confirm(`En «${bolsaNombre(origen)}» hay ${money(disp)} y vas a sacar ${money(cantidad + comision)}. La bolsa quedará en negativo. ¿Continuar?`)) return false;
        }
        D.inversiones.push(inv);
        ui.invTipo = tipo;
        commit();
        toast(vendida ? 'Inversión añadida al histórico' : 'Inversión creada');
      }
    });
  };

  // ---------- Detalle de inversión ----------
  A['inv-detalle'] = ({ id }) => {
    const i = invById(id);
    if (!i) return;
    const s = C.invState(i);
    const stat = (l, v, c) => `<div><span>${l}</span><b class="${c || ''}">${v}</b></div>`;
    const stats = [
      !s.cerrada && stat('Valor actual', money(s.valor)),
      stat('Aportado', money(s.aportado)),
      stat('Comisiones', money(s.comisiones)),
      s.retirado > 0 && stat(s.cerrada ? 'Venta + retiradas' : 'Retirado', money(s.retirado)),
      s.intereses > 0 && stat('Intereses cobrados', money(s.intereses)),
      stat('Beneficio', signed(s.beneficio), cls(s.beneficio)),
      stat('Rentabilidad', pct(s.porcentaje), cls(s.beneficio)),
      stat('Bolsa de origen', esc(bolsaNombre(i.bolsaOrigen))),
      stat('Fecha de compra', fdate(i.fecha)),
      i.tipo === 'fija' && i.rentEsperada != null && stat('Rentab. esperada', NUM2.format(i.rentEsperada) + ' %'),
      i.tipo === 'fija' && i.vencimiento && stat('Vencimiento', fdate(i.vencimiento)),
      s.cerrada && stat('Fecha de venta', fdate(s.fechaCierre))
    ].filter(Boolean).join('');
    const mov = (tipo, label, extra) => btn('inv-mov', label, { id: i.id, tipo, back: 1 }, extra || 'ghost');
    const acts = s.cerrada
      ? btn('inv-reabrir', 'Reabrir (deshacer venta)', { id: i.id }, 'ghost')
      : mov('aportacion', '+ Añadir dinero') + mov('retirada', 'Retirar dinero') +
        (i.tipo === 'fija' ? mov('interes', 'Cobrar intereses') : '') +
        mov('valor', 'Actualizar valor') + mov('venta', 'Vender', 'primary');
    const movs = i.movimientos.slice().sort(C.byFecha).reverse().map(m => `
      <li class="list-item clickable" data-action="editar-mov" data-id="${i.id}" data-mov="${m.id}">
        <div class="grow"><b>${MOV_LABEL[m.tipo]}${m.externo ? ' <span class="tag">sin mover dinero</span>' : ''}</b>
          <span class="muted small">${fdate(m.fecha)}${m.comision ? ' · comisión ' + money(m.comision) : ''}</span></div>
        <span class="amt">${money(m.importe)}</span>
      </li>`).join('');
    modal({
      title: i.nombre + (i.tipo === 'fija' ? ' · Renta fija' : ' · Renta variable'),
      body: `<div class="stats two">${stats}</div>
        <div class="btn-row">${acts}</div>
        <h3>Movimientos (toca uno para editarlo)</h3>
        <ul class="list">${movs || '<li class="empty">Sin movimientos</li>'}</ul>
        <div class="btn-row end">${btn('inv-editar', 'Editar datos', { id: i.id }, 'ghost')}${btn('inv-borrar', 'Eliminar inversión', { id: i.id }, 'ghost danger')}</div>`
    });
  };

  A['inv-editar'] = ({ id }) => {
    const i = invById(id);
    modal({
      title: 'Editar inversión',
      body: F.text('nombre', 'Nombre', i.nombre, 'maxlength="60"') +
        F.select('origen', 'Bolsa de origen', bolsaOpts(i.bolsaOrigen)) +
        F.date('fecha', 'Fecha de compra', i.fecha) +
        (i.tipo === 'fija' ? F.row(F.text('rent', 'Rentabilidad esperada (%)', i.rentEsperada != null ? numTxt(i.rentEsperada) : '', 'inputmode="decimal"'), F.date('venc', 'Vencimiento', i.vencimiento)) : '') +
        '<p class="hint">Si cambias la bolsa de origen, todos los movimientos de esta inversión pasan a contar en la nueva bolsa.</p>',
      onSubmit(v) {
        i.nombre = (v.nombre || '').trim() || fail('Pon un nombre');
        i.bolsaOrigen = v.origen || i.bolsaOrigen;
        i.fecha = reqDate(v.fecha);
        if (i.tipo === 'fija') {
          i.rentEsperada = (v.rent || '').trim() ? num(v.rent) : null;
          if (i.rentEsperada != null && isNaN(i.rentEsperada)) fail('Rentabilidad esperada no válida');
          i.vencimiento = v.venc || null;
        }
        commit();
        return () => A['inv-detalle']({ id });
      }
    });
  };

  A['inv-borrar'] = ({ id }) => {
    const i = invById(id);
    if (!confirm(`¿Eliminar «${i.nombre}» y todos sus movimientos? Los saldos de las bolsas se recalcularán como si nunca hubiera existido.`)) return;
    D.inversiones = D.inversiones.filter(x => x.id !== id);
    closeModal();
    commit();
    toast('Inversión eliminada');
  };

  A['inv-reabrir'] = ({ id }) => {
    const i = invById(id);
    if (!confirm('¿Deshacer la venta? La inversión volverá a estar activa y el dinero de la venta saldrá de la bolsa de origen.')) return;
    i.movimientos = i.movimientos.filter(m => m.tipo !== 'venta');
    commit();
    A['inv-detalle']({ id });
  };

  // ---------- Movimientos de inversión ----------
  A['inv-mov'] = d => movModal(d.id, d.tipo, null, !!d.back);
  A['editar-mov'] = d => movModal(d.id, null, d.mov, true);

  function movModal(invId, tipo, movId, volver) {
    const inv = invById(invId);
    const m = movId ? inv.movimientos.find(x => x.id === movId) : null;
    tipo = m ? m.tipo : tipo;
    const st = C.invState(inv);
    if (!m && st.cerrada) { toast('La inversión está cerrada. Reábrela para añadir movimientos.', true); return; }
    const origen = esc(bolsaNombre(inv.bolsaOrigen));
    const conCom = ['aportacion', 'retirada', 'venta'].includes(tipo);
    const defCom = inv.tipo === 'variable' && (tipo === 'venta' || tipo === 'retirada') ? 1 : 0;
    const titulo = { aportacion: 'Añadir dinero', retirada: 'Retirar dinero', interes: 'Cobrar intereses', valor: 'Actualizar valor', venta: 'Vender inversión' }[tipo];
    const impLabel = { aportacion: 'Importe a invertir', retirada: 'Importe retirado', interes: 'Intereses cobrados', valor: 'Valor actual del activo', venta: 'Importe de venta' }[tipo];
    const impVal = m ? m.importe : (tipo === 'valor' || tipo === 'venta') ? C.round2(st.valor) : '';
    const nota = {
      aportacion: `El importe + la comisión sale de <b>${origen}</b>.`,
      retirada: `El importe − la comisión de salida vuelve a <b>${origen}</b>.`,
      interes: `Se ingresan en <b>${origen}</b>.`,
      valor: 'Solo cambia el valor de la inversión; no mueve dinero.',
      venta: `La inversión pasa al histórico y el importe − la comisión vuelve a <b>${origen}</b>.`
    }[tipo];
    let body = `<p class="hint" style="margin-top:0"><b>${esc(inv.nombre)}</b>${tipo !== 'aportacion' && !m ? ` · valor actual ${money(st.valor)}` : ''}</p>` +
      F.date('fecha', 'Fecha', m ? m.fecha : C.today()) +
      (conCom
        ? F.row(F.money('importe', impLabel, impVal), F.money('comision', tipo === 'aportacion' ? 'Comisión' : 'Comisión de salida', m ? (m.comision || 0) : defCom))
        : F.money('importe', impLabel, impVal)) +
      `<p class="hint">${nota}</p>` +
      (tipo === 'venta' ? '<div class="preview" id="venta-prev"></div>' : '') +
      (m && tipo !== 'valor' ? F.check('externo', 'No mover dinero de ninguna bolsa (inversión previa)', m.externo) : '');
    const back = () => A['inv-detalle']({ id: invId });
    modal({
      title: m ? 'Editar: ' + MOV_LABEL[tipo].toLowerCase() : titulo,
      body,
      submitText: tipo === 'venta' && !m ? 'Vender' : 'Guardar',
      extra: m ? btn('borrar-mov', 'Eliminar', { id: invId, mov: m.id }, 'ghost danger') : '',
      onOpen(form) {
        if (tipo !== 'venta') return;
        const base = C.invState(Object.assign({}, inv, { movimientos: inv.movimientos.filter(x => x !== m) }));
        const upd = () => {
          const imp = num(form.elements.importe.value) || 0, com = num(form.elements.comision.value) || 0;
          const ben = base.retirado + imp + base.intereses - base.aportado - base.comisiones - com;
          const p = base.aportado ? (ben / base.aportado) * 100 : 0;
          $('#venta-prev', form).innerHTML = `Beneficio: <b class="${cls(ben)}">${signed(ben)} (${pct(p)})</b><br><span class="muted">Recibirás ${money(imp - com)} en ${origen}</span>`;
        };
        form.addEventListener('input', upd);
        upd();
      },
      onSubmit(v) {
        const fecha = reqDate(v.fecha);
        const importe = reqMoney(v.importe, impLabel, { allowZero: tipo === 'valor' || tipo === 'venta' });
        const comision = conCom ? optMoney(v.comision, 'La comisión') : 0;
        if (!m && tipo === 'retirada' && importe > st.valor + 0.004 && !confirm(`Vas a retirar ${money(importe)} pero la inversión vale ${money(st.valor)}. ¿Continuar?`)) return false;
        if (!m && tipo === 'aportacion') {
          const disp = C.balances(D).own[inv.bolsaOrigen] || 0;
          if (disp < importe + comision - 0.004 && !confirm(`En «${bolsaNombre(inv.bolsaOrigen)}» hay ${money(disp)}. La bolsa quedará en negativo. ¿Continuar?`)) return false;
        }
        if (m) {
          Object.assign(m, { fecha, importe, comision });
          if (tipo !== 'valor') m.externo = !!v.externo;
        } else {
          inv.movimientos.push({ id: C.uid(), tipo, fecha, importe, comision, externo: false });
        }
        commit();
        if (tipo === 'venta' && !m) {
          const s2 = C.invState(inv);
          toast(`Vendida: ${signed(s2.beneficio)} (${pct(s2.porcentaje)})`);
        } else toast('Guardado');
        return volver ? back : null;
      }
    });
  }

  A['borrar-mov'] = ({ id, mov }) => {
    const inv = invById(id);
    if (!confirm('¿Eliminar este movimiento? Los saldos se recalcularán.')) return;
    inv.movimientos = inv.movimientos.filter(m => m.id !== mov);
    commit();
    A['inv-detalle']({ id });
  };

  // ======================================================================
  // TRANSACCIONES
  // ======================================================================
  function txCampos(t, vals) {
    vals = vals || {};
    return F.row(F.money('importe', 'Importe', vals.importe != null ? vals.importe : ''), F.date('fecha', 'Fecha', vals.fecha || C.today())) +
      F.text('concepto', 'Concepto', vals.concepto || '', 'maxlength="80" placeholder="Ej. Nómina, supermercado…"') +
      `<div class="row">
        <div data-tx="de"${t === 'ingreso' ? ' hidden' : ''}>${F.select('de', t === 'gasto' ? 'De la bolsa' : 'Desde la bolsa', bolsaOpts(vals.de || ui.txDe || C.CORTO_ID))}</div>
        <div data-tx="a"${t === 'gasto' ? ' hidden' : ''}>${F.select('a', t === 'ingreso' ? 'A la bolsa' : 'Hacia la bolsa', bolsaOpts(vals.a || ui.txA || C.CORTO_ID))}</div>
      </div>`;
  }
  function txToggle(form, t) {
    $('[data-tx="de"]', form).hidden = t === 'ingreso';
    $('[data-tx="a"]', form).hidden = t === 'gasto';
    $('[data-tx="de"] span', form).textContent = t === 'gasto' ? 'De la bolsa' : 'Desde la bolsa';
    $('[data-tx="a"] span', form).textContent = t === 'ingreso' ? 'A la bolsa' : 'Hacia la bolsa';
  }
  function txDesdeForm(v, prev) {
    const tipo = v.tipo;
    if (!TX_LABEL[tipo]) fail('Elige el tipo de transacción');
    const tx = {
      id: prev ? prev.id : C.uid(), tipo,
      fecha: reqDate(v.fecha),
      importe: reqMoney(v.importe, 'El importe'),
      concepto: (v.concepto || '').trim()
    };
    if (tipo !== 'ingreso') tx.de = v.de || fail('Elige la bolsa de origen');
    if (tipo !== 'gasto') tx.a = v.a || fail('Elige la bolsa de destino');
    if (tipo === 'transferencia' && tx.de === tx.a) fail('La bolsa de origen y la de destino son la misma');
    if (tx.de) {
      let disp = C.balances(D).own[tx.de] || 0;
      if (prev && prev.de === tx.de) disp += prev.importe;
      if (prev && prev.a === tx.de) disp -= prev.importe;
      if (tx.importe > disp + 0.004 && !confirm(`«${bolsaNombre(tx.de)}» se quedará en negativo (${money(disp - tx.importe)}). ¿Continuar?`)) return null;
    }
    return tx;
  }

  VIEWS.transacciones = {
    html() {
      const t = ui.txTipo;
      const ids = new Set();
      if (ui.txFiltro) { ids.add(ui.txFiltro); hijosDe(ui.txFiltro).forEach(h => ids.add(h.id)); }
      let txs = filasMovimientos();
      if (ui.txFiltro) txs = txs.filter(x => ids.has(x.de) || ids.has(x.a));
      txs.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.orden - a.orden));
      let lista = '', mes = '';
      for (const x of txs) {
        const mk = x.fecha.slice(0, 7);
        if (mk !== mes) {
          if (mes) lista += '</ul>';
          mes = mk;
          lista += `<div class="month-head">${MESES[+mk.slice(5) - 1]} ${mk.slice(0, 4)}</div><ul class="list">`;
        }
        lista += txRow(x, ids);
      }
      if (mes) lista += '</ul>';
      const filtroOpts = '<option value="">Todas las bolsas</option>' + opt(C.INV_ID, 'Inversiones', ui.txFiltro) + bolsaOpts(ui.txFiltro);
      return `
        <section class="card">
          <h2>Nueva transacción</h2>
          <form id="tx-form" autocomplete="off" novalidate>
            <div class="seg" style="margin-bottom:14px">${['ingreso', 'gasto', 'transferencia'].map(x =>
              `<label class="${x === t ? 'on' : ''}"><input type="radio" name="tipo" value="${x}"${x === t ? ' checked' : ''}>${TX_LABEL[x]}</label>`).join('')}</div>
            <div class="form-error" hidden></div>
            ${txCampos(t)}
            <button type="submit" class="btn primary block">Guardar ${TX_LABEL[t].toLowerCase()}</button>
          </form>
        </section>
        <section class="card">
          <div class="card-head"><h2>Movimientos</h2><select id="tx-filtro" class="btn small ghost" aria-label="Filtrar por bolsa">${filtroOpts}</select></div>
          ${lista || '<p class="empty">No hay transacciones.</p>'}
          <p class="hint">Aquí aparece todo: transacciones, paga e inversiones. Toca un movimiento para editarlo.</p>
        </section>`;
    },
    after() {
      const form = $('#tx-form');
      form.addEventListener('change', e => {
        if (e.target.name !== 'tipo') return;
        ui.txTipo = e.target.value;
        $$('.seg label', form).forEach(l => l.classList.toggle('on', $('input', l).checked));
        txToggle(form, ui.txTipo);
        $('button[type=submit]', form).textContent = 'Guardar ' + TX_LABEL[ui.txTipo].toLowerCase();
      });
      form.addEventListener('submit', e => {
        e.preventDefault();
        const v = {};
        new FormData(form).forEach((val, k) => { v[k] = val; });
        try {
          const tx = txDesdeForm(v);
          if (!tx) return;
          D.transacciones.push(tx);
          if (tx.de) ui.txDe = tx.de;
          if (tx.a) ui.txA = tx.a;
          commit();
          toast(`${TX_LABEL[tx.tipo]} de ${money(tx.importe)} guardado`);
        } catch (err) {
          const box = $('.form-error', form);
          box.textContent = err.message;
          box.hidden = false;
        }
      });
      $('#tx-filtro').addEventListener('change', e => { ui.txFiltro = e.target.value; render(); });
    }
  };

  /* Todos los movimientos de dinero: transacciones, paga e inversiones. */
  function filasMovimientos() {
    const filas = [];
    D.transacciones.forEach((t, idx) => filas.push({
      fecha: t.fecha, tipo: t.tipo, importe: t.importe, de: t.de, a: t.a,
      concepto: t.concepto || TX_LABEL[t.tipo], orden: idx, accion: { action: 'tx-editar', id: t.id }
    }));
    Object.keys(D.paga).forEach(f => filas.push({
      fecha: f, tipo: 'ingreso', importe: D.paga[f], a: C.CORTO_ID, concepto: 'Paga semanal',
      etiqueta: 'Paga', orden: -1, accion: { action: 'tab', view: 'paga' }
    }));
    D.inversiones.forEach(i => i.movimientos.forEach(m => {
      if (m.tipo === 'valor') return;
      const imp = Number(m.importe) || 0, com = Number(m.comision) || 0;
      const base = {
        fecha: m.fecha, etiqueta: 'Inversión', externo: !!m.externo, comision: com, orden: -2,
        accion: { action: 'editar-mov', id: i.id, mov: m.id }
      };
      if (m.tipo === 'aportacion') filas.push(Object.assign(base, { tipo: 'transferencia', importe: imp + com, de: i.bolsaOrigen, a: C.INV_ID, concepto: 'Compra · ' + i.nombre }));
      else if (m.tipo === 'interes') filas.push(Object.assign(base, { tipo: 'ingreso', importe: imp - com, a: i.bolsaOrigen, concepto: 'Intereses · ' + i.nombre }));
      else filas.push(Object.assign(base, { tipo: 'transferencia', importe: imp - com, de: C.INV_ID, a: i.bolsaOrigen, concepto: (m.tipo === 'venta' ? 'Venta · ' : 'Retirada · ') + i.nombre }));
    }));
    return filas;
  }

  function txRow(t, ids) {
    let s = t.tipo === 'ingreso' ? 1 : t.tipo === 'gasto' ? -1 : 0;
    if (t.tipo === 'transferencia' && ids.size) s = ids.has(t.a) && !ids.has(t.de) ? 1 : ids.has(t.de) && !ids.has(t.a) ? -1 : 0;
    if (t.externo) s = 0;
    const donde = t.tipo === 'transferencia' ? `${bolsaNombre(t.de)} → ${bolsaNombre(t.a)}` : bolsaNombre(t.de || t.a);
    const icon = { ingreso: '+', gasto: '−', transferencia: '⇄' }[t.tipo];
    const data = Object.entries(t.accion).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ');
    const tags = (t.etiqueta ? ` <span class="tag">${t.etiqueta}</span>` : '') + (t.externo ? ' <span class="tag">sin mover dinero</span>' : '');
    return `<li class="list-item clickable" ${data}>
      <span class="tx-icon ${t.tipo}">${icon}</span>
      <div class="grow"><b>${esc(t.concepto)}${tags}</b><span class="muted small">${fdate(t.fecha)} · ${esc(donde)}${t.comision ? ` · comisión ${money(t.comision)}` : ''}</span></div>
      <span class="amt ${s > 0 ? 'pos' : s < 0 ? 'neg' : ''}${t.externo ? ' muted' : ''}">${s > 0 ? '+' : s < 0 ? '−' : ''}${money(t.importe)}</span>
    </li>`;
  }

  A['tx-editar'] = ({ id }) => {
    const t = D.transacciones.find(x => x.id === id);
    if (!t) return;
    modal({
      title: 'Editar transacción',
      body: F.select('tipo', 'Tipo', Object.keys(TX_LABEL).map(k => opt(k, TX_LABEL[k], t.tipo)).join('')) + txCampos(t.tipo, t),
      extra: btn('tx-borrar', 'Eliminar', { id }, 'ghost danger'),
      onOpen(form) { form.elements.tipo.addEventListener('change', () => txToggle(form, form.elements.tipo.value)); },
      onSubmit(v) {
        const tx = txDesdeForm(v, t);
        if (!tx) return false;
        Object.keys(t).forEach(k => delete t[k]);
        Object.assign(t, tx);
        commit();
        toast('Transacción actualizada');
      }
    });
  };
  A['tx-borrar'] = ({ id }) => {
    if (!confirm('¿Eliminar esta transacción?')) return;
    D.transacciones = D.transacciones.filter(x => x.id !== id);
    closeModal();
    commit();
    toast('Transacción eliminada');
  };

  // ======================================================================
  // PAGA
  // ======================================================================
  /*
   * Se muestran: todos los domingos sin marcar desde el inicio, los marcados del último mes
   * (los posteriores a 4 semanas antes del último marcado) y los domingos hasta dentro de una semana.
   */
  function pagaColumnas() {
    const hoy = C.today();
    const fin = C.addDays(hoy, 7);
    const set = new Set();
    for (let d = C.nextSundayOnOrAfter(D.settings.pagaInicio); d <= fin; d = C.addDays(d, 7)) set.add(d);
    Object.keys(D.paga).forEach(k => { if (k <= fin) set.add(k); });
    const todas = [...set].sort();
    if (ui.pagaTodas) return todas;
    const marcados = Object.keys(D.paga).sort();
    const limite = marcados.length ? C.addDays(marcados[marcados.length - 1], -28) : null;
    return todas.filter(d => !(d in D.paga) || d > limite);
  }

  VIEWS.paga = {
    html() {
      const cols = pagaColumnas();
      const hoy = C.today();
      const prox = C.nextSundayOnOrAfter(hoy);
      const def = D.settings.pagaImporte;
      const vals = Object.entries(D.paga);
      const recMes = vals.filter(([f]) => f.slice(0, 7) === hoy.slice(0, 7)).reduce((s, [, v]) => s + v, 0);
      const recTotal = vals.reduce((s, [, v]) => s + v, 0);
      const pend = cols.filter(d => d <= hoy && !(d in D.paga)).length;
      const filas = cols.slice().reverse().map(d => {
        const hecho = d in D.paga;
        return `<tr class="${hecho ? 'done' : ''} ${d > hoy ? 'future' : ''} ${d === prox ? 'next' : ''}">
          <td class="fecha">${fdate(d)}</td>
          <td><input type="checkbox" class="paga-check" data-fecha="${d}"${hecho ? ' checked' : ''} aria-label="Paga del ${fdate(d)}"></td>
          <td><span class="money-in"><input class="paga-imp" data-fecha="${d}" inputmode="decimal" value="${numTxt(hecho ? D.paga[d] : def)}" aria-label="Importe del ${fdate(d)}"><i>€</i></span></td>
        </tr>`;
      }).join('');
      return `
        <section class="card">
          <div class="card-head"><h2>Paga semanal</h2>${btn('paga-todas', ui.pagaTodas ? 'Ver menos' : 'Ver todas', null, 'ghost')}</div>
          <p class="hint" style="margin-top:0">Marca los domingos en los que has recibido la paga. Cada uno suma su importe a <b>Corto Plazo</b>.</p>
          <table class="paga">
            <thead><tr><th>Domingo</th><th>Recibida</th><th>Importe</th></tr></thead>
            <tbody>${filas}</tbody>
          </table>
          <div class="stats">
            <div><span>Este mes</span><b>${money(recMes)}</b></div>
            <div><span>Total recibido</span><b>${money(recTotal)}</b></div>
            <div><span>Pendientes</span><b>${pend}</b></div>
          </div>
        </section>`;
    },
    after() {
      $$('.paga-check').forEach(ch => ch.addEventListener('change', () => {
        const f = ch.dataset.fecha;
        if (ch.checked) {
          const n = num($(`.paga-imp[data-fecha="${f}"]`).value);
          D.paga[f] = !isNaN(n) && n > 0 ? C.round2(n) : D.settings.pagaImporte;
          toast(`+${money(D.paga[f])} en Corto Plazo`);
        } else {
          delete D.paga[f];
          toast('Paga desmarcada');
        }
        commit();
      }));
      $$('.paga-imp').forEach(inp => inp.addEventListener('change', () => {
        const f = inp.dataset.fecha;
        const n = num(inp.value);
        if (isNaN(n) || n <= 0) { toast('Importe no válido', true); inp.value = numTxt(f in D.paga ? D.paga[f] : D.settings.pagaImporte); return; }
        if (f in D.paga) { D.paga[f] = C.round2(n); commit(); toast('Importe actualizado'); }
      }));
    }
  };
  A['paga-todas'] = () => { ui.pagaTodas = !ui.pagaTodas; render(); };

  // ======================================================================
  // AJUSTES
  // ======================================================================
  A.ajustes = () => {
    const c = S.getConfig();
    modal({
      title: 'Ajustes',
      body: `<p style="margin-top:0">${c.mode === 'local'
        ? '<b>Modo local</b>: los datos solo se guardan en este navegador.'
        : `Conectado a <b>${esc(c.owner)}/${esc(c.repo)}</b> · ${esc(c.path)}`}</p>
        <div class="btn-col">
          <button type="button" class="btn" data-action="recargar">Recargar datos</button>
          <button type="button" class="btn" data-action="exportar">Descargar copia de seguridad (JSON)</button>
          <label class="btn">Importar copia de seguridad<input type="file" id="import-file" accept=".json,application/json" hidden></label>
          ${c.mode === 'local' ? '' : `<button type="button" class="btn" data-action="cuenta">${c.nombre ? `Cuenta «${esc(c.nombre)}»: cambiar contraseña` : 'Crear cuenta para entrar desde otros dispositivos'}</button>
          <button type="button" class="btn" data-action="cambiar-pass">Cambiar PIN</button>
          <button type="button" class="btn" data-action="bloquear">Bloquear ahora</button>`}
          <button type="button" class="btn danger" data-action="cerrar-sesion">Cerrar sesión</button>
        </div>
        <p class="hint">Datos creados el ${fdate(D.createdAt)}. Fotos automáticas del histórico: días 1 y 15 de cada mes.<br>Versión de la app: ${APP_VERSION}</p>`,
      onOpen(form) {
        $('#import-file', form).addEventListener('change', async e => {
          const file = e.target.files[0];
          if (!file) return;
          try {
            const json = JSON.parse(await file.text());
            if (!json || !Array.isArray(json.bolsas)) fail('El archivo no parece una copia de esta app');
            if (!confirm('¿Reemplazar TODOS los datos actuales por los de la copia?')) return;
            D = C.normalize(json);
            closeModal();
            commit();
            toast('Copia importada');
          } catch (err) { toast('No se pudo importar: ' + err.message, true); }
        });
      }
    });
  };
  A.recargar = () => { closeModal(); boot(); };
  A.exportar = () => {
    const blob = new Blob([JSON.stringify(D, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cuentas-${C.today()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  A['cerrar-sesion'] = () => {
    if (!confirm('¿Cerrar sesión? Se borrará el token de este dispositivo y tendrás que volver a conectar (tus datos siguen en GitHub). Si solo quieres proteger la app, usa «Bloquear ahora».')) return;
    S.clearConfig();
    location.reload();
  };

  // ======================================================================
  // INICIO DE SESIÓN Y ARRANQUE
  // ======================================================================
  const NOATTR = 'autocapitalize="off" autocorrect="off" spellcheck="false"';

  /* Gestiona el envío de un formulario de entrada: botón ocupado y mensaje de error. */
  function enviarForm(form, textoBoton, fn) {
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const v = {};
      new FormData(form).forEach((val, k) => { v[k] = /^pass/.test(k) ? String(val) : String(val).trim(); });
      const box = $('.form-error', form);
      const submit = $('button[type=submit]', form);
      box.hidden = true;
      submit.disabled = true;
      submit.textContent = 'Comprobando…';
      try { await fn(v); } catch (err) {
        box.textContent = err.message;
        box.hidden = false;
        submit.disabled = false;
        submit.textContent = textoBoton;
      }
    });
  }

  /* Comprueba nombre y contraseñas nuevas. */
  function validarCuenta(v) {
    if (!v.nombre || !v.pass) fail('Escribe un nombre y una contraseña');
    if (v.pass.length < S.MIN_PASS) fail(`La contraseña debe tener al menos ${S.MIN_PASS} caracteres`);
    if (v.pass !== v.pass2) fail('Las contraseñas no coinciden');
  }

  /* Iniciar sesión con nombre y contraseña (en cualquier dispositivo). */
  function showLogin(err) {
    const c = S.getConfig() || {};
    const L = pantalla(`
      <button type="button" class="btn block" id="btn-registro">Registrarse</button>
      <p class="hint" style="text-align:center;margin-top:4px">Solo la primera vez: ahí se pone el token de GitHub.</p>
      <hr>
      <h2 class="login-sub">Iniciar sesión</h2>
      <form id="login-form" novalidate>
        <div class="form-error"${err ? '' : ' hidden'}>${esc(err || '')}</div>
        ${F.text('nombre', 'Nombre de usuario', c.nombre || '', NOATTR + ' autocomplete="username"')}
        <label class="field"><span>Contraseña</span><input name="pass" type="password" autocomplete="current-password"></label>
        <button class="btn primary block" type="submit">Entrar</button>
      </form>
      <p class="hint">Después elegirás un PIN para entrar rápido en este dispositivo.</p>
      <hr>
      <button type="button" class="btn ghost block" id="btn-local">Probar sin GitHub (modo local)</button>`);
    $('#btn-registro', L).addEventListener('click', () => showRegistro());
    enviarForm($('#login-form', L), 'Entrar', async v => {
      if (!v.nombre || !v.pass) fail('Escribe tu nombre y tu contraseña');
      await S.iniciarSesion(v.nombre, v.pass);
      showCrearPin();
    });
    $('#btn-local', L).addEventListener('click', () => {
      S.setConfig({ mode: 'local', path: 'local' });
      boot();
    });
  }

  /* Registro: conecta con el token de GitHub y crea la cuenta (nombre + contraseña). */
  function showRegistro(err) {
    const c = S.getConfig() || {};
    const L = pantalla(`
      <button type="button" class="btn ghost block" id="btn-volver">← Ya tengo cuenta: iniciar sesión</button>
      <h2 class="login-sub">Registrarse</h2>
      <form id="reg-form" novalidate>
        <div class="form-error"${err ? '' : ' hidden'}>${esc(err || '')}</div>
        ${F.text('owner', 'Usuario de GitHub', c.owner || '', NOATTR)}
        ${F.text('repo', 'Repositorio privado de datos', c.repo || '', NOATTR + ' placeholder="Ej. cuentas-datos"')}
        ${F.text('path', 'Archivo de datos', c.path || 'datos.json', NOATTR)}
        <label class="field"><span>Token de acceso (fine-grained)</span><input name="token" type="password" autocomplete="off"></label>
        <details class="avanzadas" id="reg-cuenta"><summary>Crear cuenta con nombre y contraseña (opcional)</summary>
          <p class="hint">Para entrar en otros dispositivos sin el token. El token necesita además permiso de escritura en el repositorio <b>cuentas</b>.</p>
          ${F.text('nombre', 'Nombre de usuario', '', NOATTR + ' autocomplete="username"')}
          <label class="field"><span>Contraseña (mínimo ${S.MIN_PASS} caracteres)</span><input name="pass" type="password" autocomplete="new-password"></label>
          <label class="field"><span>Repite la contraseña</span><input name="pass2" type="password" autocomplete="new-password"></label>
        </details>
        <button class="btn primary block" type="submit">Continuar</button>
      </form>
      <p class="hint">Después elegirás un PIN. El token se guarda cifrado en este dispositivo. Cómo crearlo: mira el README del proyecto.</p>`);
    $('#btn-volver', L).addEventListener('click', () => showLogin());
    enviarForm($('#reg-form', L), 'Continuar', async v => {
      if (!v.owner || !v.repo || !v.path || !v.token) fail('Rellena los datos de GitHub y el token');
      // Solo si el desplegable está abierto: el navegador puede autorrellenar esos campos aunque estén ocultos
      const conCuenta = $('#reg-cuenta', L).open && !!(v.nombre || v.pass);
      if (conCuenta) validarCuenta(v);
      S.setConfig({ mode: 'github', owner: v.owner, repo: v.repo, path: v.path });
      S.setToken(v.token);
      try {
        const r = await S.testConnection();
        if (!r.privado && !confirm('¡Ojo! Ese repositorio es PÚBLICO y cualquiera podría ver tus datos. ¿Continuar igualmente?')) fail('Usa un repositorio privado para tus datos');
        if (conCuenta) {
          if (await S.existeCuenta(v.nombre) && !confirm(`Ya existe una cuenta «${v.nombre}». ¿Reemplazarla con estos datos y esta contraseña?`)) fail('Elige otro nombre de usuario');
          await S.guardarCuenta(v.nombre, v.pass);
        }
      } catch (e) { S.lock(); throw e; }
      showCrearPin();
    });
  }

  // ---------- PIN de la app ----------
  const PIN_MIN = 4, PIN_MAX = 6;
  const KEY_FALLOS = 'cuentas.fallosPin';

  /*
   * Teclado numérico de PIN. Se añade dentro de `container`.
   * o: {titulo, sub, len (longitud fija: envía solo al completarla) | min/max, onComplete(pin, api)}
   */
  function pinPad(container, o) {
    const root = document.createElement('div');
    root.className = 'pin';
    const fijo = o.len || null;
    const min = fijo || PIN_MIN, max = fijo || PIN_MAX;
    root.innerHTML = `<p class="pin-title">${o.titulo}</p>${o.sub ? `<p class="hint">${o.sub}</p>` : ''}
      <div class="pin-dots" aria-live="polite"></div>
      <div class="form-error" hidden></div>
      <div class="pin-pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-n="${n}">${n}</button>`).join('')}
        <button type="button" class="pin-ok" data-ok${fijo ? ' style="visibility:hidden"' : ''}>OK</button>
        <button type="button" data-n="0">0</button>
        <button type="button" class="pin-del" data-del aria-label="Borrar">⌫</button>
      </div>`;
    container.appendChild(root);
    const dots = $('.pin-dots', root), err = $('.form-error', root), okB = $('[data-ok]', root);
    let pin = '', ocupado = false;
    const draw = () => {
      const n = fijo || Math.max(PIN_MIN, pin.length);
      dots.innerHTML = Array.from({ length: n }, (_, i) => `<span class="${i < pin.length ? 'on' : ''}"></span>`).join('');
      dots.setAttribute('aria-label', `${pin.length} cifras escritas`);
      okB.disabled = pin.length < min;
    };
    const api = {
      error(msg) {
        err.textContent = msg; err.hidden = false; pin = ''; draw();
        dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake');
      },
      busy(b) { ocupado = b; root.classList.toggle('busy', b); }
    };
    const enviar = () => { if (!ocupado && pin.length >= min) o.onComplete(pin, api); };
    const pulsar = k => {
      if (ocupado) return;
      if (k === 'ok') return enviar();
      err.hidden = true;
      if (k === 'del') pin = pin.slice(0, -1);
      else if (pin.length < max) pin += k;
      draw();
      if (pin.length === max) enviar();
    };
    root.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.n != null) pulsar(b.dataset.n);
      else if (b.hasAttribute('data-del')) pulsar('del');
      else if (b.hasAttribute('data-ok')) pulsar('ok');
    });
    const onKey = e => {
      if (!document.body.contains(root)) { document.removeEventListener('keydown', onKey); return; }
      if (!root.offsetParent) return; // teclado no visible
      if (/^\d$/.test(e.key)) pulsar(e.key);
      else if (e.key === 'Backspace') pulsar('del');
      else if (e.key === 'Enter') { e.preventDefault(); pulsar('ok'); }
    };
    document.addEventListener('keydown', onKey);
    draw();
    return api;
  }

  function pinFacil(p) {
    return /^(\d)\1+$/.test(p) || '01234567890'.includes(p) || '09876543210'.includes(p);
  }

  /* Pide un PIN nuevo dos veces y llama a onPin(pin). */
  function crearPinFlow(box, sub, onPin) {
    const paso1 = errMsg => {
      box.innerHTML = '';
      const api1 = pinPad(box, {
        titulo: 'Elige un PIN',
        sub: sub || `De ${PIN_MIN} a ${PIN_MAX} números. Pulsa OK al terminar. Te lo pedirá cada vez que abras la app.`,
        onComplete(p1, api) {
          if (pinFacil(p1)) return api.error('Ese PIN es muy fácil de adivinar. Elige otro.');
          box.innerHTML = '';
          pinPad(box, {
            titulo: 'Repite el PIN',
            len: p1.length,
            async onComplete(p2, api2) {
              if (p2 !== p1) return paso1('Los PIN no coinciden. Vuelve a elegirlo.');
              api2.busy(true);
              try { await onPin(p1); } catch (e) { api2.busy(false); api2.error(e.message); }
            }
          });
        }
      });
      if (errMsg) api1.error(errMsg);
    };
    paso1();
  }

  function fallos() {
    try { return JSON.parse(localStorage.getItem(KEY_FALLOS)) || { n: 0, hasta: 0 }; } catch (e) { return { n: 0, hasta: 0 }; }
  }
  function registrarFallo() {
    const f = fallos();
    f.n++;
    if (f.n >= 5) f.hasta = Date.now() + Math.min(30000 * Math.pow(2, f.n - 5), 15 * 60000);
    try { localStorage.setItem(KEY_FALLOS, JSON.stringify(f)); } catch (e) { /* nada */ }
    return f;
  }
  function esperaRestante() {
    const s = Math.ceil((fallos().hasta - Date.now()) / 1000);
    return s > 0 ? s : 0;
  }
  const textoEspera = s => `Demasiados intentos. Espera ${s >= 60 ? Math.ceil(s / 60) + ' min' : s + ' s'}.`;

  function pantalla(html) {
    $('#app').hidden = true;
    closeModal();
    const L = $('#login');
    L.hidden = false;
    L.innerHTML = `<div class="login-card"><h1>Mis cuentas</h1>${html}<p class="hint" style="text-align:center;margin-bottom:0">Versión ${APP_VERSION}</p></div>`;
    return L;
  }

  function olvidoPin() {
    if (!confirm('Tendrás que iniciar sesión con tu nombre y contraseña y elegir un PIN nuevo. Tus datos no se pierden. ¿Continuar?')) return;
    const c = S.getConfig();
    S.lock();
    try { localStorage.removeItem(KEY_FALLOS); } catch (e) { /* nada */ }
    S.setConfig({ mode: 'github', owner: c.owner, repo: c.repo, path: c.path, nombre: c.nombre });
    showLogin();
  }

  function showUnlock() {
    D = null;
    const c = S.getConfig();
    if (!c.enc.pin) return showUnlockLegacy();
    const L = pantalla('<div id="pin-box"></div><hr><button type="button" class="btn ghost block" id="btn-olvido">He olvidado el PIN</button>');
    $('#btn-olvido', L).addEventListener('click', olvidoPin);
    const api = pinPad($('#pin-box', L), {
      titulo: 'Introduce tu PIN',
      len: c.enc.len,
      async onComplete(pin, a) {
        const s = esperaRestante();
        if (s) return a.error(textoEspera(s));
        a.busy(true);
        try {
          await S.unlock(pin);
          try { localStorage.removeItem(KEY_FALLOS); } catch (e) { /* nada */ }
          boot();
        } catch (e) {
          a.busy(false);
          const f = registrarFallo();
          const s2 = esperaRestante();
          a.error(s2 ? textoEspera(s2) : `PIN incorrecto${f.n >= 3 ? ` (${5 - f.n} intentos antes de tener que esperar)` : ''}`);
        }
      }
    });
    const s = esperaRestante();
    if (s) api.error(textoEspera(s));
  }

  /* Quien eligió una contraseña de texto en la versión anterior: entra con ella y elige un PIN. */
  function showUnlockLegacy(err) {
    const L = pantalla(`
      <p class="muted" style="margin-top:0">Ahora la app usa un PIN. Introduce tu contraseña anterior una última vez y después elegirás el PIN.</p>
      <form id="unlock-form" novalidate>
        <div class="form-error"${err ? '' : ' hidden'}>${esc(err || '')}</div>
        <input type="text" name="usuario" value="${esc(S.getConfig().owner || '')}" autocomplete="username" hidden>
        <label class="field"><span>Contraseña</span><input name="pass" type="password" autocomplete="current-password"></label>
        <button class="btn primary block" type="submit">Entrar</button>
      </form>
      <hr>
      <button type="button" class="btn ghost block" id="btn-olvido">He olvidado la contraseña</button>`);
    const form = $('#unlock-form', L);
    const input = form.elements.pass;
    setTimeout(() => input.focus(), 50);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const submit = $('button[type=submit]', form);
      const box = $('.form-error', form);
      submit.disabled = true;
      submit.textContent = 'Comprobando…';
      try {
        await S.unlock(input.value);
        showCrearPin();
      } catch (err2) {
        box.textContent = err2.message;
        box.hidden = false;
        input.value = '';
        input.focus();
        submit.disabled = false;
        submit.textContent = 'Entrar';
      }
    });
    $('#btn-olvido', L).addEventListener('click', olvidoPin);
  }

  /* Elegir PIN: tras conectar con el token, o si se conectó con una versión anterior. */
  function showCrearPin(sub) {
    const L = pantalla('<div id="pin-box"></div>');
    crearPinFlow($('#pin-box', L), sub, async pin => {
      await S.setPassword(pin);
      try { localStorage.removeItem(KEY_FALLOS); } catch (e) { /* nada */ }
      boot();
    });
  }

  /* Crear la cuenta (nombre + contraseña) desde un dispositivo ya conectado, o cambiar su contraseña. */
  A.cuenta = auto => {
    const nombre = S.getConfig().nombre;
    modal({
      title: nombre ? 'Cambiar contraseña de la cuenta' : 'Cuenta para otros dispositivos',
      body: `${auto === true ? '<p style="margin-top:0"><b>Falta un paso:</b> crea tu cuenta para poder entrar desde el móvil u otros dispositivos.</p>' : ''}
        <p class="hint" style="margin-top:0">Con este nombre y contraseña podrás entrar en cualquier dispositivo sin volver a pegar el token.</p>
        ${nombre ? `<input type="hidden" name="nombre" value="${esc(nombre)}"><p>Usuario: <b>${esc(nombre)}</b></p>` : F.text('nombre', 'Nombre de usuario', '', NOATTR + ' autocomplete="username"')}
        <label class="field"><span>${nombre ? 'Nueva contraseña' : 'Contraseña'} (mínimo ${S.MIN_PASS} caracteres)</span><input name="pass" type="password" autocomplete="new-password"></label>
        <label class="field"><span>Repite la contraseña</span><input name="pass2" type="password" autocomplete="new-password"></label>
        <p class="hint">El token necesita permiso de escritura también en el repositorio <b>cuentas</b>.</p>`,
      submitText: nombre ? 'Cambiar' : 'Crear cuenta',
      onSubmit(v, form) {
        v.nombre = String(v.nombre || '').trim();
        validarCuenta(v);
        const submit = $('button[type=submit]', form);
        const box = $('.form-error', form);
        submit.disabled = true;
        submit.textContent = 'Guardando…';
        (async () => {
          if (!nombre && await S.existeCuenta(v.nombre) && !confirm(`Ya existe una cuenta «${v.nombre}». ¿Reemplazarla?`)) fail('Elige otro nombre de usuario');
          await S.guardarCuenta(v.nombre, v.pass);
        })().then(() => {
          closeModal();
          toast(nombre ? 'Contraseña cambiada' : `Cuenta «${v.nombre}» creada`);
        }, err => {
          box.textContent = err.message;
          box.hidden = false;
          submit.disabled = false;
          submit.textContent = nombre ? 'Cambiar' : 'Crear cuenta';
        });
        return false;
      }
    });
  };

  A.bloquear = () => { S.lock(); showUnlock(); };
  A['cambiar-pass'] = () => {
    modal({ title: 'Cambiar PIN', body: '<div id="pin-box"></div>' });
    const box = $('#pin-box');
    pinPad(box, {
      titulo: 'Introduce tu PIN actual',
      len: S.getConfig().enc.len,
      async onComplete(pin, a) {
        a.busy(true);
        try { await S.checkPassword(pin); } catch (e) { a.busy(false); return a.error('El PIN actual no es correcto'); }
        crearPinFlow(box, null, async nuevo => {
          await S.setPassword(nuevo);
          closeModal();
          toast('PIN cambiado');
        });
      }
    });
  };

  async function boot() {
    const c = S.getConfig();
    if (!c) return showLogin();
    if (c.mode !== 'local') {
      if (c.token && !c.enc) { S.setToken(c.token); return showCrearPin(); } // conexión antigua sin PIN
      if (!c.enc && S.token) return showCrearPin(); // conectado pero sin terminar de elegir el PIN
      if (!c.enc) return showLogin();
      if (!S.token) return showUnlock();
    }
    $('#login').hidden = true;
    $('#login').innerHTML = '';
    $('#app').hidden = false;
    $('#view').innerHTML = '<p class="loading">Cargando…</p>';
    setStatus('loading');
    try {
      const data = await S.load();
      const nuevo = !data;
      D = C.normalize(data || C.defaultData());
      const fotos = C.ensureAutoSnapshots(D);
      render();
      if (nuevo || fotos) await persist();
      else setStatus('ok');
      if (nuevo) toast('Datos nuevos creados');
    } catch (e) {
      showLogin(e.message);
    }
  }

  // Bloqueo tras 5 minutos en segundo plano, y foto quincenal si la app se queda abierta varios días.
  const BLOQUEO_MS = 5 * 60 * 1000;
  let ocultoDesde = null;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { ocultoDesde = Date.now(); return; }
    const c = S.getConfig();
    if (ocultoDesde && Date.now() - ocultoDesde > BLOQUEO_MS && c && c.mode !== 'local' && c.enc && S.token && !guardando) {
      ocultoDesde = null;
      S.lock();
      showUnlock();
      return;
    }
    ocultoDesde = null;
    if (D && C.ensureAutoSnapshots(D)) commit();
  });

  boot();
})();
