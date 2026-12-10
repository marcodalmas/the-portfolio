// market.js — Dati di mercato scaricati all'apertura e tenuti in memoria sul dispositivo.
// Cambi BCE: Frankfurter (gratuito, senza chiave). Quotazioni: Finnhub (chiave gratuita).
// Dati fondamentali e calendario dividendi: Alpha Vantage (chiave gratuita, 25 richieste al giorno).
// Le chiavi restano sul dispositivo e non vengono sincronizzate.

const LS = (k) => 'tp.' + k;
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(LS(k))) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(LS(k), JSON.stringify(v)); } catch {} };
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function keys() { return load('keys', { finnhub: '', alphavantage: '' }); }
export function setKeys(k) { save('keys', { ...keys(), ...k }); }

// ---------- Cambi BCE ----------
let fxCache = load('fx', {}); // { USD: { '2026-01-02': 1.03, ... } }

async function fetchJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function updateFx(ccys, from) {
  ccys = [...new Set(ccys.filter((c) => c && c !== 'EUR'))];
  if (!ccys.length) return;
  const to = today();
  let start = to;
  for (const c of ccys) {
    const ds = Object.keys(fxCache[c] || {}).sort();
    const s = !ds.length || ds[0] > from ? from : addDays(ds[ds.length - 1], 1);
    if (s < start) start = s;
  }
  if (start > to) return;
  const path = `${start}..${to}?from=EUR&to=${ccys.join(',')}`;
  let j;
  try { j = await fetchJSON(`https://api.frankfurter.app/${path}`); }
  catch { j = await fetchJSON(`https://api.frankfurter.dev/v1/${path}`); }
  for (const [d, rates] of Object.entries(j.rates || {})) for (const [c, v] of Object.entries(rates)) (fxCache[c] ||= {})[d] = v;
  save('fx', fxCache);
}

// Cambio BCE del giorno; nei festivi quello dell'ultimo giorno pubblicato prima.
export function fx(ccy, date) {
  if (!ccy || ccy === 'EUR') return 1;
  const t = fxCache[ccy];
  if (!t) return null;
  let d = date;
  for (let i = 0; i < 10; i++) { if (t[d]) return t[d]; d = addDays(d, -1); }
  return null;
}
export function fxLatest(ccy) {
  if (!ccy || ccy === 'EUR') return 1;
  const t = fxCache[ccy] || {};
  const ds = Object.keys(t).sort();
  return ds.length ? t[ds[ds.length - 1]] : null;
}

// ---------- Quotazioni (Finnhub) ----------
let quotes = load('quotes', {});
export function getQuotes() { return quotes; }

