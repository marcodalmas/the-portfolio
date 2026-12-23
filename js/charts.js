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

// Colori dei grafici: C.main è il soggetto (i tuoi soldi), C.alt il confronto, C.ref il riferimento neutro.
export const C = { main: '#1f6fb5', alt: '#e08a2c', ref: '#8a8a8a', pos: '#1a7f5a', neg: '#c8382d', ink: '#121212', line: '#b5b5b5' };
const textW = (t, px = 6.9) => String(t).length * px;

// Scala: griglia sottile, valori appoggiati sopra la linea a sinistra, linea dello zero più scura.
function yAxis(ticks, Y, x0, x1, yfmt) {
  return { grid: ticks.map((v) => `<line x1="${x0}" x2="${x1}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="cg${v === 0 ? ' z' : ''}"/>`).join(''),
    labels: ticks.map((v) => `<text x="${x0}" y="${(Y(v) - 5).toFixed(1)}" class="ct">${esc(yfmt(v))}</text>`).join('') };
}
// Date sull'asse: a distanza regolare nel tempo, senza sovrapposizioni.
function dateLabels(xs, X, xfmt, W, R, H) {
  const n = xs.length, want = Math.max(2, Math.min(6, Math.floor((X(xs[n - 1]) - X(xs[0])) / 72)));
  let last = -99, seen = '', out = '';
  for (let j = 0; j <= want; j++) {
    const t = Date.parse(xs[0]) + (Date.parse(xs[n - 1]) - Date.parse(xs[0])) * j / want;
    let i = 0, bd = Infinity; for (let k = 0; k < n; k++) { const d = Math.abs(Date.parse(xs[k]) - t); if (d < bd) { bd = d; i = k; } }
    const txt = xfmt(xs[i]), x = X(xs[i]), w = textW(txt, 6.4);
    const anchor = j === 0 ? 'start' : x + w / 2 > W ? 'end' : 'middle';
    const from = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
    if (txt === seen || from < last + 12) continue;
    out += `<text x="${x.toFixed(1)}" y="${H - 5}" class="ct" text-anchor="${anchor}">${esc(txt)}</text>`; last = from + w; seen = txt;
  }
  return out;
}
// Etichette a destra delle linee, spostate quanto basta per non toccarsi.
function sideLabels(items, x, top, bottom) {
  const L = items.slice().sort((a, b) => a.y - b.y), gap = 16;
  L.forEach((l, i) => { l.ty = Math.max(l.y, i ? L[i - 1].ty + gap : top); });
  for (let i = L.length - 1; i >= 0; i--) L[i].ty = Math.min(L[i].ty, i === L.length - 1 ? bottom : L[i + 1].ty - gap);
  return L.map((l) => `${Math.abs(l.ty - l.y) > 3 ? `<path d="M${x - 5} ${l.y.toFixed(1)} L${x + 3} ${l.ty.toFixed(1)}" stroke="${l.color}" stroke-width="1" fill="none"/>` : ''}<text x="${x + 6}" y="${(l.ty + 4).toFixed(1)}" class="cl${l.soft ? ' soft' : ''}">${esc(l.text)}</text>`).join('');
}

/**
 * Grafico a linee nel tempo.
 * opts: { xs: ['YYYY-MM-DD'], series: [{ name, values: [n], color, dash, area }], yfmt(v), xfmt(d), capfmt(i) → html,
 *         markers: [{ x: 'YYYY-MM-DD', y, kind: 'buy'|'sell', title }], hlines: [{ y, label, color, dash }], height, label }
 * Le serie si leggono dall'etichetta alla fine della linea; la legenda compare solo se i nomi sono troppi o troppo lunghi.
 */
