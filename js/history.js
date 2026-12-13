// history.js — Andamento nel tempo: valore dei titoli, liquidità e capitale versato, settimana per settimana.
// Prezzi: chiusure settimanali (Alpha Vantage), più l'ultimo prezzo del giorno. Cambi: BCE del giorno.

const DAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (d, n) => iso(new Date(d + 'T12:00:00Z').getTime() + n * DAY);

// Ultima chiusura disponibile entro la data (serie ordinata [[data, chiusura], ...]).
function closeAt(series, d) {
  if (!series || !series.length) return null;
  let lo = 0, hi = series.length - 1, best = null;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (series[m][0] <= d) { best = series[m][1]; lo = m + 1; } else hi = m - 1; }
  return best;
}

/**
 * trades, cash: record importati da DEGIRO. symOf(isin) → ticker. series(ticker) → [[data, chiusura]].
 * fx(ccy, data) → unità di valuta per 1 €. nowQuote(isin) → prezzo attuale (facoltativo).
 * Restituisce { points: [{ d, stocks, cash, total, deposits, missing: [ticker], pos: { isin: { q, p, v, c } } }], incomplete: bool }.
 * pos: per ogni titolo posseduto quantità, prezzo in valuta, valore in € e costo LIFO in € (commissioni comprese).
 */
export function buildHistory({ trades, cash, symOf, series, fx, nowQuote, today, includeAutofx = true }) {
  const tr = trades.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  if (!tr.length) return { points: [], incomplete: false };
  today = today || iso(Date.now());
  // Liquidità: saldo per valuta dall'estratto conto (tutti i movimenti tranne i trasferimenti interni verso flatex),
  // come fa DEGIRO. I versamenti si contano a parte per il capitale versato.
  const flows = []; // [data, valuta, importo, isDeposit]
  for (const m of cash) {
    if (m.kind === 'sweep' || !m.ccy || !m.amount) continue;
    flows.push([m.date, m.ccy, m.amount, m.kind === 'deposit' || m.kind === 'withdrawal']);
  }
  flows.sort((a, b) => a[0].localeCompare(b[0]));

  // Date: il venerdì di ogni settimana dal primo movimento, più oggi.
  const first = [flows[0] ? flows[0][0] : tr[0].date, tr[0].date].sort()[0];
  let d = first; const dow = new Date(d + 'T12:00:00Z').getUTCDay();
  d = addDays(d, (5 - dow + 7) % 7);
  const dates = [];
  while (d < today) { dates.push(d); d = addDays(d, 7); }
  dates.push(today);

  const lastTradePrice = {};
  const lots = {}, corpOut = {}; // lotti LIFO per titolo: [quantità, costo in € per azione]
  const lifo = (t) => {
    const L = (lots[t.isin] ||= []);
    if (t.corporate) { // cambio di ISIN: i lotti passano dal vecchio al nuovo titolo
      if (t.qty < 0) { corpOut[t.date] = (corpOut[t.date] || []).concat(L.splice(0)); }
      else if (corpOut[t.date]) { L.push(...corpOut[t.date]); delete corpOut[t.date]; }
      return;
    }
    const rate = fx(t.ccy, t.date) || t.rate || 1;
    const fee = -(t.fee || 0) + (includeAutofx ? -(t.autofx || 0) : 0);
    if (t.qty > 0) L.push([t.qty, (Math.abs(t.local || t.qty * t.price) / rate + fee) / t.qty]);
    else { let q = -t.qty; while (q > 1e-9 && L.length) { const l = L[L.length - 1]; const take = Math.min(q, l[0]); l[0] -= take; q -= take; if (l[0] < 1e-9) L.pop(); } }
  };
  const qty = {}, ccyOf = {};
  let ti = 0, fi = 0, deposits = 0, incomplete = false;
  const bal = {};
  const points = [];
  for (const day of dates) {
    while (ti < tr.length && tr[ti].date <= day) {
      const t = tr[ti++];
      qty[t.isin] = (qty[t.isin] || 0) + t.qty; ccyOf[t.isin] = t.ccy;
      if (t.price) lastTradePrice[t.isin] = t.price;
      lifo(t);
    }
    while (fi < flows.length && flows[fi][0] <= day) { const f = flows[fi++]; bal[f[1]] = (bal[f[1]] || 0) + f[2]; if (f[3]) deposits += f[2] / (f[1] === 'EUR' ? 1 : fx(f[1], f[0]) || 1); }
    let cashEur = 0; for (const [c, v] of Object.entries(bal)) cashEur += c === 'EUR' ? v : v / (fx(c, day) || 1);
    let stocks = 0; const missing = []; const pos = {};
    for (const [isin, q] of Object.entries(qty)) {
      if (Math.abs(q) < 1e-6) continue;
      const sym = symOf(isin);
      let p = day === today && nowQuote ? nowQuote(isin) : null;
      if (p == null) p = closeAt(sym ? series(sym) : null, day);
      if (p == null) { p = lastTradePrice[isin]; missing.push(sym || isin); incomplete = true; }
      const v = q * p / (fx(ccyOf[isin], day) || 1);
      stocks += v;
      pos[isin] = { q, p, v, c: (lots[isin] || []).reduce((a, l) => a + l[0] * l[1], 0) };
    }
    points.push({ d: day, stocks, cash: cashEur, total: stocks + cashEur, deposits, missing, pos });
  }
  return { points, incomplete };
}

