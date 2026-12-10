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
 * Restituisce { points: [{ d, stocks, cash, total, deposits, missing: [ticker] }], incomplete: bool }.
 */
export function buildHistory({ trades, cash, symOf, series, fx, nowQuote, today }) {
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
  const qty = {}, ccyOf = {};
  let ti = 0, fi = 0, deposits = 0, incomplete = false;
  const bal = {};
  const points = [];
  for (const day of dates) {
    while (ti < tr.length && tr[ti].date <= day) {
      const t = tr[ti++];
      qty[t.isin] = (qty[t.isin] || 0) + t.qty; ccyOf[t.isin] = t.ccy;
      if (t.price) lastTradePrice[t.isin] = t.price;
    }
    while (fi < flows.length && flows[fi][0] <= day) { const f = flows[fi++]; bal[f[1]] = (bal[f[1]] || 0) + f[2]; if (f[3]) deposits += f[2] / (f[1] === 'EUR' ? 1 : fx(f[1], f[0]) || 1); }
    let cashEur = 0; for (const [c, v] of Object.entries(bal)) cashEur += c === 'EUR' ? v : v / (fx(c, day) || 1);
    let stocks = 0; const missing = [];
    for (const [isin, q] of Object.entries(qty)) {
      if (Math.abs(q) < 1e-6) continue;
      const sym = symOf(isin);
      let p = day === today && nowQuote ? nowQuote(isin) : null;
      if (p == null) p = closeAt(sym ? series(sym) : null, day);
      if (p == null) { p = lastTradePrice[isin]; missing.push(sym || isin); incomplete = true; }
      stocks += q * p / (fx(ccyOf[isin], day) || 1);
    }
    points.push({ d: day, stocks, cash: cashEur, total: stocks + cashEur, deposits, missing });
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
