// engine.js — Calcoli del portafoglio secondo le regole del regime dichiarativo italiano.
// - LIFO per titolo (art. 67 c. 1-bis TUIR): si vendono per primi i lotti più recenti.
// - Costo e corrispettivo in euro al cambio BCE del giorno dell'operazione.
// - La commissione d'acquisto aumenta il costo, quella di vendita riduce il corrispettivo.
//   Il costo del cambio automatico (AutoFX) non entra nel calcolo fiscale, come nel rendiconto DEGIRO.
// - Minusvalenze compensabili fino al quarto anno successivo, usando prima le più vecchie.

export const TAX = 0.26;
const EPS = 1e-9;
const r2 = (x) => Math.round(x * 100) / 100;
const year = (d) => Number(String(d).slice(0, 4));

// fx(ccy, date) → unità di valuta per 1 euro (cambio BCE). Per l'euro vale 1.
function makeFx(fx, fallback) {
  return (ccy, date, alt) => {
    if (!ccy || ccy === 'EUR') return 1;
    const v = fx ? fx(ccy, date) : null;
    return v || alt || fallback || 1;
  };
}

// Abbina le righe di "cambio ISIN" (senza ordine): l'uscita del vecchio ISIN e l'entrata del nuovo, stesso giorno e importo.
function corporateMoves(trades) {
  const moves = [];
  const outs = trades.filter((t) => t.corporate && t.qty < 0);
  const ins = trades.filter((t) => t.corporate && t.qty > 0);
  for (const o of outs) {
    const i = ins.findIndex((x) => x.date === o.date && Math.abs(Math.abs(x.local) - Math.abs(o.local)) < 0.02 && Math.abs(x.qty) === Math.abs(o.qty));
    if (i >= 0) { moves.push({ date: o.date, time: o.time, from: o.isin, to: ins[i].isin, qty: -o.qty, toName: ins[i].product }); ins.splice(i, 1); }
  }
  return moves;
}

