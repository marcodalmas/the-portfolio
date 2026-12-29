// market.js — Dati di mercato scaricati all'apertura e tenuti in memoria sul dispositivo.
// Cambi BCE: Frankfurter (gratuito, senza chiave). Cambio di mercato: Kraken, Coinbase, Alpha Vantage. Quotazioni: Finnhub (chiave gratuita).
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

// ---------- Cambio di mercato ----------
// Serve solo a valutare il portafoglio di oggi. Costi, plusvalenze e dividendi restano al cambio BCE, come vuole il fisco.
// Fonti gratuite in ordine: Kraken e Coinbase (senza chiave), poi Alpha Vantage (chiave già presente, poche richieste al giorno).
// Se nessuna risponde vale l'ultimo cambio BCE. Il cambio di Finnhub non è compreso nel piano gratuito.
let liveFx = load('livefx', {}); // ccy → { rate, prev, t, src }
// Il cambio di mercato vale finché la BCE non ne pubblica uno più recente (si riferisce alle 14:15 di Francoforte).
function liveOf(ccy) {
  const l = liveFx[ccy]; if (!l || !l.src || !(l.rate > 0) || Date.now() - l.t > 96 * 3600 * 1000) return null;
  const ds = Object.keys(fxCache[ccy] || {}).sort(), last = ds[ds.length - 1];
  return Date.now() - l.t < 3600 * 1000 || !last || l.t > Date.parse(last + 'T13:15:00Z') ? l : null;
}
export function fxNow(ccy) {
  if (!ccy || ccy === 'EUR') return 1;
  const l = liveOf(ccy); return l ? l.rate : fxLatest(ccy);
}
// Cambio della chiusura precedente, per la variazione del giorno in euro.
export function fxPrev(ccy) {
  if (!ccy || ccy === 'EUR') return 1;
  const l = liveOf(ccy);
  if (l && l.prev) return l.prev;
  const t = fxCache[ccy] || {}; const ds = Object.keys(t).sort();
  const todayIso = today();
  const prev = ds.filter((d) => d < todayIso);
  return prev.length ? t[prev[prev.length - 1]] : fxLatest(ccy);
}
export const fxIsLive = (ccy = 'USD') => !!liveOf(ccy);
// Da dove arriva il cambio in uso: { rate, src, t } oppure { rate, src: 'BCE', d }.
export function fxSource(ccy = 'USD') {
  const l = liveOf(ccy); if (l) return { rate: l.rate, src: l.src, t: l.t };
  return { rate: fxLatest(ccy), src: 'BCE', d: Object.keys(fxCache[ccy] || {}).sort().pop() || null };
}
async function quick(url) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 6000);
  try { const r = await fetch(url, { signal: c.signal, credentials: 'omit' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); } finally { clearTimeout(t); }
}
const FX_SOURCES = [
  ['Kraken', async (c) => {
    const j = await quick(`https://api.kraken.com/0/public/Ticker?pair=EUR${c}`), x = Object.values(j.result || {})[0], a = Number(x.a[0]), b = Number(x.b[0]);
    if (!(a >= b && a / b < 1.004)) throw new Error('scarto anomalo');
    return { rate: (a + b) / 2, prev: Number(x.o) || null }; // «o» è l'apertura di mezzanotte UTC, tre ore dopo la chiusura di New York
  }],
  ['Coinbase', async (c) => ({ rate: Number((await quick('https://api.coinbase.com/v2/exchange-rates?currency=EUR')).data.rates[c]) })],
  ['Alpha Vantage', async (c) => {
    const k = keys().alphavantage, at = load('fxav', 0); if (!k || Date.now() - at < 3 * 3600 * 1000 || Date.now() < avBlockedUntil || avLeft() <= 0) throw new Error('in attesa');
    save('fxav', Date.now()); avLast = Date.now();
    avCount = { day: today(), n: (avCount.day === today() ? avCount.n : 0) + 1 }; save('avcount', avCount);
    const j = await quick(`https://www.alphavantage.co/query?function=CURRENCY_EXCHANGE_RATE&from_currency=EUR&to_currency=${c}&apikey=${encodeURIComponent(k)}`);
    return { rate: Number(j['Realtime Currency Exchange Rate']['5. Exchange Rate']) };
  }],
];
export async function updateLiveFx(ccys = ['USD']) {
  for (const c of ccys) {
    if (c === 'EUR') continue;
    const ref = fxLatest(c), ok = (v) => v > 0 && (!ref || Math.abs(v / ref - 1) < 0.05); // oltre il 5% dalla BCE è un errore
    for (const [src, get] of FX_SOURCES) {
      try { const r = await get(c); if (!ok(r.rate)) continue; liveFx[c] = { rate: r.rate, prev: ok(r.prev) ? r.prev : null, t: Date.now(), src }; break; } catch { /* si prova la fonte dopo */ }
    }
  }
  save('livefx', liveFx);
}

