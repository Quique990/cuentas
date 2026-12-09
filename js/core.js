/*
 * Lógica de datos de "Mis cuentas".
 * Se usa tanto en la web como en la GitHub Action que guarda las fotos quincenales.
 * Todos los saldos se calculan a partir de los movimientos, así que editar o borrar
 * cualquier movimiento recalcula todo automáticamente.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const INV_ID = 'inversiones';
  const CORTO_ID = 'corto';
  const PALETTE = ['#4f46e5', '#0ea5e9', '#16a34a', '#f59e0b', '#ef4444', '#ec4899',
    '#14b8a6', '#8b5cf6', '#84cc16', '#f97316', '#64748b', '#06b6d4'];

  // ---------- Fechas (siempre texto 'AAAA-MM-DD') ----------
  const pad = n => String(n).padStart(2, '0');
  const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const today = () => isoDate(new Date());
  const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return isoDate(d); };
  const addMonths = (s, n) => {
    const d = parseISO(s); const day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    const max = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, max));
    return isoDate(d);
  };
  const nextSundayOnOrAfter = s => { const d = parseISO(s); d.setDate(d.getDate() + (7 - d.getDay()) % 7); return isoDate(d); };
  const byFecha = (a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0);

  const round2 = x => { x = Number(x) || 0; return Math.round(x * 100 + (x >= 0 ? 1e-9 : -1e-9)) / 100; };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---------- Estructura de datos ----------
  function defaultData(fechaAlta) {
    const t = fechaAlta || today();
    return {
      version: 1,
      createdAt: t,
      settings: {
        pagaImporte: 20,
        pagaInicio: nextSundayOnOrAfter(addMonths(t, -2))
      },
      bolsas: [
        { id: INV_ID, nombre: 'Inversiones', padre: null, color: '#8b5cf6', sistema: true },
        { id: CORTO_ID, nombre: 'Corto Plazo', padre: null, color: '#16a34a', sistema: true }
      ],
      transacciones: [],   // {id, tipo:'ingreso'|'gasto'|'transferencia', fecha, importe, de?, a?, concepto}
      inversiones: [],     // {id, tipo:'fija'|'variable', nombre, bolsaOrigen, fecha, rentEsperada, vencimiento, movimientos:[]}
      historico: [],       // {id, fecha, auto, periodo, valores:{bolsaId:total}, total}
      paga: {}             // {'AAAA-MM-DD': importe} -> domingos marcados
    };
  }

  function normalize(d) {
    const base = defaultData(d && d.createdAt);
    d = Object.assign({}, base, d || {});
    d.settings = Object.assign({}, base.settings, d.settings || {});
    delete d.settings.pagaBolsa; // la paga siempre va a Corto Plazo
    ['bolsas', 'transacciones', 'inversiones', 'historico'].forEach(k => { if (!Array.isArray(d[k])) d[k] = []; });
    if (!d.paga || typeof d.paga !== 'object' || Array.isArray(d.paga)) d.paga = {};
    base.bolsas.slice().reverse().forEach(sys => {
      const b = d.bolsas.find(x => x.id === sys.id);
      if (!b) d.bolsas.unshift(Object.assign({}, sys));
      else { b.sistema = true; b.padre = null; b.archivada = false; }
    });
    d.inversiones.forEach(i => { if (!Array.isArray(i.movimientos)) i.movimientos = []; });
    return d;
  }

  // ---------- Inversiones ----------
  /*
   * Movimientos de una inversión:
   *  aportacion: mete dinero (importe) pagando comisión. Sale de la bolsa de origen importe + comisión.
   *  retirada:   saca dinero (importe) pagando comisión de salida. Vuelve a la bolsa importe - comisión.
   *  interes:    intereses cobrados (renta fija). Van a la bolsa de origen.
   *  valor:      actualización del valor de mercado. No mueve dinero.
   *  venta:      cierra la inversión. Vuelve a la bolsa importe - comisión.
   *  externo:true -> el movimiento no mueve dinero de ninguna bolsa (inversiones previas).
   */
  function invState(inv, upto) {
    const s = { aportado: 0, comisiones: 0, retirado: 0, intereses: 0, valor: 0, cerrada: false, fechaCierre: null };
    const movs = inv.movimientos.filter(m => !upto || m.fecha <= upto).slice().sort(byFecha);
    for (const m of movs) {
      const a = Number(m.importe) || 0, c = Number(m.comision) || 0;
      switch (m.tipo) {
        case 'aportacion': s.aportado += a; s.comisiones += c; s.valor += a; break;
        case 'retirada': s.retirado += a; s.comisiones += c; s.valor = Math.max(0, s.valor - a); break;
        case 'interes': s.intereses += a; s.comisiones += c; break;
        case 'valor': s.valor = a; break;
        case 'venta': s.retirado += a; s.comisiones += c; s.valor = 0; s.cerrada = true; s.fechaCierre = m.fecha; break;
      }
    }
    s.beneficio = round2(s.valor + s.retirado + s.intereses - s.aportado - s.comisiones);
    s.porcentaje = s.aportado > 0 ? (s.beneficio / s.aportado) * 100 : 0;
    return s;
  }

  function movEfecto(m) {
    if (m.externo) return 0;
    const a = Number(m.importe) || 0, c = Number(m.comision) || 0;
    switch (m.tipo) {
      case 'aportacion': return -(a + c);
      case 'retirada': case 'interes': case 'venta': return a - c;
      default: return 0;
    }
  }

  /* Dinero neto que ha vuelto de la inversión (ventas, retiradas e intereses menos sus comisiones). */
  function invRecuperado(inv) {
    return round2(inv.movimientos.filter(m => m.tipo !== 'aportacion').reduce((s, m) => {
      const a = Number(m.importe) || 0, c = Number(m.comision) || 0;
      return m.tipo === 'valor' ? s : s + a - c;
    }, 0));
  }

  // ---------- Saldos ----------
  /* Devuelve {own, total}: own = dinero propio de cada bolsa, total = propio + subbolsas. */
  function balances(data, upto) {
    const own = {};
    data.bolsas.forEach(b => { own[b.id] = 0; });
    const add = (id, v) => { if (!id) return; own[id] = (own[id] || 0) + v; };

    for (const t of data.transacciones) {
      if (upto && t.fecha > upto) continue;
      const imp = Number(t.importe) || 0;
      if (t.tipo === 'ingreso') add(t.a, imp);
      else if (t.tipo === 'gasto') add(t.de, -imp);
      else if (t.tipo === 'transferencia') { add(t.de, -imp); add(t.a, imp); }
    }
    for (const fecha of Object.keys(data.paga)) {
      if (upto && fecha > upto) continue;
      add(CORTO_ID, Number(data.paga[fecha]) || 0);
    }
    for (const inv of data.inversiones) {
      const st = invState(inv, upto);
      if (!st.cerrada) add(INV_ID, st.valor);
      for (const m of inv.movimientos) {
        if (upto && m.fecha > upto) continue;
        add(inv.bolsaOrigen, movEfecto(m));
      }
    }
    Object.keys(own).forEach(k => { own[k] = round2(own[k]); });

    const total = {};
    const getT = (id, depth) => {
      if (id in total) return total[id];
      let t = own[id] || 0;
      if (depth < 10) for (const c of data.bolsas) if (c.padre === id) t += getT(c.id, depth + 1);
      return (total[id] = round2(t));
    };
    data.bolsas.forEach(b => getT(b.id, 0));
    return { own, total };
  }

  // ---------- Histórico ----------
  function snapshot(data, fecha, auto, periodo) {
    const bal = balances(data, fecha);
    const valores = {};
    let total = 0;
    for (const b of data.bolsas) {
      if (b.archivada) continue;
      valores[b.id] = bal.total[b.id] || 0;
      if (!b.padre) total += bal.total[b.id] || 0;
    }
    return { id: periodo ? 'auto-' + periodo : uid(), fecha, auto: !!auto, periodo: periodo || null, valores, total: round2(total) };
  }

  /* Crea las fotos automáticas (días 1 y 15) que falten desde la fecha de alta. */
  function ensureAutoSnapshots(data, hoy) {
    hoy = hoy || today();
    const start = data.createdAt || hoy;
    let y = +start.slice(0, 4), m = +start.slice(5, 7);
    const ey = +hoy.slice(0, 4), em = +hoy.slice(5, 7);
    let changed = false, guard = 0;
    while ((y < ey || (y === ey && m <= em)) && guard++ < 600) {
      for (const day of [1, 15]) {
        const p = `${y}-${pad(m)}-${pad(day)}`;
        if (p < start || p > hoy) continue;
        if (data.historico.some(h => h.periodo === p)) continue;
        data.historico.push(snapshot(data, p, true, p));
        changed = true;
      }
      m++; if (m > 12) { m = 1; y++; }
    }
    if (changed) data.historico.sort(byFecha);
    return changed;
  }

  /* Beneficio acumulado (realizado + latente) de todas las inversiones a lo largo del tiempo. */
  function invProfitSeries(data) {
    const fechas = new Set([today()]);
    data.inversiones.forEach(i => i.movimientos.forEach(m => fechas.add(m.fecha)));
    return [...fechas].sort().map(f => ({
      fecha: f,
      beneficio: round2(data.inversiones.reduce((s, i) => s + invState(i, f).beneficio, 0))
    }));
  }

  return {
    INV_ID, CORTO_ID, PALETTE,
    pad, isoDate, parseISO, today, addDays, addMonths, nextSundayOnOrAfter, byFecha, round2, uid,
    defaultData, normalize, invState, invRecuperado, movEfecto, balances, snapshot, ensureAutoSnapshots, invProfitSeries
  };
});