export function compute(data, opts = {}) {
  // Se manca il cambio BCE di un giorno, si usa quello applicato da DEGIRO nell'operazione più vicina.
  const tradeRates = {};
  for (const t of data.trades || []) if (t.ccy && t.ccy !== 'EUR' && t.rate) (tradeRates[t.ccy] ||= []).push([t.date, t.rate]);
  for (const c in tradeRates) tradeRates[c].sort((a, b) => a[0].localeCompare(b[0]));
  const near = (ccy, date) => { const l = tradeRates[ccy]; if (!l || !l.length) return null; let best = l[0][1]; for (const [d, r] of l) { if (d <= date) best = r; else break; } return best; };
  const fxBase = makeFx(opts.fx);
  const fxOf = (ccy, date, alt) => (!ccy || ccy === 'EUR' ? 1 : (opts.fx && opts.fx(ccy, date)) || alt || near(ccy, date) || 1);
  const trades = [...(data.trades || [])].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const moves = data.moves || [];
  const secs = new Map();
  const sec = (isin, name) => {
    if (!secs.has(isin)) secs.set(isin, { isin, name: name || isin, ccy: 'EUR', lots: [], sales: [], buys: [], qty: 0 });
    const s = secs.get(isin);
    if (name && (!s.name || s.name === isin)) s.name = name;
    return s;
  };

  const corp = corporateMoves(trades);
  const events = [
    ...trades.filter((t) => !t.corporate).map((t) => ({ k: 't', at: t.date + ' ' + t.time, t })),
    ...corp.map((c) => ({ k: 'c', at: c.date + ' ' + c.time, c })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const realized = {}; // anno → { pl, items: [] }
  const costs = {};    // anno → { fees, autofx, connection, other }
  const C = (y) => (costs[y] ||= { fees: 0, autofx: 0, connection: 0, trades: 0 });

  for (const e of events) {
    if (e.k === 'c') {
      const from = sec(e.c.from), to = sec(e.c.to, e.c.toName);
      to.ccy = from.ccy; to.lots.push(...from.lots); from.lots = []; to.renamedFrom = from.isin;
      continue;
    }
    const t = e.t;
    const s = sec(t.isin, t.product);
    s.ccy = t.ccy || 'EUR';
    const rate = fxOf(s.ccy, t.date, t.rate);
    // Commissione fiscale: sempre la commissione DEGIRO; con l'opzione includeAutofx anche il costo del cambio automatico.
    const fee = -t.fee + (opts.includeAutofx ? -t.autofx : 0); // positivo
    const c = C(year(t.date)); c.fees += -t.fee; c.autofx += -t.autofx; c.trades += 1;
    if (t.qty > 0) {
      const costEur = Math.abs(t.local) / rate + fee;
      const lot = { id: t.id, date: t.date, qty: t.qty, price: t.price, costEur, perShare: costEur / t.qty, localPerShare: Math.abs(t.local) / t.qty, rate,
        basePS: Math.abs(t.local) / rate / t.qty, feePS: -t.fee / t.qty, fxPS: -t.autofx / t.qty }; // per azione: controvalore, commissione, AutoFX
      s.lots.push(lot); s.buys.push({ ...lot, orderId: t.orderId });
    } else if (t.qty < 0) {
      let q = -t.qty;
      const proceeds = Math.abs(t.local) / rate - fee;
      let cost = 0; const used = [];
      while (q > EPS && s.lots.length) {
        const lot = s.lots[s.lots.length - 1];
        const take = Math.min(q, lot.qty);
        cost += take * lot.perShare; used.push({ date: lot.date, qty: take, perShare: lot.perShare });
        lot.qty -= take; lot.costEur -= take * lot.perShare; q -= take;
        if (lot.qty < EPS) s.lots.pop();
      }
      const pl = proceeds - cost;
      const y = year(t.date);
      (realized[y] ||= { pl: 0, items: [] });
      realized[y].pl += pl;
      const sale = { id: t.id, date: t.date, isin: t.isin, name: s.name, qty: -t.qty, price: t.price, ccy: s.ccy, proceeds, cost, pl, used, uncovered: q > EPS ? q : 0 };
      realized[y].items.push(sale); s.sales.push(sale);
    }
  }

  // Posizioni aperte
  const positions = [];
  for (const s of secs.values()) {
    const qty = s.lots.reduce((a, l) => a + l.qty, 0);
    s.qty = qty;
    if (qty < EPS) continue;
    const costEur = s.lots.reduce((a, l) => a + l.qty * l.perShare, 0);
    const localCost = s.lots.reduce((a, l) => a + l.qty * l.localPerShare, 0);
    const sum = (k) => s.lots.reduce((a, l) => a + l.qty * (l[k] || 0), 0);
    positions.push({ isin: s.isin, name: s.name, ccy: s.ccy, qty, costEur, avgEur: costEur / qty, avgLocal: localCost / qty, lots: [...s.lots].reverse(),
      baseEur: sum('basePS'), feesEur: sum('feePS'), autofxEur: sum('fxPS') });
  }

  // Movimenti di conto: dividendi, ritenute, versamenti, costi
  const div = {}; // anno → { gross, wh, grossEur, whEur, byIsin: {}, byMonth: [12] }
  const D = (y) => (div[y] ||= { gross: 0, wh: 0, grossEur: 0, whEur: 0, byIsin: {}, byMonth: Array(12).fill(0), items: [] });
  const deposits = []; let promo = 0, interest = 0;
  for (const m of data.cash || []) {
    const y = year(m.valueDate || m.date);
    if (m.kind === 'dividend' || m.kind === 'withholding') {
      const rate = fxOf(m.ccy, m.valueDate || m.date, m.fxRate);
      const d = D(y); const b = (d.byIsin[m.isin] ||= { isin: m.isin, name: m.product, gross: 0, wh: 0, grossEur: 0, whEur: 0, ccy: m.ccy });
      const eur = m.amount / rate;
      if (m.kind === 'dividend') { d.gross += m.amount; d.grossEur += eur; b.gross += m.amount; b.grossEur += eur; d.byMonth[Number(String(m.valueDate).slice(5, 7)) - 1] += m.amount; d.items.push(m); }
      else { d.wh += -m.amount; d.whEur += -eur; b.wh += -m.amount; b.whEur += -eur; }
    } else if (m.kind === 'deposit' || m.kind === 'withdrawal') {
      deposits.push({ date: m.date, amount: m.amount / fxOf(m.ccy, m.date) });
    } else if (m.kind === 'connection') {
      C(year(m.date)).connection += -m.amount;
    } else if (m.kind === 'promo') promo += m.amount;
    else if (m.kind === 'interest') interest += m.amount;
  }
  for (const y in div) {
    const d = div[y];
    d.netEur = d.grossEur - d.whEur;
    d.tax = {
      netto: TAX * d.netEur,
      lordo: TAX * d.grossEur,
      credito: Math.max(0, TAX * d.grossEur - d.whEur),
    };
  }

  // Minusvalenze: riporto quadriennale, consumando prima le più vecchie.
  const override = opts.realizedOverride || {};
  const years = [...new Set([...Object.keys(realized), ...Object.keys(override)].map(Number))].sort((a, b) => a - b);
  const pool = []; const fiscal = {};
  const lastYear = Math.max(new Date().getFullYear(), ...years, 0);
  for (let y = years[0] || lastYear; y <= lastYear; y++) {
    const computed = realized[y] ? realized[y].pl : 0;
    const res = override[y] != null ? Number(override[y]) : computed;
    for (const p of pool) if (p.expires < y) p.left = 0;
    const poolBefore = pool.reduce((a, p) => a + p.left, 0);
    let used = 0, taxable = 0;
    if (res > 0) {
      let need = res;
      for (const p of pool) { if (need <= 0) break; const u = Math.min(p.left, need); p.left -= u; need -= u; used += u; }
      taxable = need;
    } else if (res < 0) pool.push({ year: y, amount: -res, left: -res, expires: y + 4 });
    fiscal[y] = { computed, result: res, poolBefore, overridden: override[y] != null, used, taxable, tax: taxable * TAX };
  }
  const nowY = lastYear;
  const minus = pool.filter((p) => p.left > 0.005 && p.expires >= nowY).map((p) => ({ ...p }));
  const minusTotal = minus.reduce((a, p) => a + p.left, 0);

  return { secs, positions, realized, fiscal, minus, minusTotal, div, costs, deposits, promo, interest };
}

// Valori di mercato: quote[isin] = { price, prevClose } in valuta; fxNow(ccy) → unità per 1 euro oggi.
export function valuate(res, quotes, fxNow, fxPrev) {
  let value = 0, day = 0, cost = 0;
  const rows = res.positions.map((p) => {
    const q = quotes[p.isin] || {};
    const rate = p.ccy === 'EUR' ? 1 : (fxNow(p.ccy) || 1);
    const price = q.price ?? null;
    const mv = price != null ? p.qty * price / rate : null;
    // Variazione del giorno in euro: prezzo e cambio di adesso contro prezzo e cambio della chiusura precedente.
    const ratePrev = p.ccy === 'EUR' ? 1 : ((fxPrev && fxPrev(p.ccy)) || rate);
    const dayEur = price != null && q.prevClose ? p.qty * price / rate - p.qty * q.prevClose / ratePrev : 0;
    const pl = mv != null ? mv - p.costEur : null;
    value += mv ?? p.costEur; cost += p.costEur; day += dayEur;
    return { ...p, quote: q, price, rate, mv, dayEur, dayPct: q.prevClose ? (price / q.prevClose - 1) : null, pl, plPct: pl != null ? pl / p.costEur : null,
      plLocal: price != null ? p.qty * (price - p.avgLocal) : null, plLocalPct: price != null ? price / p.avgLocal - 1 : null };
  });
  for (const r of rows) r.weight = value ? (r.mv ?? r.costEur) / value : 0;
  rows.sort((a, b) => (b.mv ?? 0) - (a.mv ?? 0));
  const prev = value - day;
  return { rows, value, cost, day, dayPct: prev ? day / prev : 0, pl: value - cost, plPct: cost ? (value - cost) / cost : 0 };
}

// Simulazione di vendita: lotti LIFO, commissione, cambio, minus disponibili.
export function simulateSale({ position, qty, price, rate, fee = 2, autofxPct = 0.0025, minusAvailable = 0, realizedThisYear = 0, includeAutofx = false }) {
  qty = Math.max(0, Math.min(position.qty, qty || 0));
  const grossLocal = qty * price;
  const grossEur = grossLocal / (rate || 1);
  const commission = qty > 0 ? fee : 0;
  const autofx = position.ccy === 'EUR' ? 0 : grossEur * autofxPct;
  let left = qty, cost = 0; const used = [];
  for (const lot of position.lots) { // già dal più recente
    if (left <= EPS) break;
    const t = Math.min(left, lot.qty); cost += t * lot.perShare; left -= t; used.push({ date: lot.date, qty: t, perShare: lot.perShare });
  }
  const gain = grossEur - commission - (includeAutofx ? autofx : 0) - cost;
  // Nell'anno in corso la plusvalenza si somma prima al risultato dell'anno, poi usa le minus degli anni precedenti.
  const yearNet = realizedThisYear + gain;
  const before = Math.max(0, realizedThisYear);
  const pastMinus = minusAvailable;
  const taxableBefore = Math.max(0, before - pastMinus);
  const taxableAfter = Math.max(0, yearNet - pastMinus);
  const tax = Math.max(0, (taxableAfter - taxableBefore) * TAX);
  const minusUsed = gain > 0 ? Math.max(0, gain - (taxableAfter - taxableBefore)) : 0;
  return { qty, grossLocal, grossEur, commission, autofx, cost, gain, minusUsed, tax, taxNoMinus: Math.max(0, gain) * TAX, net: gain - tax - (includeAutofx ? 0 : autofx), used, includeAutofx };
}

export { r2 };