// ---------- Finnhub: richieste in fila, al massimo ~55 al minuto ----------
let fhLast = 0;
async function fh(path) {
  const k = keys().finnhub;
  if (!k) return null;
  const wait = fhLast + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  fhLast = Date.now();
  const r = await fetch(`https://finnhub.io/api/v1/${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(k)}`);
  if (r.status === 429) { await sleep(5000); return null; }
  if (!r.ok) return null;
  return r.json().catch(() => null);
}
const fhSym = (s) => String(s).replace('-', '.');

// ---------- Quotazioni (Finnhub) ----------
let quotes = load('quotes', {});
export function getQuotes() { return quotes; }

export async function updateQuotes(symbols) {
  const k = keys().finnhub;
  if (!k) return { ok: false, reason: 'nokey' };
  let n = 0;
  for (const s of [...new Set(symbols)]) {
    if (!s) continue;
    try {
      const j = await fh(`quote?symbol=${encodeURIComponent(fhSym(s))}`);
      if (j && j.c) { quotes[s] = { price: j.c, prevClose: j.pc, change: j.d, pct: j.dp, t: j.t ? j.t * 1000 : Date.now(), fetched: Date.now() }; n++; }
    } catch {}
    if (n % 10 === 0) save('quotes', quotes);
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
    const j = await fh(`stock/profile2?isin=${encodeURIComponent(isin)}`);
    return j && j.ticker ? j.ticker : null;
  } catch { return null; }
}

// Dati di base per la watchlist (Finnhub): nome, settore, capitalizzazione, beta, EPS, P/E, massimi e minimi a 52 settimane.
let metrics = load('metrics', {}); // symbol → { fetched, name, industry, mcap (milioni $), beta, eps, pe, hi52, lo52, divYield }
export function getMetrics(sym) { return metrics[sym] || null; }
export async function updateMetrics(symbols, onProgress) {
  if (!keys().finnhub) return;
  let changed = 0;
  for (const s of [...new Set(symbols)]) {
    if (!s) continue;
    const m = metrics[s];
    if (m && Date.now() - m.fetched < 20 * 3600 * 1000) continue;
    const j = await fh(`stock/metric?symbol=${encodeURIComponent(fhSym(s))}&metric=all`).catch(() => null);
    const x = (j && j.metric) || {};
    let prof = m && m.name ? { name: m.name, finnhubIndustry: m.industry, marketCapitalization: m.mcap } : null;
    if (!prof || !m.profFetched || Date.now() - m.profFetched > 14 * 24 * 3600 * 1000) prof = (await fh(`stock/profile2?symbol=${encodeURIComponent(fhSym(s))}`).catch(() => null)) || prof || {};
    metrics[s] = {
      fetched: Date.now(), profFetched: prof && prof.name ? Date.now() : (m && m.profFetched) || 0,
      name: prof.name || (m && m.name) || null, industry: prof.finnhubIndustry || (m && m.industry) || null,
      mcap: n(x.marketCapitalization) || n(prof.marketCapitalization) || (m && m.mcap) || null,
      beta: n(x.beta), eps: n(x.epsTTM ?? x.epsBasicExclExtraItemsTTM), pe: n(x.peTTM ?? x.peBasicExclExtraTTM),
      hi52: n(x['52WeekHigh']), lo52: n(x['52WeekLow']), divYield: n(x.dividendYieldIndicatedAnnual) != null ? n(x.dividendYieldIndicatedAnnual) / 100 : null,
    };
    save('metrics', metrics);
    if (++changed % 5 === 0 && onProgress) onProgress();
  }
  if (changed && onProgress) onProgress();
}

