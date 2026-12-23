// investors.js — Big Investors: calcoli sui depositi SEC dei grandi investitori.
// Nessun accesso alla pagina: riceve i depositi già letti e restituisce posizioni, variazioni e prezzi medi.

// Investitori proposti al primo avvio. «fund»: il fondo che pubblica anche i titoli fuori dagli USA (N-PORT).
export const PRESETS = [
  { cik: '1067983', name: 'Berkshire Hathaway', fund: null,
    // Partecipazioni non quotate negli USA: non compaiono mai nel 13F. Quote dai comunicati, con la data.
    extra: [
      { t: '8058', n: 'Mitsubishi', pct: 11.1, d: '2026-04-30' }, { t: '8031', n: 'Mitsui', pct: 10.83, d: '2026-07-02' },
      { t: '8002', n: 'Marubeni', pct: 10.32, d: '2026-07-02' }, { t: '8053', n: 'Sumitomo', pct: 10.3, d: '2026-05-12' },
      { t: '8001', n: 'Itochu', pct: 10.07, d: '2026-02-27' },
    ] },
  { cik: '1720792', name: 'Sequoia (Ruane Cunniff)', fund: { cik: '89043', name: 'Sequoia Fund' }, extra: [] },
];

// Frazionamenti noti (data, azioni nuove per ogni vecchia). Gli altri si verificano su Alpha Vantage.
const SPLITS = {
  AAPL: [['2014-06-09', 7], ['2020-08-31', 4]], GOOGL: [['2022-07-18', 20]], GOOG: [['2022-07-18', 20]], AMZN: [['2022-06-06', 20]],
  TSLA: [['2020-08-31', 5], ['2022-08-25', 3]], NVDA: [['2021-07-20', 4], ['2024-06-10', 10]], NFLX: [['2015-07-15', 7], ['2025-11-17', 10]],
  AVGO: [['2024-07-15', 10]], WMT: [['2024-02-26', 3]], CMG: [['2024-06-26', 50]], V: [['2015-03-19', 4]], MA: [['2014-01-22', 10]],
  NKE: [['2015-12-24', 2]], SBUX: [['2015-04-09', 2]], ICE: [['2016-11-04', 5]], LRCX: [['2024-10-03', 10]], ORLY: [['2025-06-10', 15]],
  SIRI: [['2024-09-10', 0.1]],
};
// Conversioni in azioni di un'altra società: non sono né vendite né acquisti.
const MERGERS = [
  { from: 'LSXMA', to: 'SIRI', d: '2024-09-10', r: 0.8375 }, { from: 'LSXMK', to: 'SIRI', d: '2024-09-10', r: 0.8375 }, { from: 'LSXMB', to: 'SIRI', d: '2024-09-10', r: 0.8375 },
];
const RATIOS = [2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 30, 50];

// Unisce le fonti senza contare due volte lo stesso frazionamento (le date possono differire di qualche giorno).
export const splitsFor = (tk, extra) => {
  const out = [...(SPLITS[tk] || [])];
  for (const [d, r] of (extra && extra[tk]) || []) if (r > 0 && r !== 1 && !out.some(([x, k]) => Math.abs(Date.parse(x) - Date.parse(d)) < (Math.abs(Math.log(k / r)) < 0.05 ? 100 : 15) * 864e5)) out.push([d, r]);
  return out;
};
const factor = (list, a, b) => list.reduce((f, [d, r]) => (d > a && d <= b ? f * r : f), 1);

// Il ticker del Form 4 indica a volte più classi («LEN, LEN.B»): si sceglie in base al nome del titolo.
export function symOf(sym, title, has) {
  const c = String(sym || '').toUpperCase().split(/[\s,;]+/).filter(Boolean).map((s) => s.replace(/[/-]/, '.'));
  const m = String(title || '').match(/(?:class|series)\s+([ABCK])\b/i); const l = m && m[1].toUpperCase();
  if (l) {
    const base = c[0] || '';
    const tries = l === 'B' ? [base + '.B', ...c.filter((s) => /B$/.test(s))] : l === 'C' ? c.filter((s) => /[KC]$/.test(s)) : c.filter((s) => /A$/.test(s));
    const hit = tries.find((s) => has(s)); if (hit) return hit;
  }
  return c.find(has) || c[0] || '';
}

// Impronta di un frazionamento: il prezzo si divide e le azioni si moltiplicano circa per lo stesso numero.
export function splitHint(sh0, px0, sh1, px1) {
  if (!(sh0 > 0 && sh1 > 0 && px0 > 0 && px1 > 0)) return null;
  const p = px0 / px1, s = sh1 / sh0;
  for (const [a, b, inv] of [[p, s, false], [1 / p, 1 / s, true]]) {
    if (a < 1.6 || b < 1.35) continue;
    const k = RATIOS.reduce((x, y) => (Math.abs(Math.log(a / y)) < Math.abs(Math.log(a / x)) ? y : x));
    if (Math.abs(Math.log(a / k)) < 0.3 && Math.abs(Math.log(b / k)) < 0.45) return inv ? 1 / k : k;
  }
  return null;
}

