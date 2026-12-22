// charts.js — Grafici in SVG e HTML, senza librerie. Colori validati per il daltonismo (vedi style.css).
// Ogni grafico ha una didascalia che mostra i valori al passaggio del dito o del mouse.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const registry = new Map();
let uid = 0;

// Valori "tondi" per la griglia dell'asse.
function niceTicks(min, max, count = 4) {
  if (min === max) { min -= 1; max += 1; }
  const span = max - min, raw = span / count, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 0.5) || mag * 10;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks = []; for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
  return { lo, hi, ticks };
}

/**
 * Grafico a linee nel tempo.
 * opts: { xs: ['YYYY-MM-DD'], series: [{ name, values: [n], color, dash, area }], yfmt(v), xfmt(d), capfmt(i) → html,
 *         markers: [{ x: 'YYYY-MM-DD', y, kind: 'buy'|'sell', title }], hlines: [{ y, label, color, dash }], height, label }
 */
export function lineChart(opts) {
  const id = 'ch' + (++uid);
  const W = Math.round(opts.width || 640), H = opts.height || 200, L = 8, R = 62, T = 10, B = 22;
  const xs = opts.xs; const n = xs.length;
  if (n < 2) return `<p class="note">Dati insufficienti per il grafico.</p>`;
  const t0 = Date.parse(xs[0]), t1 = Date.parse(xs[n - 1]);
  const X = (d) => L + ((Date.parse(d) - t0) / (t1 - t0 || 1)) * (W - L - R);
  let all = []; for (const s of opts.series) all = all.concat(s.values.filter((v) => v != null));
  for (const h of opts.hlines || []) all.push(h.y);
  for (const m of opts.markers || []) all.push(m.y);
  const mn = Math.min(...all), mx = Math.max(...all), pad = (mx - mn) * 0.06 || 1;
  const { lo, hi, ticks } = niceTicks(opts.zero ? Math.min(0, mn) : mn - pad, mx + pad, 4);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const grid = ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="cg"/><text x="${W - R + 6}" y="${Y(v) + 4}" class="ct">${esc(opts.yfmt(v))}</text>`).join('');
  // Etichette di data: 4-5 lungo l'asse.
  const xl = []; const k = Math.max(1, Math.floor((n - 1) / 4));
  for (let i = 0; i < n; i += k) xl.push(i);
  const xlab = xl.map((i) => `<text x="${X(xs[i])}" y="${H - 6}" class="ct" text-anchor="${i === 0 ? 'start' : 'middle'}">${esc(opts.xfmt(xs[i]))}</text>`).join('');
  const lines = opts.series.map((s, si) => {
    let d = '', on = false;
    s.values.forEach((v, i) => { if (v == null) { on = false; return; } d += (on ? 'L' : 'M') + X(xs[i]).toFixed(1) + ' ' + Y(v).toFixed(1); on = true; });
    const area = s.area ? `<path d="${d} L${X(xs[n - 1]).toFixed(1)} ${Y(Math.max(lo, 0))} L${X(xs[0]).toFixed(1)} ${Y(Math.max(lo, 0))} Z" fill="${s.color}" opacity="${s.areaOp || 0.08}"/>` : '';
    return `${area}<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" ${s.dash ? 'stroke-dasharray="5 4"' : ''} stroke-linejoin="round" stroke-linecap="round"/>`;
  }).join('');
  // Etichette delle linee orizzontali: se due linee sono vicine, la seconda etichetta va sotto la sua linea.
  let lastLab = -99;
  const hl = (opts.hlines || []).slice().sort((a, b) => b.y - a.y).map((h) => {
    const y = Y(h.y); let ty = y - 5;
    if (Math.abs(ty - lastLab) < 13) ty = y + 14;
    lastLab = ty;
    return `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${h.color}" stroke-width="1.5" stroke-dasharray="${h.dash || '2 3'}"/><text x="${L + 2}" y="${ty}" class="cl">${esc(h.label)}</text>`;
  }).join('');
  const mk = (opts.markers || []).map((m) => {
    const x = X(m.x), y = Y(m.y);
    const p = m.kind === 'sell' ? `${x - 6},${y - 4} ${x + 6},${y - 4} ${x},${y + 6}` : `${x - 6},${y + 4} ${x + 6},${y + 4} ${x},${y - 6}`;
    return `<polygon points="${p}" fill="${m.kind === 'sell' ? 'var(--c-neg)' : 'var(--c-pos)'}" stroke="#fff" stroke-width="2"><title>${esc(m.title)}</title></polygon>`;
  }).join('');
  registry.set(id, { opts, X, Y, W, H, L, R, T, B });
  const legend = opts.series.length > 1 ? `<div class="legend">${opts.series.map((s) => `<span><i style="border-color:${s.color};${s.dash ? 'border-top-style:dashed' : ''}"></i>${esc(s.name)}</span>`).join('')}${(opts.markers || []).length ? '<span><b class="tri up"></b>acquisto</span><span><b class="tri dn"></b>vendita</span>' : ''}</div>` : '';
  return `<div class="chart" data-chart="${id}">
    ${legend}
    <div class="cap" id="${id}-cap" aria-live="polite">${opts.capfmt(n - 1)}</div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || '')}" style="width:100%;height:auto;display:block">
      ${grid}${xlab}${hl}${lines}${mk}
      <line class="cx" x1="0" x2="0" y1="${T}" y2="${H - B}" style="display:none"/>
      <g class="cdots"></g>
      <rect x="${L}" y="0" width="${W - L - R}" height="${H - B}" fill="transparent" class="chit"/>
    </svg></div>`;
}