// Rendimento del periodo con il metodo Modified Dietz: tiene conto dei versamenti fatti nel frattempo.
export function periodReturn(points, from, to) {
  const ps = points.filter((p) => p.d >= from && p.d <= to);
  if (ps.length < 2) return null;
  const a = ps[0], b = ps[ps.length - 1];
  const T = (new Date(b.d) - new Date(a.d)) / DAY || 1;
  let flows = 0, weighted = 0;
  for (let i = 1; i < ps.length; i++) {
    const c = ps[i].deposits - ps[i - 1].deposits;
    if (!c) continue;
    const w = (new Date(b.d) - new Date(ps[i].d)) / DAY / T;
    flows += c; weighted += w * c;
  }
  const gain = b.total - a.total - flows;
  const base = a.total + weighted;
  return { gain, pct: base > 0 ? gain / base : null, flows, start: a, end: b };
}

// Tasso annuo composto con i versamenti (IRR, come XIRR di Excel).
// flows: [{ d: 'YYYY-MM-DD', v }] con i versamenti negativi (soldi che escono da te) e il valore finale positivo.
export function xirr(flows) {
  const fs = flows.filter((f) => f.v).sort((a, b) => a.d.localeCompare(b.d));
  if (fs.length < 2 || !fs.some((f) => f.v > 0) || !fs.some((f) => f.v < 0)) return null;
  const t0 = new Date(fs[0].d).getTime();
  const yrs = fs.map((f) => (new Date(f.d).getTime() - t0) / (365 * DAY));
  const npv = (r) => fs.reduce((a, f, i) => a + f.v / Math.pow(1 + r, yrs[i]), 0);
  let lo = -0.99, hi = 10; // ricerca per bisezione: robusta anche con pochi flussi
  if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
}

// Rendimento ponderato per il tempo (TWR): elimina l'effetto di quando e quanto hai versato.
// Concatena i rendimenti settimana per settimana (Modified Dietz in ogni settimana).
export function twr(points, from, to) {
  const ps = points.filter((p) => p.d >= from && p.d <= to);
  if (ps.length < 2) return null;
  let g = 1;
  for (let i = 1; i < ps.length; i++) {
    const a = ps[i - 1], b = ps[i];
    const c = b.deposits - a.deposits;
    const base = a.total + c / 2;
    if (base <= 0) continue;
    g *= 1 + (b.total - a.total - c) / base;
  }
  const days = (new Date(ps[ps.length - 1].d) - new Date(ps[0].d)) / DAY;
  return { total: g - 1, days, annual: days > 0 ? Math.pow(g, 365 / days) - 1 : null };
}