/**
 * Ricostruisce la storia di un investitore.
 * snaps: [{ period, rows:[{c,n,k,s,v,t}] }]; map: cusip → ticker; events: Form 3/4/5 e 13D/13G già letti;
 * qavg: ticker → { trimestre: prezzo medio }; splits: ticker → [[data, rapporto]]; costs: titolo → prezzo iniziale scritto a mano.
 */
export function build({ snaps, map = {}, events = [], qavg = {}, splits = {}, costs = {}, noSplit = {} }) {
  snaps = [...snaps].sort((a, b) => a.period.localeCompare(b.period));
  const T = new Map();
  const get = (key, r, tk) => { let t = T.get(key); if (!t) T.set(key, t = { key, tk, name: r.n, cls: r.k, opt: r.t || '', q: [] }); t.name = r.n; t.cls = r.k; return t; };
  const total = {};
  snaps.forEach((s, i) => {
    total[s.period] = 0;
    for (const r of s.rows) {
      const tk = map[r.c] || ''; const key = (tk || 'c:' + r.c) + (r.t ? '·' + r.t : '');
      const t = get(key, r, tk);
      if (!r.t) total[s.period] += r.v;
      const l = t.q[i]; if (l) { l.sh += r.s; l.val += r.v; } else t.q[i] = { sh: r.s, val: r.v };
    }
  });
  const has = (k) => T.has(k);
  const buys = new Map(); // titolo → operazioni dei Form 4
  for (const e of events) for (const x of e.tx || []) {
    if (!x.d || !x.s || !['P', 'S'].includes(x.code)) continue;
    const k = symOf(e.sym, x.title, has); if (!k) continue;
    if (!buys.has(k)) buys.set(k, []); buys.get(k).push({ ...x, filed: e.filed, acc: e.acc });
  }
  const n = snaps.length, hints = [];
  // Prima i titoli che si convertono in altri, così il loro prezzo medio passa al nuovo titolo.
  const from = new Set(MERGERS.map((m) => m.from));
  for (const t of [...T.values()].sort((a, b) => from.has(b.tk) - from.has(a.tk))) {
    const sp = splitsFor(t.tk, splits); const f4 = (buys.get(t.key) || []).sort((a, b) => a.d.localeCompare(b.d));
    let avg = null, est = 0, unk = 0, real = 0; // est: azioni con costo stimato o reale; unk: possedute da prima dei dati
    t.q = Array.from({ length: n }, (_, i) => t.q[i] || { sh: 0, val: 0 });
    t.q.forEach((c, i) => {
      const period = snaps[i].period, p = i ? t.q[i - 1] : null, p0 = i ? snaps[i - 1].period : null;
      c.period = period; c.px = c.sh ? c.val / c.sh : null; c.w = total[period] ? c.val / total[period] : 0;
      if (t.opt) { c.prev = p ? p.sh : 0; c.d = c.sh - c.prev; return; }
      if (!i) { // primo trimestre disponibile: il prezzo pagato non è noto, salvo indicazione a mano
        if (c.sh && costs[t.key]) { avg = Number(costs[t.key]); est = c.sh; } else unk = c.sh;
        c.first = true; c.prev = c.sh; c.d = 0; c.avg = avg; return;
      }
      const f = factor(sp, p0, period); if (f !== 1) c.split = f;
      let prev = p.sh * f; est *= f; unk *= f; real *= f; if (avg != null) avg /= f;
      for (const m of MERGERS) if (m.d > p0 && m.d <= period) {
        if (m.from === t.tk && p.sh) c.conv = m.to;
        if (m.to === t.tk) { const o = T.get(m.from); const x = o ? ((o.q[i - 1] || {}).sh || 0) * m.r : 0; if (x) { prev += x; const z = o.end || { est: 0, unk: x / m.r, avg: null, real: 0 };
          const e2 = z.est * m.r; if (e2) { avg = ((avg || 0) * est + (z.avg / m.r) * e2) / (est + e2); est += e2; real += z.real * m.r; } unk += z.unk * m.r; c.convIn = (c.convIn || 0) + x; } }
      }
      c.prev = prev; c.d = c.conv ? 0 : c.sh - prev; if (Math.abs(c.d) < Math.max(1, prev * 1e-7)) c.d = 0;
      c.pct = prev ? c.d / prev : c.sh ? null : 0;
      if (f === 1 && !(noSplit[t.key] || []).includes(period)) { const k = splitHint(p.sh, p.px, c.sh, c.px); if (k) { c.hint = k; hints.push({ key: t.key, tk: t.tk, period, from: p0, k }); } }
      if (c.d > 0) {
        const inQ = f4.filter((x) => x.code === 'P' && x.d > p0 && x.d <= period && x.p > 0);
        const adj = (x) => factor(sp, x.d, period);
        const q4 = Math.min(c.d, inQ.reduce((a, x) => a + x.s * adj(x), 0));
        const v4 = inQ.reduce((a, x) => a + x.s * x.p, 0), s4 = inQ.reduce((a, x) => a + x.s * adj(x), 0), p4 = s4 ? v4 / s4 : 0;
        const rest = c.d - q4;
        const qa = f === 1 && t.tk && qavg[t.tk] ? qavg[t.tk][period] : null;
        const e = qa || (p.px ? (p.px / f + c.px) / 2 : c.px);
        c.bp = (q4 * p4 + rest * e) / c.d; c.how = rest <= c.d * 0.02 ? 'reale' : q4 ? 'misto' : qa ? 'media' : p.px ? 'estremi' : 'fine';
        avg = ((avg || 0) * est + c.bp * c.d) / (est + c.d); est += c.d; real += q4;
      } else if (c.d < 0 || c.conv) {
        if (c.conv) t.end = { est, unk, avg, real };
        const k = prev ? c.sh / prev : 0; est *= k; unk *= k; real *= k;
      }
      if (!c.sh) { avg = null; est = unk = real = 0; }
      c.avg = est ? avg : null; c.cov = c.sh ? est / c.sh : 0;
      // Effetto sul portafoglio: quanto è costata (o ha reso) l'operazione rispetto al portafoglio di partenza.
      const price = c.bp || (p.px ? (c.px ? (p.px / f + c.px) / 2 : p.px / f) : c.px);
      c.imp = total[p0] ? (c.d * (price || 0)) / total[p0] : null;
    });
    const l = t.q[n - 1], end = n ? snaps[n - 1].period : '';
    Object.assign(t, { sh: l.sh, val: l.val, px: l.px, w: l.w, avg: l.avg ?? null, cov: l.cov || 0, real: l.sh ? real / l.sh : 0, needQ: t.q.filter((c) => c.how === 'estremi' || c.how === 'fine').length });
    // Dopo l'ultimo trimestre: operazioni dei Form 4 già depositati.
    if (!t.opt && n) {
      const post = f4.filter((x) => x.d > end); const f = factor(sp, end, '9999');
      if (f !== 1 && l.sh) { t.sh *= f; if (t.avg) t.avg /= f; t.px /= f; est *= f; unk *= f; }
      if (post.length) {
        const net = post.reduce((a, x) => a + (x.code === 'P' ? x.s : -x.s), 0), lastTx = post[post.length - 1];
        const calc = t.sh + net, after = lastTx.after;
        const sh = after && calc > 0 && Math.abs(after / calc - 1) < 0.5 ? after : Math.max(0, calc);
        const b = post.filter((x) => x.code === 'P' && x.p > 0), bs = b.reduce((a, x) => a + x.s, 0), bp = bs ? b.reduce((a, x) => a + x.s * x.p, 0) / bs : null;
        const up = Math.max(bs, sh - t.sh);
        t.live = { sh, d: lastTx.d, from: t.sh, pct: t.sh ? sh / t.sh - 1 : null, bp, bs, gap: Math.max(0, sh - t.sh - net), avg: t.avg };
        if (bp && up > 0) t.live.avg = ((t.avg || 0) * est + bp * up) / (est + up);
        t.live.cov = bp ? Math.min(1, (est + up) / (est + unk + up)) : t.cov;
      }
    }
  }
  return { titles: T, periods: snaps.map((s) => s.period), total, hints };
}