// ---------- Fondamentali e dividendi (Alpha Vantage) ----------
let funda = load('funda', {}); // symbol → { data, fetched }
let divCal = load('divcal', {}); // symbol → { list: [...], fetched }
export function getFunda(sym) { return (funda[sym] || {}).data || null; }
export function getDivCal(sym) { return (divCal[sym] || {}).list || []; }

const avSym = (s) => String(s).replace('.', '-');
let avBlockedUntil = load('avblock', 0);

// Alpha Vantage gratuito: 25 richieste al giorno e 5 al minuto. Le contiamo per non sprecarle.
let avCount = load('avcount', { day: '', n: 0 });
let avLast = 0;
export function avLeft() { return avCount.day === today() ? Math.max(0, 25 - avCount.n) : 25; }
async function av(fn, sym, extra = '') {
  const k = keys().alphavantage;
  if (!k || Date.now() < avBlockedUntil || avLeft() <= 0) return null;
  const wait = avLast + 13000 - Date.now();
  if (wait > 0) await sleep(wait);
  avLast = Date.now();
  if (avCount.day !== today()) avCount = { day: today(), n: 0 };
  avCount.n++; save('avcount', avCount);
  const j = await fetchJSON(`https://www.alphavantage.co/query?function=${fn}&symbol=${encodeURIComponent(avSym(sym))}${extra}&apikey=${encodeURIComponent(k)}`);
  const msg = j && (j.Information || j.Note || j['Error Message']);
  if (msg) {
    // Il limite di 25 richieste è per chiave, non per dispositivo: se lo esauriscono altri dispositivi, qui lo scopriamo così.
    let kind = 'altro';
    if (/per day|daily|25 requests/i.test(msg)) { kind = 'giornaliero'; avCount = { day: today(), n: 25 }; save('avcount', avCount); const t = new Date(); t.setUTCHours(24, 5, 0, 0); avBlockedUntil = t.getTime(); }
    else if (/second|minute|spread out|burst/i.test(msg)) { kind = 'frequenza'; avBlockedUntil = Date.now() + 70 * 1000; }
    else if (/premium/i.test(msg)) { kind = 'premium'; }
    else if (/invalid api|apikey/i.test(msg)) { kind = 'chiave'; avBlockedUntil = Date.now() + 3600 * 1000; }
    else if (j['Error Message']) { kind = 'simbolo'; }
    save('avblock', avBlockedUntil);
    avStatusV = { kind, msg: String(msg).slice(0, 220), fn, sym, t: Date.now() }; save('avstatus', avStatusV);
    return kind === 'simbolo' ? j : null;
  }
  avStatusV = { kind: 'ok', fn, sym, t: Date.now() }; save('avstatus', avStatusV);
  return j;
}
let avStatusV = load('avstatus', null);
export function avStatus() { return { ...(avStatusV || {}), blockedUntil: avBlockedUntil > Date.now() ? avBlockedUntil : 0, left: avLeft() }; }
export function avReset() { avBlockedUntil = 0; save('avblock', 0); avCount = { day: today(), n: Math.min(avCount.n || 0, 24) }; save('avcount', avCount); }

const n = (x) => { const v = parseFloat(x); return Number.isFinite(v) ? v : null; };