// Collega il passaggio del dito/mouse a tutti i grafici a linee nella pagina.
export function wireCharts(root = document) {
  root.querySelectorAll('[data-chart]').forEach((el) => {
    const c = registry.get(el.dataset.chart); if (!c) return;
    if (c.bar) {
      const svg = el.querySelector('svg'), hit = el.querySelector('.chit'), hl = el.querySelector('.chl'), cap = el.querySelector('.cap');
      const show = (ev) => { const r = svg.getBoundingClientRect(); const px = ((ev.clientX - r.left) / r.width) * c.W; const i = Math.max(0, Math.min(c.n - 1, Math.floor((px - c.L) / c.slot)));
        hl.setAttribute('x', c.L + i * c.slot); hl.setAttribute('width', c.slot); hl.style.display = ''; cap.innerHTML = c.opts.capfmt(i); };
      hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show);
      hit.addEventListener('pointerleave', () => { hl.style.display = 'none'; cap.innerHTML = c.opts.capfmt(c.n - 1); });
      return;
    }
    const svg = el.querySelector('svg'), hit = el.querySelector('.chit'), cx = el.querySelector('.cx'), dots = el.querySelector('.cdots'), cap = el.querySelector('.cap');
    const { opts, X, Y } = c; const xs = opts.xs;
    const show = (ev) => {
      const r = svg.getBoundingClientRect();
      const px = ((ev.clientX - r.left) / r.width) * c.W;
      let best = 0, bd = Infinity;
      for (let i = 0; i < xs.length; i++) { const d = Math.abs(X(xs[i]) - px); if (d < bd) { bd = d; best = i; } }
      const x = X(xs[best]);
      cx.setAttribute('x1', x); cx.setAttribute('x2', x); cx.style.display = '';
      dots.innerHTML = opts.series.map((s) => s.values[best] == null ? '' : `<circle cx="${x}" cy="${Y(s.values[best])}" r="4.5" fill="${s.color}" stroke="#fff" stroke-width="2"/>`).join('');
      cap.innerHTML = opts.capfmt(best);
    };
    const hide = () => { cx.style.display = 'none'; dots.innerHTML = ''; cap.innerHTML = opts.capfmt(xs.length - 1); };
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', hide);
  });
}

/**
 * Barre orizzontali. rows: [{ label, sub, value, text, href }]. diverging: zero al centro (verde a destra, rosso a sinistra).
 */
export function barsH(rows, { diverging = false, color = 'var(--c-1)', label = '' } = {}) {
  if (!rows.length) return '<p class="note">Nessun dato.</p>';
  const max = Math.max(...rows.map((r) => Math.abs(r.value || 0))) || 1;
  const body = rows.map((r) => {
    const w = Math.max(0.5, (Math.abs(r.value || 0) / max) * (diverging ? 50 : 100));
    const neg = (r.value || 0) < 0;
    const bar = diverging
      ? `<span class="hb div"><i class="${neg ? 'neg' : 'pos'}" style="${neg ? `right:50%;width:${w}%` : `left:50%;width:${w}%`}"></i><em></em></span>`
      : `<span class="hb"><i style="width:${w}%;background:${color}"></i></span>`;
    const tag = r.href ? 'a' : 'div';
    return `<${tag} class="hbr" ${r.href ? `href="${r.href}"` : ''} title="${esc(r.label)}: ${esc(r.text)}"><span class="hl"><strong>${esc(r.label)}</strong>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span>${bar}<span class="hv">${esc(r.text)}</span></${tag}>`;
  }).join('');
  return `<div class="hbars" role="list" aria-label="${esc(label)}">${body}</div>`;
}