export function lineChart(opts) {
  const id = 'ch' + (++uid);
  const S = opts.series, xs = opts.xs, n = xs.length;
  if (n < 2) return `<p class="note">Dati insufficienti per il grafico.</p>`;
  const W = Math.round(opts.width || 640), H = opts.height || 200, T = 20, B = 24;
  const hls = (opts.hlines || []).filter((h) => h.label);
  const direct = S.length > 1 && S.length <= 8 && S.every((s) => s.name.length <= 14);
  const names = [...(direct ? S.map((s) => s.name) : []), ...hls.map((h) => h.label)];
  const R = names.length ? Math.min(Math.ceil(Math.max(...names.map((t) => textW(t)))) + 10, Math.round(W * 0.36)) : 8;
  const t0 = Date.parse(xs[0]), t1 = Date.parse(xs[n - 1]);
  let L = 0; // le linee partono dopo i valori della scala, così non si coprono
  const X = (d) => L + ((Date.parse(d) - t0) / (t1 - t0 || 1)) * (W - L - R);
  let all = []; for (const s of S) all = all.concat(s.values.filter((v) => v != null));
  for (const h of opts.hlines || []) all.push(h.y);
  for (const m of opts.markers || []) all.push(m.y);
  const mn = Math.min(...all), mx = Math.max(...all), pad = (mx - mn) * 0.06 || 1;
  const { lo, hi, ticks } = niceTicks(opts.zero || S.some((s) => s.area) ? Math.min(0, mn) : mn - pad, mx + pad, H > 260 ? 5 : 4);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  L = Math.ceil(Math.max(...ticks.map((v) => textW(opts.yfmt(v), 6.6)))) + 6;
  const ax = yAxis(ticks, Y, 0, W - R, opts.yfmt);
  const areas = [], lines = [], ends = [], labs = [];
  // Il soggetto (prima serie) si disegna per ultimo, sopra agli altri.
  S.map((s, i) => [s, i]).reverse().forEach(([s, si]) => {
    let d = '', on = false, first = -1, lastI = -1;
    s.values.forEach((v, i) => { if (v == null) { on = false; return; } d += (on ? 'L' : 'M') + X(xs[i]).toFixed(1) + ' ' + Y(v).toFixed(1); on = true; if (first < 0) first = i; lastI = i; });
    if (lastI < 0) return;
    const base = Y(Math.min(hi, Math.max(lo, 0))).toFixed(1);
    if (s.area) areas.push(`<path d="${d} L${X(xs[lastI]).toFixed(1)} ${base} L${X(xs[first]).toFixed(1)} ${base} Z" fill="${s.color}" opacity="${s.areaOp || 0.1}"/>`);
    lines.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.dash ? 1.75 : si === 0 || S.length > 3 ? 2.5 : 2}" ${s.dash ? 'stroke-dasharray="1.5 4"' : ''} stroke-linejoin="round" stroke-linecap="round"/>`);
    const ex = X(xs[lastI]), ey = Y(s.values[lastI]);
    if (!s.dash) ends.push(`<circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="4" fill="${s.color}" stroke="#fff" stroke-width="1.5"/>`);
    if (direct) labs.push({ y: ey, text: s.name, color: s.color, soft: !!s.dash });
  });
  // Fascia tra due serie: verde dove la prima sta sopra la seconda, rossa dove sta sotto.
  if (opts.band) {
    const [A, Z] = opts.band.map((i) => S[i].values), seg = { p: '', q: '' };
    for (let i = 1; i < n; i++) {
      if ([A[i - 1], A[i], Z[i - 1], Z[i]].some((v) => v == null)) continue;
      const x0 = X(xs[i - 1]), x1 = X(xs[i]), d0 = A[i - 1] - Z[i - 1], d1 = A[i] - Z[i];
      const quad = (xa, a, z, xb, a2, z2, k) => { seg[k] += `M${xa.toFixed(1)} ${Y(a).toFixed(1)}L${xb.toFixed(1)} ${Y(a2).toFixed(1)}L${xb.toFixed(1)} ${Y(z2).toFixed(1)}L${xa.toFixed(1)} ${Y(z).toFixed(1)}Z`; };
      if (d0 * d1 < 0) { const t = d0 / (d0 - d1), xm = x0 + (x1 - x0) * t, m = A[i - 1] + (A[i] - A[i - 1]) * t; quad(x0, A[i - 1], Z[i - 1], xm, m, m, d0 > 0 ? 'p' : 'q'); quad(xm, m, m, x1, A[i], Z[i], d1 > 0 ? 'p' : 'q'); }
      else quad(x0, A[i - 1], Z[i - 1], x1, A[i], Z[i], d0 + d1 >= 0 ? 'p' : 'q');
    }
    areas.push(`<path d="${seg.p}" fill="${C.pos}" fill-opacity=".2"/><path d="${seg.q}" fill="${C.neg}" fill-opacity=".18"/>`);
  }
  for (const h of hls) labs.push({ y: Y(h.y), text: h.label, color: h.color, soft: true });
  const hl = (opts.hlines || []).map((h) => `<line x1="${L}" x2="${W - R}" y1="${Y(h.y).toFixed(1)}" y2="${Y(h.y).toFixed(1)}" stroke="${h.color}" stroke-width="1.25" stroke-dasharray="${h.dash || '2 3'}"/>`).join('');
  // Acquisti: punto pieno. Vendite: anello. La forma basta anche senza distinguere i colori.
  const mk = (opts.markers || []).map((m) => `<circle cx="${X(m.x).toFixed(1)}" cy="${Y(m.y).toFixed(1)}" r="${m.kind === 'sell' ? 4.5 : 5}" fill="${m.kind === 'sell' ? '#fff' : C.pos}" stroke="${m.kind === 'sell' ? C.neg : '#fff'}" stroke-width="${m.kind === 'sell' ? 2.5 : 1.5}"><title>${esc(m.title)}</title></circle>`).join('');
  registry.set(id, { opts, X, Y, W, H, L, R, T, B });
  const mkLeg = (opts.markers || []).length ? '<span><b class="mk buy"></b>acquisti</span><span><b class="mk sell"></b>vendite</span>' : '';
  const legend = (S.length > 1 && !direct) || mkLeg ? `<div class="legend">${S.length > 1 && !direct ? S.map((s) => `<span><i style="border-color:${s.color};${s.dash ? 'border-top-style:dotted' : ''}"></i>${esc(s.name)}</span>`).join('') : ''}${mkLeg}</div>` : '';
  return `<div class="chart" data-chart="${id}">
    <div class="cap" id="${id}-cap" aria-live="polite">${opts.capfmt(n - 1)}</div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || '')}" style="width:100%;height:auto;display:block;overflow:visible">
      ${ax.grid}${areas.join('')}${hl}${lines.join('')}${mk}${ends.join('')}${ax.labels}${dateLabels(xs, X, opts.xfmt, W, R, H)}${sideLabels(labs, W - R, T, H - B)}
      <line class="cx" x1="0" x2="0" y1="${T - 8}" y2="${H - B}" style="display:none"/>
      <g class="cdots"></g>
      <rect x="${L}" y="0" width="${W - L - R}" height="${H - B}" fill="transparent" class="chit"/>
    </svg>${legend}</div>`;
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