export async function updateQuotes(symbols) {
  const k = keys().finnhub;
  if (!k) return { ok: false, reason: 'nokey' };
  let n = 0;
  for (const s of symbols) {
    if (!s) continue;
    try {
      const j = await fetchJSON(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(s)}&token=${encodeURIComponent(k)}`);
      if (j && j.c) { quotes[s] = { price: j.c, prevClose: j.pc, change: j.d, pct: j.dp, t: j.t ? j.t * 1000 : Date.now(), fetched: Date.now() }; n++; }
    } catch {}
  }
  save('quotes', quotes);
  return { ok: true, n, at: Date.now() };
}

export function setManualPrice(symbol, price) {
  const q = quotes[symbol] || {};
  quotes[symbol] = { ...q, price, prevClose: q.prevClose || price, manual: true, fetched: Date.now() };
  save('quotes', quotes);
}

// Cerca il ticker dall'ISIN (Finnhub).
export async function tickerFromIsin(isin) {
  const k = keys().finnhub;
  if (!k) return null;
  try {
    const j = await fetchJSON(`https://finnhub.io/api/v1/stock/profile2?isin=${encodeURIComponent(isin)}&token=${encodeURIComponent(k)}`);
    return j && j.ticker ? j.ticker : null;
  } catch { return null; }
}

// ---------- Fondamentali e dividendi (Alpha Vantage) ----------
let funda = load('funda', {}); // symbol → { data, fetched }
let divCal = load('divcal', {}); // symbol → { list: [...], fetched }
export function getFunda(sym) { return (funda[sym] || {}).data || null; }
export function getDivCal(sym) { return (divCal[sym] || {}).list || []; }

const avSym = (s) => String(s).replace('.', '-');
let avBlockedUntil = load('avblock', 0);

async function av(fn, sym) {
  const k = keys().alphavantage;
  if (!k || Date.now() < avBlockedUntil) return null;
  const j = await fetchJSON(`https://www.alphavantage.co/query?function=${fn}&symbol=${encodeURIComponent(avSym(sym))}&apikey=${encodeURIComponent(k)}`);
  if (j && (j.Information || j.Note)) { // limite raggiunto: riprova domani
    avBlockedUntil = Date.now() + 6 * 3600 * 1000; save('avblock', avBlockedUntil); return null;
  }
  return j;
}

const n = (x) => { const v = parseFloat(x); return Number.isFinite(v) ? v : null; };

export async function updateFundamentals(symbols, onProgress) {
  let calls = 0;
  for (const s of symbols) {
    if (!s) continue;
    const f = funda[s];
    if (!f || Date.now() - f.fetched > 20 * 3600 * 1000) {
      if (calls && calls % 5 === 0) await sleep(61000); else if (calls) await sleep(1500);
      const j = await av('OVERVIEW', s).catch(() => null); calls++;
      if (j && j.Symbol) {
        funda[s] = { fetched: Date.now(), data: {
          name: j.Name, pe: n(j.PERatio), eps: n(j.EPS), beta: n(j.Beta), target: n(j.AnalystTargetPrice),
          divPerShare: n(j.DividendPerShare), divYield: n(j.DividendYield), exDate: j.ExDividendDate && j.ExDividendDate !== 'None' ? j.ExDividendDate : null,
          payDate: j.DividendDate && j.DividendDate !== 'None' ? j.DividendDate : null, sector: j.Sector, marketCap: n(j.MarketCapitalization),
          ratingBuy: (n(j.AnalystRatingStrongBuy) || 0) + (n(j.AnalystRatingBuy) || 0), ratingHold: n(j.AnalystRatingHold), ratingSell: (n(j.AnalystRatingSell) || 0) + (n(j.AnalystRatingStrongSell) || 0),
          high52: n(j['52WeekHigh']), low52: n(j['52WeekLow']),
        } };
        save('funda', funda); onProgress && onProgress();
      }
    }
    const d = divCal[s];
    if (!d || Date.now() - d.fetched > 6 * 24 * 3600 * 1000) {
      if (calls && calls % 5 === 0) await sleep(61000); else if (calls) await sleep(1500);
      const j = await av('DIVIDENDS', s).catch(() => null); calls++;
      if (j && Array.isArray(j.data)) {
        divCal[s] = { fetched: Date.now(), list: j.data.slice(0, 16).map((x) => ({ ex: x.ex_dividend_date, pay: x.payment_date !== 'None' ? x.payment_date : null, decl: x.declaration_date !== 'None' ? x.declaration_date : null, amount: n(x.amount) })) };
        save('divcal', divCal); onProgress && onProgress();
      }
    }
  }
}

// Prossimi dividendi: quelli annunciati e, se mancano, una stima dalla frequenza abituale.
export function upcomingDividends(positions, horizonDays = 365) {
  const t = today(), end = addDays(t, horizonDays), out = [];
  for (const p of positions) {
    if (!p.ticker) continue;
    const list = getDivCal(p.ticker).filter((x) => x.ex && x.amount).sort((a, b) => b.ex.localeCompare(a.ex));
    const fu = getFunda(p.ticker);
    const future = list.filter((x) => (x.pay || x.ex) >= t);
    for (const x of future) out.push({ isin: p.isin, ticker: p.ticker, name: p.name, ex: x.ex, pay: x.pay || x.ex, perShare: x.amount, qty: p.qty, gross: x.amount * p.qty, ccy: p.ccy, estimated: false });
    const past = list.filter((x) => (x.pay || x.ex) < t);
    if (past.length >= 2) {
      const gap = Math.round((new Date(past[0].ex) - new Date(past[Math.min(past.length - 1, 4)].ex)) / 86400000 / Math.min(past.length - 1, 4));
      if (gap >= 20) {
        let ex = future.length ? future.map((x) => x.ex).sort().pop() : past[0].ex;
        const lastPayGap = past[0].pay ? Math.round((new Date(past[0].pay) - new Date(past[0].ex)) / 86400000) : 14;
        const amt = future.length ? future[0].amount : past[0].amount;
        for (let i = 0; i < 8; i++) {
          ex = addDays(ex, gap);
          const pay = addDays(ex, lastPayGap);
          if (pay > end) break;
          if (pay >= t) out.push({ isin: p.isin, ticker: p.ticker, name: p.name, ex, pay, perShare: amt, qty: p.qty, gross: amt * p.qty, ccy: p.ccy, estimated: true });
        }
      }
    } else if (fu && fu.payDate && fu.payDate >= t) {
      const per = fu.divPerShare ? fu.divPerShare / 4 : null;
      if (per) out.push({ isin: p.isin, ticker: p.ticker, name: p.name, ex: fu.exDate, pay: fu.payDate, perShare: per, qty: p.qty, gross: per * p.qty, ccy: p.ccy, estimated: true });
    }
  }
  return out.sort((a, b) => a.pay.localeCompare(b.pay));
}

export { today, addDays };