export async function updateFundamentals(symbols, onProgress) {
  let calls = 0;
  // Prima i dividendi annunciati (i più utili), poi i dati di valutazione.
  for (const s of symbols) {
    if (!s) continue;
    const d = divCal[s];
    if (!d || Date.now() - d.fetched > 6 * 24 * 3600 * 1000) {
      const j = await av('DIVIDENDS', s).catch(() => null); calls++;
      if (j && Array.isArray(j.data)) {
        divCal[s] = { fetched: Date.now(), list: j.data.slice(0, 16).map((x) => ({ ex: x.ex_dividend_date, pay: x.payment_date !== 'None' ? x.payment_date : null, decl: x.declaration_date !== 'None' ? x.declaration_date : null, amount: n(x.amount) })) };
        save('divcal', divCal); onProgress && onProgress();
      }
    }
  }
  for (const s of symbols) {
    if (!s) continue;
    const f = funda[s];
    if (!f || Date.now() - f.fetched > 72 * 3600 * 1000) {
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
  }
}

// ---------- Storico prezzi settimanale (Alpha Vantage) ----------
let hist = load('hist', {}); // symbol → { fetched, w: [[data, chiusura], ...] } dal 2024
export function getSeries(sym) { return (hist[sym] || {}).w || null; }
export function historyStatus(symbols) { const s = [...new Set(symbols.filter(Boolean))]; return { have: s.filter((x) => hist[x]).length, total: s.length }; }
// Storico rettificato per dividendi e frazionamenti, ultimi 10 anni: serve al rendimento annuo in borsa.
let tret = load('tret', {}); // symbol → { fetched, w: [[data, chiusura rettificata], ...], c: ultima chiusura vera }
const TEN = Math.round(365.25 * 10) + 21;
let adjOff = load('adjoff', 0); // se la chiave non può scaricare la serie rettificata, si riprova dopo 30 giorni
const canAdj = () => Date.now() - adjOff > 30 * 24 * 3600 * 1000;
function keepReturns(sym, ts) {
  const from = addDays(today(), -TEN);
  const rows = Object.entries(ts).filter(([d]) => d >= from).map(([d, v]) => [d, n(v['5. adjusted close']), n(v['4. close'])]).filter((x) => x[1] > 0).sort((a, b) => a[0].localeCompare(b[0]));
  tret[sym] = { fetched: Date.now(), w: rows.map(([d, v]) => [d, Number(v.toPrecision(6))]), c: rows.length ? rows[rows.length - 1][2] : null };
  save('tret', tret);
}
// Serie settimanale: rettificata se possibile (contiene anche le chiusure vere), altrimenti quella semplice.
async function weekly(sym, plainToo) {
  if (canAdj()) {
    const j = await av('TIME_SERIES_WEEKLY_ADJUSTED', sym).catch(() => null);
    const ts = j && j['Weekly Adjusted Time Series'];
    if (ts) return { ts, adjusted: true };
    if (j) return { ts: null }; // simbolo non trovato
    if ((avStatusV || {}).kind === 'premium') { adjOff = Date.now(); save('adjoff', adjOff); } else return null;
  }
  if (!plainToo) return null;
  const j = await av('TIME_SERIES_WEEKLY', sym).catch(() => null);
  return j ? { ts: j['Weekly Time Series'] || null } : null;
}
const avStop = () => avLeft() <= 0 || Date.now() < avBlockedUntil;
// held: titoli in portafoglio (si aggiornano ogni settimana); past: titoli venduti (si scaricano una volta sola).
export async function updateHistory(held, past, onProgress, watch = []) {
  const todo = [];
  for (const s of new Set(held)) if (s && (!hist[s] || Date.now() - hist[s].fetched > 6 * 24 * 3600 * 1000 || (!tret[s] && canAdj()))) todo.push(s);
  for (const s of new Set(past)) if (s && !hist[s] && !held.includes(s)) todo.push(s);
  for (const s of todo) {
    const j = await weekly(s, true);
    if (!j) { if (avStop()) break; continue; }
    if (j.ts) {
      const w = Object.entries(j.ts).filter(([d]) => d >= '2024-01-01').map(([d, v]) => [d, n(v['4. close'])]).filter((x) => x[1] != null).sort((a, b) => a[0].localeCompare(b[0]));
      hist[s] = { fetched: Date.now(), w };
      if (j.adjusted && (held.includes(s) || watch.includes(s))) keepReturns(s, j.ts);
    } else hist[s] = { fetched: Date.now(), w: [] }; // simbolo non trovato: non riprovare ogni volta
    save('hist', hist);
    onProgress && onProgress();
  }
}
// Titoli seguiti ma non posseduti: basta un aggiornamento al mese, il prezzo di oggi arriva dalle quotazioni.
export async function updateReturns(symbols, onProgress) {
  for (const s of new Set(symbols)) {
    if (!s || (tret[s] && Date.now() - tret[s].fetched < 28 * 24 * 3600 * 1000)) continue;
    if (!canAdj()) return;
    const j = await weekly(s, false);
    if (!j) { if (avStop()) return; continue; }
    if (j.ts) keepReturns(s, j.ts); else { tret[s] = { fetched: Date.now(), w: [], c: null }; save('tret', tret); }
    onProgress && onProgress();
  }
}
export function returnsStatus(symbols) { const s = [...new Set(symbols.filter(Boolean))]; return { have: s.filter((x) => tret[x]).length, total: s.length }; }
// Rendimento medio annuo composto in borsa, dividendi reinvestiti, nella valuta del titolo.
// years = null: da quando il titolo è quotato (al massimo 10 anni). Restituisce null se la storia non basta.
export function annualReturn(sym, years) {
  const t = tret[sym]; if (!t || !t.w || t.w.length < 2) return null;
  const last = t.w[t.w.length - 1]; let end = last[1], endD = last[0];
  const p = (quotes[sym] || {}).price;
  if (p && t.c) { const f = p / t.c; if (f > 0.62 && f < 1.6 && today() > endD) { end *= f; endD = today(); } } // fuori da qui è più probabile un frazionamento
  let a = null;
  if (years == null) a = t.w[0];
  else {
    const from = addDays(endD, -Math.round(365.25 * years));
    for (const x of t.w) { if (x[0] <= from) a = x; else break; }
    if (!a && t.w[0][0] <= addDays(from, 7)) a = t.w[0];
  }
  if (!a) return null;
  const yrs = (new Date(endD) - new Date(a[0])) / (365.25 * 86400000);
  return yrs < 0.95 ? null : { r: Math.pow(end / a[1], 1 / yrs) - 1, from: a[0], years: yrs };
}

// ---------- Big Investors: prezzo medio per trimestre e frazionamenti ----------
// Usa solo le richieste che avanzano dopo gli aggiornamenti del tuo portafoglio.
const qEnd = (d) => { const y = d.slice(0, 4), m = Number(d.slice(5, 7)); return m <= 3 ? `${y}-03-31` : m <= 6 ? `${y}-06-30` : m <= 9 ? `${y}-09-30` : `${y}-12-31`; };
// Media ponderata per i volumi: ogni settimana conta quanto è stata scambiata; il prezzo della settimana è (massimo + minimo + chiusura) / 3.
export async function quarterAverages(sym) {
  const j = await av('TIME_SERIES_WEEKLY', sym).catch(() => null);
  if (!j) return null;
  const acc = {};
  for (const [d, v] of Object.entries(j['Weekly Time Series'] || {})) { if (d < '2013-04-01') continue; const c = n(v['4. close']), h = n(v['2. high']), l = n(v['3. low']), w = n(v['5. volume']); if (c == null || !(w > 0)) continue; const a = (acc[qEnd(d)] ||= [0, 0]); a[0] += (((h ?? c) + (l ?? c) + c) / 3) * w; a[1] += w; }
  const out = {}; for (const [k, [s, m]] of Object.entries(acc)) out[k] = Math.round((s / m) * 1e4) / 1e4;
  return out;
}
export async function splitList(sym) {
  const j = await av('SPLITS', sym).catch(() => null);
  if (!j || !Array.isArray(j.data)) return null;
  return j.data.map((x) => [x.effective_date, n(x.split_factor)]).filter((x) => x[0] && x[1]);
}

// ---------- Termine di paragone: S&P 500 (ETF SPY), dividendi reinvestiti ----------
// Serie settimanale con chiusura e chiusura rettificata per i dividendi (rendimento totale).
export function getBench() { return hist.__SPY || null; }
export async function updateBench() {
  const b = hist.__SPY;
  if (b && b.w && b.w.length && Date.now() - b.fetched < 6 * 24 * 3600 * 1000 && (tret.SPY || !b.adjusted)) return;
  let j = await av('TIME_SERIES_WEEKLY_ADJUSTED', 'SPY').catch(() => null);
  let ts = j && j['Weekly Adjusted Time Series'], adjusted = true;
  if (!ts) { j = await av('TIME_SERIES_WEEKLY', 'SPY').catch(() => null); ts = j && j['Weekly Time Series']; adjusted = false; }
  if (!ts) return;
  const w = Object.entries(ts).filter(([d]) => d >= '2024-01-01').map(([d, v]) => [d, n(v['5. adjusted close'] ?? v['4. close']), n(v['4. close'])]).filter((x) => x[1] != null).sort((a, b2) => a[0].localeCompare(b2[0]));
  hist.__SPY = { fetched: Date.now(), w, adjusted };
  if (adjusted) keepReturns('SPY', ts);
  save('hist', hist);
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
