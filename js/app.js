// app.js — The Portfolio: interfaccia.
import { Store, readLedgerMeta } from './store.js';
import { Sync, ledgerSyncConfig } from './sync.js';
import { parseTransactions, parseAccount, parseCSV, detectKind } from './degiro.js';
import { compute, valuate, simulateSale, TAX } from './engine.js';
import * as M from './market.js';
import { KNOWN } from './known.js';

const VERSION = '1.1.1';
const app = { store: new Store(), sync: new Sync(), state: null, res: null, val: null, hide: localStorage.getItem('tp.hide') === '1', busy: false, lastUpdate: null };
window.__tp = app;

// ---------- Utilità ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Formato italiano con il punto delle migliaia sempre presente (anche 3.528,96).
const nf = (d) => ({ format: (v) => { const [i, f] = Math.abs(v).toFixed(d).split('.'); return (v < 0 && Number(Math.abs(v).toFixed(d)) ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (f ? ',' + f : ''); } });
const N2 = nf(2), N0 = nf(0), N1 = nf(1), N4 = nf(4);
const MASK = '••••••';
const fmt = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : (d === 0 ? N0 : d === 1 ? N1 : d === 4 ? N4 : N2).format(v));
const sign = (v) => (v > 0.0049 ? '+' : v < -0.0049 ? '−' : '');
const eur = (v, d = 2, { signed = false, mask = true } = {}) => (mask && app.hide ? MASK : v == null ? '—' : (signed ? sign(v) : v < 0 ? '−' : '') + fmt(Math.abs(v), d) + ' €');
const cur = (v, ccy, d = 2, { signed = false, mask = false } = {}) => (mask && app.hide ? MASK : v == null ? '—' : (signed ? sign(v) : v < 0 ? '−' : '') + fmt(Math.abs(v), d) + ' ' + sym(ccy));
const sym = (c) => ({ USD: '$', EUR: '€', GBP: '£', CHF: 'CHF' }[c] || c || '');
const pct = (v, d = 2, signed = true) => (v == null || !Number.isFinite(v) ? '—' : (signed ? sign(v) : '') + fmt(Math.abs(v) * 100, d) + '%');
const cls = (v) => (v > 0.0049 ? 'up' : v < -0.0049 ? 'down' : '');
const arrow = (v) => (v > 0.0049 ? '▲ ' : v < -0.0049 ? '▼ ' : '');
// per le variazioni percentuali (frazioni): soglia 0,005%
const clsP = (v) => (v > 0.00005 ? 'up' : v < -0.00005 ? 'down' : '');
const arrowP = (v) => (v > 0.00005 ? '▲ ' : v < -0.00005 ? '▼ ' : '');
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const MESI_L = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const dIt = (d, long) => { if (!d) return '—'; const [y, m, g] = d.split('-'); return `${Number(g)} ${(long ? MESI_L : MESI)[Number(m) - 1]}${long === 'y' || long ? ' ' + y : ''}`; };
const dShort = (d) => { if (!d) return '—'; const [y, m, g] = d.split('-'); return `${Number(g)} ${MESI[Number(m) - 1]} ${y}`; };
const thisYear = () => new Date().getFullYear();
function toast(msg, ms = 2600) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms); }

const ICON = {
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg>',
  div: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></svg>',
  moves: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 7h13M7 7l3-3M7 7l3 3M17 17H4M17 17l-3-3M17 17l-3 3"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>',
  eye: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/></svg>',
  refresh: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>',
  back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
};

// ---------- Avvio, archivio, blocco ----------
async function boot() {
  await app.store.open();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  const meta = await app.store.getMeta();
  if (meta) renderLock(); else renderSetup();
}

function gate(html) { document.body.className = ''; $('#root').innerHTML = `<div class="gate">${html}</div>`; }

async function renderSetup() {
  const lmeta = await readLedgerMeta();
  const lsync = ledgerSyncConfig();
  gate(`<h1>The Portfolio</h1>
  <p>I tuoi investimenti DEGIRO, con LIFO, dividendi e minus calcolati secondo le regole italiane. I dati restano cifrati sul dispositivo.</p>
  ${lmeta ? `<form class="card stack" id="f-ledger">
    <div class="lbl">Usa l'archivio di The Ledger</div>
    <p style="margin:0;font-size:15px">Ho trovato The Ledger su questo dispositivo. Inserisci la sua password: userai la stessa per entrambe le app.${lsync && lsync.url ? ' Per la sincronizzazione poi ti basterà accedere da Altro → Impostazioni.' : ''}</p>
    <label class="field">Password di The Ledger<input type="password" id="pw" autocomplete="current-password" required></label>
    <button class="btn block">Apri</button><div class="err" id="err"></div></form>` : `
  <form class="card stack" id="f-remote">
    <div class="lbl">Usa l'archivio di The Ledger</div>
    <p style="margin:0;font-size:15px">Inserisci i dati del database Supabase di The Ledger (Altro → Database e sincronizzazione) e la password dell'archivio.</p>
    <label class="field">URL del progetto<input class="small" id="url" required placeholder="https://xxxx.supabase.co"></label>
    <label class="field">Chiave pubblica (anon)<input class="small" id="key" required></label>
    <label class="field">Email<input class="small" id="email" type="email" required autocomplete="username"></label>
    <label class="field">Password del database<input class="small" id="dbpw" type="password" required></label>
    <label class="field">Password dell'archivio<input id="pw" type="password" required autocomplete="current-password"></label>
    <button class="btn block">Collega</button><div class="err" id="err"></div></form>`}
  <div class="sp"></div>
  <form class="card stack" id="f-new">
    <div class="lbl">Oppure un archivio nuovo</div>
    <label class="field">Scegli una password<input type="password" id="npw" minlength="8" required autocomplete="new-password"></label>
    <button class="btn light block">Crea archivio</button><div class="err" id="nerr"></div></form>`);
  if ($('#f-ledger')) $('#f-ledger').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await app.store.adoptMeta(lmeta, $('#pw').value);
      if (lsync && lsync.url) { app.sync.cfg = { url: lsync.url, key: lsync.key, emailHint: lsync.session && lsync.session.email }; app.sync.save(); }
      await enter();
    } catch (er) { $('#err').textContent = er.message; }
  };
  if ($('#f-remote')) $('#f-remote').onsubmit = async (e) => {
    e.preventDefault();
    try {
      app.sync.setServer($('#url').value, $('#key').value);
      await app.sync.signIn($('#email').value.trim(), $('#dbpw').value);
      const meta = await app.sync.ledgerMeta();
      if (!meta) throw new Error('Non trovo l\'archivio di The Ledger in questo database.');
      await app.store.adoptMeta(meta, $('#pw').value);
      await enter();
    } catch (er) { $('#err').textContent = er.message; }
  };
  $('#f-new').onsubmit = async (e) => {
    e.preventDefault();
    try { await app.store.createVault($('#npw').value); await enter(); } catch (er) { $('#nerr').textContent = er.message; }
  };
}

function renderLock() {
  gate(`<h1>The Portfolio</h1><p>Archivio bloccato.</p>
  <form class="card stack" id="f"><label class="field">Password<input type="password" id="pw" autocomplete="current-password" required autofocus></label>
  <button class="btn block">Sblocca</button><div class="err" id="err"></div></form>`);
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    try { await app.store.unlock($('#pw').value); await enter(); } catch (er) { $('#err').textContent = er.message; }
  };
}

async function enter() {
  await reload();
  window.onhashchange = render;
  render();
  refreshAll();
}

async function reload() {
  app.state = await app.store.loadState();
  recompute();
}

function secInfo(isin) {
  const s = app.state.sec.get(isin) || {};
  const k = KNOWN[isin] || {};
  return { ...k, ...s, hedge: { ...(k.hedge || {}), ...(s.hedge || {}) } };
}

function recompute() {
  const st = app.state;
  const data = { trades: [...st.tx.values()], cash: [...st.mv.values()] };
  app.res = compute(data, { fx: M.fx, realizedOverride: st.cfg.realizedOverride || {}, includeAutofx: st.cfg.includeAutofx !== false });
  for (const p of app.res.positions) { const i = secInfo(p.isin); p.ticker = i.ticker || null; if (i.name) p.short = i.name; }
  const quotes = {}; const q = M.getQuotes();
  for (const p of app.res.positions) if (p.ticker && q[p.ticker]) quotes[p.isin] = q[p.ticker];
  app.val = valuate(app.res, quotes, (c) => M.fxLatest(c) || 1);
}