/** Due barre per riga: previsto (blu) e reale (verde), con una linea verticale sul livello previsto
 *  e un tratto che mostra la distanza tra i due. rows: [{ label, a, b, aText, bText, note, href }] */
// refName: terzo valore di riferimento (r.ref), segnato sulla barra solo dove è diverso da r.a.
export function pairedBars(rows, { aName, bName, refName = '' }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.a || 0, r.b || 0, refName ? r.ref || 0 : 0)));
  return `<div class="legend"><span><i class="box pa"></i>${esc(aName)}</span><span><i class="box pb2"></i>${esc(bName)}</span>${refName ? `<span><i class="vmark ref"></i>${esc(refName)}</span>` : ''}</div>
  <div class="pbars">${rows.map((r) => {
    const A = (r.a || 0) / max * 100, B = (r.b || 0) / max * 100;
    const over = B > A;
    return `<${r.href ? 'a' : 'div'} class="pbr" ${r.href ? `href="${r.href}"` : ''} title="${esc(aName)} ${esc(r.aText)} · ${esc(bName)} ${esc(r.bText)}">
    <div class="pt"><strong>${esc(r.label)}</strong><span class="${over ? 'down' : ''}">${esc(r.note || '')}</span></div>
    <div class="ptrack">
      <i class="pa" style="width:${Math.max(0.6, A)}%"></i>
      <i class="pb2" style="width:${Math.max(0.6, B)}%"></i>
      ${Math.abs(A - B) > 0.3 ? `<span class="pgap ${over ? 'over' : ''}" style="left:${Math.min(A, B)}%;width:${Math.abs(A - B)}%"></span>` : ''}
      <span class="pmark" style="left:${A}%"></span>
      ${refName && r.ref != null && Math.abs(r.ref - (r.a || 0)) / max > 0.004 ? `<span class="pref" style="left:${r.ref / max * 100}%"></span>` : ''}
    </div>
    <div class="pv">${esc(r.bText)} <span>su ${esc(r.aText)}</span>${r.pctText ? `<span class="pw"><strong>${esc(r.pctText)}</strong> · ${esc(r.refText)}</span>` : ''}</div>
  </${r.href ? 'a' : 'div'}>`;
  }).join('')}</div>`;
}

/** Intervallo a 52 settimane con il prezzo attuale e il prezzo d'ingresso del fondo. */
export function rangeBar({ lo, hi, price, entry, fmt }) {
  if (lo == null || hi == null || hi <= lo) return '';
  const a = Math.min(lo, entry ?? lo), b = Math.max(hi, entry ?? hi);
  const P = (v) => ((v - a) / (b - a)) * 100;
  return `<div class="range" role="img" aria-label="Minimo ${fmt(lo)}, massimo ${fmt(hi)}, prezzo ${fmt(price)}">
    <div class="track"><i style="left:${P(lo)}%;width:${P(hi) - P(lo)}%"></i>
    ${entry != null ? `<b class="entry" style="left:${P(entry)}%" title="Ingresso del fondo"></b>` : ''}
    ${price != null ? `<b class="now" style="left:${P(price)}%" title="Prezzo"></b>` : ''}</div>
    <div class="rl"><span>${fmt(lo)}</span><span>${fmt(hi)}</span></div></div>`;
}

// Colori per più serie: ordine fisso, validato per il daltonismo (mai ciclico: oltre 8 serie si raggruppa in "Altri").
export const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

/**
 * Barre verticali nel tempo, affiancate o impilate, con valori negativi.
 * opts: { labels: [testo], keys: [chiave per la didascalia], series: [{ name, values, color }], stacked, yfmt, capfmt(i), width, height, label }
 */