/** Una riga per titolo: fascia chiara = previsto, barra piena = reale; la parte oltre il previsto è rossa.
 *  refName: terzo valore di riferimento (r.ref), segnato solo dove è diverso da r.a.
 *  rows: [{ label, a, b, aText, bText, note, href, ref, pctText, refText }] */
export function pairedBars(rows, { aName, bName, refName = '' }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.a || 0, r.b || 0, refName ? r.ref || 0 : 0)));
  const anyOver = rows.some((r) => (r.b || 0) > (r.a || 0) * 1.005);
  return `<div class="legend"><span><i class="box pa"></i>${esc(aName)}</span><span><i class="box pb2"></i>${esc(bName)}</span>${anyOver ? '<span><i class="box pov"></i>Oltre il previsto</span>' : ''}${refName ? `<span><i class="vmark ref"></i>${esc(refName)}</span>` : ''}</div>
  <div class="pbars">${rows.map((r) => {
    const A = (r.a || 0) / max * 100, B = (r.b || 0) / max * 100;
    const over = B > A;
    return `<${r.href ? 'a' : 'div'} class="pbr" ${r.href ? `href="${r.href}"` : ''} title="${esc(aName)} ${esc(r.aText)} · ${esc(bName)} ${esc(r.bText)}">
    <div class="pt"><strong>${esc(r.label)}</strong><span class="${over ? 'down' : ''}">${esc(r.note || '')}</span></div>
    <div class="ptrack">
      <i class="pa" style="width:${A}%"></i>
      <i class="pb2" style="width:${Math.min(A, B)}%"></i>
      ${over ? `<i class="pov" style="left:${A}%;width:${B - A}%"></i>` : ''}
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
export const PALETTE = ['#1f6fb5', '#e08a2c', '#16958a', '#c8443a', '#8a63b8', '#6f9a2f', '#d873a8', '#a35a26'];