// Movimenti di un trimestre, dal più importante.
export function moves(B, i) {
  const out = [];
  if (i < 1) return out;
  for (const t of B.titles.values()) {
    const c = t.q[i]; if (!c || (!c.d && !c.conv)) continue;
    const kind = c.conv ? 'conv' : !c.prev ? 'new' : !c.sh ? 'out' : c.d > 0 ? 'up' : 'down';
    out.push({ t, c, kind, size: Math.abs(c.imp || 0) });
  }
  return out.sort((a, b) => b.size - a.size);
}

// Raggruppa i depositi 13F per trimestre.
export function byPeriod(list) {
  const m = new Map();
  for (const f of list) { if (!f.period) continue; if (!m.has(f.period)) m.set(f.period, []); m.get(f.period).push(f); }
  return m;
}
export const isTxForm = (f) => /^[345](\/A)?$/.test(f);
export const isStake = (f) => /13[DG]/.test(f);

// Prossimo 13F: 45 giorni dopo la fine del trimestre; se cade di sabato o domenica, o nel Presidents' Day, il giorno utile dopo.
export function nextDue(today) {
  const y = Number(today.slice(0, 4));
  for (const e of [`${y - 1}-12-31`, `${y}-03-31`, `${y}-06-30`, `${y}-09-30`, `${y}-12-31`]) {
    const d = new Date(e + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 45);
    const hol = () => d.getUTCMonth() === 1 && d.getUTCDay() === 1 && d.getUTCDate() >= 15 && d.getUTCDate() <= 21;
    while (d.getUTCDay() % 6 === 0 || hol()) d.setUTCDate(d.getUTCDate() + 1);
    const s = d.toISOString().slice(0, 10); if (s >= today) return { period: e, due: s };
  }
  return null;
}