// Aggiorna cambi, quotazioni, dividendi annunciati e, se configurata, la sincronizzazione.
async function refreshAll(manual) {
  if (app.busy) return; app.busy = true; renderStatus('Aggiorno…');
  try {
    if (app.sync.configured && app.sync.loggedIn) {
      try { const r = await app.sync.run(app.store); if (r.pulled) await reload(); } catch (er) { if (manual) toast('Sincronizzazione: ' + er.message, 4000); }
    }
    const all = [...app.state.tx.values()];
    const ccys = [...new Set([...all.map((t) => t.ccy), ...[...app.state.mv.values()].map((m) => m.ccy)])];
    const first = all.map((t) => t.date).sort()[0];
    if (first) { try { await M.updateFx(ccys, first); } catch {} }
    // ticker mancanti
    for (const p of app.res.positions) {
      if (!p.ticker) { const t = await M.tickerFromIsin(p.isin); if (t) { await saveSec(p.isin, { ticker: t }); } }
    }
    recompute(); render();
    const syms = app.res.positions.map((p) => p.ticker).filter(Boolean);
    const r = await M.updateQuotes(syms);
    if (!r.ok && manual) toast('Per i prezzi aggiornati serve la chiave Finnhub (Altro → Impostazioni).', 4000);
    app.lastUpdate = Date.now();
    recompute(); render();
    M.updateFundamentals(syms, () => { recompute(); render(); }).catch(() => {});
  } finally { app.busy = false; renderStatus(); }
}

async function saveSec(isin, patch) {
  const cur = app.state.sec.get(isin) || {};
  const obj = { ...cur, ...patch, hedge: { ...(cur.hedge || {}), ...(patch.hedge || {}) } };
  await app.store.put('sec:' + isin, obj);
  app.state.sec.set(isin, obj);
  syncSoon();
}
async function saveCfg(patch) {
  app.state.cfg = { ...app.state.cfg, ...patch };
  await app.store.put('cfg:main', app.state.cfg);
  syncSoon();
}
let syncTimer;
function syncSoon() {
  if (!(app.sync.configured && app.sync.loggedIn)) return;
  clearTimeout(syncTimer); syncTimer = setTimeout(() => app.sync.run(app.store).catch(() => {}), 1500);
}

// ---------- Struttura ----------
const NAV = [['#/', 'Portafoglio', 'chart'], ['#/dividendi', 'Dividendi', 'div'], ['#/movimenti', 'Movimenti', 'moves'], ['#/altro', 'Altro', 'more']];
function shell(active, content) {
  const nav = (cl) => NAV.map(([h, l, i]) => `<a href="${h}" class="${active === h ? 'on' : ''}"${active === h ? ' aria-current="page"' : ''}>${ICON[i]}${l}</a>`).join('');
  return `<div class="shell">
  <aside class="side"><span class="brand">The Portfolio</span><nav aria-label="Sezioni">${nav()}</nav>
  <div class="foot" id="sidefoot"></div></aside>
  <main class="main">${content}</main>
  <nav class="tabbar" aria-label="Sezioni">${nav()}</nav></div>`;
}
function eyeBtn() { return `<button type="button" class="iconbtn" id="eye" aria-pressed="${app.hide}" aria-label="${app.hide ? 'Mostra gli importi' : 'Nascondi gli importi'}">${app.hide ? ICON.eyeOff : ICON.eye}</button>`; }
function statusText() {
  const t = app.lastUpdate ? new Date(app.lastUpdate).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '—';
  const fx = M.fxLatest('USD');
  return `${t}${fx ? ' · €/$ ' + fmt(fx, 4) : ''}`;
}
function renderStatus(txt) {
  const el = $('#status'); if (el) el.firstChild.textContent = (txt || statusText()) + ' ';
  const f = $('#sidefoot'); if (f) f.innerHTML = `Prezzi: ${esc(txt || statusText())}<br>${lastImportText()}`;
}
function lastImportText() {
  const ds = [...app.state.mv.values()].map((m) => m.date).sort();
  return ds.length ? 'Ultimo movimento importato: ' + dShort(ds[ds.length - 1]) : 'Nessun import ancora';
}
function wire() {
  const e = $('#eye'); if (e) e.onclick = () => { app.hide = !app.hide; localStorage.setItem('tp.hide', app.hide ? '1' : '0'); render(); };
  const r = $('#status'); if (r) r.onclick = () => refreshAll(true);
  renderStatus();
}

function render() {
  if (!app.state) return;
  const h = location.hash || '#/';
  const [path, qs] = h.slice(1).split('?');
  const params = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  let html, active = '#/';
  if (!parts.length) html = viewPortfolio();
  else if (parts[0] === 't') html = viewTitle(decodeURIComponent(parts[1]));
  else if (parts[0] === 'dividendi') { active = '#/dividendi'; html = viewDividends(Number(params.get('y')) || thisYear()); }
  else if (parts[0] === 'movimenti') { active = '#/movimenti'; html = viewMoves(params.get('f') || 'tutti', Number(params.get('y')) || 0); }
  else { active = '#/altro'; html = viewMore(parts[1] || ''); }
  const scroll = window.scrollY;
  $('#root').innerHTML = shell(active, html);
  wire();
  if (parts[0] === 't') wireTitle(decodeURIComponent(parts[1]));
  if (parts[0] === 'altro') wireMore(parts[1] || '');
  if (app._keepScroll) window.scrollTo(0, scroll); app._keepScroll = false;
}

// ---------- Portafoglio ----------
function expDivPerShare(ticker) {
  if (!ticker) return null;
  const f = M.getFunda(ticker); if (f && f.divPerShare) return f.divPerShare;
  const from = M.addDays(M.today(), -365);
  const l = (M.getDivCal(ticker) || []).filter((x) => x.ex && x.ex > from && x.ex <= M.today());
  return l.length ? l.reduce((a, x) => a + x.amount, 0) : null;
}
function divSummary() {
  const y = thisYear(); const d = app.res.div[y];
  let exp = 0, expCcy = 'USD';
  for (const r of app.val.rows) { const d = expDivPerShare(r.ticker); if (d) { exp += r.qty * d / (r.rate || 1); expCcy = r.ccy; } }
  const up = M.upcomingDividends(app.res.positions, 120)[0];
  return { d, expEur: exp, up };
}