/**
 * Barre verticali nel tempo, affiancate o impilate, con valori negativi.
 * opts: { labels: [testo], keys: [chiave per la didascalia], series: [{ name, values, color }], stacked, yfmt, capfmt(i), width, height, label }
 */
export function barChart(opts) {
  const id = 'bc' + (++uid);
  const W = Math.round(opts.width || 640), H = opts.height || 200, R = 0, T = 20, B = 24;
  const n = opts.labels.length, S = opts.series;
  if (!n) return '<p class="note">Nessun dato nel periodo.</p>';
  let mx = 0, mn = 0;
  for (let i = 0; i < n; i++) {
    if (opts.stacked) { let p = 0, q = 0; for (const s of S) { const v = s.values[i] || 0; if (v >= 0) p += v; else q += v; } mx = Math.max(mx, p); mn = Math.min(mn, q); }
    else for (const s of S) { const v = s.values[i] || 0; mx = Math.max(mx, v); mn = Math.min(mn, v); }
  }
  const { lo, hi, ticks } = niceTicks(mn, mx || 1, 4);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const ax = yAxis(ticks, Y, 0, W, opts.yfmt);
  // Le barre partono dopo i valori della scala, così non si coprono.
  const L = Math.ceil(Math.max(...ticks.map((v) => textW(opts.yfmt(v), 6.6)))) + 8;
  const slot = (W - L - R) / n, gap = Math.min(10, slot * 0.28);
  let bars = '';
  for (let i = 0; i < n; i++) {
    const x0 = L + i * slot + gap / 2, w0 = slot - gap;
    if (opts.stacked) {
      let p = 0, q = 0;
      for (const s of S) {
        const v = s.values[i] || 0; if (!v) continue;
        const a = v >= 0 ? p : q, b = a + v; if (v >= 0) p = b; else q = b;
        const y1 = Y(Math.max(a, b)), y2 = Y(Math.min(a, b));
        bars += `<rect x="${x0.toFixed(1)}" y="${y1.toFixed(1)}" width="${Math.max(1, w0).toFixed(1)}" height="${Math.max(0.5, y2 - y1 - 1.5).toFixed(1)}" fill="${s.color}"/>`;
      }
    } else {
      const bw = w0 / S.length;
      S.forEach((s, k) => {
        const v = s.values[i]; if (!v) return;
        const y1 = Y(Math.max(0, v)), y2 = Y(Math.min(0, v));
        bars += `<rect x="${(x0 + k * bw).toFixed(1)}" y="${y1.toFixed(1)}" width="${Math.max(1, bw - (S.length > 1 ? 1.5 : 0)).toFixed(1)}" height="${Math.max(0.5, y2 - y1).toFixed(1)}" fill="${v < 0 && s.neg ? s.neg : s.color}"/>`;
      });
    }
  }
  const step = Math.max(1, Math.ceil(n / 6));
  const xl = opts.labels.map((l, i) => (i % step ? '' : `<text x="${(L + i * slot + slot / 2).toFixed(1)}" y="${H - 5}" class="ct" text-anchor="middle">${esc(l)}</text>`)).join('');
  registry.set(id, { bar: true, opts, n, L, R, slot, W });
  const legend = S.length > 1 ? `<div class="legend">${S.map((s) => `<span><i class="box" style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return `<div class="chart" data-chart="${id}">
    <div class="cap" id="${id}-cap" aria-live="polite">${opts.capfmt(n - 1)}</div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || '')}" style="width:100%;height:auto;display:block;overflow:visible"><rect class="chl" x="0" y="${T}" width="0" height="${H - T - B}" fill="#121212" fill-opacity=".06" style="display:none"/>${ax.grid}${bars}${ax.labels}<line x1="0" x2="${W}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" class="cg z"/>${xl}
      <rect x="${L}" y="0" width="${W - L - R}" height="${H - B}" fill="transparent" class="chit"/></svg>${legend}</div>`;
}