export function barChart(opts) {
  const id = 'bc' + (++uid);
  const W = Math.round(opts.width || 640), H = opts.height || 200, L = 8, R = 62, T = 10, B = 22;
  const n = opts.labels.length, S = opts.series;
  if (!n) return '<p class="note">Nessun dato nel periodo.</p>';
  let mx = 0, mn = 0;
  for (let i = 0; i < n; i++) {
    if (opts.stacked) { let p = 0, q = 0; for (const s of S) { const v = s.values[i] || 0; if (v >= 0) p += v; else q += v; } mx = Math.max(mx, p); mn = Math.min(mn, q); }
    else for (const s of S) { const v = s.values[i] || 0; mx = Math.max(mx, v); mn = Math.min(mn, v); }
  }
  const { lo, hi, ticks } = niceTicks(mn, mx || 1, 4);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const slot = (W - L - R) / n, gap = Math.min(6, slot * 0.25);
  const grid = ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="cg"/><text x="${W - R + 6}" y="${Y(v) + 4}" class="ct">${esc(opts.yfmt(v))}</text>`).join('');
  const zero = `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="#b9b5aa" stroke-width="1"/>`;
  let bars = '';
  for (let i = 0; i < n; i++) {
    const x0 = L + i * slot + gap / 2, w0 = slot - gap;
    if (opts.stacked) {
      let p = 0, q = 0;
      for (const s of S) {
        const v = s.values[i] || 0; if (!v) continue;
        const a = v >= 0 ? p : q, b = a + v; if (v >= 0) p = b; else q = b;
        const y1 = Y(Math.max(a, b)), y2 = Y(Math.min(a, b));
        bars += `<rect x="${x0.toFixed(1)}" y="${y1.toFixed(1)}" width="${Math.max(1, w0).toFixed(1)}" height="${Math.max(0.5, y2 - y1 - 1).toFixed(1)}" fill="${s.color}" rx="1.5"/>`;
      }
    } else {
      const bw = w0 / S.length;
      S.forEach((s, k) => {
        const v = s.values[i]; if (!v) return;
        const y1 = Y(Math.max(0, v)), y2 = Y(Math.min(0, v));
        bars += `<rect x="${(x0 + k * bw).toFixed(1)}" y="${y1.toFixed(1)}" width="${Math.max(1, bw - (S.length > 1 ? 1.5 : 0)).toFixed(1)}" height="${Math.max(0.5, y2 - y1).toFixed(1)}" fill="${v < 0 && s.neg ? s.neg : s.color}" rx="2"/>`;
      });
    }
  }
  const step = Math.max(1, Math.ceil(n / 6));
  const xl = opts.labels.map((l, i) => (i % step ? '' : `<text x="${(L + i * slot + slot / 2).toFixed(1)}" y="${H - 6}" class="ct" text-anchor="middle">${esc(l)}</text>`)).join('');
  registry.set(id, { bar: true, opts, n, L, R, slot, W });
  const legend = S.length > 1 ? `<div class="legend">${S.map((s) => `<span><i class="box" style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return `<div class="chart" data-chart="${id}">${legend}
    <div class="cap" id="${id}-cap" aria-live="polite">${opts.capfmt(n - 1)}</div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || '')}" style="width:100%;height:auto;display:block">${grid}${zero}${bars}${xl}
      <rect class="chl" x="0" y="${T}" width="0" height="${H - T - B}" fill="rgba(0,0,0,.05)" style="display:none"/>
      <rect x="${L}" y="0" width="${W - L - R}" height="${H - B}" fill="transparent" class="chit"/></svg></div>`;
}

/** Ciambella per le composizioni (poche fette; le più piccole vanno in "Altri"). rows: [{ label, value, color }] */
export function donut(rows, { label = '', fmt = (v) => v, center = '' } = {}) {
  const tot = rows.reduce((a, r) => a + Math.max(0, r.value), 0) || 1;
  const R = 70, r = 44, C = 90;
  let a0 = -Math.PI / 2, arcs = '';
  for (const x of rows) {
    const f = Math.max(0, x.value) / tot; if (f <= 0) continue;
    const a1 = a0 + f * Math.PI * 2 - 0.012;
    const big = a1 - a0 > Math.PI ? 1 : 0;
    const p = (ang, rad) => `${(C + rad * Math.cos(ang)).toFixed(2)} ${(C + rad * Math.sin(ang)).toFixed(2)}`;
    arcs += `<path d="M${p(a0, R)} A${R} ${R} 0 ${big} 1 ${p(a1, R)} L${p(a1, r)} A${r} ${r} 0 ${big} 0 ${p(a0, r)} Z" fill="${x.color}"><title>${esc(x.label)}: ${esc(fmt(x.value))}</title></path>`;
    a0 = a1 + 0.012;
  }
  return `<div class="donut"><svg viewBox="0 0 180 180" role="img" aria-label="${esc(label)}" style="width:180px;height:180px">${arcs}<text x="90" y="95" text-anchor="middle" class="dc">${esc(center)}</text></svg>
    <div class="dl">${rows.map((x) => `<div><i style="background:${x.color}"></i><span>${esc(x.label)}</span><strong>${esc(fmt(x.value))}</strong><small>${(Math.max(0, x.value) / tot * 100).toFixed(1).replace('.', ',')}%</small></div>`).join('')}</div></div>`;
}