function viewPortfolio() {
  const v = app.val, res = app.res, y = thisYear();
  if (!res.positions.length && !app.state.tx.size) return emptyState();
  const fy = res.fiscal[y] || { result: 0 };
  const ds = divSummary();
  const rows = v.rows.map((r) => {
    const f = r.ticker && M.getFunda(r.ticker);
    return `<a class="tr" href="#/t/${encodeURIComponent(r.isin)}">
    <span style="min-width:0"><span class="t">${esc(r.ticker || r.isin)}</span><span class="nm">${fmt(r.qty, 0)} az. · ${esc(r.short || r.name)}</span></span>
    <span class="r"><span class="a">${r.price != null ? cur(r.price, r.ccy) : '—'}</span><span class="b ${clsP(r.dayPct)}" style="font-weight:600">${r.dayPct != null ? arrowP(r.dayPct) + pct(Math.abs(r.dayPct), 2, false) : 'nessun prezzo'}</span></span>
    <span class="r"><span class="a">${eur(r.mv ?? r.costEur, 0)}</span><span class="b">${pct(r.weight, 1, false)}</span></span>
    <span class="r"><span class="a ${cls(r.pl)}" style="font-weight:600">${eur(r.pl, 2, { signed: true })}</span><span class="b ${clsP(r.plPct)}">${pct(r.plPct, 1)}</span></span>
    <span class="r wide"><span class="a">${cur(r.avgLocal, r.ccy)}</span><span class="b">${eur(r.avgEur)} PMC</span></span>
    <span class="r wide"><span class="a">${eur(r.costEur, 0)}</span><span class="b">costo LIFO</span></span>
    <span class="r wide"><span class="a ${cls(r.plLocal)}">${cur(r.plLocal, r.ccy, 0, { signed: true, mask: true })}</span><span class="b ${clsP(r.plLocalPct)}">${pct(r.plLocalPct, 1)} in ${sym(r.ccy)}</span></span>
    <span class="r wide"><span class="a">${expDivPerShare(r.ticker) ? cur(expDivPerShare(r.ticker) * r.qty, r.ccy, 0, { mask: true }) : '—'}</span><span class="b">${f && f.divYield ? pct(f.divYield, 2, false) + ' rend.' : 'div./anno'}</span></span>
    </a>`;
  }).join('');
  return `<header class="hero">
    <div class="top brandrow"><span class="brand">The Portfolio</span><span class="brand-wide n" style="font-size:13px;color:#b8b8b8">${dIt(M.today(), true)}</span><span style="display:flex;align-items:center">${eyeBtn()}<button type="button" class="iconbtn" id="status" style="width:auto;padding:0 4px 0 8px;font-family:var(--sans);font-size:12px;color:#b8b8b8;gap:6px" aria-label="Aggiorna prezzi">${statusText()} ${ICON.refresh}</button></span></div>
    <div class="lbl" style="margin-top:8px">Valore del portafoglio</div>
    <div class="big">${eur(v.value)}</div>
    <div class="n ${cls(v.day)}" style="font-size:14px;font-weight:600;margin-top:2px">${arrow(v.day)}${app.hide ? '' : eur(v.day, 2, { signed: true }) + ' '}(${pct(v.dayPct)}) oggi</div>
    <div class="stats">
      <div><div class="lbl" style="font-size:9.5px">Latente</div><div class="v ${cls(v.pl)}">${eur(v.pl, 2, { signed: true })}</div><div class="s">${pct(v.plPct, 1)}</div></div>
      <div><div class="lbl" style="font-size:9.5px">Realizzato ${y}</div><div class="v ${cls(fy.result)}">${eur(fy.result, 2, { signed: true })}</div><div class="s">LIFO, commissioni incl.</div></div>
      <div><div class="lbl" style="font-size:9.5px">Costo LIFO</div><div class="v">${eur(v.cost)}</div><div class="s">versati ${app.hide ? '•••' : fmt(res.deposits.reduce((a, d) => a + d.amount, 0), 0)}</div></div>
    </div></header>
  <div class="pad wrap"><div class="cols"><section>
    <div class="sechead"><h2 class="sec">Posizioni</h2><span class="n muted" style="font-size:12px">${v.rows.length} titoli</span></div>
    <div class="tbl">
      <div class="tr head lbl" style="font-size:9.5px"><span>Titolo</span><span class="r">Prezzo · oggi</span><span class="r">Valore · peso</span><span class="r">P/L lordo</span>
      <span class="r wide">PMC</span><span class="r wide">Costo</span><span class="r wide">P/L in valuta</span><span class="r wide">Dividendo</span></div>
      ${rows || '<div class="tr"><span class="muted">Nessuna posizione aperta.</span></div>'}
      <div class="tr foot"><span>Totale</span><span class="r ${clsP(v.dayPct)}">${pct(v.dayPct)}</span><span class="r">${eur(v.value, 0)}</span><span class="r ${cls(v.pl)}">${eur(v.pl, 0, { signed: true })}</span>
      <span class="wide"></span><span class="r wide">${eur(v.cost, 0)}</span><span class="wide"></span><span class="r wide">${ds.expEur ? eur(ds.expEur, 0) : ''}</span></div>
    </div>
    <p class="note" style="padding:0 6px">P/L lordo in euro: costo LIFO al cambio BCE del giorno d'acquisto, con commissioni e cambio automatico. ${v.rows.some((r) => r.price == null) ? 'Per alcuni titoli manca il prezzo: imposta la chiave Finnhub in Altro → Impostazioni.' : ''}</p>
  </section>
  <section class="cards2" style="margin-top:12px">
    <a class="card" href="#/dividendi" style="color:var(--ink);display:block">
      <div class="lbl">Dividendi ${y}</div>
      <div class="n" style="font-size:20px;font-weight:700;margin-top:4px">${ds.d ? cur(ds.d.gross, 'USD', 2, { mask: true }) : '—'}</div>
      <div class="n muted" style="font-size:11.5px;line-height:1.45">lordi${ds.d ? ' · ' + eur(ds.d.netEur, 0) + ' accreditati' : ''}<br>${ds.expEur ? 'rendimento ' + pct(ds.expEur / v.value, 2, false) : ''}${ds.up ? ' · prossimo ' + esc(ds.up.ticker) + ' ' + dIt(ds.up.pay) : ''}</div>
    </a>
    <a class="card" href="#/altro/fisco" style="color:var(--ink);display:block">
      <div class="lbl">Minus da usare</div>
      <div class="n down" style="font-size:20px;font-weight:700;margin-top:4px">${eur(res.minusTotal)}</div>
      <div class="n muted" style="font-size:11.5px;line-height:1.45">${res.minus.map((p) => `${app.hide ? '•••' : fmt(p.left, 0) + ' €'} scade ${p.expires}`).join('<br>') || 'nessuna'}</div>
    </a>
  </section></div></div>`;
}

function emptyState() {
  return `<header class="hero"><div class="top"><span class="brand">The Portfolio</span></div><div class="big" style="font-size:30px;margin-top:12px">Benvenuto</div></header>
  <div class="pad wrap"><div class="card stack"><p style="margin:0;font-size:16px;line-height:1.45">Per iniziare carica i due file che scarichi da DEGIRO (sezione Attività, formato CSV): <strong>Transazioni</strong> ed <strong>Estratto conto</strong>, dall'apertura del conto a oggi.</p>
  <a class="btn block" href="#/altro/importa">Importa da DEGIRO</a></div></div>`;
}

