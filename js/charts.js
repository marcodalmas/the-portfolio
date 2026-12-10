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
    const area = s.area ? `<path d="${d} L${X(xs[n - 1]).toFixed(1)} ${Y(Math.max(lo, 0))} L${X(xs[0]).toFixed(1)} ${Y(Math.max(lo, 0))} Z" fill="${s.color}" opacity=".08"/>` : '';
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
export function pairedBars(rows, { aName, bName }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.a || 0, r.b || 0)));
  return `<div class="legend"><span><i class="box pa"></i>${esc(aName)}</span><span><i class="box pb2"></i>${esc(bName)}</span><span><i class="vmark"></i>livello previsto</span></div>
  <div class="pbars">${rows.map((r) => {
    const A = (r.a || 0) / max * 100, B = (r.b || 0) / max * 100;
    const over = B > A;
    return `<${r.href ? 'a' : 'div'} class="pbr" ${r.href ? `href="${r.href}"` : ''}>
    <div class="pt"><strong>${esc(r.label)}</strong><span class="${over ? 'down' : ''}">${esc(r.note || '')}</span></div>
    <div class="pgrid">
      <div class="ptrack">
        <i class="pa" style="width:${Math.max(0.6, A)}%"></i>
        <i class="pb2" style="width:${Math.max(0.6, B)}%"></i>
        ${Math.abs(A - B) > 0.3 ? `<span class="pgap ${over ? 'over' : ''}" style="left:${Math.min(A, B)}%;width:${Math.abs(A - B)}%"></span>` : ''}
        <span class="pmark" style="left:${A}%"></span>
      </div>
      <div class="pvals"><span>${esc(r.aText)}</span><span>${esc(r.bText)}</span></div>
    </div>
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