/** Ciambella per le composizioni (poche fette; le più piccole vanno in "Altri"). rows: [{ label, value, color }] */
export function donut(rows, { label = '', fmt = (v) => v, center = '' } = {}) {
  const tot = rows.reduce((a, r) => a + Math.max(0, r.value), 0) || 1;
  const R = 88, r = 62, C0 = 90;
  let a0 = -Math.PI / 2, arcs = '';
  for (const x of rows) {
    const f = Math.max(0, x.value) / tot; if (f <= 0) continue;
    const a1 = a0 + f * Math.PI * 2 - 0.02;
    const big = a1 - a0 > Math.PI ? 1 : 0;
    const p = (ang, rad) => `${(C0 + rad * Math.cos(ang)).toFixed(2)} ${(C0 + rad * Math.sin(ang)).toFixed(2)}`;
    arcs += `<path d="M${p(a0, R)} A${R} ${R} 0 ${big} 1 ${p(a1, R)} L${p(a1, r)} A${r} ${r} 0 ${big} 0 ${p(a0, r)} Z" fill="${x.color}"><title>${esc(x.label)}: ${esc(fmt(x.value))}</title></path>`;
    a0 = a1 + 0.02;
  }
  return `<div class="donut"><svg viewBox="0 0 180 180" role="img" aria-label="${esc(label)}" style="width:180px;height:180px">${arcs}<text x="90" y="95" text-anchor="middle" class="dc">${esc(center)}</text></svg>
    <div class="dl">${rows.map((x) => `<div><i style="background:${x.color}"></i><span>${esc(x.label)}</span><strong>${esc(fmt(x.value))}</strong><small>${(Math.max(0, x.value) / tot * 100).toFixed(1).replace('.', ',')}%</small></div>`).join('')}</div></div>`;
}