// ---------- Titolo ----------
function viewTitle(isin) {
  const res = app.res, v = app.val;
  const r = v.rows.find((x) => x.isin === isin);
  const s = res.secs.get(isin);
  if (!s) return `<div class="pad wrap"><p>Titolo non trovato.</p></div>`;
  const info = secInfo(isin);
  const f = info.ticker ? M.getFunda(info.ticker) : null;
  const q = r ? r.quote : {};
  const y = thisYear();
  const divY = (res.div[y] && res.div[y].byIsin[isin]) || null;
  const ccy = s.ccy;
  const name = info.name || s.name;
  const head = `<header class="hero"><a class="back" href="#/">${ICON.back}Portafoglio</a>
    <div class="lbl">${esc(info.ticker || '')}${info.ticker ? ' · ' : ''}${esc(isin)} · ${esc(ccy)}</div>
    <h1>${esc(name)}</h1>
    ${r && r.price != null ? `<div style="display:flex;align-items:baseline;gap:10px;margin-top:10px;flex-wrap:wrap"><span class="big" style="font-size:36px">${cur(r.price, ccy)}</span>
    <span class="n ${clsP(r.dayPct)}" style="font-size:14px;font-weight:600">${arrowP(r.dayPct)}${cur(q.prevClose ? r.price - q.prevClose : null, ccy, 2, { signed: true })} (${pct(r.dayPct)})</span></div>` : ''}
    ${f && f.target ? `<div class="meta-line">Obiettivo analisti 12 mesi ${cur(f.target, ccy)}${r && r.price ? ' · ' + pct(f.target / r.price - 1, 1) : ''}${f.ratingBuy != null ? ` · ${f.ratingBuy} compra, ${f.ratingHold || 0} tieni, ${f.ratingSell || 0} vendi` : ''}</div>` : ''}
    </header>`;
  if (!r) return head + `<div class="pad wrap"><div class="card"><p style="margin:0">Posizione chiusa.</p></div>${movesForIsin(isin)}</div>`;
  const plNet = r.pl > 0 ? r.pl * (1 - TAX) : r.pl;
  const fxEffect = r.plPct != null && r.plLocalPct != null ? (r.plPct - r.plLocalPct) * 100 : null;
  const dps = expDivPerShare(info.ticker); const expYear = dps ? dps * r.qty : null;
  const hedge = info.hedge || {};
  const maxLotGain = Math.max(1, ...r.lots.map((l) => Math.abs(l.qty * (r.price / r.rate - l.perShare))));
  const lots = r.lots.map((l) => {
    const g = r.price != null ? l.qty * (r.price / r.rate - l.perShare) : null;
    return `<div class="lot"><div style="display:flex;justify-content:space-between;font-size:14px"><span><strong>${fmt(l.qty, 0)} az.</strong> <span class="muted">· ${dShort(l.date)}</span></span><span class="${cls(g)}" style="font-weight:600">${eur(g, 0, { signed: true })}</span></div>
    <div style="display:flex;align-items:center;gap:8px;margin-top:6px"><div class="bar"><i style="width:${g == null ? 0 : Math.round(Math.abs(g) / maxLotGain * 100)}%;background:${g < 0 ? 'var(--down)' : 'var(--up)'}"></i></div><span class="muted" style="font-size:11.5px;width:150px;text-align:right">${cur(l.localPerShare, ccy)} · ${eur(l.perShare)}/az.</span></div></div>`;
  }).join('');
  return head + `<div class="pad wrap"><div class="cols"><div>
  <section class="card">
    <div class="lbl">La tua posizione</div>
    <div class="kv"><span>Azioni</span><strong>${fmt(r.qty, r.qty % 1 ? 2 : 0)}</strong></div>
    <div class="kv"><span>Prezzo medio di carico</span><span><strong>${cur(r.avgLocal, ccy)}</strong> · ${eur(r.avgEur)}</span></div>
    <div class="kv"><span>Valore di mercato</span><span><strong>${eur(r.mv)}</strong> · ${pct(r.weight, 1, false)}</span></div>
    <div class="kv"><span>Costo LIFO (con commissioni e AutoFX)</span><strong>${eur(r.costEur)}</strong></div>
    <div class="kv"><span>P/L lordo</span><strong class="${cls(r.pl)}">${eur(r.pl, 2, { signed: true })} · ${pct(r.plPct, 1)}</strong></div>
    <div class="kv"><span>P/L netto (−26%)</span><strong class="${cls(plNet)}">${eur(plNet, 2, { signed: true })} · ${pct(plNet / r.costEur, 1)}</strong></div>
    <div class="kv"><span>P/L in ${esc(sym(ccy))}</span><strong class="${cls(r.plLocal)}">${cur(r.plLocal, ccy, 2, { signed: true, mask: true })} · ${pct(r.plLocalPct, 1)}</strong></div>
    ${fxEffect != null && ccy !== 'EUR' ? `<p class="note">Il cambio pesa per ${fmt(Math.abs(fxEffect), 1)} punti ${fxEffect >= 0 ? 'a favore' : 'contro'} del guadagno in euro.</p>` : ''}
  </section>
  <section class="cards2" style="margin-top:10px">
    <div class="card"><div class="lbl">Dividendi</div>
      <div class="kv"><span>Annuo/az.</span><strong>${dps ? cur(dps, ccy) : '—'}</strong></div>
      <div class="kv"><span>Rendimento</span><strong>${f && f.divYield ? pct(f.divYield, 2, false) : dps && r.price ? pct(dps / r.price, 2, false) : '—'}</strong></div>
      <div class="kv"><span>Atteso/anno</span><strong>${expYear ? cur(expYear, ccy, 2, { mask: true }) : '—'}</strong></div>
      <div class="kv"><span>Incassati ${y}</span><strong>${divY ? cur(divY.gross, ccy, 2, { mask: true }) : '—'}</strong></div>
    </div>
    <div class="card"><div class="lbl">Valutazione</div>
      <div class="kv"><span>P/E</span><strong>${f && f.pe ? fmt(f.pe, 1) : '—'}</strong></div>
      <div class="kv"><span>EPS</span><strong>${f && f.eps != null ? cur(f.eps, ccy) : '—'}</strong></div>
      <div class="kv"><span>Beta</span><strong>${f && f.beta != null ? fmt(f.beta, 2) : '—'}</strong></div>
      <div class="kv"><span>Obiettivo</span><strong>${f && f.target ? cur(f.target, ccy) : '—'}</strong></div>
    </div>
  </section>
  ${!f ? `<p class="note" style="padding:0 6px">Dividendi e valutazione arrivano da Alpha Vantage: imposta la chiave in Altro → Impostazioni.</p>` : ''}
  <section class="card" style="margin-top:10px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><div class="lbl">${esc(hedge.fund || 'Fondo seguito')}</div>
    <div class="n" style="font-size:13.5px;margin-top:4px">${hedge.entry ? `Ingresso stimato ${cur(Number(hedge.entry), ccy)}${hedge.since ? ', dal ' + esc(hedge.since) : ''}` : 'Nessun riferimento impostato'}</div></div>
    <div class="n" style="text-align:right">${hedge.entry && r.price ? `<div style="font-size:15px;font-weight:700">${pct(r.price / Number(hedge.entry) - 1, 1)}</div><div class="muted" style="font-size:11px">rispetto all'ingresso</div>` : ''}</div></div>
    <details style="margin-top:8px"><summary class="n" style="font-size:12.5px;color:var(--blue);cursor:pointer;min-height:32px;display:flex;align-items:center">Modifica</summary>
    <form id="f-hedge" class="cards2" style="margin-top:8px">
      <label class="field">Fondo<input class="small" name="fund" value="${esc(hedge.fund || '')}"></label>
      <label class="field">Prezzo d'ingresso (${esc(sym(ccy))})<input class="small" name="entry" inputmode="decimal" value="${hedge.entry ? esc(String(hedge.entry).replace('.', ',')) : ''}"></label>
      <label class="field">Da quando<input class="small" name="since" value="${esc(hedge.since || '')}" placeholder="Q1 2026"></label>
      <label class="field">Ticker<input class="small" name="ticker" value="${esc(info.ticker || '')}"></label>
      <button class="btn" style="grid-column:1/-1">Salva</button></form></details>
  </section>
  </div><div>
  ${simBlock(r)}
  <section style="margin-top:14px"><div class="sechead"><h2 class="sec">I tuoi lotti</h2></div>
  <p class="note" style="margin:-6px 6px 8px">In ordine LIFO: se vendi, escono per primi i più recenti.</p>
  <div class="card" style="padding:2px 14px">${lots}</div></section>
  ${movesForIsin(isin)}
  </div></div></div>`;
}

function simBlock(r) {
  const price = r.price != null ? r.price : r.avgLocal;
  const q0 = Math.min(10, r.qty);
  return `<section class="card sim" id="sim" style="margin-top:0">
    <h2 class="sec">Simula una vendita</h2>
    <p class="n muted" style="margin:2px 0 12px;font-size:13px">LIFO con commissioni, cambio e le tue minus. L'ordine lo inserisci tu su DEGIRO.</p>
    <div class="cards2">
      <label class="field">Azioni da vendere<input id="s-q" inputmode="numeric" value="${q0}"></label>
      <label class="field">Prezzo limite (${esc(sym(r.ccy))})<input id="s-p" inputmode="decimal" value="${fmt(price, 2).replace(/\./g, '')}"></label>
    </div>
    <div class="chips" style="margin-top:10px">
      <button type="button" class="chip" data-q="10">10 az.</button><button type="button" class="chip" data-q="half">Metà</button><button type="button" class="chip" data-q="all">Tutte</button>
      <button type="button" class="chip" data-p="now">Prezzo attuale</button>
      ${(() => { const f = r.ticker && M.getFunda(r.ticker); return f && f.target ? `<button type="button" class="chip" data-p="${f.target}">Obiettivo ${fmt(f.target, 2)}</button>` : ''; })()}
      <button type="button" class="chip" data-p="+5">+5%</button>
    </div>
    <div id="s-out" style="margin-top:12px"></div>
  </section>`;
}

function wireTitle(isin) {
  const r = app.val.rows.find((x) => x.isin === isin);
  const fh = $('#f-hedge');
  if (fh) fh.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(fh);
    const entry = parseFloat(String(fd.get('entry') || '').replace(/\./g, '').replace(',', '.')) || null;
    const ticker = String(fd.get('ticker') || '').trim().toUpperCase() || null;
    await saveSec(isin, { ticker, hedge: { fund: String(fd.get('fund') || '').trim(), entry, since: String(fd.get('since') || '').trim() } });
    recompute(); render(); toast('Salvato');
    if (ticker) refreshAll();
  };
  if (!r) return;
  const qEl = $('#s-q'), pEl = $('#s-p'), out = $('#s-out');
  const parse = (s) => parseFloat(String(s).replace(/\./g, '').replace(',', '.')) || 0;
  const y = thisYear(); const fy = app.res.fiscal[y] || { poolBefore: app.res.minusTotal, result: 0 };
  const upd = () => {
    const q = Math.max(0, Math.min(r.qty, Math.floor(parse(qEl.value))));
    const p = parse(pEl.value);
    const s = simulateSale({ position: r, qty: q, price: p, rate: r.rate, minusAvailable: fy.poolBefore || 0, realizedThisYear: fy.result || 0, includeAutofx: app.state.cfg.includeAutofx !== false });
    const exWarn = (() => {
      const list = r.ticker ? M.getDivCal(r.ticker) : [];
      const t = M.today(); const nx = list.filter((x) => x.ex && x.ex > t).sort((a, b) => a.ex.localeCompare(b.ex))[0];
      return nx ? `<p class="note">Il prossimo dividendo (${cur(nx.amount, r.ccy)} per azione) stacca il ${dIt(nx.ex, true)}: vendendo prima non ti spetta.</p>` : '';
    })();
    out.innerHTML = `
      <div class="kv"><span>Incasso (${cur(s.grossLocal, r.ccy)} a ${fmt(r.rate, 4)} $/€)</span><strong>${eur(s.grossEur, 2, { mask: false })}</strong></div>
      <div class="kv"><span>Commissione DEGIRO</span><span>−${eur(s.commission, 2, { mask: false })}</span></div>
      ${s.includeAutofx && s.autofx ? `<div class="kv"><span>Cambio AutoFX 0,25%</span><span>−${eur(s.autofx, 2, { mask: false })}</span></div>` : ''}
      <div class="kv"><span>Costo LIFO dei lotti (con le loro commissioni)</span><span>−${eur(s.cost, 2, { mask: false })}</span></div>
      <div class="kv"><span><strong>Plusvalenza fiscale</strong></span><strong class="${cls(s.gain)}">${eur(s.gain, 2, { signed: true, mask: false })}</strong></div>
      <div class="kv"><span>Compensata con le perdite</span><span>${eur(s.minusUsed, 2, { mask: false })}</span></div>
      <div class="kv"><span>Imposta 26% stimata</span><strong>${eur(s.tax, 2, { mask: false })}</strong></div>
      ${!s.includeAutofx && s.autofx ? `<div class="kv"><span>Cambio AutoFX 0,25%</span><span>−${eur(s.autofx, 2, { mask: false })}</span></div>` : ''}
      <div class="kv"><span><strong>Guadagno netto in tasca</strong></span><strong class="${cls(s.net)}" style="font-size:16px">${eur(s.net, 2, { signed: true, mask: false })}</strong></div>
      <p class="note">Senza minus pagheresti ${eur(s.taxNoMinus, 2, { mask: false })} di imposta. Lotti venduti: ${s.used.map((u) => `${fmt(u.qty, 0)} del ${dShort(u.date)}`).join(', ') || 'nessuno'}.</p>
      ${exWarn}
      <div class="order"><div class="lbl">Ordine da inserire su DEGIRO</div>
      <div class="n" style="font-size:16px;font-weight:700;margin-top:4px">Vendi ${fmt(s.qty, 0)} ${esc(r.ticker || r.name)} · limite ${fmt(p, 2)} ${esc(sym(r.ccy))}</div>
      <div class="n muted" style="font-size:12px">Ordine limite · validità giornaliera</div></div>`;
  };
  qEl.oninput = upd; pEl.oninput = upd;
  document.querySelectorAll('#sim [data-q]').forEach((b) => b.onclick = () => { const v = b.dataset.q; qEl.value = v === 'all' ? r.qty : v === 'half' ? Math.floor(r.qty / 2) : v; upd(); });
  document.querySelectorAll('#sim [data-p]').forEach((b) => b.onclick = () => {
    const v = b.dataset.p; const base = r.price != null ? r.price : r.avgLocal;
    const p = v === 'now' ? base : v === '+5' ? base * 1.05 : Number(v);
    pEl.value = fmt(p, 2).replace(/\./g, ''); upd();
  });
  upd();
}

function movesForIsin(isin) {
  const items = [];
  for (const t of app.state.tx.values()) if (t.isin === isin && !t.corporate) items.push({ date: t.date, time: t.time, t });
  for (const m of app.state.mv.values()) if (m.isin === isin && m.kind === 'dividend') items.push({ date: m.valueDate, time: m.time, m });
  items.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  const s = app.res.secs.get(isin);
  const saleBy = new Map((s ? s.sales : []).map((x) => [x.id, x]));
  const whBy = new Map(); for (const m of app.state.mv.values()) if (m.isin === isin && m.kind === 'withholding') whBy.set(m.valueDate, (whBy.get(m.valueDate) || 0) - m.amount);
  const rows = items.slice(0, 30).map((it) => {
    if (it.t) {
      const t = it.t; const sale = saleBy.get(t.id);
      if (t.qty > 0) return `<div class="row"><div class="w"><div class="t1">Comprate ${fmt(t.qty, 0)} a ${cur(t.price, t.ccy)}</div><div class="t2">${dShort(t.date)} · costi ${eur(-(t.fee + t.autofx), 2, { mask: false })}</div></div><div class="amt">${eur(t.total, 2)}</div></div>`;
      return `<div class="row"><div class="w"><div class="t1">Vendute ${fmt(-t.qty, 0)} a ${cur(t.price, t.ccy)}</div><div class="t2">${dShort(t.date)} · plusvalenza LIFO</div></div><div class="amt ${cls(sale && sale.pl)}">${sale ? eur(sale.pl, 2, { signed: true }) : ''}</div></div>`;
    }
    const m = it.m; const wh = whBy.get(m.valueDate) || 0;
    return `<div class="row"><div class="w"><div class="t1">Dividendo</div><div class="t2">${dShort(m.valueDate)} · ${cur(m.amount, m.ccy)} lordi, ${cur(wh, m.ccy)} trattenuti</div></div><div class="amt up">${cur(m.amount - wh, m.ccy, 2, { signed: true, mask: true })}</div></div>`;
  }).join('');
  return rows ? `<section style="margin-top:14px"><div class="sechead"><h2 class="sec">Movimenti</h2></div><div class="card list" style="padding:0 14px">${rows}</div></section>` : '';
}

// ---------- Dividendi ----------
function viewDividends(y) {
  const res = app.res;
  const years = Object.keys(res.div).map(Number).sort();
  if (!years.includes(y) && years.length) y = years[years.length - 1];
  const d = res.div[y];
  const mode = app.state.cfg.taxMode || 'netto';
  const head = `<header class="hero"><div class="top"><span class="brand">Dividendi</span>${eyeBtn()}</div>
    <div class="chips" role="group" aria-label="Anno" style="margin-top:6px">${years.map((x) => `<a class="chip ${x === y ? 'on' : ''}" href="#/dividendi?y=${x}"${x === y ? ' aria-current="true"' : ''}>${x}</a>`).join('')}</div>
    ${d ? `<div class="stats"><div><div class="lbl" style="font-size:9.5px">Lordi</div><div class="v">${cur(d.gross, 'USD', 2, { mask: true })}</div></div>
    <div><div class="lbl" style="font-size:9.5px">Ritenuta estera</div><div class="v down">${cur(-d.wh, 'USD', 2, { mask: true })}</div></div>
    <div><div class="lbl" style="font-size:9.5px">Netti in euro</div><div class="v up">${eur(d.netEur)}</div></div></div>` : ''}</header>`;
  if (!d) return head + `<div class="pad wrap"><div class="card">Nessun dividendo ancora.</div></div>`;
  const up = y === thisYear() ? M.upcomingDividends(app.res.positions, 365) : [];
  const months = d.byMonth.slice();
  const expMonth = Array(12).fill(0);
  for (const u of up) if (u.pay.startsWith(String(y))) expMonth[Number(u.pay.slice(5, 7)) - 1] += u.gross;
  const max = Math.max(1, ...months.map((v, i) => v + expMonth[i]));
  const hi = months.indexOf(Math.max(...months));
  const bars = months.map((v, i) => v ? `<i class="${i === hi ? 'hi' : ''}" style="height:${Math.round(v / max * 104)}px" title="${MESI_L[i]}: ${fmt(v)}"></i>` : expMonth[i] ? `<i class="exp" style="height:${Math.round(expMonth[i] / max * 104)}px"></i>` : '<i style="height:0"></i>').join('');
  const by = Object.values(d.byIsin).sort((a, b) => b.gross - a.gross).map((b) => {
    const open = res.positions.some((p) => p.isin === b.isin);
    const tk = secInfo(b.isin).ticker || b.name;
    return `<div class="tr" style="grid-template-columns:1.4fr 1fr 1fr 1fr;padding:8px 0;font-size:13px"><span><strong>${esc(tk)}</strong> <span class="muted" style="font-size:11px">${open ? '' : 'venduto'}</span></span><span class="r">${fmt(b.gross)}</span><span class="r muted">−${fmt(b.wh)}</span><span class="r" style="font-weight:600">${fmt(b.gross - b.wh)}</span></div>`;
  }).join('');
  const taxRows = [['netto', 'Sul netto frontiera (26% dopo la ritenuta USA)'], ['lordo', 'Sul lordo (come il rendiconto DEGIRO)'], ['credito', 'Con credito della ritenuta USA (11%)']];
  const expEur = divSummary().expEur;
  return head + `<div class="pad wrap"><div class="cols"><div>
  <section class="card"><div style="display:flex;justify-content:space-between;align-items:baseline"><div class="lbl">Per mese · lordi in $</div>${up.length ? '<span class="n muted" style="font-size:11px">tratteggio: attesi</span>' : ''}</div>
    <div class="bars" role="img" aria-label="Dividendi lordi per mese nel ${y}">${bars}</div>
    <div class="months">${MESI.map((m) => `<span>${m[0].toUpperCase()}</span>`).join('')}</div></section>
  <section class="card"><div class="lbl">Per titolo · ${y}</div>
    <div class="tr head lbl" style="grid-template-columns:1.4fr 1fr 1fr 1fr;padding:8px 0 6px;font-size:9.5px"><span>Titolo</span><span class="r">Lordi</span><span class="r">Ritenuta</span><span class="r">Netti</span></div>${app.hide ? '<p class="note">Importi nascosti.</p>' : by}</section>
  <section class="card"><div class="lbl">Imposta italiana · stima ${y}</div>
    <div class="kv"><span>Netti accreditati</span><strong>${eur(d.netEur)}</strong></div>
    ${taxRows.map(([k, l]) => `<div class="kv"><span>${k === mode ? '<strong>' + l + '</strong>' : l}</span><span>${k === mode ? '<strong>' : ''}−${eur(d.tax[k])}${k === mode ? '</strong>' : ''}</span></div>`).join('')}
    <div class="kv"><span><strong>Netto finale</strong></span><strong class="up">${eur(d.netEur - d.tax[mode])}</strong></div>
    <p class="note">In grassetto il metodo scelto (Altro → Impostazioni). Si versa con il quadro RM nel modello Redditi dell'anno dopo.</p></section>
  </div><div>
  <section class="cards2">
    <div class="card"><div class="lbl">Prossimi 12 mesi</div><div class="n" style="font-size:20px;font-weight:700;margin-top:4px">${expEur ? eur(expEur, 0) : '—'}</div>
    <div class="n muted" style="font-size:11.5px;line-height:1.45">lordi attesi${expEur ? '<br>' + pct(expEur / app.val.value, 2, false) + ' sul valore · ' + pct(expEur / app.val.cost, 2, false) + ' sul costo' : ''}</div></div>
    <div class="card"><div class="lbl">Negli anni · lordi</div>${years.map((x) => `<div class="kv"><span>${x}</span><strong>${cur(res.div[x].gross, 'USD', 2, { mask: true })}</strong></div>`).join('')}</div>
  </section>
  <section class="card" style="margin-top:10px"><div class="lbl">In arrivo</div>
    <div class="list">${up.slice(0, 12).map((u) => `<div class="row"><div class="w"><div class="t1">${esc(u.ticker)} ${u.estimated ? '<span class="n muted" style="font-size:11px">stima</span>' : ''}</div><div class="t2">pagamento ${dIt(u.pay, true)} · stacco ${dIt(u.ex)} · ${cur(u.perShare, u.ccy, 4)}/az.</div></div><div class="amt">${cur(u.gross, u.ccy, 2, { mask: true })}</div></div>`).join('') || '<p class="note">I dividendi annunciati arrivano da Alpha Vantage: imposta la chiave in Altro → Impostazioni.</p>'}</div></section>
  </div></div></div>`;
}

// ---------- Movimenti ----------
function viewMoves(f, y) {
  const items = [];
  for (const t of app.state.tx.values()) if (!t.corporate) items.push({ d: t.date, tm: t.time, type: 'trade', t });
  for (const m of app.state.mv.values()) if (['dividend', 'deposit', 'withdrawal', 'connection', 'promo'].includes(m.kind)) items.push({ d: m.valueDate || m.date, tm: m.time, type: m.kind, m });
  const years = [...new Set(items.map((i) => Number(i.d.slice(0, 4))))].sort((a, b) => b - a);
  const flt = { tutti: () => true, compravendite: (i) => i.type === 'trade', dividendi: (i) => i.type === 'dividend', versamenti: (i) => i.type === 'deposit' || i.type === 'withdrawal', costi: (i) => i.type === 'connection' }[f] || (() => true);
  const list = items.filter(flt).filter((i) => !y || i.d.startsWith(String(y))).sort((a, b) => (b.d + b.tm).localeCompare(a.d + a.tm));
  const saleBy = new Map(); for (const s of app.res.secs.values()) for (const x of s.sales) saleBy.set(x.id, x);
  let lastM = '', html = '';
  for (const i of list.slice(0, 400)) {
    const mk = i.d.slice(0, 7);
    if (mk !== lastM) { html += `</div><div class="month-h">${MESI_L[Number(mk.slice(5)) - 1]} ${mk.slice(0, 4)}</div><div class="card list" style="padding:0 14px">`; lastM = mk; }
    if (i.t) {
      const t = i.t, tk = secInfo(t.isin).ticker || t.product;
      const sale = saleBy.get(t.id);
      html += `<a href="#/t/${encodeURIComponent(t.isin)}"><div class="w"><div class="t1">${t.qty > 0 ? 'Acquisto' : 'Vendita'} ${fmt(Math.abs(t.qty), 0)} ${esc(tk)}</div><div class="t2">${dShort(t.date)} · ${cur(t.price, t.ccy)}${sale ? ' · P/L ' + eur(sale.pl, 2, { signed: true }) : ''}</div></div><div class="amt">${eur(t.total, 2)}</div></a>`;
    } else {
      const m = i.m, tk = m.isin ? (secInfo(m.isin).ticker || m.product) : '';
      const label = { dividend: 'Dividendo ' + tk, deposit: 'Versamento', withdrawal: 'Prelievo', connection: 'Canone di connessione', promo: 'Promozione DEGIRO' }[i.type];
      html += `<div class="row"><div class="w"><div class="t1">${esc(label)}</div><div class="t2">${dShort(i.d)}${i.type === 'connection' ? ' · ' + esc(m.desc.replace(/^DEGIRO /, '')) : ''}</div></div><div class="amt ${m.amount > 0 ? 'up' : ''}">${cur(m.amount, m.ccy, 2, { signed: true, mask: true })}</div></div>`;
    }
  }
  html = html.replace(/^<\/div>/, '') + (html ? '</div>' : '');
  const fs = [['tutti', 'Tutti'], ['compravendite', 'Compravendite'], ['dividendi', 'Dividendi'], ['versamenti', 'Versamenti'], ['costi', 'Canoni']];
  return `<header class="hero"><div class="top"><span class="brand">Movimenti</span>${eyeBtn()}</div>
  <div class="chips" style="margin-top:6px">${fs.map(([k, l]) => `<a class="chip ${k === f ? 'on' : ''}" href="#/movimenti?f=${k}${y ? '&y=' + y : ''}">${l}</a>`).join('')}</div>
  <div class="chips" style="margin-top:8px"><a class="chip ${!y ? 'on' : ''}" href="#/movimenti?f=${f}">Tutti gli anni</a>${years.map((x) => `<a class="chip ${x === y ? 'on' : ''}" href="#/movimenti?f=${f}&y=${x}">${x}</a>`).join('')}</div></header>
  <div class="pad wrap" style="max-width:760px">${html || '<div class="card">Nessun movimento.</div>'}</div>`;
}

// ---------- Altro ----------
function viewMore(sub) {
  const back = `<a class="back" href="#/altro">${ICON.back}Altro</a>`;
  if (sub === 'importa') return `<header class="hero">${back}<h1>Importa da DEGIRO</h1></header><div class="pad wrap" style="max-width:760px"><div class="card stack">
    <p style="margin:0;font-size:15px;line-height:1.45">Dalla piattaforma web di DEGIRO, sezione <strong>Attività</strong>, scarica in formato <strong>CSV</strong> le <strong>Transazioni</strong> e l'<strong>Estratto conto</strong>. Puoi caricare anche file che si sovrappongono: i movimenti già presenti vengono saltati.</p>
    <div class="drop" id="drop"><p>Trascina qui i due file CSV, oppure</p><label class="btn">Scegli i file<input type="file" id="files" accept=".csv,text/csv" multiple></label></div>
    <div id="imp-out">${app.importMsg || ''}</div></div></div>`;
  if (sub === 'costi') return viewCosts(back);
  if (sub === 'fisco') return viewTax(back);
  if (sub === 'impostazioni') return viewSettings(back);
  const k = M.keys();
  return `<header class="hero"><div class="top"><span class="brand">Altro</span>${eyeBtn()}</div></header>
  <div class="pad wrap" style="max-width:760px"><div class="card list" style="padding:0 14px">
    <a href="#/altro/importa"><div class="w"><div class="t1">Importa da DEGIRO</div><div class="t2">${esc(lastImportText())}</div></div><span aria-hidden="true">›</span></a>
    <a href="#/altro/fisco"><div class="w"><div class="t1">Fisco e minus</div><div class="t2">Risultato per anno, minus con scadenza, imposte stimate</div></div><span aria-hidden="true">›</span></a>
    <a href="#/altro/costi"><div class="w"><div class="t1">Costi del broker</div><div class="t2">Commissioni, cambio automatico, canoni</div></div><span aria-hidden="true">›</span></a>
    <a href="#/altro/impostazioni"><div class="w"><div class="t1">Impostazioni</div><div class="t2">${k.finnhub ? 'Prezzi attivi' : 'Manca la chiave per i prezzi'} · ${k.alphavantage ? 'dividendi attivi' : 'manca la chiave per i dividendi'} · sincronizzazione</div></div><span aria-hidden="true">›</span></a>
  </div>
  <div class="sp"></div>
  <div class="card list" style="padding:0 14px">
    <div class="row"><div class="w"><div class="t1">Backup cifrato</div><div class="t2">File da salvare su iCloud Drive</div></div><button class="btn light" id="bk">Salva</button></div>
    <div class="row"><div class="w"><div class="t1">Blocca l'app</div><div class="t2">Serve la password per riaprirla</div></div><button class="btn light" id="lock">Blocca</button></div>
  </div>
  <p class="note" style="text-align:center;margin-top:18px">The Portfolio ${VERSION} · i tuoi dati, il tuo codice<br>
  <button type="button" id="upd" class="n" style="background:none;border:0;color:var(--blue);font-size:13px;text-decoration:underline;min-height:40px;cursor:pointer">Cerca aggiornamenti</button></p></div>`;
}

function viewCosts(back) {
  const c = app.res.costs; const ys = Object.keys(c).sort().reverse();
  const tot = ys.reduce((a, y) => ({ fees: a.fees + c[y].fees, autofx: a.autofx + c[y].autofx, connection: a.connection + c[y].connection }), { fees: 0, autofx: 0, connection: 0 });
  return `<header class="hero">${back}<h1>Costi del broker</h1>
  <div class="stats"><div><div class="lbl" style="font-size:9.5px">Totale</div><div class="v">${eur(tot.fees + tot.autofx + tot.connection)}</div></div><div><div class="lbl" style="font-size:9.5px">Commissioni</div><div class="v">${eur(tot.fees)}</div></div><div><div class="lbl" style="font-size:9.5px">Cambio AutoFX</div><div class="v">${eur(tot.autofx)}</div></div></div></header>
  <div class="pad wrap" style="max-width:760px">${ys.map((y) => { const x = c[y]; const t = x.fees + x.autofx + x.connection; return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:baseline"><div class="lbl">${y}</div><strong class="n">${eur(t)}</strong></div>
  <div class="kv"><span>Commissioni su ${x.trades} operazioni</span><span>${eur(x.fees)}</span></div><div class="kv"><span>Cambio valuta automatico (0,25%)</span><span>${eur(x.autofx)}</span></div><div class="kv"><span>Canoni di connessione alle borse</span><span>${eur(x.connection)}</span></div></div>`; }).join('')}
  <p class="note" style="padding:0 6px">Le commissioni d'acquisto e di vendita entrano nel calcolo delle plusvalenze, e così il cambio automatico se l'opzione in Impostazioni è attiva. I canoni di connessione no.${app.res.promo ? ` Hai ricevuto ${eur(app.res.promo)} di promozioni DEGIRO.` : ''}</p></div>`;
}

function viewTax(back) {
  const f = app.res.fiscal; const ys = Object.keys(f).sort().reverse(); const ov = app.state.cfg.realizedOverride || {};
  const mode = app.state.cfg.taxMode || 'netto';
  return `<header class="hero">${back}<h1>Fisco e minus</h1>
  <div class="stats"><div><div class="lbl" style="font-size:9.5px">Minus da usare</div><div class="v down">${eur(app.res.minusTotal)}</div></div><div><div class="lbl" style="font-size:9.5px">Realizzato ${thisYear()}</div><div class="v ${cls((f[thisYear()] || {}).result)}">${eur((f[thisYear()] || {}).result || 0, 2, { signed: true })}</div></div><div><div class="lbl" style="font-size:9.5px">Imposte ${thisYear()}</div><div class="v">${eur(((f[thisYear()] || {}).tax || 0) + ((app.res.div[thisYear()] || { tax: {} }).tax[mode] || 0))}</div></div></div></header>
  <div class="pad wrap" style="max-width:760px">
  <div class="card"><div class="lbl">Minus da riportare</div>${app.res.minus.map((p) => `<div class="kv"><span>Dal ${p.year} · utilizzabile fino al 31/12/${p.expires}</span><strong class="down">${eur(p.left)}</strong></div>`).join('') || '<p class="note">Nessuna.</p>'}</div>
  ${ys.map((y) => { const x = f[y]; const d = app.res.div[y]; return `<div class="card"><div class="lbl">${y}</div>
    <div class="kv"><span>Plus/minus calcolate (LIFO, cambi BCE)</span><span class="${cls(x.computed)}">${eur(x.computed, 2, { signed: true })}</span></div>
    <div class="kv"><span>Risultato dichiarato</span><span><input class="n" data-ov="${y}" inputmode="decimal" aria-label="Risultato dichiarato ${y}" placeholder="come calcolato" value="${ov[y] != null ? fmt(ov[y]).replace(/\./g, '') : ''}" style="width:130px;height:36px;text-align:right;border:1px solid #b9b5aa;border-radius:4px;padding:0 8px"></span></div>
    <div class="kv"><span>Minus usate</span><span>${eur(x.used)}</span></div>
    <div class="kv"><span>Imposta su plusvalenze (quadro RT)</span><strong>${eur(x.tax)}</strong></div>
    ${d ? `<div class="kv"><span>Imposta su dividendi (quadro RM)</span><strong>${eur(d.tax[mode])}</strong></div>` : ''}</div>`; }).join('')}
  <p class="note" style="padding:0 6px">Se in dichiarazione hai riportato un importo diverso da quello calcolato (per esempio quello del rendiconto DEGIRO), scrivilo nel "Risultato dichiarato": le minus si riportano da quello. Non sono un commercialista: verifica sempre con il tuo.</p></div>`;
}

function viewSettings(back) {
  const k = M.keys(); const s = app.sync.cfg; const mode = app.state.cfg.taxMode || 'netto';
  return `<header class="hero">${back}<h1>Impostazioni</h1></header><div class="pad wrap" style="max-width:760px">
  <form class="card stack" id="f-keys"><div class="lbl">Dati di mercato</div>
    <p class="note" style="margin:0">Le chiavi sono gratuite e restano solo su questo dispositivo: vanno inserite su iPhone e su Mac.</p>
    <label class="field">Chiave Finnhub (prezzi) · finnhub.io → Get free API key<input class="small" name="finnhub" value="${esc(k.finnhub)}" autocomplete="off"></label>
    <label class="field">Chiave Alpha Vantage (dividendi e fondamentali) · alphavantage.co → Get free API key<input class="small" name="alphavantage" value="${esc(k.alphavantage)}" autocomplete="off"></label>
    <button class="btn">Salva e aggiorna</button></form>
  <div class="card stack"><div class="lbl">Imposta sui dividendi esteri</div>
    ${[['netto', 'Sul netto frontiera (consigliato)'], ['lordo', 'Sul lordo, come il rendiconto DEGIRO'], ['credito', 'Con credito della ritenuta USA (posizione contenziosa)']].map(([v, l]) => `<label class="n" style="display:flex;gap:10px;align-items:center;min-height:40px;font-size:14px"><input type="radio" name="tm" value="${v}" ${v === mode ? 'checked' : ''}> ${l}</label>`).join('')}</div>
  <div class="card stack"><div class="lbl">Costi nel calcolo delle plusvalenze</div>
    <p class="note" style="margin:0">Le commissioni d'acquisto e di vendita sono sempre incluse. Il costo del cambio automatico (AutoFX 0,25%) è un onere legato all'operazione: includerlo riduce le plusvalenze e aumenta le minus. Il rendiconto DEGIRO non lo include.</p>
    <label class="n" style="display:flex;gap:10px;align-items:center;min-height:40px;font-size:14px"><input type="checkbox" id="incfx" ${app.state.cfg.includeAutofx !== false ? 'checked' : ''}> Includi l'AutoFX nel costo fiscale</label></div>
  <div class="card stack"><div class="lbl">Sincronizzazione</div>
    <p class="note" style="margin:0">${s.url ? `Database: ${esc(s.url.replace('https://', ''))}${app.sync.loggedIn ? ' · accesso come ' + esc(s.session.email || '') : ' · accesso non effettuato'}${s.lastSync ? ' · ultima ' + new Date(s.lastSync).toLocaleString('it-IT') : ''}` : 'Non configurata: i dati restano solo su questo dispositivo.'}</p>
    ${s.url && app.sync.loggedIn ? `<button class="btn light" id="sync-now">Sincronizza ora</button>` : ''}
    <div class="err" id="sync-err" role="alert"></div>
    <details ${app.sync.loggedIn ? '' : 'open'}><summary class="n" style="font-size:13px;color:var(--blue);cursor:pointer">Configura</summary><form id="f-sync" class="stack" style="margin-top:10px">
      <label class="field">URL del progetto<input class="small" name="url" value="${esc(s.url || '')}"></label>
      <label class="field">Chiave pubblica (anon)<input class="small" name="key" value="${esc(s.key || '')}"></label>
      <label class="field">Email<input class="small" name="email" type="email" value="${esc(s.emailHint || (s.session && s.session.email) || '')}"></label>
      <label class="field">Password del database<input class="small" name="pw" type="password"></label>
      <button class="btn">Accedi e sincronizza</button>
      <p class="note">Usa lo stesso progetto e lo stesso utente di The Ledger, dopo aver eseguito lo script supabase.sql di The Portfolio.</p></form></details></div>
  </div>`;
}

function wireMore(sub) {
  if (sub === 'importa') {
    const inp = $('#files'), drop = $('#drop');
    const go = (files) => importFiles([...files]);
    inp.onchange = () => go(inp.files);
    drop.ondragover = (e) => { e.preventDefault(); drop.style.borderColor = 'var(--blue)'; };
    drop.ondragleave = () => { drop.style.borderColor = ''; };
    drop.ondrop = (e) => { e.preventDefault(); drop.style.borderColor = ''; go(e.dataTransfer.files); };
  }
  if (sub === 'impostazioni') {
    $('#f-keys').onsubmit = (e) => { e.preventDefault(); const fd = new FormData(e.target); M.setKeys({ finnhub: String(fd.get('finnhub') || '').trim(), alphavantage: String(fd.get('alphavantage') || '').trim() }); toast('Chiavi salvate'); refreshAll(true); };
    $('#incfx').onchange = async (e) => { await saveCfg({ includeAutofx: e.target.checked }); recompute(); toast(e.target.checked ? 'AutoFX incluso nel costo fiscale' : 'AutoFX escluso dal costo fiscale'); };
    document.querySelectorAll('input[name=tm]').forEach((r) => r.onchange = async () => { await saveCfg({ taxMode: r.value }); recompute(); toast('Metodo aggiornato'); });
    const sn = $('#sync-now'); if (sn) sn.onclick = async () => { sn.textContent = 'Sincronizzo…'; try { const r = await app.sync.run(app.store); await reload(); app._keepScroll = true; render(); toast(`Sincronizzato: ${r.pulled} ricevuti, ${r.pushed} inviati`); } catch (er) { sn.textContent = 'Sincronizza ora'; $('#sync-err').textContent = syncMsg(er); } };
    $('#f-sync').onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(e.target);
      try {
        app.sync.setServer(String(fd.get('url')), String(fd.get('key')));
        await app.sync.signIn(String(fd.get('email')).trim(), String(fd.get('pw')));
        const r = await app.sync.run(app.store); await reload(); render(); toast(`Sincronizzato: ${r.pulled} ricevuti, ${r.pushed} inviati`);
      } catch (er) { $('#sync-err').textContent = syncMsg(er); }
    };
  }
  if (sub === 'fisco') {
    document.querySelectorAll('[data-ov]').forEach((i) => i.onchange = async () => {
      const y = i.dataset.ov; const ov = { ...(app.state.cfg.realizedOverride || {}) };
      const v = i.value.trim(); if (!v) delete ov[y]; else ov[y] = parseFloat(v.replace(/\./g, '').replace(',', '.').replace('−', '-'));
      await saveCfg({ realizedOverride: ov }); recompute(); app._keepScroll = true; render();
    });
  }
  if (!sub) {
    $('#bk').onclick = async () => {
      const data = await app.store.exportBackup();
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `the-portfolio-backup-${M.today()}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    // Scarica subito l'ultima versione dell'app (i dati non vengono toccati).
    $('#upd').onclick = async () => {
      $('#upd').textContent = 'Aggiorno…';
      try {
        const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
        if (reg) await reg.update();
        if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
      } catch {}
      location.reload();
    };
    $('#lock').onclick = () => { app.store.lock(); app.state = null; renderLock(); };
  }
}

// Messaggi d'errore della sincronizzazione, in italiano e con il rimedio.
function syncMsg(er) {
  const m = String(er && er.message || er);
  if (/invalid login|invalid_grant|credentials/i.test(m)) return 'Email o password del database non corrette. Sono quelle con cui accedi al database in The Ledger, non la password dell\'archivio.';
  if (/email not confirmed/i.test(m)) return 'L\'email non è ancora confermata in Supabase.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Il database non risponde: controlla l\'URL del progetto e la connessione.';
  if (/Invalid API key|No API key/i.test(m)) return 'La chiave pubblica (anon) non è corretta: copiala da Supabase → Project Settings → API.';
  return m;
}
async function importFiles(files) {
  const out = $('#imp-out'); app.importMsg = ''; out.innerHTML = '<p class="note">Leggo i file…</p>';
  const lines = [];
  let addedTx = 0, addedMv = 0;
  for (const f of files) {
    try {
      const text = await f.text();
      const kind = detectKind(parseCSV(text.slice(0, 2000)));
      if (kind === 'transactions') {
        const items = parseTransactions(text); const fresh = items.filter((t) => !app.state.tx.has(t.id));
        await app.store.putMany(fresh.map((t) => ['tx:' + t.id, t])); fresh.forEach((t) => app.state.tx.set(t.id, t)); addedTx += fresh.length;
        lines.push(`<div class="kv"><span>${esc(f.name)} · Transazioni</span><span>${fresh.length} nuove, ${items.length - fresh.length} già presenti</span></div>`);
      } else if (kind === 'account') {
        const items = parseAccount(text); const fresh = items.filter((m) => !app.state.mv.has(m.id));
        await app.store.putMany(fresh.map((m) => ['mv:' + m.id, m])); fresh.forEach((m) => app.state.mv.set(m.id, m)); addedMv += fresh.length;
        lines.push(`<div class="kv"><span>${esc(f.name)} · Estratto conto</span><span>${fresh.length} nuovi, ${items.length - fresh.length} già presenti</span></div>`);
      } else lines.push(`<div class="kv"><span>${esc(f.name)}</span><span class="down">non riconosciuto</span></div>`);
    } catch (er) { lines.push(`<div class="kv"><span>${esc(f.name)}</span><span class="down">${esc(er.message)}</span></div>`); }
  }
  recompute();
  app.importMsg = lines.join('') + `<p class="note">${addedTx + addedMv ? 'Fatto. ' : ''}Posizioni aperte: ${app.res.positions.length}. ${Object.keys(app.res.realized).sort().map((y) => `Risultato ${y}: ${eur(app.res.realized[y].pl, 2, { signed: true, mask: false })}`).join(' · ')}</p><a class="btn block" href="#/">Vai al portafoglio</a>`;
  const o2 = $("#imp-out"); if (o2) o2.innerHTML = app.importMsg;
  syncSoon();
  if (addedTx + addedMv) refreshAll();
}

boot().catch((e) => { $('#root').innerHTML = `<div class="gate"><h1>Errore</h1><p>${esc(e.message)}</p></div>`; });