/** Tracciato minuscolo per le tabelle; ref: valore di riferimento tratteggiato. */
export function sparkline(v, { ref = null, w = 54, h = 30 } = {}) {
  const mn = Math.min(...v, ref ?? Infinity), mx = Math.max(...v, ref ?? -Infinity), k = mx - mn || 1;
  const X = (i) => 1 + i / (v.length - 1) * (w - 5), Y = (x) => 3 + (1 - (x - mn) / k) * (h - 6), n = v.length - 1;
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${ref != null ? `<line x1="0" x2="${w}" y1="${Y(ref).toFixed(1)}" y2="${Y(ref).toFixed(1)}" stroke="#8c8c8c" stroke-dasharray="2 2"/>` : ''}<path d="${v.map((x, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(x).toFixed(1)).join('')}" fill="none" stroke="${C.main}" stroke-width="1.5" stroke-linejoin="round"/><circle cx="${X(n).toFixed(1)}" cy="${Y(v[n]).toFixed(1)}" r="2.2" fill="${C.main}"/></svg>`;
}

// Colori della mappa: quattro intensità per parte, con il testo sempre leggibile.
const HEAT = { p: ['#dcebe3', '#b0d6c3', '#6bb193', '#1a7f5a'], n: ['#f6e0dd', '#edb9b3', '#de857c', '#b92d22'] };
const heat = (g) => { if (g == null) return ['#ececea', '#121212']; const a = Math.abs(g), i = a < 0.05 ? 0 : a < 0.15 ? 1 : a < 0.3 ? 2 : 3; return [HEAT[g < 0 ? 'n' : 'p'][i], i === 3 ? '#fff' : '#121212']; };
/** Mappa a riquadri: area = value, colore = g (guadagno, 0.1 = 10%). rows: [{ label, value, g, text, sub, title, href }] */
export function treemap(rows, { width = 340, height = 260, label = '' } = {}) {
  const items = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value); if (!items.length) return '<p class="note">Nessun dato.</p>';
  const tot = items.reduce((a, r) => a + r.value, 0), K = width * height / tot, out = [];
  let x = 0, y = 0, W = width, H = height, i = 0;
  const worst = (row, side) => { const s = row.reduce((a, r) => a + r.value * K, 0); return Math.max(...row.map((r) => { const l = r.value * K / (s / side), t = s / side; return Math.max(l / t, t / l); })); };
  while (i < items.length) {
    const side = Math.min(W, H), row = [items[i++]];
    while (i < items.length && worst([...row, items[i]], side) <= worst(row, side)) row.push(items[i++]);
    const s = row.reduce((a, r) => a + r.value * K, 0), t = s / side; let o = 0;
    for (const r of row) { const l = r.value * K / t; out.push(W >= H ? { r, x, y: y + o, w: t, h: l } : { r, x: x + o, y, w: l, h: t }); o += l; }
    if (W >= H) { x += t; W -= t; } else { y += t; H -= t; }
  }
  const cells = out.map(({ r, x, y, w, h }) => {
    const [bg, fg] = heat(r.g), p = w > 90 ? 10 : w > 50 ? 7 : 4, fs = Math.min(26, Math.max(13, Math.sqrt(w * h) / 6.5), (w - 2 * p) / (String(r.label).length * 0.7)), one = fs >= 10 && h >= 20, two = w >= 56 && h >= fs + 26, three = h >= fs + 44;
    return `<a href="${r.href || '#'}" aria-label="${esc(r.title || r.label)}"><title>${esc(r.title || r.label)}</title><rect x="${(x + 1).toFixed(1)}" y="${(y + 1).toFixed(1)}" width="${Math.max(0, w - 2).toFixed(1)}" height="${Math.max(0, h - 2).toFixed(1)}" fill="${bg}"/>
      ${one ? `<text x="${(x + p).toFixed(1)}" y="${(y + fs + 5).toFixed(1)}" fill="${fg}" font-size="${fs.toFixed(1)}" font-weight="700">${esc(r.label)}</text>` : ''}${two ? `<text x="${(x + p).toFixed(1)}" y="${(y + fs + 23).toFixed(1)}" fill="${fg}" font-size="13.5">${esc(r.text)}</text>` : ''}${two && three ? `<text x="${(x + p).toFixed(1)}" y="${(y + fs + 41).toFixed(1)}" fill="${fg}" font-size="13.5" font-weight="600">${esc(r.sub)}</text>` : ''}</a>`;
  }).join('');
  const key = [...HEAT.n].reverse().concat(HEAT.p).map((c) => `<i style="background:${c}"></i>`).join('');
  return `<div class="tmap"><svg viewBox="0 0 ${width} ${height}" role="group" aria-label="${esc(label)}">${cells}</svg><div class="tkey"><span>−30%</span>${key}<span>+30%</span></div></div>`;
}
