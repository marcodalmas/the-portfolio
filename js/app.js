// app.js — The Portfolio: interfaccia.
import { Store, readLedgerMeta, decryptJSON, readLedgerRecord } from './store.js';
import { Sync, ledgerSyncConfig } from './sync.js';
import { parseTransactions, parseAccount, parseCSV, detectKind } from './degiro.js';
import { compute, valuate, simulateSale, TAX } from './engine.js';
import * as M from './market.js';
import { KNOWN } from './known.js';
import { buildHistory, periodReturn, xirr, twr } from './history.js';
import { sparkline, treemap, lineChart, wireCharts, barsH, pairedBars, rangeBar, barChart, donut, PALETTE, C } from './charts.js';
import { bigInvestors } from './bigview.js';

const VERSION = '2.6.0';
const app = { store: new Store(), sync: new Sync(), state: null, res: null, val: null, hide: localStorage.getItem('tp.hide') === '1', busy: false, lastUpdate: null };
// Tutte le sincronizzazioni passano da qui: durante il cambio password si fermano, e se la password
// è stata cambiata su un altro dispositivo si chiede quella nuova.
const runSyncRaw = app.sync.run.bind(app.sync);
app.syncCount = 0;
app.sync.run = async (store) => {
  if (app.rekeying) return { pulled: 0, pushed: 0 };
  app.syncCount++;
  try { return await runSyncRaw(store); }
  catch (e) { if (e.code === 'rekeyed' && app.store.key) renderRekey(e.rmeta, app.store.key); throw e; }
  finally { app.syncCount--; }
};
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
const pct = (v, d = 2, signed = true) => (v == null || !Number.isFinite(v) ? '—' : (signed ? (v > 0.00005 ? '+' : v < -0.00005 ? '−' : '') : '') + fmt(Math.abs(v) * 100, d) + '%');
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

function undoToast(msg, undo, ms = 6000) {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status');
  t.innerHTML = `<span></span><button type="button">Annulla</button>`;
  t.firstChild.textContent = msg;
  t.querySelector('button').onclick = () => { t.remove(); undo(); };
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}

const ICON = {
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg>',
  div: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></svg>',
  moves: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 7h13M7 7l3-3M7 7l3 3M17 17H4M17 17l-3-3M17 17l-3 3"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>',
  opp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>',
  big: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l9-5 9 5H3zM5 9v8M10 9v8M14 9v8M19 9v8M3 20h18"/></svg>',
  trash: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  info: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
  expand: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>',
  eye: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/></svg>',
  refresh: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>',
  edit: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>',
  filter: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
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
    <div class="ct">Usa l'archivio di The Ledger</div>
    <p style="margin:0;font-size:15px">Ho trovato The Ledger su questo dispositivo. Inserisci la sua password: userai la stessa per entrambe le app.${lsync && lsync.url ? ' Per la sincronizzazione poi ti basterà accedere da Altro → Impostazioni.' : ''}</p>
    <label class="field">Password di The Ledger<input type="password" id="pw" autocomplete="current-password" required></label>
    <button class="btn block">Apri</button><div class="err" id="err"></div></form>` : `
  <form class="card stack" id="f-remote">
    <div class="ct">Usa l'archivio di The Ledger</div>
    <p style="margin:0;font-size:15px">Inserisci i dati del database Supabase di The Ledger (Altro → Database e sincronizzazione) e la password dell'archivio.</p>
    <label class="field">URL del progetto<input class="small" id="url" required placeholder="https://xxxx.supabase.co"></label>
    <label class="field">Chiave pubblica (anon)<input class="small" id="key" required></label>
    <label class="field">Email<input class="small" id="email" type="email" required autocomplete="username"></label>
    <label class="field">Password del database<input class="small" id="dbpw" type="password" required></label>
    <label class="field">Password dell'archivio<input id="pw" type="password" required autocomplete="current-password"></label>
    <button class="btn block">Collega</button><div class="err" id="err"></div></form>`}
  <div class="sp"></div>
  <form class="card stack" id="f-new">
    <div class="ct">Oppure un archivio nuovo</div>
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
    const pw = $('#pw').value;
    try { await app.store.unlock(pw); await enter(); }
    catch (er) {
      try {
        const lm = await app.store.getMeta();
        // 1) Password di The Portfolio cambiata su un altro dispositivo
        if (app.sync.configured && app.sync.loggedIn) {
          const rm = await app.sync.remoteMeta();
          if (rm && lm && rm.salt !== lm.salt && (rm.prev || []).includes(lm.salt)) { await app.store.keyFor(rm, pw); renderRekey(rm, null, pw); return; }
        }
        // 2) Password di The Ledger cambiata: The Portfolio va allineato
        const led = await ledgerMetaAny();
        if (led && lm && led.salt !== lm.salt && (led.prev || []).includes(lm.salt)) { await app.store.keyFor(led, pw); renderAlign(led, pw); return; }
      } catch {}
      $('#err').textContent = er.message;
    }
  };
}

// ---------- Cambio password ----------
// Parametri dell'archivio di The Ledger: dal database se collegato (più aggiornati), altrimenti da questo dispositivo.
async function ledgerMetaAny() {
  let m = null;
  if (app.sync.configured && app.sync.loggedIn) { try { m = await app.sync.ledgerMeta(); } catch {} }
  return m || (await readLedgerMeta());
}
const pwErr = (ex) => (ex && ex.message && ex.message.startsWith('Password errata') ? 'La password non è corretta.' : (ex && ex.message) || String(ex));

// Ricifra l'archivio e lo carica sul database in un'unica richiesta; se qualcosa non va, non cambia nulla.
async function doRekey(oldPw, newPw, given) {
  clearTimeout(syncTimer); app.rekeying = true;
  while (app.syncCount > 0) await new Promise((r) => setTimeout(r, 200));
  try {
    const online = app.sync.configured && app.sync.loggedIn;
    if (online) { try { await runSyncRaw(app.store); } catch (ex) { if (ex.code !== 'rekeyed') throw new Error('Prima del cambio devo allineare il database, ma non ci riesco: ' + syncMsg(ex) + ' Riprova quando sei connesso.'); throw ex; } }
    const p = await app.store.prepareRekey(oldPw, newPw, given);
    if (online) { try { await app.sync.pushRekey(p.records, p.meta); } catch (ex) { throw new Error('Cambio non riuscito, la password resta quella di prima. ' + syncMsg(ex)); } }
    await app.store.commitRekey(p, !online);
    return online;
  } finally { app.rekeying = false; }
}

async function renderChangePw() {
  const pm = await app.store.getMeta(), led = await ledgerMetaAny();
  const shared = led && pm && led.salt === pm.salt;
  const align = led && pm && led.salt !== pm.salt && (led.prev || []).includes(pm.salt);
  if (shared) {
    gate(`<h1>Cambia password</h1><div class="card stack"><p>The Portfolio usa la stessa password di The Ledger. Cambiala in The Ledger (Altro → Sicurezza → Cambia password), poi torna qui: The Portfolio ti proporrà di allinearsi alla nuova password.</p>
      <button class="btn block" id="back">Torna all'app</button></div>`);
    $('#back').onclick = () => enter();
    return;
  }
  if (align) return renderAlign(led, '', true);
  gate(`<h1>Cambia password</h1><form class="card stack" id="f">
    <p class="note">La password cifra tutto l'archivio: qui, sugli altri dispositivi e nel database. Gli altri dispositivi la chiederanno alla prima sincronizzazione. Se la dimentichi i dati non si possono recuperare: conviene salvare prima un backup.</p>
    <label class="field">Password attuale<input type="password" id="a" autocomplete="current-password" required></label>
    <label class="field">Nuova password (almeno 8 caratteri)<input type="password" id="b" autocomplete="new-password" required></label>
    <label class="field">Ripeti la nuova password<input type="password" id="c" autocomplete="new-password" required></label>
    <button class="btn block" id="go">Cambia password</button><button type="button" class="btn light block" id="back">Annulla</button><div class="err" id="err"></div></form>`);
  $('#back').onclick = () => enter();
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const a = $('#a').value, b = $('#b').value, c = $('#c').value, er = $('#err'); er.textContent = '';
    if (b.length < 8) return (er.textContent = 'La nuova password deve avere almeno 8 caratteri.');
    if (b !== c) return (er.textContent = 'Le due nuove password non coincidono.');
    if (a === b) return (er.textContent = 'La nuova password è uguale a quella attuale.');
    $('#go').disabled = true; $('#go').textContent = 'Cambio in corso…';
    try { const online = await doRekey(a, b); await enter(); toast(online ? 'Password cambiata. Gli altri dispositivi la chiederanno alla prossima apertura. Salva un nuovo backup.' : 'Password cambiata. Salva un nuovo backup.', 6000); }
    catch (ex) { er.textContent = pwErr(ex); $('#go').disabled = false; $('#go').textContent = 'Cambia password'; }
  };
}

// La password di The Ledger è cambiata: The Portfolio passa alla stessa password.
function renderAlign(led, typed = '', fromSettings = false) {
  gate(`<h1>Allinea la password</h1><form class="card stack" id="f">
    <p>La password di The Ledger è cambiata. Per usare la stessa password anche in The Portfolio inserisci quella nuova e quella di prima: l'archivio verrà ricifrato e gli altri dispositivi la chiederanno alla prima sincronizzazione.</p>
    <label class="field">Nuova password (quella di The Ledger)<input type="password" id="b" autocomplete="current-password" value="${esc(typed)}" required></label>
    <label class="field">Password di prima<input type="password" id="a" autocomplete="off" required></label>
    <button class="btn block" id="go">Allinea</button>${fromSettings ? '<button type="button" class="btn light block" id="back">Annulla</button>' : ''}<div class="err" id="err"></div></form>`);
  if ($('#back')) $('#back').onclick = () => enter();
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const er = $('#err'); er.textContent = '';
    let key; try { key = await app.store.keyFor(led, $('#b').value); } catch { er.textContent = 'La nuova password non corrisponde a quella di The Ledger.'; return; }
    $('#go').disabled = true; $('#go').textContent = 'Allineo…';
    try { await doRekey($('#a').value, null, { meta: led, key }); await enter(); toast('Password allineata a The Ledger. Salva un nuovo backup.', 5000); }
    catch (ex) { er.textContent = ex.message && ex.message.startsWith('Password errata') ? 'La password di prima non è corretta.' : pwErr(ex); $('#go').disabled = false; $('#go').textContent = 'Allinea'; }
  };
}

// La password di The Portfolio è stata cambiata su un altro dispositivo: chiede la nuova e aggiorna la copia locale.
function renderRekey(rmeta, oldKey, typed = '') {
  gate(`<h1>Nuova password</h1><form class="card stack" id="f">
    <p>La password dell'archivio è stata cambiata su un altro dispositivo. Inserisci la nuova password per aggiornare anche questo.</p>
    <label class="field">Nuova password<input type="password" id="np" autocomplete="current-password" value="${esc(typed)}" required></label>
    ${oldKey ? '' : '<label class="field">Password di prima<input type="password" id="op" autocomplete="off"></label><p class="note">Serve per conservare le modifiche fatte qui e non ancora sincronizzate. Se non la ricordi lascia vuoto: i dati verranno riscaricati dal database.</p>'}
    <button class="btn block">Aggiorna</button><div class="err" id="err"></div></form>`);
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const er = $('#err'); er.textContent = '';
    try {
      let k = oldKey;
      if (!k) {
        const op = $('#op').value;
        if (op) { try { k = await app.store.keyFor(await app.store.getMeta(), op); } catch { throw new Error('La password di prima non è corretta.'); } }
        else { const n = (await app.store.counts()).dirty; if (n && !confirm(`${n} modifiche fatte su questo dispositivo non sono ancora sincronizzate e andranno perse. Continuare?`)) return; }
      }
      try { await app.store.adoptRekey(rmeta, $('#np').value, k); } catch { throw new Error('La nuova password non è corretta.'); }
      app.sync.resetCursor(); await enter(); toast('Archivio aggiornato con la nuova password');
    } catch (ex) { er.textContent = ex.message; }
  };
}

async function enter() {
  await reload();
  window.onhashchange = onNav; window.history.scrollRestoration = 'manual'; markNav();
  document.addEventListener('click', (e) => { app._back = !!e.target.closest?.('a.back'); }, true);
  render();
  refreshAll();
}

const BI = bigInvestors({ app, M, $, esc, fmt, cur, pct, clsP, dShort, ICON, toast, undoToast, syncSoon, render, softRender, barChart, cw, openSheet, saveCfg, parseNum: (x) => parseNum(x) });

async function reload() {
  app.state = await app.store.loadState(); BI.reset();
  // Chiavi dei dati di mercato: salvate anche nell'archivio cifrato, così arrivano su tutti i dispositivi.
  const k = app.state.cfg.apiKeys, loc = M.keys();
  if (k && ((k.finnhub && !loc.finnhub) || (k.alphavantage && !loc.alphavantage))) M.setKeys({ finnhub: loc.finnhub || k.finnhub || '', alphavantage: loc.alphavantage || k.alphavantage || '' });
  else if (!k && (loc.finnhub || loc.alphavantage)) saveCfg({ apiKeys: loc }).catch(() => {});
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
  app.val = valuate(app.res, quotes, (c) => M.fxNow(c) || 1, (c) => M.fxPrev(c));
  app.cash = cashNow();
  app.histCache = null;
  feedSoon();
}

// ---------- Collegamento con The Ledger ----------
// The Portfolio pubblica, cifrati nel proprio archivio, i dati che servono al bilancio di The Ledger:
// - «feed:ledger»: dividendi e ritenute, vendite con plus/minusvalenza (LIFO), imposte maturate, costi del broker, interessi, versamenti;
// - «val:AAAA-MM-GG»: valore di mercato dei titoli, costo e liquidità sul conto, uno al giorno (solo con tutti i prezzi aggiornati).
// The Ledger li legge e basta: qui non cambia nulla del funzionamento di The Portfolio.
let feedTimer;
function feedSoon() { clearTimeout(feedTimer); feedTimer = setTimeout(() => writeLedgerFeed().catch(() => {}), 1200); }
const c2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
function eurOfMv(m) { const d = m.valueDate || m.date; return m.ccy === 'EUR' || !m.ccy ? m.amount : m.amount / (M.fx(m.ccy, d) || M.fxLatest(m.ccy) || 1); }
function ledgerFeed() {
  const ev = [];
  for (const m of app.state.mv.values()) {
    const d = m.valueDate || m.date;
    if (m.kind === 'dividend') { const x = divInfo(m); ev.push({ d, k: 'div', isin: m.isin, n: m.product, gross: c2(x.grossEur), wh: c2(x.whEur), fx: c2(x.fxCost) }); }
    else if (m.kind === 'connection') ev.push({ d: m.date, k: 'fee', n: 'Costi di connessione DEGIRO', amt: c2(-eurOfMv(m)) });
    else if (m.kind === 'interest' || m.kind === 'promo') ev.push({ d: m.date, k: 'int', n: m.kind === 'promo' ? 'Promozione DEGIRO' : 'Interessi DEGIRO', amt: c2(eurOfMv(m)) });
    else if (m.kind === 'deposit' || m.kind === 'withdrawal') ev.push({ d: m.date, k: 'dep', amt: c2(eurOfMv(m)) });
  }
  for (const y of Object.keys(app.res.realized)) for (const x of app.res.realized[y].items) ev.push({ d: x.date, k: 'sale', isin: x.isin, n: x.name, qty: x.qty, pl: c2(x.pl) });
  if (app.state.cfg.includeAutofx === false) for (const t of app.state.tx.values()) if (t.autofx) ev.push({ d: t.date, k: 'fee', n: 'Costo del cambio (AutoFX)', amt: c2(-t.autofx) });
  // Imposte italiane che maturano (regime dichiarativo, si pagano l'anno dopo): sulle plusvalenze, dopo le minusvalenze
  // compensabili, vendita per vendita; sui dividendi con il metodo scelto in Impostazioni.
  const today = M.today();
  for (const [y, f] of Object.entries(app.res.fiscal)) {
    const items = app.res.realized[y] ? [...app.res.realized[y].items].sort((a, b) => a.date.localeCompare(b.date)) : [];
    let cum = 0, prev = 0, last = null;
    for (const x of items) {
      cum += x.pl;
      const t = c2(Math.max(0, cum - f.poolBefore) * TAX);
      if (t !== prev) ev.push({ d: x.date, k: 'tax', y: Number(y), t: 'plus', isin: x.isin, n: x.name, amt: c2(t - prev) });
      prev = t; last = x.date;
    }
    const diff = c2(f.tax - prev); // risultato dell'anno corretto a mano
    if (Math.abs(diff) >= 0.01) ev.push({ d: last || (y + '-12-31' < today ? y + '-12-31' : today), k: 'tax', y: Number(y), t: 'plus', n: 'Risultato dell\'anno corretto a mano', amt: diff });
  }
  for (const m of app.state.mv.values()) {
    if (m.kind !== 'dividend') continue;
    const x = divInfo(m), amt = c2(x.tax);
    if (amt) ev.push({ d: x.d, k: 'tax', y: Number(x.d.slice(0, 4)), t: 'div', isin: m.isin, n: m.product, amt });
  }
  ev.sort((a, b) => a.d.localeCompare(b.d) || a.k.localeCompare(b.k) || String(a.isin || '').localeCompare(String(b.isin || '')));
  return ev;
}
// Chiusura definitiva di un titolo: se l'ultimo prezzo è di un giorno già passato è la chiusura di quel giorno;
// se è di oggi (borsa aperta o appena chiusa) si usa la chiusura del giorno di borsa precedente.
function prevBusinessDay(d) { let x = M.addDays(d, -1); for (let i = 0; i < 4; i++) { const w = new Date(x + 'T12:00:00Z').getUTCDay(); if (w !== 0 && w !== 6) break; x = M.addDays(x, -1); } return x; }
function closingSnapshot() {
  const today = M.today(), q = M.getQuotes();
  const closes = [];
  for (const p of app.res.positions) {
    const x = p.ticker && q[p.ticker];
    if (!x || !x.price) return null; // manca un prezzo: niente valutazione
    const qd = x.t ? new Date(x.t).toISOString().slice(0, 10) : today;
    if (qd < today) closes.push({ isin: p.isin, d: qd, price: x.price });
    else if (x.prevClose) closes.push({ isin: p.isin, d: prevBusinessDay(qd), price: x.prevClose });
    else return null;
  }
  if (!closes.length) return null;
  const d = closes.map((c) => c.d).sort().pop();
  // Posizioni, costo e liquidità alla data della chiusura (esclusi acquisti, vendite e movimenti successivi).
  const st = app.state;
  const res = compute({ trades: [...st.tx.values()].filter((t) => t.date <= d), cash: [...st.mv.values()].filter((m) => (m.valueDate || m.date) <= d) },
    { fx: M.fx, realizedOverride: st.cfg.realizedOverride || {}, includeAutofx: st.cfg.includeAutofx !== false });
  const rate = (ccy) => (ccy === 'EUR' || !ccy ? 1 : M.fx(ccy, d) || M.fxLatest(ccy) || 1);
  let sec = 0, cost = 0;
  for (const p of res.positions) {
    const c = closes.find((x) => x.isin === p.isin);
    if (!c) return null;
    sec += p.qty * c.price / rate(p.ccy); cost += p.costEur;
  }
  const bal = {};
  for (const m of st.mv.values()) { if (m.kind === 'sweep' || !m.ccy || !m.amount || m.date > d) continue; bal[m.ccy] = (bal[m.ccy] || 0) + m.amount; }
  let cash = 0; for (const [c, v] of Object.entries(bal)) cash += v / rate(c);
  // Imposta in più se quel giorno avessi venduto tutto: 26% del guadagno, dopo le minusvalenze compensabili.
  const f = res.fiscal[d.slice(0, 4)] || { result: 0, poolBefore: res.minusTotal };
  const taxable = (r) => Math.max(0, r - f.poolBefore);
  const lat = Math.max(0, (taxable(f.result + sec - cost) - taxable(f.result)) * TAX);
  return { d, sec: c2(sec), cost: c2(cost), cash: c2(Math.abs(cash) < 0.005 ? 0 : cash), lat: c2(lat) };
}
async function writeLedgerFeed() {
  if (!app.store.key || !app.res || !app.state) return;
  let wrote = false;
  const events = ledgerFeed();
  const sig = JSON.stringify(events);
  if (app._feedSig === undefined) { try { const r = await app.store.rawGet('feed:ledger'); app._feedSig = r && !r.deleted ? JSON.stringify((await decryptJSON(app.store.key, r.iv, r.ct)).events) : null; } catch { app._feedSig = null; } }
  if (sig !== app._feedSig) { await app.store.put('feed:ledger', { v: 1, at: Date.now(), events }); app._feedSig = sig; wrote = true; }
  // Valutazione a fine giornata: prezzi di chiusura dell'ultimo giorno di borsa concluso, mai quelli della giornata in corso.
  const snap = app.quotesFresh ? closingSnapshot() : null;
  if (snap) {
    const ssig = JSON.stringify(snap);
    if (ssig !== app._valSig) { await app.store.put('val:' + snap.d, { ...snap, at: Date.now() }); app._valSig = ssig; wrote = true; }
  }
  if (wrote) syncSoon();
}

// Aggiorna cambi, quotazioni, dividendi annunciati e, se configurata, la sincronizzazione.
// Liquidità disponibile per investimenti, calcolata da The Ledger (record «pub:liquidita»): conto corrente e contanti,
// meno carte da addebitare, versamenti al broker non ancora importati e scorta di sicurezza. Qui si aggiunge la liquidità su DEGIRO.
async function loadLedgerLiquidity() {
  const cands = [];
  try { const r = await readLedgerRecord('pub:liquidita'); if (r) cands.push(r); } catch {}
  if (app.sync.configured && app.sync.loggedIn) {
    try { const rows = await app.sync._rest('records?id=eq.pub%3Aliquidita&select=id,updated,deleted,iv,ct'); if (rows && rows[0]) cands.push({ ...rows[0], updated: Number(rows[0].updated) }); } catch {}
  }
  const best = cands.filter((r) => !r.deleted).sort((a, b) => b.updated - a.updated)[0];
  if (!best) return;
  try { app.ledgerLiq = await decryptJSON(app.store.key, best.iv, best.ct); } catch {}
}
function availableToInvest() {
  const l = app.ledgerLiq;
  if (!l || !l.scorta) return null;
  return (l.liquidita - l.carte - (l.pending || 0) - l.scorta) / 100 + (app.cash || 0);
}
// Liquidità disponibile contro quella che serve a portare ogni titolo del budget al previsto.
// Poi lo stesso conto vendendo quello che eccede il piano: la parte oltre il previsto e i titoli fuori dal budget.
// L'eccedenza nel budget è al costo, ma qui conta l'incasso: la si riporta al valore di oggi in proporzione.
function sellable(rows) {
  const over = rows.filter((x) => x.delta < -0.5 && x.c.invested > 0).map((x) => ({ tk: x.o.ticker, eur: -x.delta * (x.c.value != null ? x.c.value / x.c.invested : 1) }));
  const out = app.res.positions.filter((p) => !p.ticker || !inBudget(p.ticker)).map((p) => { const r = app.val.rows.find((x) => x.isin === p.isin); return { tk: p.ticker || (r && r.short) || p.name, eur: r && r.mv != null ? r.mv : p.costEur }; });
  return { over, out };
}
const listIt = (l) => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`;
function liquidityBlock(rows) {
  const have = availableToInvest(); if (have == null) return '';
  const need = rows.reduce((s, x) => s + Math.max(0, x.delta), 0), gap = have - need, S = sellable(rows), sum = (l) => l.reduce((s, x) => s + x.eur, 0), names = (l) => esc(listIt(l.map((x) => x.tk)));
  const row = (l, v, sub = '', c = '') => `<div class="${c}"><span>${l}${sub ? `<small>${sub}</small>` : ''}</span><strong>${v}</strong></div>`;
  const tot = (v, end) => row(`Liquidità ${v < 0 ? 'mancante' : 'in avanzo'}${end}`, eur(v, 0, { signed: true }), '', 'tot');
  let h = row('Disponibile per investimenti', eur(have, 0, { signed: have < 0 }), `Oltre la scorta di ${eur(app.ledgerLiq.scorta / 100, 0)} (The Ledger)`);
  if (need > 0.5) {
    h += row('Da investire per completare il budget', eur(need, 0)) + tot(gap, '');
    if (rows.length && gap < 0 && S.over.length + S.out.length) h += `<div class="sep"></div>`
      + (S.over.length ? row('Eccedenze sul previsto', eur(sum(S.over), 0, { signed: true }), names(S.over)) : '')
      + (S.out.length ? row('Titoli fuori dal budget', eur(sum(S.out), 0, { signed: true }), names(S.out)) : '')
      + tot(gap + sum(S.over) + sum(S.out), ' vendendoli');
  }
  return `<div class="liq n">${h}</div>`;
}

async function refreshAll(manual) {
  if (app.busy) return; app.busy = true; renderStatus('Aggiorno…');
  try {
    if (app.sync.configured && app.sync.loggedIn) {
      try { const r = await app.sync.run(app.store); if (r.pulled) await reload(); } catch (er) { if (manual) toast('Sincronizzazione: ' + er.message, 4000); }
    }
    await loadLedgerLiquidity();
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
    await M.updateLiveFx(['USD']).catch(() => {});
    const r = await M.updateQuotes(syms);
    if (r.ok) app.quotesFresh = true;
    if (!r.ok && manual) toast('Per i prezzi aggiornati serve la chiave Finnhub (Altro → Impostazioni).', 4000);
    app.lastUpdate = Date.now();
    recompute(); render();
    backgroundUpdates(syms);
  } finally { app.busy = false; renderStatus(); }
}

// Aggiornamenti lenti in sottofondo: quotazioni della watchlist, dati di base, fondamentali e storico prezzi.
let bgRunning = false;
async function backgroundUpdates(held) {
  if (bgRunning) return; bgRunning = true;
  const opps = [...app.state.opp.keys()];
  const refresh = () => { recompute(); softRender(); };
  try {
    const finn = (async () => {
      await M.updateQuotes(['SPY', ...opps.filter((t) => !held.includes(t))]); refresh();
      await M.updateMetrics([...held, ...opps], refresh);
    })().catch(() => {});
    const alpha = (async () => {
      await M.updateBench(); refresh();
      await M.updateFundamentals(held, refresh);
      await M.updateHistory(held, pastTickers(), refresh, opps);
      await M.updateReturns([...app.state.opp.values()].sort((a, b) => (b.budget ? 1 : 0) - (a.budget ? 1 : 0)).map((o) => o.ticker).filter((t) => !held.includes(t)), refresh);
    })().catch(() => {});
    await Promise.all([finn, alpha]);
    await BI.tick().catch(() => {});
  } finally { bgRunning = false; }
}
// Ridisegna senza disturbare: non mentre stai scrivendo in un campo, e senza spostare la pagina.
function softRender() {
  const a = document.activeElement;
  if (a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName)) return;
  if (document.querySelector('details[open] form')) return;
  app._keepScroll = true; render();
}
function pastTickers() {
  const held = new Set(app.res.positions.map((p) => p.isin));
  const out = new Set();
  for (const t of app.state.tx.values()) if (!held.has(t.isin)) { const tk = secInfo(t.isin).ticker; if (tk) out.add(tk); }
  return [...out];
}
function history() {
  if (app.histCache) return app.histCache;
  const q = M.getQuotes();
  app.histCache = buildHistory({
    trades: [...app.state.tx.values()], cash: [...app.state.mv.values()],
    symOf: (isin) => secInfo(isin).ticker || null, series: (t) => M.getSeries(t), fx: (c, d) => (d >= M.today() ? M.fxNow(c) : M.fx(c, d) || M.fxLatest(c)),
    nowQuote: (isin) => { const t = secInfo(isin).ticker; return t && q[t] ? q[t].price : null; }, today: M.today(), includeAutofx: app.state.cfg.includeAutofx !== false,
  });
  return app.histCache;
}
// Larghezza utile per i grafici, in pixel.
function cw(frac = 1) {
  const vw = window.innerWidth;
  if (vw < 900) return vw - 36;
  const main = Math.min(1120, vw - 232 - 80);
  return Math.floor(frac < 1 ? (main - 56) * frac : main);
}
const kfmt = (v) => (app.hide ? '' : Math.abs(v) >= 1000 ? fmt(v / 1000, Math.abs(v) < 10000 && v % 1000 ? 1 : 0) + 'k' : fmt(v, 0));
const parseNum = (x) => { const v = parseFloat(String(x ?? '').trim().replace(/\./g, '').replace(',', '.').replace('−', '-')); return Number.isFinite(v) ? v : null; };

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
const NAV = [['#/', 'Portafoglio', 'chart'], ['#/opportunita', 'Opportunità', 'opp'], ['#/investitori', 'Big Investors', 'big'], ['#/dividendi', 'Dividendi', 'div'], ['#/movimenti', 'Movimenti', 'moves'], ['#/altro', 'Altro', 'more']];
function shell(active, content) {
  const nav = (cl) => NAV.map(([h, l, i]) => `<a href="${h}" class="${active === h ? 'on' : ''}"${active === h ? ' aria-current="page"' : ''}>${ICON[i]}${l}${i === 'big' && app.state.inp.size ? `<b class="nav-n" aria-label="${app.state.inp.size} da confermare">${app.state.inp.size}</b>` : ''}</a>`).join('');
  return `<div class="shell">
  <aside class="side"><span class="brand">The Portfolio</span><nav aria-label="Sezioni">${nav()}</nav>
  <div class="foot" id="sidefoot"></div></aside>
  <main class="main">${content}</main>
  <nav class="tabbar" aria-label="Sezioni">${nav()}</nav></div>`;
}
function eyeBtn() { return `<button type="button" class="iconbtn" id="eye" aria-pressed="${app.hide}" aria-label="${app.hide ? 'Mostra gli importi' : 'Nascondi gli importi'}">${app.hide ? ICON.eyeOff : ICON.eye}</button>`; }
function statusText() {
  const t = app.lastUpdate ? new Date(app.lastUpdate).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '—';
  const fx = M.fxNow('USD');
  return `${t}${fx ? ' · €/$ ' + fmt(fx, 4) + (M.fxIsLive('USD') ? '' : ' BCE') : ''}`;
}
function renderStatus(txt) {
  const el = $('#status'); if (el) el.textContent = txt || statusText();
  const f = $('#sidefoot'); if (f) f.innerHTML = `Prezzi: ${esc(txt || statusText())}<br>${lastImportText()}`;
}
function lastImportText() {
  const ds = [...app.state.mv.values()].map((m) => m.date).sort();
  return ds.length ? 'Ultimo movimento importato: ' + dShort(ds[ds.length - 1]) : 'Nessun import ancora';
}
function wire() {
  const e = $('#eye'); if (e) e.onclick = () => { app.hide = !app.hide; localStorage.setItem('tp.hide', app.hide ? '1' : '0'); app._keepScroll = true; render(); };
  const r = $('#refresh'); if (r) r.onclick = () => refreshAll(true);
  document.querySelectorAll('[data-avretry]').forEach((b) => b.onclick = () => { M.avReset(); b.textContent = 'Riprovo…'; bgRunning = false; backgroundUpdates(app.res.positions.map((p) => p.ticker).filter(Boolean)); setTimeout(() => softRender(), 20000); });
  document.querySelectorAll('#root [data-period]').forEach((b) => b.onclick = () => { app.period = b.dataset.period; app._keepScroll = true; render(); });
  document.querySelectorAll('#root [data-expand]').forEach((b) => b.onclick = () => openFull(b.dataset.expand, b.dataset.arg));
  document.querySelectorAll('#root [data-info]').forEach((b) => b.onclick = () => openSheet((INFO[b.dataset.info] || (() => ''))()));
  wireCharts();
  renderStatus();
}

// Una pagina nuova si apre dall'inizio; tornando indietro si ritrova il punto in cui si era.
// Se cambiano solo i filtri (stesso indirizzo prima del «?») la pagina resta ferma.
const navPos = {};
const navPath = () => (location.hash || '#/').split('?')[0];
const navSec = () => new URLSearchParams((location.hash.split('?')[1]) || '').get('v') || '';
function markNav() { app._nav = navPath(); app._navSec = navSec(); if (!window.history.state?.tp) window.history.replaceState({ tp: 1 }, ''); }
function onNav() {
  const from = app._nav, to = navPath(), y = window.scrollY, back = app._back || !!window.history.state?.tp;
  if (from) navPos[from] = y;
  const sec = $('.subnav.stuck') && to === from && navSec() !== app._navSec;
  app._back = false; render(); markNav();
  let same = y; if (sec) { const s = $('.subnav'); if (s) same = Math.min(y, s.previousElementSibling.getBoundingClientRect().bottom + parseFloat(getComputedStyle(s).marginTop) + window.scrollY - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hb')) || 0)); }
  window.scrollTo(0, to === from ? same : back ? navPos[to] || 0 : 0);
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
  else if (parts[0] === 'rendimenti') html = viewReturns();
  else if (parts[0] === 'opportunita') { active = '#/opportunita'; html = parts[1] === 'pesi' ? viewWeights() : parts[1] === 'titoli' ? viewPick() : parts[1] ? viewOppDetail(decodeURIComponent(parts[1])) : viewOpps(params.get('f') || 'tutte', params.get('o') || 'sconto'); }
  else if (parts[0] === 'investitori') { active = '#/investitori'; html = BI.view(parts, params); }
  else if (parts[0] === 'dividendi') { active = '#/dividendi'; html = viewDividends(params.get('p') || (params.get('y') ? 'y' + params.get('y') : 'y' + thisYear()), params.get('da') || '', params.get('a') || '', params.get('t') || ''); }
  else if (parts[0] === 'movimenti') { active = '#/movimenti'; html = viewMoves(params.get('f') || 'tutti', params.get('p') || (params.get('y') ? 'y' + params.get('y') : 'tutto'), params.get('da') || '', params.get('a') || '', params.get('t') || ''); }
  else if (parts[0] === 'grafici') { active = '#/altro'; html = parts[1] ? viewCbEdit(decodeURIComponent(parts[1])) : viewCharts(); }
  else { active = '#/altro'; html = viewMore(parts[1] || ''); }
  const scroll = window.scrollY;
  if (app._sec !== parts[0]) { app._sec = parts[0]; app.filtOpen = null; }
  $('#root').innerHTML = shell(active, html);
  pinHeader();
  wire();
  if (parts[0] === 't') wireTitle(decodeURIComponent(parts[1]));
  if (parts[0] === 'investitori') BI.wire(parts, params);
  if (parts[0] === 'altro') wireMore(parts[1] || '');
  if (parts[0] === 'grafici') wireCharts2(parts[1] ? decodeURIComponent(parts[1]) : '');
  else app.cbDraft = null;
  wireFilters();
  if (parts[0] !== 'opportunita' || parts[1] !== 'titoli') app.pick = null;
  if (parts[0] === 'opportunita' && parts[1] === 'pesi') wireWeights();
  else if (parts[0] === 'opportunita' && parts[1] === 'titoli') wirePick();
  else { app.wDraft = null; if (parts[0] === 'opportunita') wireOpps(parts[1] ? decodeURIComponent(parts[1]) : null); }
  if (app._keepScroll) window.scrollTo(0, scroll); app._keepScroll = false;
  paintHeader();
}

// ---------- Testata bloccata ----------
// Stesso schema di The Ledger. In ogni pagina: un pulsante, «The Portfolio» al centro, un pulsante; sotto, data e cambio, poi il titolo.
// Scorrendo resta solo la prima riga e, quando il titolo della pagina esce, il suo nome prende il posto di «The Portfolio».
// A sinistra c'è l'occhio (nelle pagine interne il ritorno indietro), a destra l'aggiornamento (nelle interne l'occhio).
function pinHeader() {
  const hero = $('.main > .hero'); if (!hero) return;
  const back = hero.querySelector(':scope > a.back'), own = hero.querySelector('#bi-ref');
  const wd = new Date(M.today() + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'long' }), day = `${wd[0].toUpperCase() + wd.slice(1)} ${dIt(M.today(), true)}`;
  const bar = document.createElement('div'); bar.className = 'hbar' + (back ? ' inner' : '') + (hero.nextElementSibling?.classList.contains('narrow') ? ' narrow' : '');
  bar.innerHTML = `<div class="hin"><div class="mast"><span class="ml"></span><div class="name"><span class="nm"><span class="brand">The Portfolio</span><span class="brand-wide">${back ? '' : day}</span></span><span class="pg" aria-hidden="true"></span></div><span class="mr"></span></div></div>`;
  const L = bar.querySelector('.ml'), R = bar.querySelector('.mr');
  if (back) {
    const t = back.textContent.trim(); back.setAttribute('aria-label', `Torna a ${t}`); back.innerHTML = `${ICON.back}<span class="wide">${esc(t)}</span>`; L.append(back);
    if (!hero.parentElement.querySelector('form')) R.innerHTML = eyeBtn(); // ridisegnare la pagina cancellerebbe quello che si sta scrivendo
  } else { L.innerHTML = eyeBtn(); if (own) R.append(own); else R.innerHTML = `<button type="button" class="iconbtn" id="refresh" aria-label="Aggiorna prezzi">${ICON.refresh}</button>`; }
  const h1 = hero.querySelector('h1'); bar.querySelector('.pg').textContent = h1 ? h1.textContent : ''; // in Portafoglio resta «The Portfolio»: sarebbe lo stesso nome tradotto
  const dl = document.createElement('div'); dl.className = 'dateline'; dl.innerHTML = `<span>${day}</span><span id="status">${esc(statusText())}</span>`;
  hero.prepend(dl); hero.before(bar);
  // Le sezioni di una pagina (Posizioni, Movimenti…) restano fisse sotto la testata.
  const sub = hero.querySelector(':scope > .seg.sub'); if (sub) { const w = document.createElement('div'); w.className = 'subnav'; w.append(sub); hero.after(w); }
  prevRO.disconnect(); const p = $('.cb-prev'); if (p) prevRO.observe(p);
}
// L'anteprima di un grafico resta fissa solo se sotto rimane posto per i comandi: con molte barre li coprirebbe.
const prevRO = new ResizeObserver(() => fitPreview());
function fitPreview() {
  const p = $('.cb-prev'); if (!p) return;
  const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hb')) || 0, tab = $('.tabbar')?.offsetHeight || 0;
  p.classList.toggle('tall', window.innerHeight - top - tab - p.offsetHeight < 240);
}
function paintHeader() {
  const bar = $('.hbar'), root = document.documentElement; if (!bar) { root.style.removeProperty('--hb'); return; }
  const cs = getComputedStyle(bar), pinned = cs.position === 'sticky', hb = pinned ? bar.offsetHeight + parseFloat(cs.top) : 0;
  root.style.setProperty('--hb', pinned ? `${hb}px` : 'var(--safe-t)');
  const ref = $('.main > .hero h1'), sub = $('.subnav');
  const under = pinned && !!sub && window.scrollY > 0 && sub.getBoundingClientRect().top <= hb + 1;
  bar.classList.toggle('stuck', pinned && window.scrollY > 8);
  bar.classList.toggle('named', pinned && !!ref && ref.getBoundingClientRect().bottom < hb + 4);
  bar.classList.toggle('under', under); if (sub) sub.classList.toggle('stuck', under);
  fitPreview();
}
window.addEventListener('scroll', paintHeader, { passive: true });
window.addEventListener('resize', paintHeader);

// ---------- Portafoglio ----------
function expDivPerShare(ticker) {
  if (!ticker) return null;
  const f = M.getFunda(ticker); if (f && f.divPerShare) return f.divPerShare;
  const from = M.addDays(M.today(), -365);
  const l = (M.getDivCal(ticker) || []).filter((x) => x.ex && x.ex > from && x.ex <= M.today());
  if (l.length) return l.reduce((a, x) => a + x.amount, 0);
  // Senza dati di mercato: somma dei dividendi per azione ricevuti negli ultimi 12 mesi.
  const pos = app.res.positions.find((p) => p.ticker === ticker); if (!pos) return null;
  let ps = 0, n = 0;
  for (const m of app.state.mv.values()) if (m.kind === 'dividend' && m.isin === pos.isin && (m.valueDate || m.date) > from) { const x = divInfo(m); if (x.perShare) { ps += x.perShare; n++; } }
  return n ? ps : null;
}
// Liquidità sul conto, come DEGIRO: saldo per valuta dall'estratto conto, esclusi i trasferimenti interni verso flatex.
function cashNow() {
  const bal = {};
  for (const m of app.state.mv.values()) { if (m.kind === 'sweep' || !m.ccy || !m.amount) continue; bal[m.ccy] = (bal[m.ccy] || 0) + m.amount; }
  let eurTot = 0; for (const [c, v] of Object.entries(bal)) eurTot += c === 'EUR' ? v : v / (M.fxNow(c) || 1);
  return Math.abs(eurTot) < 0.005 ? 0 : eurTot;
}
// Dividendi in arrivo: quelli annunciati (Alpha Vantage) e, per i titoli senza dati di mercato,
// una stima dai dividendi che hai già ricevuto (stessa cadenza e stesso importo per azione dell'ultimo).
function upcomingAll(horizon = 365) {
  const out = M.upcomingDividends(app.res.positions, horizon);
  const have = new Set(out.map((u) => u.isin));
  const t = M.today(), end = M.addDays(t, horizon);
  for (const p of app.res.positions) {
    if (have.has(p.isin)) continue;
    const got = [...app.state.mv.values()].filter((m) => m.kind === 'dividend' && m.isin === p.isin).map(divInfo).filter((x) => x.perShare).sort((a, b) => a.d.localeCompare(b.d));
    if (!got.length) continue;
    const gaps = []; for (let i = 1; i < got.length; i++) gaps.push((new Date(got[i].d) - new Date(got[i - 1].d)) / 86400000);
    gaps.sort((a, b) => a - b);
    const gap = gaps.length ? Math.round(gaps[Math.floor(gaps.length / 2)]) : 91;
    if (gap < 20 || gap > 400) continue;
    const last = got[got.length - 1];
    let pay = last.d;
    for (let i = 0; i < 12; i++) {
      pay = M.addDays(pay, gap);
      if (pay > end) break;
      if (pay > t) out.push({ isin: p.isin, ticker: p.ticker || p.name, name: p.name, ex: M.addDays(pay, -14), pay, perShare: last.perShare, qty: p.qty, gross: last.perShare * p.qty, ccy: last.ccy, estimated: true, fromHistory: true });
    }
  }
  return out.sort((a, b) => a.pay.localeCompare(b.pay));
}
// Stato di Alpha Vantage spiegato in italiano, con il pulsante per riprovare.
function avStatusHtml() {
  if (!M.keys().alphavantage) return 'Per le date annunciate serve la chiave Alpha Vantage (Altro → Impostazioni).';
  const st = M.avStatus();
  const why = {
    giornaliero: 'Alpha Vantage dice che per oggi la chiave ha finito le 25 richieste gratuite. Il limite vale per la chiave, quindi conta anche quello che hanno usato gli altri dispositivi. Riprende domani da solo.',
    frequenza: 'Alpha Vantage chiede di rallentare: riprovo tra un minuto.',
    premium: 'Alpha Vantage dice che questi dati sono riservati agli abbonati.',
    chiave: 'Alpha Vantage non riconosce la chiave: controllala in Altro → Impostazioni.',
  }[st.kind];
  return `${why || `Richieste ad Alpha Vantage rimaste oggi su questo dispositivo: ${st.left}.`}${st.msg ? `<br><span style="font-size:12.5px">Risposta: «${esc(st.msg)}»</span>` : ''}
    <br><button type="button" class="n" data-avretry style="background:none;border:0;color:var(--blue);text-decoration:underline;font-size:14px;min-height:36px;padding:0;cursor:pointer">Riprova adesso</button>`;
}
function divSummary() {
  const y = thisYear(); const d = app.res.div[y];
  let exp = 0, expCcy = 'USD';
  for (const r of app.val.rows) { const d = expDivPerShare(r.ticker); if (d) { exp += r.qty * d / (r.rate || 1); expCcy = r.ccy; } }
  const up = upcomingAll(120)[0];
  return { d, expEur: exp, up };
}

function viewPortfolio() {
  const v = app.val, res = app.res, y = thisYear();
  if (!res.positions.length && !app.state.tx.size) return emptyState();
  const fy = res.fiscal[y] || { result: 0 };
  const ds = divSummary();
  const rows = v.rows.map((r) => {
    const f = r.ticker && M.getFunda(r.ticker);
    return `<a class="tr pos" href="#/t/${encodeURIComponent(r.isin)}">
    <span style="min-width:0"><span class="t">${esc(r.ticker || r.isin)}</span><span class="nm">${fmt(r.qty, 0)} azioni<span class="wide"> · ${esc(r.short || r.name)}</span></span></span>
    ${posSpark(r)}
    <span class="r"><span class="a">${r.price != null ? cur(r.price, r.ccy) : '—'}</span><span class="b ${clsP(r.dayPct)}" style="font-weight:600">${r.dayPct != null ? arrowP(r.dayPct) + pct(Math.abs(r.dayPct), 2, false) : 'nessun prezzo'}</span></span>
    <span class="r"><span class="a">${eur(r.mv ?? r.costEur, 0)}</span><span class="b">${pct(r.weight, 1, false)}</span></span>
    <span class="r"><span class="a ${cls(r.pl)}" style="font-weight:600">${eur(r.pl, 0, { signed: true })}</span><span class="b ${clsP(r.plPct)}">${pct(r.plPct, 1)}</span></span>
    <span class="r wide"><span class="a">${cur(r.avgLocal, r.ccy)}</span><span class="b">${eur(r.avgEur)}</span></span>
    <span class="r wide"><span class="a">${eur(r.costEur, 0)}</span><span class="b">&nbsp;</span></span>
    <span class="r wide"><span class="a ${cls(r.plLocal)}">${cur(r.plLocal, r.ccy, 0, { signed: true, mask: true })}</span><span class="b ${clsP(r.plLocalPct)}">${pct(r.plLocalPct, 1)} in ${sym(r.ccy)}</span></span>
    <span class="r wide"><span class="a">${expDivPerShare(r.ticker) ? cur(expDivPerShare(r.ticker) * r.qty, r.ccy, 0, { mask: true }) : '—'}</span><span class="b">${f && f.divYield ? pct(f.divYield, 2, false) : expDivPerShare(r.ticker) && r.price ? pct(expDivPerShare(r.ticker) / r.price, 2, false) : '&nbsp;'}</span></span>
    </a>`;
  }).join('');
  return `<header class="hero">
    <div class="lbl">Valore del portafoglio</div>
    <div class="big">${eur(v.value)}</div>
    <div class="chg n ${cls(v.day)}">${arrow(v.day)}${app.hide ? '' : eur(v.day, 2, { signed: true }) + ' '}(${pct(v.dayPct)}) oggi</div>
    <div class="meta-line n">Liquidità ${eur(app.cash)}. Totale conto <strong>${eur(v.value + app.cash)}</strong></div>
    <div class="stats">
      <div><div class="lbl">Latente</div><div class="v ${cls(v.pl)}">${eur(v.pl, 2, { signed: true })}</div><div class="s">${pct(v.plPct, 1)}</div></div>
      <div><div class="lbl">Realizzato ${y}</div><div class="v ${cls(fy.result)}">${eur(fy.result, 2, { signed: true })}</div><div class="s">LIFO</div></div>
      ${(() => { const dep = res.deposits.reduce((a, d) => a + d.amount, 0); const tot = v.value + app.cash - dep; return `<div><div class="lbl">P/L totale</div><div class="v ${cls(tot)}">${eur(tot, 2, { signed: true })}</div><div class="s">su ${app.hide ? '•••' : fmt(dep, 0)} versati</div></div>`; })()}
    </div></header>
  <div class="pad wrap">${trendBlock()}<div class="cols one"><section>
    <div class="sechead"><h2 class="sec">Posizioni</h2><a class="more" href="#/rendimenti">Rendimento annuo ›</a></div>
    <div class="tbl">
      <div class="tr pos head"><span>Titolo</span><span>12 mesi</span><span class="r">Prezzo</span><span class="r">Valore</span><span class="r">P/L lordo</span>
      <span class="r wide">PMC</span><span class="r wide">Costo LIFO</span><span class="r wide">P/L in valuta</span><span class="r wide">Dividendo annuo</span></div>
      ${rows || '<div class="tr"><span class="muted">Nessuna posizione aperta.</span></div>'}
      <div class="tr pos foot"><span>Totale</span><span></span><span class="r ${clsP(v.dayPct)}">${pct(v.dayPct)}</span><span class="r">${eur(v.value, 0)}</span><span class="r ${cls(v.pl)}">${eur(v.pl, 0, { signed: true })}</span>
      <span class="wide"></span><span class="r wide">${eur(v.cost, 0)}</span><span class="wide"></span><span class="r wide">${ds.expEur ? eur(ds.expEur, 0) : ''}</span></div>
    </div>
    <p class="note" style="">Nel tracciato dei 12 mesi il tratteggio è il tuo prezzo medio. P/L lordo in euro: costo LIFO al cambio BCE del giorno d'acquisto, con commissioni e cambio automatico. ${v.rows.some((r) => r.price == null) ? 'Per alcuni titoli manca il prezzo: imposta la chiave Finnhub in Altro → Impostazioni.' : ''}</p>
  </section>
  <section class="cards2 sum2" style="margin-top:34px">
    <a class="card" href="#/dividendi">
      <div class="ct">Dividendi ${y}<em>Tutti ›</em></div>
      <div class="fig">${ds.d ? eur(ds.d.grossEur) : '—'}</div>
      <div class="csub">${ds.d ? `Lordi, pari a ${cur(ds.d.gross, 'USD', 0, { mask: true })}` : 'Nessuno finora'}</div>
      ${ds.d ? `<div class="kv"><span>Accreditati</span><strong>${eur(ds.d.netEur)}</strong></div>` : ''}
      ${ds.expEur ? `<div class="kv"><span>Rendimento annuo</span><strong>${pct(ds.expEur / v.value, 2, false)}</strong></div>` : ''}
      ${ds.up ? `<div class="kv"><span>Prossimo</span><strong>${esc(ds.up.ticker)}, ${dIt(ds.up.pay)}</strong></div>` : ''}
    </a>
    <a class="card" href="#/altro/fisco">
      <div class="ct">Minus da usare<em>Fisco ›</em></div>
      <div class="fig">${res.minusTotal > 0.005 ? eur(res.minusTotal) : 'Nessuna'}</div>
      <div class="csub">${res.minusTotal > 0.005 ? 'Si scalano dalle prossime plusvalenze' : fy.used > 0.005 ? `Le hai usate tutte nel ${y}` : 'Niente da scalare dalle plusvalenze'}</div>
      ${res.minus.map((p) => `<div class="kv"><span>Scade a fine ${p.expires}</span><strong>${eur(p.left)}</strong></div>`).join('')}
      ${fy.used > 0.005 ? `<div class="kv"><span>Usate nel ${y}</span><strong>${eur(fy.used)}</strong></div>` : ''}
      ${fy.taxable > 0.005 ? `<div class="kv"><span>Plusvalenze da tassare</span><strong>${eur(fy.taxable)}</strong></div><div class="kv"><span>Imposta stimata (26%)</span><strong>${eur(fy.tax)}</strong></div>` : ''}
    </a>
  </section></div>${analysisBlock()}</div>`;
}

// ---------- Rendimento medio annuo ----------
// Due misure diverse: quanto un titolo ha reso a te (IRR in euro, con le date e gli importi dei tuoi movimenti)
// e quanto ha reso in borsa (composto, dividendi reinvestiti, in dollari).
const GOAL = 0.15; // riferimento per il conteggio in cima alla pagina
const RET_Y = [1, 3, 5, 10];
function titleReturn(isin) {
  const res = app.res, s = res.secs.get(isin); if (!s) return null;
  if ([...res.secs.values()].some((x) => x.renamedFrom === isin)) return null; // prosegue con il nuovo ISIN
  const chain = []; for (let x = s; x; x = x.renamedFrom ? res.secs.get(x.renamedFrom) : null) chain.push(x);
  const ids = new Set(chain.map((x) => x.isin)), fl = [];
  let bought = 0, sold = 0, divs = 0;
  for (const x of chain) {
    for (const b of x.buys) { fl.push({ d: b.date, v: -b.costEur }); bought += b.costEur; }
    for (const v of x.sales) { fl.push({ d: v.date, v: v.proceeds }); sold += v.proceeds; }
  }
  if (!bought) return null;
  for (const m of app.state.mv.values()) if (m.kind === 'dividend' && ids.has(m.isin)) { const e = divInfo(m).netEur || 0; fl.push({ d: m.valueDate || m.date, v: e }); divs += e; }
  const row = app.val.rows.find((x) => x.isin === isin), open = !!row;
  if (open && row.mv == null) return null;
  const mv = open ? row.mv : 0; if (open) fl.push({ d: M.today(), v: mv });
  const first = chain.flatMap((x) => x.buys).map((b) => b.date).sort()[0];
  const last = open ? M.today() : chain.flatMap((x) => x.sales).map((v) => v.date).sort().pop() || M.today();
  const days = (new Date(last) - new Date(first)) / 86400000, gain = mv + sold + divs - bought;
  return { open, first, last, days, bought, gain, divs, total: gain / bought, annual: days >= 365 ? xirr(fl) : null };
}
const retTxt = (x, d = 1) => (x == null ? '—' : pct(x, d));
// Rendimento in borsa a 10 anni; se il titolo è quotato da meno, da quando c'è.
const bestReturn = (tk) => { const t = M.annualReturn(tk, 10); if (t) return { ...t, full: true }; const l = M.annualReturn(tk, null); return l ? { ...l, full: false } : null; };
const yearsTxt = (y) => (y >= 9.75 ? '10 anni' : fmt(y, 1).replace(/,0$/, '') + (y < 1.05 ? ' anno' : ' anni'));
function mineLine(t) {
  if (!t) return '';
  return t.annual != null ? `<strong class="${clsP(t.annual)}">${pct(t.annual, 1)}</strong> annuo` : `<strong class="${clsP(t.total)}">${pct(t.total, 1)}</strong> in totale`;
}
// Scheda nella pagina di un titolo: i periodi a confronto con l'S&P 500 e, se lo hai avuto, il tuo risultato.
function returnsCard(tk, isin) {
  const mine = isin ? titleReturn(isin) : null;
  const info = `<button type="button" class="iconbtn sm" data-info="rendimento" aria-label="Come si calcola">${ICON.info}</button>`;
  const rows = tk ? RET_Y.map((y) => [y, M.annualReturn(tk, y), M.annualReturn('SPY', y)]) : [];
  const has = rows.some((x) => x[1]), l = tk && !M.annualReturn(tk, 10) ? M.annualReturn(tk, null) : null;
  const extra = l && !RET_Y.some((y) => Math.abs(l.years - y) < 0.1) ? [['da ' + monthY(l.from), l, M.annualReturn('SPY', l.years)]] : [];
  const line = (n, a, b) => `<div class="rr"><span>${n}</span><span class="${a ? clsP(a.r) : 'muted'}"><strong>${retTxt(a && a.r)}</strong></span><span>${retTxt(b && b.r)}</span></div>`;
  return `<section class="card"><div class="trend-h"><div class="ct">Rendimento medio annuo</div>${info}</div>
    ${mine ? `<div class="kv"><span>A te, dal ${dShort(mine.first)}${mine.open ? '' : ` al ${dShort(mine.last)}`}</span><span>${mineLine(mine)}</span></div>
    ${mine.annual != null ? `<div class="kv"><span>Guadagno, dividendi inclusi</span><span class="${cls(mine.gain)}"><strong>${eur(mine.gain, 0, { signed: true })}</strong></span></div>` : ''}
    ${mine.annual == null ? '<p class="note" style="margin:6px 0 0">Meno di un anno: mostro il risultato totale, perché annualizzarlo darebbe un numero fuorviante.</p>' : ''}` : ''}
    ${has ? `<div class="rr rh"><span>In borsa</span><span>${esc(tk)}</span><span>S&amp;P 500</span></div>
    ${rows.filter((x) => x[1]).map(([y, a, b]) => line(y === 1 ? '1 anno' : y + ' anni', a, b)).join('')}${extra.map((x) => line(...x)).join('')}`
    : `<p class="note">${retWait()}</p>`}</section>`;
}
const monthY = (d) => new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { month: 'short', year: 'numeric' });
const retWait = () => (M.keys().alphavantage ? 'Lo storico di questo titolo non è ancora arrivato: si scarica da solo, poco alla volta, con le 25 richieste gratuite al giorno.' : 'Per lo storico serve la chiave Alpha Vantage: impostala in Altro → Impostazioni.');
function viewReturns() {
  const all = [...app.res.secs.keys()].map((isin) => ({ isin, t: titleReturn(isin), i: secInfo(isin), s: app.res.secs.get(isin) })).filter((x) => x.t);
  const key = (x) => (x.t.annual != null ? 1000 + x.t.annual : x.t.total);
  const row = (x) => `<a class="row rmine" href="#/t/${encodeURIComponent(x.isin)}"><div class="w"><div class="t1">${esc(x.i.ticker || x.i.name || x.s.name)}</div><div class="t2">${x.t.open ? 'dal ' + dShort(x.t.first) : `${dShort(x.t.first)} – ${dShort(x.t.last)}`}</div></div>
    <div class="amt"><span class="${clsP(x.t.annual ?? x.t.total)}">${pct(x.t.annual ?? x.t.total, 1)}</span><small>${x.t.annual != null ? 'annuo' : 'in totale'} · ${eur(x.t.gain, 0, { signed: true })}</small></div></a>`;
  const sorted = (l) => l.sort((a, b) => key(b) - key(a)).map(row).join('');
  const open = all.filter((x) => x.t.open), closed = all.filter((x) => !x.t.open);
  const held = new Set(app.res.positions.map((p) => p.ticker).filter(Boolean));
  const tks = [...new Set([...held, ...app.state.opp.keys()])], st = M.returnsStatus([...tks, 'SPY']);
  const mk = tks.map((tk) => ({ tk, b: bestReturn(tk), v: RET_Y.map((y) => M.annualReturn(tk, y)) })).filter((x) => x.b);
  mk.sort((a, b) => (b.b.full - a.b.full) || b.b.r - a.b.r);
  const cell = (a, k) => `<span class="${a ? clsP(a.r) : 'muted'} ${k === 3 ? 'k' : ''}">${a ? pct(a.r, 1) : '—'}</span>`;
  const isinOf = (tk) => app.res.positions.find((p) => p.ticker === tk)?.isin;
  const full = mk.filter((x) => x.b.full), good = full.filter((x) => x.b.r >= GOAL).length;
  const spy = RET_Y.map((y) => M.annualReturn('SPY', y));
  return `<header class="hero"><a class="back" href="#/">${ICON.back}Portafoglio</a><h1>Rendimento annuo</h1></header>
  <div class="pad wrap"><div class="cols rev">
  <section class="side-col"><div class="sechead"><h2 class="sec">A te</h2><button type="button" class="iconbtn sm" data-info="rendimento" aria-label="Come si calcola">${ICON.info}</button></div>
    <p class="note" style="margin:0 0 4px">In euro, con dividendi netti, commissioni e cambio. Prima dell'imposta sulle plusvalenze. Sotto l'anno mostro il totale, non annualizzato.</p>
    <div class="card list rlist">${sorted(open) || '<p class="note">Nessun titolo in portafoglio.</p>'}</div>
    ${closed.length ? `<details class="rclosed"><summary>Venduti (${closed.length})</summary><div class="card list">${sorted(closed)}</div></details>` : ''}
  </section>
  <section><div class="sechead"><h2 class="sec">In borsa</h2></div>
    <p class="note" style="margin:0 0 10px">Media annua composta in dollari, dividendi reinvestiti. ${full.length ? `Su 10 anni <strong>${good} ${good === 1 ? 'titolo' : 'titoli'} su ${full.length}</strong> ${good === 1 ? 'ha reso' : 'hanno reso'} almeno il ${fmt(GOAL * 100, 0)}% l'anno.` : ''}</p>
    ${mk.length ? `<div class="rt"><div class="rtr rth"><span>Titolo</span><span>1 anno</span><span>3 anni</span><span>5 anni</span><span class="k">10 anni</span></div>
    ${spy.some(Boolean) ? `<div class="rtr rts"><span>S&amp;P 500</span>${spy.map(cell).join('')}</div>` : ''}
    ${mk.map((x) => `<a class="rtr" href="${held.has(x.tk) ? '#/t/' + encodeURIComponent(isinOf(x.tk)) : '#/opportunita/' + encodeURIComponent(x.tk)}"><span><strong>${esc(x.tk)}</strong>${held.has(x.tk) ? '<i class="dot-b" title="In portafoglio"></i>' : ''}</span>${x.v.map(cell).join('')}</a>`).join('')}</div>
    <p class="note"><i class="dot-b" style="margin:0 6px 0 0"></i>In portafoglio. Il trattino indica che il titolo non era ancora quotato, o non lo era per tutto il periodo.</p>` : ''}
    ${st.have < st.total ? `<p class="note">${M.keys().alphavantage ? `Storico scaricato per ${st.have} serie su ${st.total}. Il resto arriva da solo nei prossimi giorni.` : retWait()}</p>` : ''}
  </section></div></div>`;
}

// Tracciato degli ultimi 12 mesi con il prezzo medio di carico tratteggiato.
function posSpark(r) {
  const w = r.ticker && M.getSeries(r.ticker), from = M.addDays(M.today(), -365);
  const v = w ? w.filter(([d]) => d >= from).map((p) => p[1]) : [];
  if (r.price != null && v.length) v.push(r.price);
  return `<span class="spk">${v.length > 3 ? sparkline(v, { ref: r.avgLocal }) : ''}</span>`;
}

function emptyState() {
  return `<header class="hero"><div class="big" style="font-size:30px;margin-top:12px">Benvenuto</div></header>
  <div class="pad wrap"><div class="card stack"><p style="margin:0;font-size:16.5px;line-height:1.45">Per iniziare carica i due file che scarichi da DEGIRO (sezione Attività, formato CSV): <strong>Transazioni</strong> ed <strong>Estratto conto</strong>, dall'apertura del conto a oggi.</p>
  <a class="btn block" href="#/altro/importa">Importa da DEGIRO</a></div></div>`;
}

// ---------- Dettaglio di un dividendo: in valuta, per azione e in euro con le tasse ----------
function itTax(grossEur, whEur) {
  const mode = app.state.cfg.taxMode || 'netto';
  return mode === 'lordo' ? TAX * grossEur : mode === 'credito' ? Math.max(0, TAX * grossEur - whEur) : TAX * (grossEur - whEur);
}
// Euro accreditati davvero per ogni dividendo: DEGIRO cambia in euro il netto in dollari (di solito la mattina dopo,
// a volte più dividendi insieme). Abbino ogni cambio senza titolo ai dividendi in attesa e divido gli euro in proporzione.
function divCredits() {
  if (app._divCred && app._divCredN === app.state.mv.size) return app._divCred;
  const rows = [...app.state.mv.values()].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const out = new Map(); let pending = new Map(); // chiave → netto in valuta
  for (let i = 0; i < rows.length; i++) {
    const m = rows[i];
    if ((m.kind === 'dividend' || m.kind === 'withholding') && m.ccy !== 'EUR') {
      const k = m.isin + '|' + (m.valueDate || m.date); pending.set(k, (pending.get(k) || 0) + m.amount); continue;
    }
    if (m.kind === 'fx' && !m.isin && m.ccy !== 'EUR' && m.amount < 0 && pending.size) {
      const eurRow = rows.find((x) => x.kind === 'fx' && !x.isin && x.ccy === 'EUR' && x.date === m.date && x.time === m.time && x.amount > 0);
      const tot = [...pending.values()].reduce((a, v) => a + v, 0);
      if (eurRow && Math.abs(-m.amount - tot) < 0.06 && tot > 0) {
        for (const [k, v] of pending) out.set(k, eurRow.amount * v / tot);
        pending = new Map();
      }
    }
  }
  app._divCred = out; app._divCredN = app.state.mv.size;
  return out;
}
function divInfo(m) {
  const d = m.valueDate || m.date;
  let wh = 0;
  for (const x of app.state.mv.values()) if (x.kind === 'withholding' && x.isin === m.isin && (x.valueDate || x.date) === d) wh += -x.amount;
  const rate = m.ccy === 'EUR' ? 1 : (M.fx(m.ccy, d) || M.fxLatest(m.ccy) || 1); // cambio BCE del giorno di pagamento
  // Azioni possedute alla data di stacco: uso quelle di 10 giorni prima del pagamento.
  const exApprox = M.addDays(d, -10);
  let qty = 0; for (const t of app.state.tx.values()) if (t.isin === m.isin && t.date <= exApprox) qty += t.qty;
  const grossEur = m.amount / rate, whEur = wh / rate, tax = itTax(grossEur, whEur);
  // Euro arrivati davvero sul conto (dall'estratto conto) e costo del cambio rispetto al cambio BCE.
  const credited = m.ccy === 'EUR' ? grossEur - whEur : (divCredits().get(m.isin + '|' + d) ?? null);
  const fxCost = credited != null ? Math.max(0, grossEur - whEur - credited) : 0;
  const netEur = (credited != null ? credited : grossEur - whEur) - tax;
  return { d, ccy: m.ccy, gross: m.amount, wh, rate, grossEur, whEur, tax, credited, fxCost, netEur, qty: qty > 0.0001 ? qty : null, perShare: qty > 0.0001 ? m.amount / qty : null };
}
// Riga di una compravendita, in euro: prezzo per azione al cambio BCE, commissioni, AutoFX e plusvalenza.
// Righe di movimento: in vista solo l'essenziale; il dettaglio si apre toccando la riga.
function tradeRow(t, label, sale, href) {
  const rate = t.ccy === 'EUR' ? 1 : (M.fx(t.ccy, t.date) || t.rate || 1);
  const pxEur = t.price / rate;
  return `<details class="rx"><summary class="row div-row"><div class="w"><div class="t1">${esc(label)}</div>
    <div class="t2">${dShort(t.date)} · ${fmt(Math.abs(t.qty), 0)} × ${eur(pxEur, 2, { mask: false })}${sale ? ` · <span class="${cls(sale.pl)}">${eur(sale.pl, 0, { signed: true })}</span>` : ''}</div></div>
    <div class="amt"><span>${eur(t.total, 2, { signed: true })}</span><small>${t.qty > 0 ? 'pagati' : 'incassati'}</small></div></summary>
    <div class="xb">
      <div class="kv"><span>Prezzo</span><span>${cur(t.price, t.ccy)} · ${eur(pxEur, 2, { mask: false })}</span></div>
      <div class="kv"><span>Commissione DEGIRO</span><span>${eur(-t.fee, 2, { mask: false })}</span></div>
      ${t.autofx ? `<div class="kv"><span>Cambio AutoFX</span><span>${eur(-t.autofx, 2, { mask: false })}</span></div>` : ''}
      ${sale ? `<div class="kv"><span>Plus/minus LIFO</span><strong class="${cls(sale.pl)}">${eur(sale.pl, 2, { signed: true })}</strong></div>` : ''}
      ${href ? `<a class="more" href="${href}">Apri il titolo ›</a>` : ''}
    </div></details>`;
}
function divRow(m, label, href) {
  const x = divInfo(m);
  return `<details class="rx"><summary class="row div-row"><div class="w"><div class="t1">${esc(label)}</div>
    <div class="t2">${dShort(x.d)}${x.perShare ? ` · ${fmt(x.qty, 0)} × ${cur(x.perShare, x.ccy, 4)}` : ''}</div></div>
    <div class="amt"><span class="up">${eur(x.netEur, 2, { signed: true })}</span><small>${cur(x.gross, x.ccy, 2, { mask: true })} lordi</small></div></summary>
    <div class="xb">
      <div class="kv"><span>Lordo (cambio BCE)</span><span>${eur(x.grossEur)}</span></div>
      <div class="kv"><span>Ritenuta USA</span><span>−${eur(x.whEur)}</span></div>
      ${x.credited != null && x.ccy !== 'EUR' ? `<div class="kv"><span>Costo del cambio</span><span>−${eur(x.fxCost)}</span></div><div class="kv"><span>Accreditati da DEGIRO</span><span>${eur(x.credited)}</span></div>` : ''}
      <div class="kv"><span>Imposta Italia (stima)</span><span>−${eur(x.tax)}</span></div>
      <div class="kv"><span><strong>Netto</strong></span><strong class="up">${eur(x.netEur)}</strong></div>
      ${href ? `<a class="more" href="${href}">Apri il titolo ›</a>` : ''}
    </div></details>`;
}

// Dividendi netti incassati dalle azioni dei lotti indicati (quelle possedute alla data di stacco di ogni pagamento).
function lotsDividends(isin, lots) {
  let net = 0, n = 0;
  for (const m of app.state.mv.values()) {
    if (m.kind !== 'dividend' || m.isin !== isin) continue;
    const x = divInfo(m); if (!x.qty) continue;
    const ex = M.addDays(x.d, -10);
    const sh = lots.filter((l) => l.date <= ex).reduce((a, l) => a + l.qty, 0);
    if (sh > 0) { net += x.netEur / x.qty * sh; n++; }
  }
  return { net, n };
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
    <div class="lbl n">${esc(info.ticker || '')}${info.ticker ? ' · ' : ''}${esc(isin)} · ${esc(ccy)}</div>
    <h1>${esc(name)}</h1>
    ${r && r.price != null ? `<div style="display:flex;align-items:baseline;gap:10px;margin-top:10px;flex-wrap:wrap"><span class="big" style="font-size:36px">${cur(r.price, ccy)}</span>
    <span class="n ${clsP(r.dayPct)}" style="font-size:15px;font-weight:600">${arrowP(r.dayPct)}${cur(q.prevClose ? r.price - q.prevClose : null, ccy, 2, { signed: true })} (${pct(r.dayPct)})</span></div>` : ''}
    ${f && f.target ? `<div class="meta-line">Obiettivo analisti 12 mesi ${cur(f.target, ccy)}${r && r.price ? ' · ' + pct(f.target / r.price - 1, 1) : ''}${f.ratingBuy != null ? ` · ${f.ratingBuy} compra, ${f.ratingHold || 0} tieni, ${f.ratingSell || 0} vendi` : ''}</div>` : ''}
    </header>`;
  if (!r) return head + `<div class="pad wrap"><div class="card"><p style="margin:0">Posizione chiusa.</p></div>${returnsCard(info.ticker, isin)}${movesForIsin(isin)}</div>`;
  const plNet = r.pl > 0 ? r.pl * (1 - TAX) : r.pl;
  const fxEffect = r.plPct != null && r.plLocalPct != null ? (r.plPct - r.plLocalPct) * 100 : null;
  const dps = expDivPerShare(info.ticker); const expYear = dps ? dps * r.qty : null;
  const opp = info.ticker ? app.state.opp.get(info.ticker) : null;
  const hedge = opp ? { fund: opp.fund, entry: opp.entry, since: [opp.quarter, opp.year].filter(Boolean).join(' ') } : (info.hedge || {});
  const maxLotGain = Math.max(1, ...r.lots.map((l) => Math.abs(l.qty * (r.price / r.rate - l.perShare))));
  const lots = r.lots.map((l) => {
    const g = r.price != null ? l.qty * (r.price / r.rate - l.perShare) : null;
    return `<div class="lot"><div style="display:flex;justify-content:space-between;font-size:15px"><span><strong>${fmt(l.qty, 0)} az.</strong> <span class="muted">· ${dShort(l.date)}</span></span><span class="${cls(g)}" style="font-weight:600">${eur(g, 0, { signed: true })}</span></div>
    <div style="display:flex;align-items:center;gap:8px;margin-top:6px"><div class="bar"><i style="width:${g == null ? 0 : Math.round(Math.abs(g) / maxLotGain * 100)}%;background:${g < 0 ? 'var(--down)' : 'var(--up)'}"></i></div><span class="muted" style="font-size:13.5px;width:150px;text-align:right">${cur(l.localPerShare, ccy)} · ${eur(l.perShare)}/az.</span></div></div>`;
  }).join('');
  return head + `<div class="pad wrap"><div class="cols"><div>
  ${priceChart(isin, r)}
  <section class="card">
    <div class="ct">La tua posizione</div>
    <div class="kv"><span>Azioni</span><strong>${fmt(r.qty, r.qty % 1 ? 2 : 0)}</strong></div>
    <div class="kv"><span>Prezzo medio di carico</span><span><strong>${cur(r.avgLocal, ccy)}</strong> · ${eur(r.avgEur)}</span></div>
    <div class="kv"><span>Valore di mercato</span><span><strong>${eur(r.mv)}</strong> · ${pct(r.weight, 1, false)}</span></div>
    <div class="kv"><span>Costo LIFO dei titoli</span><span>${eur(r.baseEur)}</span></div>
    <div class="kv"><span>Commissioni broker</span><span>${eur(r.feesEur)}</span></div>
    <div class="kv"><span>Costo AutoFX${app.state.cfg.includeAutofx === false ? ' <small class="muted">(escluso dal costo fiscale)</small>' : ''}</span><span>${eur(r.autofxEur)}</span></div>
    <div class="kv"><span><strong>Costo totale</strong></span><strong>${eur(r.baseEur + r.feesEur + r.autofxEur)}</strong></div>
    <div class="kv"><span>P/L lordo</span><strong class="${cls(r.pl)}">${eur(r.pl, 2, { signed: true })} · ${pct(r.plPct, 1)}</strong></div>
    <div class="kv"><span>P/L netto (−26%)</span><strong class="${cls(plNet)}">${eur(plNet, 2, { signed: true })} · ${pct(plNet / r.costEur, 1)}</strong></div>
    <div class="kv"><span>P/L in ${esc(sym(ccy))}</span><strong class="${cls(r.plLocal)}">${cur(r.plLocal, ccy, 2, { signed: true, mask: true })} · ${pct(r.plLocalPct, 1)}</strong></div>
    ${fxEffect != null && ccy !== 'EUR' ? `<p class="note">Il cambio pesa per ${fmt(Math.abs(fxEffect), 1)} punti ${fxEffect >= 0 ? 'a favore' : 'contro'} del guadagno in euro.</p>` : ''}
  </section>
  <section class="cards2" style="margin-top:34px">
    <div class="card"><div class="ct">Dividendi</div>
      <div class="kv"><span>Annuo/az.</span><strong>${dps ? cur(dps, ccy) : '—'}</strong></div>
      <div class="kv"><span>Rendimento</span><strong>${f && f.divYield ? pct(f.divYield, 2, false) : dps && r.price ? pct(dps / r.price, 2, false) : '—'}</strong></div>
      <div class="kv"><span>Atteso/anno</span><strong>${expYear ? cur(expYear, ccy, 2, { mask: true }) : '—'}</strong></div>
      <div class="kv"><span>Incassati ${y}</span><strong>${divY ? cur(divY.gross, ccy, 2, { mask: true }) : '—'}</strong></div>
    </div>
    <div class="card"><div class="ct">Valutazione</div>
      <div class="kv"><span>P/E</span><strong>${f && f.pe ? fmt(f.pe, 1) : '—'}</strong></div>
      <div class="kv"><span>EPS</span><strong>${f && f.eps != null ? cur(f.eps, ccy) : '—'}</strong></div>
      <div class="kv"><span>Beta</span><strong>${f && f.beta != null ? fmt(f.beta, 2) : '—'}</strong></div>
      <div class="kv"><span>Obiettivo</span><strong>${f && f.target ? cur(f.target, ccy) : '—'}</strong></div>
    </div>
  </section>
  ${returnsCard(info.ticker, isin)}
  ${!f ? `<p class="note" style="">Dividendi e valutazione arrivano da Alpha Vantage: imposta la chiave in Altro → Impostazioni.</p>` : ''}
  <section class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><div class="ct">${esc(hedge.fund || 'Fondo seguito')}</div>
    <div class="n" style="font-size:15px;margin-top:4px">${hedge.entry ? `Ingresso stimato ${cur(Number(hedge.entry), ccy)}${hedge.since ? ', dal ' + esc(hedge.since) : ''}` : 'Nessun riferimento impostato'}</div></div>
    <div class="n" style="text-align:right">${hedge.entry && r.price ? `<div style="font-size:15px;font-weight:700">${pct(r.price / Number(hedge.entry) - 1, 1)}</div><div class="muted" style="font-size:12.5px">rispetto all'ingresso</div>` : ''}</div></div>
 ${opp ? `<a class="n" href="#/opportunita/${encodeURIComponent(opp.ticker)}" style="display:flex;align-items:center;min-height:36px;font-size:14px;margin-top:6px">Apri nella watchlist delle opportunità ›</a>` : `<details style="margin-top:8px"><summary class="n" style="font-size:14px;color:var(--blue);cursor:pointer;min-height:32px;display:flex;align-items:center">Modifica</summary>
    <form id="f-hedge" class="cards2" style="margin-top:8px">
      <label class="field">Fondo<input class="small" name="fund" value="${esc(hedge.fund || '')}"></label>
      <label class="field">Prezzo d'ingresso (${esc(sym(ccy))})<input class="small" name="entry" inputmode="decimal" value="${hedge.entry ? esc(String(hedge.entry).replace('.', ',')) : ''}"></label>
      <label class="field">Da quando<input class="small" name="since" value="${esc(hedge.since || '')}" placeholder="Q1 2026"></label>
      <label class="field">Ticker<input class="small" name="ticker" value="${esc(info.ticker || '')}"></label>
      <button class="btn" style="grid-column:1/-1">Salva</button></form></details>`}
  </section>
  </div><div>
  ${simBlock(r)}
  <section style="margin-top:14px"><div class="sechead"><h2 class="sec">I tuoi lotti</h2></div>
  <p class="note" style="margin:-6px 6px 8px">In ordine LIFO: se vendi, escono per primi i più recenti.</p>
  <div class="card">${lots}</div></section>
  ${movesForIsin(isin)}
  </div></div></div>`;
}

function simBlock(r) {
  const price = r.price != null ? r.price : r.avgLocal;
  const q0 = Math.min(10, r.qty);
  return `<section class="card sim" id="sim" style="margin-top:0">
    <h2 class="sec">Simula una vendita</h2>
    <p class="n muted" style="margin:2px 0 12px;font-size:14.5px">LIFO con commissioni, cambio e le tue minus. L'ordine lo inserisci tu su DEGIRO.</p>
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
  const tk = secInfo(isin).ticker;
  // Storico del titolo mancante: lo chiedo subito, con precedenza sugli altri.
  if (tk && !M.getSeries(tk) && M.keys().alphavantage && !app._histAsked?.[tk]) {
    (app._histAsked ||= {})[tk] = 1;
    M.updateHistory([tk], [], () => { if ((location.hash || '').includes(encodeURIComponent(isin))) softRender(); }).catch(() => {});
  }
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
      <div class="kv"><span><strong>Guadagno netto dalla vendita</strong></span><strong class="${cls(s.net)}" style="font-size:16.5px">${eur(s.net, 2, { signed: true, mask: false })}</strong></div>
      ${(() => { // Dividendi incassati dalle azioni che vendi: non cambiano le tasse sulla vendita, ma fanno parte del guadagno.
        const dv = lotsDividends(r.isin, s.used);
        if (!dv.n) return '';
        const tot = s.net + dv.net; const cost = s.cost;
        const first = s.used.map((u) => u.date).sort()[0]; const yrs = Math.max(1 / 12, (new Date(M.today()) - new Date(first)) / (365 * 86400000));
        const ann = cost > 0 && tot > -cost ? Math.pow(1 + tot / cost, 1 / yrs) - 1 : null;
        return `<div class="kv"><span>Dividendi netti già incassati da queste azioni <small class="muted" style="display:block;font-size:12.5px">${dv.n === 1 ? "1 pagamento" : dv.n + " pagamenti"}, dopo ritenuta USA e imposta italiana</small></span><span class="up">${eur(dv.net, 2, { signed: true, mask: false })}</span></div>
        <div class="kv"><span><strong>Guadagno complessivo</strong><small class="muted" style="display:block;font-size:12.5px">vendita + dividendi${ann != null && yrs >= 1 ? ` · ${pct(ann, 1)} annuo` : ''}${cost > 0 ? ` · ${pct(tot / cost, 1)} sul costo` : ''}</small></span><strong class="${cls(tot)}" style="font-size:16.5px">${eur(tot, 2, { signed: true, mask: false })}</strong></div>`;
      })()}
      <p class="note">Senza minus pagheresti ${eur(s.taxNoMinus, 2, { mask: false })} di imposta. Lotti venduti: ${s.used.map((u) => `${fmt(u.qty, 0)} del ${dShort(u.date)}`).join(', ') || 'nessuno'}.</p>
      ${exWarn}
      <div class="order"><div class="lbl">Ordine da inserire su DEGIRO</div>
      <div class="n" style="font-size:16.5px;font-weight:700;margin-top:4px">Vendi ${fmt(s.qty, 0)} ${esc(r.ticker || r.name)} · limite ${fmt(p, 2)} ${esc(sym(r.ccy))}</div>
      <div class="n muted" style="font-size:13.5px">Ordine limite · validità giornaliera</div></div>`;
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
      return tradeRow(t, t.qty > 0 ? 'Acquisto' : 'Vendita', sale);
    }
    return divRow(it.m, 'Dividendo');
  }).join('');
  return rows ? `<section style="margin-top:14px"><div class="sechead"><h2 class="sec">Movimenti</h2></div><div class="card list">${rows}</div></section>` : '';
}

// ---------- Dividendi ----------
function viewDividends(p, da, a, tk) {
  const res = app.res;
  const mode = app.state.cfg.taxMode || 'netto';
  const all = [...app.state.mv.values()].filter((m) => m.kind === 'dividend').map((m) => ({ m, x: divInfo(m), tk: tickerOfIsin(m.isin) }));
  const years = [...new Set(all.map((r) => Number(r.x.d.slice(0, 4))))].sort((x, y) => y - x);
  const tickers = [...new Set(all.map((r) => r.tk))].sort();
  const [from, to] = movesRange(p, da, a);
  const sel = all.filter((r) => r.x.d >= from && r.x.d <= to && (!tk || r.tk === tk)).sort((x, y) => x.x.d.localeCompare(y.x.d));
  const sum = (k) => sel.reduce((acc, r) => acc + r.x[k], 0);
  const T = { gross: sum('grossEur'), wh: sum('whEur'), tax: sum('tax'), fx: sum('fxCost'), net: sum('netEur'), grossUsd: sel.reduce((acc, r) => acc + (r.x.ccy === 'USD' ? r.x.gross : 0), 0) };
  const label = p === 'tutto' ? 'dall\'inizio' : /^y\d{4}$/.test(p) ? p.slice(1) : `dal ${dShort(from)} al ${dShort(to > M.today() ? M.today() : to)}`;
  const head = `<header class="hero"><h1>Dividendi</h1>
    ${filterBar('#/dividendi', { p, da, a, t: tk }, { years, tickers, pDefault: 'y' + thisYear() })}
    <div class="stats"><div><div class="lbl">Lordi</div><div class="v">${eur(T.gross)}</div><div class="s">${T.grossUsd ? cur(T.grossUsd, 'USD', 2, { mask: true }) : ''}</div></div>
    <div><div class="lbl">Tasse</div><div class="v down">${eur(-(T.wh + T.tax))}</div><div class="s">${eur(T.wh, 0)} USA<br>${eur(T.tax, 0)} Italia</div></div>
    <div><div class="lbl">Netti</div><div class="v up">${eur(T.net)}</div><div class="s">${esc(tk || 'tutti i titoli')}<br>${esc(label)}</div></div></div></header>`;
  if (!all.length) return head + `<div class="pad wrap"><div class="card">Nessun dividendo ancora.</div></div>`;
  // Barre per mese del periodo (fino a 24 mesi), con i dividendi attesi tratteggiati.
  const startM = (sel[0] ? sel[0].x.d : from).slice(0, 7);
  const endIso = to > M.today() ? (p === 'tutto' || /^y\d{4}$/.test(p) || p === 'date' ? to : M.today()) : to;
  const mlist = []; { let [yy, mm] = (/^y\d{4}$/.test(p) ? p.slice(1) + '-01' : (from > '1000' ? from.slice(0, 7) : startM)).split('-').map(Number); const [ey, em] = (endIso < '9000' ? endIso : M.addDays(M.today(), 0)).slice(0, 7).split('-').map(Number); while ((yy < ey || (yy === ey && mm <= em)) && mlist.length < 60) { mlist.push(`${yy}-${String(mm).padStart(2, '0')}`); mm++; if (mm > 12) { mm = 1; yy++; } } }
  const months = mlist.slice(-24);
  const up = upcomingAll(365).filter((u) => !tk || u.ticker === tk);
  const got = Object.fromEntries(months.map((k) => [k, 0])); for (const r of sel) { const k = r.x.d.slice(0, 7); if (k in got) got[k] += r.x.grossEur; }
  const exp = Object.fromEntries(months.map((k) => [k, 0])); for (const u of up) { const k = u.pay.slice(0, 7); if (k in exp && u.pay >= M.today()) exp[k] += u.gross / (M.fxNow(u.ccy) || 1); }
  const max = Math.max(1, ...months.map((k) => got[k] + exp[k]));
  const top = months.reduce((b, k) => (got[k] > (got[b] || 0) ? k : b), months[0]);
  const bars = months.map((k) => got[k] ? `<i class="${k === top ? 'hi' + (k === months[0] ? ' first' : k === months[months.length - 1] ? ' last' : '') : ''}" ${k === top && !app.hide ? `data-v="${fmt(got[k], 0)} €"` : ''} style="height:${(got[k] / max * 84).toFixed(1)}%" title="${MESI_L[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}: ${fmt(got[k])} €"></i>` : exp[k] ? `<i class="exp" style="height:${(exp[k] / max * 84).toFixed(1)}%" title="atteso ${fmt(exp[k])} €"></i>` : '<i style="height:0"></i>').join('');
  const mlab = months.map((k, idx) => `<span>${months.length > 12 && idx % 3 ? '' : MESI[Number(k.slice(5)) - 1][0].toUpperCase() + (months.length > 12 && k.slice(5) === '01' ? "'" + k.slice(2, 4) : '')}</span>`).join('');
  // Per titolo
  const byT = {}; for (const r of sel) { const b = (byT[r.tk] ||= { tk: r.tk, isin: r.m.isin, g: 0, wh: 0, tax: 0, fx: 0, usd: 0, ccy: r.x.ccy }); b.g += r.x.grossEur; b.wh += r.x.whEur; b.tax += r.x.tax; b.fx += r.x.fxCost; b.usd += r.x.gross; }
  const by = Object.values(byT).sort((x, y) => y.g - x.g).map((b) => {
    const open = res.positions.some((q) => q.isin === b.isin);
    return `<a class="tr" href="${'#/dividendi?' + new URLSearchParams(Object.entries({ p, da, a, t: b.tk }).filter(([, v]) => v))}" style="grid-template-columns:1.3fr 1fr 1fr 1fr;padding:8px 0;font-size:14.5px;color:var(--ink)"><span><strong>${esc(b.tk)}</strong>${open ? '' : ' <span class="muted" style="font-size:12.5px">venduto</span>'}<span class="b" style="display:block;font-size:12.5px;color:var(--muted)">${cur(b.usd, b.ccy)} lordi</span></span><span class="r">${fmt(b.g)}</span><span class="r muted">−${fmt(b.wh + b.tax + b.fx)}</span><span class="r" style="font-weight:600">${fmt(b.g - b.wh - b.tax - b.fx)}</span></a>`;
  }).join('');
  // Dividendo per azione nel tempo, per il titolo scelto
  const perShare = tk ? all.filter((r) => r.tk === tk && r.x.perShare).sort((x, y) => x.x.d.localeCompare(y.x.d)) : [];
  const psBlock = perShare.length ? `<section class="card"><div class="ct">Dividendo per azione<small>${esc(tk)}, a ogni pagamento</small></div>
    ${barsH(perShare.slice(-16).reverse().map((r, idx, arr) => { const prev = arr[idx + 1]; const ch = prev ? r.x.perShare / prev.x.perShare - 1 : null; return { label: dShort(r.x.d), sub: `${fmt(r.x.qty, 0)} azioni`, value: r.x.perShare, text: `${cur(r.x.perShare, r.x.ccy, 4)}${ch && Math.abs(ch) > 0.001 ? ' (' + pct(ch, 1) + ')' : ''}` }; }), { label: 'Dividendo per azione' })}
    ${perShare.length > 1 ? `<p class="note">Dal primo dividendo che hai incassato: ${pct(perShare[perShare.length - 1].x.perShare / perShare[0].x.perShare - 1, 1)} per azione.</p>` : ''}</section>` : '';
  // Imposta italiana del periodo, con i tre metodi
  const taxOf = (k) => sel.reduce((acc, r) => acc + (k === 'lordo' ? TAX * r.x.grossEur : k === 'credito' ? Math.max(0, TAX * r.x.grossEur - r.x.whEur) : TAX * (r.x.grossEur - r.x.whEur)), 0);
  const taxRows = [['netto', 'Sul netto frontiera (26% dopo la ritenuta USA)'], ['lordo', 'Sul lordo (come il rendiconto DEGIRO)'], ['credito', 'Con credito della ritenuta USA (11%)']];
  let expEur = divSummary().expEur;
  if (tk) { const pos = app.val.rows.find((r) => r.ticker === tk); const dps = expDivPerShare(tk); expEur = pos && dps ? pos.qty * dps / (pos.rate || 1) : 0; }
  const yrs = years.slice().sort();
  return head + `<div class="pad wrap"><div class="cols"><div>
  ${psBlock}
  <section class="card"><div style="display:flex;justify-content:space-between;align-items:baseline"><div class="ct">Mese per mese<small>Dividendi lordi, in euro</small></div>${months.some((k) => exp[k]) ? '<span class="n muted" style="font-size:13px;white-space:nowrap">a righe: attesi</span>' : ''}</div>
    <div class="bars" role="img" aria-label="Dividendi lordi per mese" style="grid-template-columns:repeat(${months.length},minmax(0,1fr))">${bars}</div>
    <div class="months" style="grid-template-columns:repeat(${months.length},minmax(0,1fr))">${mlab}</div></section>
  <section class="card"><div class="ct">Titolo per titolo<small>${esc(label[0].toUpperCase() + label.slice(1))}, in euro al cambio BCE del giorno di pagamento</small></div>
    <div class="tr head" style="grid-template-columns:1.3fr 1fr 1fr 1fr;padding:8px 0 6px"><span>Titolo</span><span class="r">Lordi €</span><span class="r">Tasse e cambio €</span><span class="r">Netti €</span></div>${app.hide ? '<p class="note">Importi nascosti.</p>' : by || '<p class="note">Nessun dividendo in questo periodo.</p>'}</section>
  <section class="card"><div class="trend-h"><div class="ct">Dal lordo al netto<small>${esc(label[0].toUpperCase() + label.slice(1))}</small></div><button type="button" class="iconbtn sm" data-info="imposta" aria-label="Come si calcola l'imposta">${ICON.info}</button></div>
    <div class="kv"><span>Lordi al cambio BCE (base imponibile)</span><span>${eur(T.gross)}</span></div>
    <div class="kv"><span>Ritenuta USA</span><span>−${eur(T.wh)}</span></div>
    ${T.fx ? `<div class="kv"><span>Costo del cambio (AutoFX DEGIRO)</span><span>−${eur(T.fx)}</span></div>` : ''}
    <div class="kv"><span>Accreditati da DEGIRO</span><strong>${eur(T.gross - T.wh - T.fx)}</strong></div>
    <div class="kv"><span>Imposta italiana (stima)</span><span>−${eur(taxOf(mode))}</span></div>
    <div class="kv"><span><strong>Netto finale</strong></span><strong class="up">${eur(T.gross - T.wh - T.fx - taxOf(mode))}</strong></div>
    <details class="n" style="font-size:14px;margin-top:6px"><summary class="more" style="display:inline-flex">Confronta i metodi di calcolo ›</summary>
      ${taxRows.map(([k, l]) => `<div class="kv"><span>${l}${k === mode ? ' <span class="badge-b">in uso</span>' : ''}</span><span>−${eur(taxOf(k))}</span></div>`).join('')}
    </details></section>
  </div><div>
  <section class="card">
    <div class="trend-h"><div class="ct">Negli anni<small>Dividendi lordi${tk ? ' di ' + esc(tk) : ''}</small></div></div>
    ${barsH(yrs.map((y) => { const rs = all.filter((r) => r.x.d.startsWith(String(y)) && (!tk || r.tk === tk)); if (!rs.length) return null; const g = rs.reduce((acc, r) => acc + r.x.grossEur, 0), net = rs.reduce((acc, r) => acc + r.x.netEur, 0); return { label: String(y), sub: 'netti ' + eur(net, 0), value: g, text: eur(g, 0), href: '#/dividendi?' + new URLSearchParams(Object.entries({ p: 'y' + y, t: tk }).filter(([, v]) => v)) }; }).filter(Boolean).concat(expEur ? [{ label: 'Prossimi 12 mesi', sub: 'attesi · ' + (() => { const pos = tk ? app.val.rows.find((r) => r.ticker === tk) : null; const v = pos ? pos.mv : app.val.value; return pct(expEur / v, 1, false) + ' annuo'; })(), value: expEur, text: eur(expEur, 0) }] : []), { label: 'Dividendi lordi per anno' })}
  </section>
  <section class="card"><div class="trend-h"><div class="ct">In arrivo${tk ? `<small>${esc(tk)}</small>` : ''}</div>${up.some((u) => u.estimated) ? `<button type="button" class="iconbtn sm" data-info="arrivo" aria-label="Da dove vengono le date">${ICON.info}</button>` : ''}</div>
    <div class="list">${up.slice(0, 8).map((u) => `<div class="row"><div class="w"><div class="t1">${esc(u.ticker)}${u.estimated ? ' <span class="badge-g">stima</span>' : ''}</div><div class="t2">${u.fromHistory ? 'verso il ' : ''}${dIt(u.pay, true)} · ${fmt(u.qty, 0)} × ${cur(u.perShare, u.ccy, 2)}</div></div><div class="amt"><span>${eur(u.gross / (M.fxNow(u.ccy) || 1))}</span><small>lordi</small></div></div>`).join('') || '<p class="note">Nessun dividendo atteso.</p>'}</div></section>
  </div></div></div>`;
}

// ---------- Movimenti ----------
// Barra dei filtri comune a Movimenti e Dividendi: periodo, date a scelta e titolo.
// Filtri delle sezioni: chiusi mostrano solo un riepilogo e il pulsante con l'icona; aperti tutte le scelte.
function filterBar(base, cur, { years, tickers, types = null, typeDefault = 'tutti', pDefault = 'tutto', allLabel = 'Sempre', showAll = true }) {
  const q = (o) => { const x = { ...cur, ...o }; return base + '?' + new URLSearchParams(Object.entries(x).filter(([, v]) => v)).toString(); };
  const ps = [...(showAll ? [['tutto', allLabel]] : []), ['1m', '1 mese'], ['3m', '3 mesi'], ['6m', '6 mesi'], ['ytd', 'Da inizio anno'], ['1a', '12 mesi'], ...years.map((x) => ['y' + x, String(x)]), ['date', 'Date…']];
  const open = app.filtOpen === base;
  const pLabel = cur.p === 'date' ? (cur.da || cur.a ? `${cur.da ? 'dal ' + dShort(cur.da) : ''}${cur.a ? ' al ' + dShort(cur.a) : ''}`.trim() : 'date a scelta') : ((ps.find(([k]) => k === cur.p) || [])[1] || '');
  const tLabel = types ? ((types.find(([k]) => k === cur.f) || [])[1] || '') : '';
  const n = (types && cur.f && cur.f !== typeDefault ? 1 : 0) + (cur.p && cur.p !== pDefault ? 1 : 0) + (cur.t ? 1 : 0);
  const summary = [tLabel && cur.f !== typeDefault ? tLabel : '', pLabel, cur.t || 'tutti i titoli'].filter(Boolean).join(' · ');
  const head = `<div class="fhead"><button type="button" class="fsum" data-ftoggle="${esc(base)}" aria-expanded="${open}">${esc(summary)}</button>
    <button type="button" class="fbtn ${open ? 'on' : ''}" data-ftoggle="${esc(base)}" aria-expanded="${open}" aria-label="${open ? 'Chiudi i filtri' : 'Apri i filtri'}">${ICON.filter}<span>Filtri</span>${n ? `<b>${n}</b>` : ''}</button></div>`;
  if (!open) return head;
  return `${head}<div class="fpanel">
  ${types ? `<div class="flbl">Tipo</div><div class="chips">${types.map(([k, l]) => `<a class="chip ${k === cur.f ? 'on' : ''}" href="${q({ f: k })}">${l}</a>`).join('')}</div>` : ''}
  <div class="flbl">Periodo</div><div class="chips" role="group" aria-label="Periodo">${ps.map(([k, l]) => `<a class="chip ${k === cur.p ? 'on' : ''}" href="${q({ p: k, ...(k === 'date' ? {} : { da: '', a: '' }) })}">${l}</a>`).join('')}</div>
  ${cur.p === 'date' ? `<form class="dates" data-dates="${base}"><label>Dal<input type="date" name="da" value="${esc(cur.da || '')}"></label><label>Al<input type="date" name="a" value="${esc(cur.a || '')}"></label><button class="btn light">Mostra</button></form>` : ''}
  <div class="dates" style="margin-top:12px"><label>Titolo<select data-tsel="${esc(q({ t: '' }))}">
    <option value="">Tutti i titoli</option>${tickers.map((t) => `<option ${t === cur.t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
    ${cur.t ? `<a class="chip on" href="${q({ t: '' })}" style="align-self:flex-end">${esc(cur.t)} ✕</a>` : ''}</div>
  ${n ? `<a class="freset" href="${base}?${types ? 'f=' + typeDefault + '&' : ''}p=${pDefault}">Azzera i filtri</a>` : ''}</div>`;
}
function wireFilters() {
  document.querySelectorAll('[data-ftoggle]').forEach((b) => b.onclick = () => { const k = b.dataset.ftoggle; app.filtOpen = app.filtOpen === k ? null : k; app._keepScroll = true; render(); });
  document.querySelectorAll('[data-dates]').forEach((fd) => fd.onsubmit = (e) => {
    e.preventDefault(); const x = new FormData(fd); const u = new URLSearchParams(location.hash.split('?')[1] || '');
    u.set('p', 'date'); u.set('da', x.get('da') || ''); u.set('a', x.get('a') || ''); location.hash = fd.dataset.dates + '?' + u.toString();
  });
  document.querySelectorAll('[data-tsel]').forEach((sel) => sel.onchange = () => {
    const [b, qs] = sel.dataset.tsel.split('?'); const u = new URLSearchParams(qs || ''); if (sel.value) u.set('t', sel.value); location.hash = b + '?' + u.toString();
  });
}
const tickerOfIsin = (isin) => secInfo(isin).ticker || isin;

// Periodo dei movimenti: tutto, ultimi giorni, anno in corso, un anno preciso o date scelte.
function movesRange(p, da, a) {
  const t = M.today();
  if (p === 'date') return [da || '0000-01-01', a || t];
  if (/^y\d{4}$/.test(p)) return [p.slice(1) + '-01-01', p.slice(1) + '-12-31'];
  if (p === 'ytd') return [t.slice(0, 4) + '-01-01', t];
  const days = { '1m': 30, '3m': 91, '6m': 182, '1a': 365 }[p];
  return days ? [M.addDays(t, -days), t] : ['0000-01-01', '9999-12-31'];
}
function viewMoves(f, p, da, a, tk) {
  const items = [];
  for (const t of app.state.tx.values()) if (!t.corporate) items.push({ d: t.date, tm: t.time, type: 'trade', t });
  for (const m of app.state.mv.values()) if (['dividend', 'deposit', 'withdrawal', 'connection', 'promo'].includes(m.kind)) items.push({ d: m.valueDate || m.date, tm: m.time, type: m.kind, m });
  const years = [...new Set(items.map((i) => Number(i.d.slice(0, 4))))].sort((x, y) => y - x);
  const flt = { tutti: () => true, compravendite: (i) => i.type === 'trade', dividendi: (i) => i.type === 'dividend', versamenti: (i) => i.type === 'deposit' || i.type === 'withdrawal', costi: (i) => i.type === 'connection' }[f] || (() => true);
  const [from, to] = movesRange(p, da, a);
  const isinOf = (i) => (i.t ? i.t.isin : i.m.isin);
  const tickers = [...new Set(items.map(isinOf).filter(Boolean).map(tickerOfIsin))].sort();
  const list = items.filter(flt).filter((i) => i.d >= from && i.d <= to).filter((i) => !tk || (isinOf(i) && tickerOfIsin(isinOf(i)) === tk)).sort((x, y) => (y.d + y.tm).localeCompare(x.d + x.tm));
  const saleBy = new Map(); for (const s of app.res.secs.values()) for (const x of s.sales) saleBy.set(x.id, x);
  // Totali del periodo, in euro.
  const tot = { buy: 0, sell: 0, pl: 0, fees: 0, div: 0, dep: 0, n: list.length };
  for (const i of list) {
    if (i.t) { if (i.t.qty > 0) tot.buy += -i.t.total; else { tot.sell += i.t.total; const sl = saleBy.get(i.t.id); if (sl) tot.pl += sl.pl; } tot.fees += -(i.t.fee + (i.t.autofx || 0)); }
    else if (i.type === 'dividend') tot.div += divInfo(i.m).netEur;
    else if (i.type === 'deposit' || i.type === 'withdrawal') tot.dep += i.m.amount;
    else if (i.type === 'connection') tot.fees += -i.m.amount;
  }
  let lastM = '', html = '';
  for (const i of list.slice(0, 400)) {
    const mk = i.d.slice(0, 7);
    if (mk !== lastM) { html += `</div><div class="month-h">${MESI_L[Number(mk.slice(5)) - 1]} ${mk.slice(0, 4)}</div><div class="card list">`; lastM = mk; }
    if (i.t) {
      const t = i.t, tk = secInfo(t.isin).ticker || t.product;
      const sale = saleBy.get(t.id);
      html += tradeRow(t, `${t.qty > 0 ? 'Acquisto' : 'Vendita'} ${tk}`, sale, '#/t/' + encodeURIComponent(t.isin));
    } else {
      const m = i.m, tk = m.isin ? (secInfo(m.isin).ticker || m.product) : '';
      if (i.type === 'dividend') { html += divRow(m, 'Dividendo ' + tk, m.isin ? '#/t/' + encodeURIComponent(m.isin) : null); continue; }
      const label = { deposit: 'Versamento', withdrawal: 'Prelievo', connection: 'Canone di connessione', promo: 'Promozione DEGIRO' }[i.type];
      html += `<div class="row"><div class="w"><div class="t1">${esc(label)}</div><div class="t2">${dShort(i.d)}${i.type === 'connection' ? ' · ' + esc(m.desc.replace(/^DEGIRO /, '')) : ''}</div></div><div class="amt ${m.amount > 0 ? 'up' : ''}">${cur(m.amount, m.ccy, 2, { signed: true, mask: true })}</div></div>`;
    }
  }
  html = html.replace(/^<\/div>/, '') + (html ? '</div>' : '');
  const q = (o) => { const x = { f, p, da, a, t: tk, ...o }; return '#/movimenti?' + new URLSearchParams(Object.entries(x).filter(([, v]) => v)).toString(); };
  const fs = [['tutti', 'Tutti'], ['compravendite', 'Compravendite'], ['dividendi', 'Dividendi'], ['versamenti', 'Versamenti'], ['costi', 'Canoni']];
  const summary = list.length ? `<div class="card" style="margin-bottom:6px"><div class="ct">${tot.n} movimenti${tk ? ' di ' + esc(tk) : ''}<small>${p === 'tutto' ? 'Dall\'inizio' : `Dal ${dShort(from)} al ${dShort(to > M.today() ? M.today() : to)}`}</small></div>
    ${tot.buy ? `<div class="kv"><span>Acquisti</span><span>${eur(tot.buy)}</span></div>` : ''}
    ${tot.sell ? `<div class="kv"><span>Vendite</span><span>${eur(tot.sell)}</span></div><div class="kv"><span>Plus e minus realizzate (LIFO)</span><strong class="${cls(tot.pl)}">${eur(tot.pl, 2, { signed: true })}</strong></div>` : ''}
    ${tot.div ? `<div class="kv"><span>Dividendi netti dopo le tasse</span><strong class="up">${eur(tot.div)}</strong></div>` : ''}
    ${tot.dep ? `<div class="kv"><span>Versamenti netti</span><span>${eur(tot.dep)}</span></div>` : ''}
    ${tot.fees ? `<div class="kv"><span>Costi del broker</span><span>${eur(tot.fees)}</span></div>` : ''}
  </div>` : '';
  return `<header class="hero"><h1>Movimenti</h1>
  ${filterBar('#/movimenti', { f, p, da, a, t: tk }, { years, tickers, types: fs })}
  </header>
  <div class="pad wrap narrow">${summary}${html || '<div class="card">Nessun movimento in questo periodo.</div>'}</div>`;
}

// ---------- Altro ----------
function viewMore(sub) {
  const back = `<a class="back" href="#/altro">${ICON.back}Altro</a>`;
  if (sub === 'importa') return `<header class="hero">${back}<h1>Importa ed esporta</h1></header><div class="pad wrap narrow"><div class="card stack">
    <p style="margin:0;font-size:15px;line-height:1.45">Dalla piattaforma web di DEGIRO, sezione <strong>Attività</strong>, scarica in formato <strong>CSV</strong> le <strong>Transazioni</strong> e l'<strong>Estratto conto</strong>. Puoi caricare anche file che si sovrappongono: i movimenti già presenti vengono saltati.</p>
    <div class="drop" id="drop"><p>Trascina qui i due file CSV (o il file delle opportunità), oppure</p><label class="btn">Scegli i file<input type="file" id="files" multiple></label></div>
    <div id="imp-out">${app.importMsg || ''}</div></div>
    <div class="card stack" style="margin-top:12px"><div class="ct">Esporta</div>
    <p style="margin:0;font-size:15px;line-height:1.45;color:var(--muted)">Scarica la lista delle opportunità com'è adesso (titoli, fondi, ingressi, budget) nello stesso formato <strong>opportunita.json</strong> che si importa qui. Il file non è cifrato: contiene la tua watchlist e il budget.</p>
    <button type="button" class="btn light block" id="exp-opp" ${app.state.opp.size ? '' : 'disabled'}>Esporta lista Opportunità</button></div></div>`;
  if (sub === 'costi') return viewCosts(back);
  if (sub === 'fisco') return viewTax(back);
  if (sub === 'impostazioni') return viewSettings(back);
  const k = M.keys();
  return `<header class="hero"><h1>Altro</h1></header>
  <div class="pad wrap narrow"><div class="card list">
    <a href="#/altro/importa"><div class="w"><div class="t1">Importa ed esporta</div><div class="t2">Transazioni ed estratto conto DEGIRO, lista delle opportunità (anche in uscita) · ${esc(lastImportText())}</div></div><span aria-hidden="true">›</span></a>
    <a href="#/grafici"><div class="w"><div class="t1">Grafici</div><div class="t2">Costruisci i tuoi grafici su portafoglio e singoli titoli${app.state.chart.size ? ' · ' + app.state.chart.size + ' salvati' : ''}</div></div><span aria-hidden="true">›</span></a>
    <a href="#/altro/fisco"><div class="w"><div class="t1">Fisco e minus</div><div class="t2">Risultato per anno, minus con scadenza, imposte stimate</div></div><span aria-hidden="true">›</span></a>
    <a href="#/altro/costi"><div class="w"><div class="t1">Costi del broker</div><div class="t2">Commissioni, cambio automatico, canoni</div></div><span aria-hidden="true">›</span></a>
    <a href="#/altro/impostazioni"><div class="w"><div class="t1">Impostazioni</div><div class="t2">${k.finnhub ? 'Prezzi attivi' : 'Manca la chiave per i prezzi'} · ${k.alphavantage ? 'dividendi attivi' : 'manca la chiave per i dividendi'} · sincronizzazione</div></div><span aria-hidden="true">›</span></a>
  </div>
  <div class="sp"></div>
  <div class="card list">
    <div class="row"><div class="w"><div class="t1">Backup cifrato</div><div class="t2">File da salvare su iCloud Drive</div></div><button class="btn light" id="bk">Salva</button></div>
    <div class="row"><div class="w"><div class="t1">Password dell'archivio</div><div class="t2">La stessa di The Ledger, se l'archivio è condiviso</div></div><button class="btn light" id="chpw">Cambia</button></div>
    <div class="row"><div class="w"><div class="t1">Blocca l'app</div><div class="t2">Serve la password per riaprirla</div></div><button class="btn light" id="lock">Blocca</button></div>
  </div>
  <p class="note" style="text-align:center;margin-top:18px">The Portfolio ${VERSION} · i tuoi dati, il tuo codice<br>
  <button type="button" id="upd" class="n" style="background:none;border:0;color:var(--blue);font-size:14.5px;text-decoration:underline;min-height:40px;cursor:pointer">Cerca aggiornamenti</button></p></div>`;
}

function viewCosts(back) {
  const c = app.res.costs;
  const dfx = {}; for (const m of app.state.mv.values()) if (m.kind === 'dividend') { const x = divInfo(m); dfx[x.d.slice(0, 4)] = (dfx[x.d.slice(0, 4)] || 0) + x.fxCost; }
  const ys = [...new Set([...Object.keys(c), ...Object.keys(dfx)])].sort().reverse();
  for (const y of ys) c[y] ||= { fees: 0, autofx: 0, connection: 0, trades: 0 };
  const tot = ys.reduce((a, y) => ({ fees: a.fees + c[y].fees, autofx: a.autofx + c[y].autofx + (dfx[y] || 0), connection: a.connection + c[y].connection }), { fees: 0, autofx: 0, connection: 0 });
  return `<header class="hero">${back}<h1>Costi del broker</h1>
  <div class="stats"><div><div class="lbl">Totale</div><div class="v">${eur(tot.fees + tot.autofx + tot.connection)}</div></div><div><div class="lbl">Commissioni</div><div class="v">${eur(tot.fees)}</div></div><div><div class="lbl">Cambio AutoFX</div><div class="v">${eur(tot.autofx)}</div></div></div></header>
  <div class="pad wrap narrow">${ys.map((y) => { const x = c[y]; const t = x.fees + x.autofx + x.connection + (dfx[y] || 0); return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:baseline"><div class="ct">${y}</div><strong class="n">${eur(t)}</strong></div>
  <div class="kv"><span>Commissioni su ${x.trades} operazioni</span><span>${eur(x.fees)}</span></div><div class="kv"><span>Cambio valuta automatico (0,25%)</span><span>${eur(x.autofx)}</span></div>${dfx[y] ? `<div class="kv"><span>Cambio sui dividendi</span><span>${eur(dfx[y])}</span></div>` : ''}<div class="kv"><span>Canoni di connessione alle borse</span><span>${eur(x.connection)}</span></div></div>`; }).join('')}
  <p class="note" style="">Le commissioni d'acquisto e di vendita entrano nel calcolo delle plusvalenze, e così il cambio automatico se l'opzione in Impostazioni è attiva. Il cambio sui dividendi e i canoni di connessione no: le tasse sui dividendi si calcolano sul lordo, senza dedurre costi.${app.res.promo ? ` Hai ricevuto ${eur(app.res.promo)} di promozioni DEGIRO.` : ''}</p></div>`;
}

function viewTax(back) {
  const f = app.res.fiscal; const ys = Object.keys(f).sort().reverse(); const ov = app.state.cfg.realizedOverride || {};
  const mode = app.state.cfg.taxMode || 'netto';
  return `<header class="hero">${back}<h1>Fisco e minus</h1>
  <div class="stats"><div><div class="lbl">Minus da usare</div><div class="v">${eur(app.res.minusTotal)}</div></div><div><div class="lbl">Realizzato ${thisYear()}</div><div class="v ${cls((f[thisYear()] || {}).result)}">${eur((f[thisYear()] || {}).result || 0, 2, { signed: true })}</div></div><div><div class="lbl">Imposte ${thisYear()}</div><div class="v">${eur(((f[thisYear()] || {}).tax || 0) + ((app.res.div[thisYear()] || { tax: {} }).tax[mode] || 0))}</div></div></div></header>
  <div class="pad wrap narrow">
  <div class="card"><div class="ct">Minus da riportare</div>${app.res.minus.map((p) => `<div class="kv"><span>Dal ${p.year} · utilizzabile fino al 31/12/${p.expires}</span><strong class="down">${eur(p.left)}</strong></div>`).join('') || '<p class="note">Nessuna.</p>'}</div>
  ${ys.map((y) => { const x = f[y]; const d = app.res.div[y]; return `<div class="card"><div class="ct">${y}</div>
    <div class="kv"><span>Plus/minus calcolate (LIFO, cambi BCE)</span><span class="${cls(x.computed)}">${eur(x.computed, 2, { signed: true })}</span></div>
    <div class="kv"><span>Risultato dichiarato</span><span><input class="n" data-ov="${y}" inputmode="decimal" aria-label="Risultato dichiarato ${y}" placeholder="come calcolato" value="${ov[y] != null ? fmt(ov[y]).replace(/\./g, '') : ''}" style="width:130px;height:36px;text-align:right;border:1px solid var(--edge);border-radius:4px;padding:0 8px"></span></div>
    <div class="kv"><span>Minus usate</span><span>${eur(x.used)}</span></div>
    <div class="kv"><span>Imposta su plusvalenze (quadro RT)</span><strong>${eur(x.tax)}</strong></div>
    ${d ? `<div class="kv"><span>Imposta su dividendi (quadro RM)</span><strong>${eur(d.tax[mode])}</strong></div>` : ''}</div>`; }).join('')}
  <p class="note" style="">Se in dichiarazione hai riportato un importo diverso da quello calcolato (per esempio quello del rendiconto DEGIRO), scrivilo nel "Risultato dichiarato": le minus si riportano da quello. Non sono un commercialista: verifica sempre con il tuo.</p></div>`;
}

const hhmm = (d) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

function viewSettings(back) {
  const k = M.keys(); const s = app.sync.cfg; const mode = app.state.cfg.taxMode || 'netto';
  return `<header class="hero">${back}<h1>Impostazioni</h1></header><div class="pad wrap narrow">
  <div class="card stack"><div class="ct">Aspetto</div>
    <div class="chips" role="group" aria-label="Aspetto">${[['sun', 'Alba e tramonto'], ['auto', 'Come iPhone e Mac'], ['light', 'Chiaro'], ['dark', 'Scuro']].map(([v, l]) => `<button type="button" class="chip ${v === window.tpTheme.mode() ? 'on' : ''}" data-theme-set="${v}" aria-pressed="${v === window.tpTheme.mode()}">${l}</button>`).join('')}</div>
    <p class="note" style="margin:12px 0 0">${(() => { const t = window.tpTheme.sun(new Date()); return `Con «Alba e tramonto» oggi è chiaro dalle ${hhmm(t.rise)} alle ${hhmm(t.set)}, come in The Ledger.`; })()} La scelta vale solo per questo dispositivo.</p></div>
  <form class="card stack" id="f-keys"><div class="ct">Dati di mercato</div>
    <p class="note" style="margin:0">Le chiavi sono gratuite. Si salvano cifrate nel tuo archivio: con la sincronizzazione attiva arrivano anche sugli altri dispositivi.</p>
    <label class="field">Chiave Finnhub (prezzi) · finnhub.io → Get free API key<input class="small" name="finnhub" value="${esc(k.finnhub)}" autocomplete="off"></label>
    <label class="field">Chiave Alpha Vantage (dividendi e fondamentali) · alphavantage.co → Get free API key<input class="small" name="alphavantage" value="${esc(k.alphavantage)}" autocomplete="off"></label>
    <p class="note" style="margin:0">Alpha Vantage gratuito: 25 richieste al giorno per chiave, da dividere tra tutti i dispositivi. ${avStatusHtml()}</p>
    ${(() => { const f = M.fxSource('USD'); return f.rate ? `<div><div class="kv"><span>Cambio €/$ in uso</span><strong>${fmt(f.rate, 4)}</strong></div><p class="note" style="margin:8px 0 0">${f.src === 'BCE' ? `Cambio BCE del ${dIt(f.d)}: le fonti di mercato non rispondono.` : `Di mercato, da ${f.src}, ${new Date(f.t).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`} Serve a valutare il portafoglio; costi, plusvalenze e dividendi restano al cambio BCE.</p></div>` : ''; })()}
    <button class="btn">Salva e aggiorna</button></form>
  <div class="card stack"><div class="ct">Imposta sui dividendi esteri</div>
    ${[['netto', 'Sul netto frontiera (consigliato)'], ['lordo', 'Sul lordo, come il rendiconto DEGIRO'], ['credito', 'Con credito della ritenuta USA (posizione contenziosa)']].map(([v, l]) => `<label class="n" style="display:flex;gap:10px;align-items:center;min-height:40px;font-size:15px"><input type="radio" name="tm" value="${v}" ${v === mode ? 'checked' : ''}> ${l}</label>`).join('')}</div>
  <div class="card stack"><div class="ct">Costi nel calcolo delle plusvalenze</div>
    <p class="note" style="margin:0">Le commissioni d'acquisto e di vendita sono sempre incluse. Il costo del cambio automatico (AutoFX 0,25%) è un onere legato all'operazione: includerlo riduce le plusvalenze e aumenta le minus. Il rendiconto DEGIRO non lo include.</p>
    <label class="n" style="display:flex;gap:10px;align-items:center;min-height:40px;font-size:15px"><input type="checkbox" id="incfx" ${app.state.cfg.includeAutofx !== false ? 'checked' : ''}> Includi l'AutoFX nel costo fiscale</label></div>
  <div class="card stack"><div class="ct">Sincronizzazione</div>
    <p class="note" style="margin:0">${s.url ? `Database: ${esc(s.url.replace('https://', ''))}${app.sync.loggedIn ? ' · accesso come ' + esc(s.session.email || '') : ' · accesso non effettuato'}${s.lastSync ? ' · ultima ' + new Date(s.lastSync).toLocaleString('it-IT') : ''}` : 'Non configurata: i dati restano solo su questo dispositivo.'}</p>
    ${s.url && app.sync.loggedIn ? `<button class="btn light" id="sync-now">Sincronizza ora</button>` : ''}
    <div class="err" id="sync-err" role="alert"></div>
    <details ${app.sync.loggedIn ? '' : 'open'}><summary class="n" style="font-size:14.5px;color:var(--blue);cursor:pointer">Configura</summary><form id="f-sync" class="stack" style="margin-top:10px">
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
    const ex = $('#exp-opp'); if (ex) ex.onclick = () => exportOpps();
  }
  if (sub === 'impostazioni') {
    $('#f-keys').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target); const k = { finnhub: String(fd.get('finnhub') || '').trim(), alphavantage: String(fd.get('alphavantage') || '').trim() }; M.setKeys(k); await saveCfg({ apiKeys: k }); toast('Chiavi salvate su tutti i dispositivi'); refreshAll(true); };
    $('#incfx').onchange = async (e) => { await saveCfg({ includeAutofx: e.target.checked }); recompute(); toast(e.target.checked ? 'AutoFX incluso nel costo fiscale' : 'AutoFX escluso dal costo fiscale'); };
    document.querySelectorAll('[data-theme-set]').forEach((b) => b.onclick = () => { window.tpTheme.set(b.dataset.themeSet); app._keepScroll = true; render(); });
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
    $('#chpw').onclick = () => renderChangePw();
  }
}

// Esporta la watchlist delle Opportunità nel formato di import (tp-opportunita).
// Su iPhone usa il foglio di condivisione (Salva su File, Mail, Claude…); altrove scarica il file.
async function exportOpps() {
  const keys = ['ticker', 'name', 'fund', 'entry', 'quarter', 'year', 'fundShares', 'crash', 'target', 'budget'];
  const items = [...app.state.opp.values()].sort((a, b) => String(a.ticker).localeCompare(String(b.ticker)))
    .map((o) => Object.fromEntries(keys.map((k) => [k, k === 'budget' ? !!o[k] : (o[k] ?? null)])));
  const data = { kind: 'tp-opportunita', version: 1, exported: new Date().toISOString(), budget: app.state.cfg.budget || 0, weights: budgetPins() || undefined, items };
  const name = `opportunita-${M.today()}.json`;
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  try {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (er) { if (er && er.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`Esportati ${items.length} titoli`);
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
      if (/\.json$/i.test(f.name) || text.trim().startsWith('{')) {
        const data = JSON.parse(text);
        if (data.kind !== 'tp-opportunita' || !Array.isArray(data.items)) throw new Error('file JSON non riconosciuto');
        const items = data.items.filter((o) => o && o.ticker).map((o) => { const t = String(o.ticker).toUpperCase(); return ['opp:' + t, { ...o, ticker: t, budget: !!(o.budget || app.state.opp.get(t)?.budget) }]; }); // il file non toglie mai un titolo dal budget
        await app.store.putMany(items); items.forEach(([id, o]) => app.state.opp.set(o.ticker, o));
        if (data.budget && !app.state.cfg.budget) await saveCfg({ budget: data.budget });
        const imp = Object.fromEntries(Object.entries(data.weights || {}).map(([k, v]) => [k.toUpperCase(), parsePct(v)]).filter(([, v]) => v != null));
        if (Object.keys(imp).length && !budgetPins()) await saveCfg({ weights: imp });
        lines.push(`<div class="kv"><span>${esc(f.name)} · Opportunità</span><span>${items.length} titoli</span></div>`);
        addedMv += items.length;
        continue;
      }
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

// ---------- Termine di paragone: gli stessi soldi, negli stessi giorni, nell'S&P 500 ----------
function benchFor(sel, flows) {
  const B = M.getBench(); if (!B || !B.w || B.w.length < 10) return null;
  const w = B.w;
  const at = (d) => { let lo = 0, hi = w.length - 1, best = null; while (lo <= hi) { const m = (lo + hi) >> 1; if (w[m][0] <= d) { best = w[m][1]; lo = m + 1; } else hi = m - 1; } return best ?? w[0][1]; };
  const today = M.today();
  const q = M.getQuotes().SPY;
  const last = w[w.length - 1];
  const nowAdj = q && q.price && last[2] ? q.price * (last[1] / last[2]) : last[1]; // prezzo di oggi riportato sulla serie rettificata
  const px = (d) => (d >= today ? nowAdj : at(d));
  const usd = (d) => (d >= today ? M.fxNow('USD') : (M.fx('USD', d) || M.fxLatest('USD') || 1));
  // flows: [{ d, eur }] soldi messi (positivi) o tolti (negativi) nell'S&P 500
  const fl = flows.slice().sort((a, b) => a.d.localeCompare(b.d));
  let i = 0, units = 0;
  const values = sel.map((p) => {
    while (i < fl.length && fl[i].d <= p.d) { units += fl[i].eur * usd(fl[i].d) / px(fl[i].d); i++; }
    return units * px(p.d) / usd(p.d);
  });
  return { values, adjusted: B.adjusted };
}

// ---------- Andamento nel tempo ----------
const PERIODS = [['1M', 30], ['3M', 91], ['6M', 182], ['YTD', 0], ['1A', 365], ['Tutto', null]];
function periodStart(key, first) {
  const t = M.today();
  if (key === 'YTD') return t.slice(0, 4) + '-01-01';
  const p = PERIODS.find((x) => x[0] === key);
  return p && p[1] ? M.addDays(t, -p[1]) : first;
}
// Dati dell'andamento per il periodo scelto (usati dalla scheda e dalla vista a schermo intero).
function trendData(key) {
  const H = history(); const pts = H.points;
  if (pts.length < 3) return null;
  const from = periodStart(key, pts[0].d);
  let i0 = pts.findIndex((p) => p.d >= from); if (i0 < 0) i0 = 0; if (i0 > 0) i0--; // parto dall'ultimo punto prima dell'inizio
  const sel = pts.slice(i0);
  const ret = periodReturn(pts, sel[0].d, sel[sel.length - 1].d);
  const a0 = sel[0], b0 = sel[sel.length - 1];
  const deps = [...app.state.mv.values()].filter((m) => m.kind === 'deposit' || m.kind === 'withdrawal').map((m) => ({ d: m.date, v: -m.amount / (m.ccy === 'EUR' ? 1 : M.fx(m.ccy, m.date) || 1) }));
  const fl = key === 'Tutto' ? deps.filter((f) => f.d <= b0.d) : [{ d: a0.d, v: -a0.total }, ...deps.filter((f) => f.d > a0.d && f.d <= b0.d)];
  fl.push({ d: b0.d, v: b0.total });
  const irr = xirr(fl);
  const tw = twr(pts, a0.d, b0.d);
  const bench = benchFor(sel, fl.filter((f) => f.v < 0 || f.d < b0.d).map((f) => ({ d: f.d, eur: -f.v })).filter((f) => f.d < b0.d || f.eur > 0));
  const benchEnd = bench ? bench.values[bench.values.length - 1] : null;
  const benchIrr = bench ? xirr([...fl.slice(0, -1), { d: b0.d, v: benchEnd }]) : null;
  const spanDays = (new Date(b0.d) - new Date(key === 'Tutto' && deps.length ? deps.map((f) => f.d).sort()[0] : a0.d)) / 86400000;
  const all = [...new Set([...app.res.positions.map((p) => p.ticker), ...pastTickers()].filter(Boolean))];
  const st = M.historyStatus(all);
  return { key, sel, ret, irr, tw, bench, benchEnd, benchIrr, spanDays, st, missing: st.total - st.have, b0 };
}
function trendChart(T, w, h) {
  const { sel, bench, key } = T;
  const long = key === 'Tutto' || key === '1A';
  return lineChart({
    xs: sel.map((p) => p.d), width: w, height: h, label: 'Valore del portafoglio, capitale versato e S&P 500 nel tempo',
    series: [
      { name: 'Il tuo conto', values: sel.map((p) => p.total), color: C.me },
      { name: 'Versati', values: sel.map((p) => p.deposits), color: C.ref, dash: true },
      ...(bench ? [{ name: 'S&P 500', values: bench.values, color: C.spx }] : []),
    ],
    band: [0, 1], yfmt: kfmt, xfmt: (d) => { const [y, m] = d.split('-'); return MESI[Number(m) - 1] + (long ? " '" + y.slice(2) : ''); },
    capfmt: (i) => { const p = sel[i], it = (v, name, color, dash) => `<span class="cv"><b>${v}</b><span><i style="border-color:${color}${dash ? ';border-top-style:dotted' : ''}"></i>${name}</span></span>`;
      return `<strong class="cd">${dShort(p.d)}</strong>${it(eur(p.total, 0), 'Il tuo conto', C.me)}${bench ? it(eur(bench.values[i], 0), 'S&amp;P 500', C.spx) : ''}${it(eur(p.deposits, 0) + (p.missing.length ? '*' : ''), 'Versati', C.ref, true)}`; },
  });
}
const periodChips = (key) => `<div class="chips seg" role="group" aria-label="Periodo">${PERIODS.map(([k]) => `<button type="button" class="chip ${k === key ? 'on' : ''}" data-period="${k}" aria-pressed="${k === key}">${k}</button>`).join('')}</div>`;
function trendBlock() {
  const key = app.period || '1A';
  const T = trendData(key); if (!T) return '';
  const { ret, irr, tw, bench, benchEnd, benchIrr, missing } = T;
  const diff = bench ? T.b0.total - benchEnd : null;
  const tile = (lbl, val, sub, c = '') => `<div class="tile"><div class="lbl">${lbl}</div><div class="tv ${c}">${val}</div>${sub ? `<div class="ts">${sub}</div>` : ''}</div>`;
  return `<section class="card trend" style="margin-bottom:36px">
    <div class="trend-h"><div class="ct">Andamento<small>In verde quanto il conto vale più dei soldi versati, in rosso quanto vale meno</small></div>
      <span style="white-space:nowrap"><button type="button" class="iconbtn sm" data-info="andamento" aria-label="Come leggere questi numeri">${ICON.info}</button><button type="button" class="iconbtn sm" data-expand="trend" aria-label="Ingrandisci il grafico">${ICON.expand}</button></span></div>
    ${ret ? `<div class="fig ${cls(ret.gain)}" style="margin-top:12px">${eur(ret.gain, 0, { signed: true })} <small>${pct(ret.pct, 1)}</small></div>
    <div class="csub">${key === 'Tutto' ? 'Guadagno dall\'inizio' : 'Guadagno nel periodo'}, al netto dei versamenti</div>` : ''}
    ${bench ? `<p class="vsb">${Math.abs(diff) < 0.5 ? "<strong>In linea con l'S&amp;P 500</strong>" : `<strong class="${cls(diff)}">${eur(Math.abs(diff), 0)} ${diff > 0 ? 'più' : 'meno'} dell'S&amp;P 500</strong>`}, con gli stessi versamenti</p>` : ''}
    ${trendChart(T, cw(), window.innerWidth < 900 ? 250 : 340)}
    ${periodChips(key)}
    <div class="tiles">
      ${irr != null ? tile('IRR annuo', pct(irr, 1), 'sui tuoi versamenti', cls(irr)) : ''}
      ${benchIrr != null ? tile('S&amp;P 500 annuo', pct(benchIrr, 1), irr == null ? 'stessi versamenti' : Math.abs(irr - benchIrr) < 0.0005 ? 'come te' : `${fmt(Math.abs(irr - benchIrr) * 100, 1)} punti ${irr > benchIrr ? 'meno' : 'più'} di te`) : ''}
      ${tw && tw.annual != null ? tile('TWR annuo', pct(tw.annual, 1) + (missing > 0 ? '*' : ''), 'delle tue scelte', cls(tw.annual)) : ''}
    </div>
    ${missing > 0 || T.spanDays < 365 ? `<p class="note">${missing > 0 ? `* Storico prezzi ${T.st.have}/${T.st.total}: in completamento.` : ''}${T.spanDays < 365 ? ' Periodo sotto l\'anno: tassi annui indicativi.' : ''}</p>` : ''}
  </section>`;
}

// ---------- Spiegazioni (pannello che si apre con ⓘ) ----------
const INFO = {
  andamento: () => { const T = trendData(app.period || '1A') || {}; return `<h2>Come leggere l'andamento</h2>
    <p><strong>Guadagno nel periodo</strong>: quanto è cresciuto il conto (titoli più liquidità), togliendo i soldi che hai versato nel frattempo.</p>
    <p><strong>IRR</strong>: il tasso annuo composto che hanno reso i tuoi soldi, tenendo conto di quanto e quando li hai versati. È come un deposito che rende ogni anno quella percentuale.</p>
    <p><strong>TWR</strong>: il rendimento annuo delle tue scelte di investimento, senza l'effetto dei versamenti. Si usa per confrontarsi con un indice o un fondo.</p>
    <p><strong>S&P 500</strong>: quanto avresti oggi se ogni versamento fosse andato, lo stesso giorno, in un ETF sull'S&P 500${T.bench && T.bench.adjusted ? ' con i dividendi reinvestiti' : ''}: ${T.benchEnd ? eur(T.benchEnd, 0) : '—'}${T.benchIrr != null ? ', ' + pct(T.benchIrr, 1) + ' annuo' : ''}. In euro al cambio BCE di ogni versamento, senza commissioni né tasse dell'ETF.</p>
    ${(app.period || '1A') !== 'Tutto' ? '<p>Per i periodi parziali il calcolo parte dal valore del conto all\'inizio del periodo.</p>' : ''}
    ${T.missing > 0 ? `<p><strong>*</strong> Lo storico prezzi è scaricato per ${T.st.have} titoli su ${T.st.total}. Si completa da solo (Alpha Vantage gratuito: 25 richieste al giorno); intanto per i titoli mancanti uso l'ultimo prezzo di acquisto o vendita. Il valore di oggi è sempre esatto.</p>` : ''}`; },
  budget: () => `<h2>Come si divide il budget</h2>
    <p><strong>Peso del fondo</strong>: quanto il fondo ha investito in ogni titolo «nel budget» (azioni del fondo × prezzo d'ingresso), in percentuale sul totale. È il riferimento e resta sempre visibile.</p>
    <p><strong>Peso tuo</strong>: con «Modifica pesi» fissi la percentuale dei titoli che vuoi. Gli altri si dividono il resto in proporzione al fondo, così il totale è sempre 100%.</p>
    <p>Accanto al nome c'è il peso che hai dato al titolo, e quello del fondo. Sotto la barra leggi la differenza dal previsto di quel titolo, in percentuale e in euro: <strong>−</strong> quanto manca, <strong>+</strong> quanto sei oltre. In fondo c'è la stessa differenza per tutto il budget.</p>
    <p><strong>Liquidità mancante</strong>, in cima alla pagina: i soldi disponibili (conto titoli e conto corrente, oltre la scorta) meno la somma di quanto manca a ogni titolo.</p>
    <p><strong>Vendendoli</strong>: lo stesso conto se vendessi la parte oltre il previsto e i titoli fuori dal budget. È una stima ai prezzi di oggi, prima di tasse e commissioni, quindi non coincide con lo scostamento delle barre, che è calcolato su quanto hai speso.</p>
    <p>La fascia chiara è il <strong>previsto</strong>, cioè la tua quota per quel titolo. La barra azzurra è l'<strong>investito</strong>: quanto hai speso finora, commissioni comprese. Se superi il previsto, la barra continua in rosso. Il rombo oro, quando c'è, è il livello che avresti con il peso del fondo. Un titolo con peso 0% compare in fondo come «fuori dal budget».</p>`,
  sconto: () => `<h2>Distanza dall'ingresso</h2>
    <p>Quanto il prezzo di oggi è lontano dal prezzo d'ingresso stimato del fondo. In verde (−) oggi costa meno di quanto l'ha pagato il fondo; in rosso (+) costa di più.</p>
    <p>Tocca un titolo per i dettagli: quota della società in mano al fondo, minimo e massimo dell'anno, P/E, il tuo obiettivo e quanto investire al prossimo crollo.</p>`,
  rendimento: () => `<h2>Rendimento medio annuo</h2>
    <p><strong>A te</strong>: il tasso annuo che hanno reso i soldi messi in quel titolo (IRR), in euro. Conta la data e l'importo di ogni acquisto e vendita, i dividendi netti, le commissioni e il cambio. Non toglie l'imposta sulle plusvalenze.</p>
    <p>Se è passato meno di un anno dal primo acquisto vedi il <strong>risultato totale</strong>, cioè il guadagno diviso per tutto quello che hai speso in acquisti. Annualizzare pochi mesi darebbe numeri fuorvianti.</p>
    <p><strong>In borsa</strong>: la crescita media annua composta del titolo, in dollari e con i dividendi reinvestiti, chiunque lo abbia comprato e quando. Accanto trovi l'S&P 500 negli stessi periodi.</p>
    <p>È un dato sul passato, non una previsione. Un rendimento alto può voler dire che il titolo è già caro: guardalo insieme alla distanza dal prezzo del fondo.</p>
    <p class="note">Storico: Alpha Vantage, aggiornato ogni settimana per i titoli in portafoglio e ogni mese per gli altri.</p>`,
  arrivo: () => `<h2>Dividendi in arrivo</h2>
    <p>Le date annunciate (stacco e pagamento) arrivano da Alpha Vantage. Quando mancano, l'app stima il prossimo pagamento dai dividendi che hai già ricevuto: stessa cadenza e stesso importo per azione dell'ultimo, per le azioni che hai oggi. Le righe stimate sono segnate «stima».</p>
    <p class="note">${avStatusHtml()}</p>`,
  imposta: () => `<h2>Imposta sui dividendi</h2>
    <p>I dividendi esteri si tassano al 26% in dichiarazione (quadro RM del modello Redditi, l'anno dopo), sul lordo in euro al cambio BCE del giorno di pagamento, senza dedurre costi.</p>
    <p><strong>Sul netto frontiera</strong>: 26% dopo la ritenuta USA del 15%. <strong>Sul lordo</strong>: 26% sull'intero dividendo, come il rendiconto DEGIRO. <strong>Con credito</strong>: 11%, scalando la ritenuta USA (posizione contestata dall'Agenzia).</p>
    <p>Il metodo si sceglie in Altro → Impostazioni. Il costo del cambio è quello che DEGIRO trattiene convertendo i dollari: riduce quanto incassi, non le tasse.</p>`,
};
function openSheet(html) {
  closeSheet();
  const d = document.createElement('div'); d.className = 'sheet-bg'; d.id = 'sheet';
  d.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button type="button" class="iconbtn sheet-x" aria-label="Chiudi">✕</button>${html}</div>`;
  d.onclick = (e) => { if (e.target === d || e.target.closest('.sheet-x')) closeSheet(); };
  document.body.appendChild(d);
}
function closeSheet() { const d = $('#sheet'); if (d) d.remove(); }

// Se cambia la larghezza (rotazione, finestra), i grafici si ridisegnano invece di ingrandirsi.
// Mai mentre si scrive o con un pannello aperto: su iPhone la tastiera cambia solo l'altezza.
let lastW = window.innerWidth, wTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(wTimer);
  wTimer = setTimeout(() => {
    if (window.innerWidth === lastW || $('#full') || $('#sheet') || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return;
    lastW = window.innerWidth; if ($('#root [data-chart]')) { app._keepScroll = true; render(); }
  }, 150);
});

// ---------- Grafico a schermo intero (anche in orizzontale) ----------
function openFull(kind, arg) {
  closeFull();
  const d = document.createElement('div'); d.className = 'full'; d.id = 'full';
  document.body.appendChild(d); document.body.style.overflow = 'hidden';
  const draw = () => {
    // In verticale il grafico non si allunga oltre misura: linee troppo stirate fanno sembrare ripido ogni movimento.
    const w = window.innerWidth - 36, tall = window.innerHeight > window.innerWidth, h = Math.max(200, tall ? Math.min(window.innerHeight - 300, w * 1.4) : window.innerHeight - 190);
    let body = '';
    if (kind === 'trend') { const key = app.period || '1A'; const T = trendData(key); body = `<div class="full-h"><strong>Andamento</strong><button type="button" class="iconbtn full-x" aria-label="Chiudi">✕</button></div>${periodChips(key)}${T ? trendChart(T, w, h) : ''}`; }
    else if (kind === 'cb') { const sp = arg === '__draft' ? app.cbDraft : app.state.chart.get(arg); if (sp) body = `<div class="full-h"><strong>${esc(sp.name || cbAutoName(sp))}</strong><button type="button" class="iconbtn full-x" aria-label="Chiudi">✕</button></div>${cbChart(sp, w, h)}`; }
    else if (kind === 'price') { body = `<div class="full-h"><strong>${esc(secInfo(arg).ticker || '')} · prezzo</strong><button type="button" class="iconbtn full-x" aria-label="Chiudi">✕</button></div>${priceChartSvg(arg, w, h)}`; }
    d.innerHTML = body;
    d.querySelector('.full-x').onclick = closeFull;
    d.querySelectorAll('[data-period]').forEach((b) => b.onclick = () => { app.period = b.dataset.period; draw(); });
    wireCharts(d);
  };
  app._fullDraw = draw; draw();
  window.addEventListener('resize', draw);
}
function closeFull() {
  const d = $('#full'); if (!d) return;
  d.remove(); document.body.style.overflow = '';
  if (app._fullDraw) window.removeEventListener('resize', app._fullDraw);
  app._keepScroll = true; render();
}

// ---------- Grafici a scelta ----------
// Ogni grafico salvato è un record cifrato «chart:<id>» con le scelte fatte: dati, titoli, periodo, raggruppamento, tipo.
// I numeri si ricalcolano ogni volta dai movimenti e dai prezzi, quindi restano sempre aggiornati.
const CB_TYPES = { line: 'Linee', area: 'Aree', bar: 'Barre', stack: 'Barre impilate', donut: 'Ciambella', hbar: 'Barre orizzontali' };
const CB_GROUPS = [['auto', 'Automatico'], ['w', 'Settimana'], ['m', 'Mese'], ['q', 'Trimestre'], ['y', 'Anno']];
const CB_METRICS = [
  { g: 'Portafoglio', k: 'p.total', l: 'Valore del conto', kind: 'level', u: 'eur', types: ['area', 'line', 'bar'] },
  { g: 'Portafoglio', k: 'p.split', l: 'Titoli e liquidità', kind: 'level', u: 'eur', types: ['stack', 'line'] },
  { g: 'Portafoglio', k: 'p.vsdep', l: 'Conto e capitale versato', kind: 'level', u: 'eur', types: ['line', 'area'] },
  { g: 'Portafoglio', k: 'p.gain', l: 'Guadagno complessivo (conto − versati)', kind: 'level', u: 'eur', types: ['line', 'area', 'bar'] },
  { g: 'Portafoglio', k: 'p.idx', l: 'Rendimento base 100 e S&P 500', kind: 'level', u: 'idx', types: ['line'] },
  { g: 'Portafoglio', k: 'p.div', l: 'Dividendi netti', kind: 'flow', u: 'eur', types: ['bar', 'line'] },
  { g: 'Portafoglio', k: 'p.divsplit', l: 'Dividendi lordi: netto, tasse e cambio', kind: 'flow', u: 'eur', types: ['stack', 'bar'] },
  { g: 'Portafoglio', k: 'p.dep', l: 'Versamenti', kind: 'flow', u: 'eur', types: ['bar', 'line'] },
  { g: 'Portafoglio', k: 'p.trades', l: 'Acquisti e vendite', kind: 'flow', u: 'eur', types: ['bar', 'stack'] },
  { g: 'Portafoglio', k: 'p.real', l: 'Plus e minus realizzate', kind: 'flow', u: 'eur', types: ['bar', 'line'] },
  { g: 'Portafoglio', k: 'p.costs', l: 'Costi del broker', kind: 'flow', u: 'eur', types: ['stack', 'bar', 'line'] },
  { g: 'Singoli titoli', k: 't.px', l: 'Prezzo in valuta, con acquisti e vendite', kind: 'level', u: 'local', types: ['line'], t: 1 },
  { g: 'Singoli titoli', k: 't.pxe', l: 'Prezzo in euro', kind: 'level', u: 'eurp', types: ['line'], t: 1 },
  { g: 'Singoli titoli', k: 't.idx', l: 'Prezzo base 100 (confronto tra titoli)', kind: 'level', u: 'idx', types: ['line'], t: 1, bench: 1 },
  { g: 'Singoli titoli', k: 't.val', l: 'Valore della posizione', kind: 'level', u: 'eur', types: ['line', 'area', 'stack'], t: 1 },
  { g: 'Singoli titoli', k: 't.cost', l: 'Costo LIFO della posizione', kind: 'level', u: 'eur', types: ['line', 'stack'], t: 1 },
  { g: 'Singoli titoli', k: 't.pl', l: 'Guadagno latente', kind: 'level', u: 'eur', types: ['line', 'bar'], t: 1 },
  { g: 'Singoli titoli', k: 't.plp', l: 'Guadagno latente %', kind: 'level', u: 'pct', types: ['line'], t: 1 },
  { g: 'Singoli titoli', k: 't.w', l: 'Peso nel portafoglio', kind: 'level', u: 'pct', types: ['line', 'stack'], t: 1 },
  { g: 'Singoli titoli', k: 't.qty', l: 'Azioni possedute', kind: 'level', u: 'qty', types: ['line', 'bar'], t: 1 },
  { g: 'Singoli titoli', k: 't.gap', l: 'Distanza dall\'ingresso del fondo', kind: 'level', u: 'pct', types: ['line'], t: 1 },
  { g: 'Singoli titoli', k: 't.div', l: 'Dividendi netti', kind: 'flow', u: 'eur', types: ['bar', 'stack', 'line'], t: 1 },
  { g: 'Singoli titoli', k: 't.dps', l: 'Dividendo per azione (in valuta)', kind: 'flow', u: 'local4', types: ['bar', 'line'], t: 1 },
  { g: 'Singoli titoli', k: 't.net', l: 'Investito netto (acquisti − vendite)', kind: 'flow', u: 'eur', types: ['bar', 'stack', 'line'], t: 1 },
  { g: 'Singoli titoli', k: 't.real', l: 'Plus e minus realizzate', kind: 'flow', u: 'eur', types: ['bar', 'stack', 'line'], t: 1 },
  { g: 'Composizione', k: 'c.w', l: 'Peso dei titoli a fine periodo', kind: 'comp', u: 'eur', types: ['donut', 'hbar'] },
  { g: 'Composizione', k: 'c.sec', l: 'Peso per settore (oggi)', kind: 'comp', u: 'eur', types: ['donut', 'hbar'], noPeriod: 1 },
  { g: 'Composizione', k: 'c.div', l: 'Dividendi netti per titolo', kind: 'comp', u: 'eur', types: ['donut', 'hbar'] },
  { g: 'Composizione', k: 'c.pl', l: 'Guadagno latente per titolo a fine periodo', kind: 'comp', u: 'eur', types: ['hbar'], neg: 1 },
  { g: 'Composizione', k: 'c.real', l: 'Plus e minus realizzate per titolo', kind: 'comp', u: 'eur', types: ['hbar'], neg: 1 },
  { g: 'Composizione', k: 'c.costs', l: 'Costi del broker per tipo', kind: 'comp', u: 'eur', types: ['donut', 'hbar'] },
];
const CB_PRESETS = [
  { name: 'I miei titoli a confronto con l\'S&P 500', m: 't.idx', isins: null, bench: true, p: '1a', g: 'auto', type: 'line' },
  { name: 'Valore di ogni titolo nel tempo', m: 't.val', isins: null, p: 'tutto', g: 'm', type: 'stack' },
  { name: 'Dividendi netti per titolo, per trimestre', m: 't.div', isins: null, p: 'tutto', g: 'q', type: 'stack' },
  { name: 'Dove vanno i dividendi: netto, tasse e cambio', m: 'p.divsplit', p: 'tutto', g: 'y', type: 'stack' },
  { name: 'Peso per settore', m: 'c.sec', p: 'tutto', g: 'auto', type: 'donut' },
  { name: 'Rendimento del portafoglio e S&P 500', m: 'p.idx', p: 'tutto', g: 'auto', type: 'line' },
];
const cbMetric = (k) => CB_METRICS.find((x) => x.k === k) || CB_METRICS[0];
const CB_GRAY = 'var(--s0)';
// Tutti i titoli comprati almeno una volta: prima quelli in portafoglio.
function cbTitles() {
  const held = new Set(app.res.positions.map((p) => p.isin));
  const ccy = {}; for (const t of app.state.tx.values()) ccy[t.isin] = t.ccy;
  return [...new Set([...app.state.tx.values()].map((t) => t.isin))].map((isin) => ({ isin, tk: tickerOfIsin(isin), held: held.has(isin), ccy: ccy[isin] || 'EUR' }))
    .filter((x) => !app.res.secs.get(x.isin) || app.res.secs.get(x.isin).buys.length || x.held)
    .sort((a, b) => (b.held - a.held) || a.tk.localeCompare(b.tk));
}
// Colore fisso per titolo (non cambia se cambi la selezione); con più di 8 titoli in tutto segue l'ordine in cui li hai scelti.
function cbColor(isin, sel) {
  const all = cbTitles().map((x) => x.isin);
  const i = all.length <= PALETTE.length ? all.indexOf(isin) : sel.indexOf(isin);
  return PALETTE[Math.max(0, i) % PALETTE.length];
}
function cbSel(spec) {
  const T = cbTitles();
  const sel = (spec.isins && spec.isins.length ? spec.isins : T.filter((x) => x.held).map((x) => x.isin)).filter((i) => T.some((x) => x.isin === i));
  return sel.slice(0, 8);
}
function cbRange(spec, first) {
  const [a, b] = movesRange(spec.p || 'tutto', spec.da, spec.a);
  return [a < first ? first : a, b > M.today() ? M.today() : b];
}
const cbDays = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
function cbGroup(spec, m, from, to) {
  if (spec.g && spec.g !== 'auto') return spec.g;
  const span = cbDays(from, to);
  if (m.kind === 'level' && (spec.type === 'line' || spec.type === 'area')) return 'w';
  return span <= 100 ? 'w' : span <= 800 ? 'm' : 'q';
}
function cbKey(d, g) {
  const y = d.slice(0, 4), mo = Number(d.slice(5, 7));
  if (g === 'y') return y;
  if (g === 'q') return y + '-T' + Math.ceil(mo / 3);
  if (g === 'm') return d.slice(0, 7);
  const dow = new Date(d + 'T12:00:00Z').getUTCDay(); return M.addDays(d, (5 - dow + 7) % 7); // settimana che finisce il venerdì
}
function cbLabel(k, g, long) {
  if (g === 'y') return k;
  if (g === 'q') return long ? `${k.slice(-1)}° trimestre ${k.slice(0, 4)}` : `T${k.slice(-1)} '${k.slice(2, 4)}`;
  if (g === 'm') { const mo = Number(k.slice(5, 7)) - 1; return long ? `${MESI_L[mo]} ${k.slice(0, 4)}` : `${MESI[mo]} '${k.slice(2, 4)}`; }
  return long ? 'settimana al ' + dShort(k) : dIt(k);
}
function cbBuckets(from, to, g) {
  const out = []; let d = from;
  while (d <= to) { const k = cbKey(d, g); if (out[out.length - 1] !== k) out.push(k); d = M.addDays(d, g === 'w' ? 7 : g === 'm' ? 27 : g === 'q' ? 88 : 360); }
  const kt = cbKey(to, g); if (out[out.length - 1] !== kt) out.push(kt);
  return [...new Set(out)];
}
// S&P 500 (SPY, rettificato per i dividendi) alla data, in dollari o in euro.
function cbSpy(d, inEur) {
  const B = M.getBench(); if (!B || !B.w || B.w.length < 5) return null;
  const w = B.w; let lo = 0, hi = w.length - 1, v = null;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (w[m][0] <= d) { v = w[m][1]; lo = m + 1; } else hi = m - 1; }
  if (d >= M.today()) { const q = M.getQuotes().SPY; const last = w[w.length - 1]; if (q && q.price && last[2]) v = q.price * last[1] / last[2]; }
  if (v == null) return null;
  return inEur ? v / (d >= M.today() ? M.fxNow('USD') : (M.fx('USD', d) || M.fxLatest('USD') || 1)) : v;
}
function cbPriceAt(tk, d) {
  if (d >= M.today()) { const q = M.getQuotes()[tk]; if (q && q.price) return q.price; }
  const s = M.getSeries(tk); if (!s || !s.length || s[0][0] > d) return null;
  let lo = 0, hi = s.length - 1, v = null;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (s[m][0] <= d) { v = s[m][1]; lo = m + 1; } else hi = m - 1; }
  return v;
}
// Eventi datati in euro per i grafici a somme per periodo.
function cbEvents(k) {
  const ev = [];
  const sales = Object.values(app.res.realized || {}).flatMap((r) => r.items);
  if (k === 'p.div' || k === 't.div' || k === 'p.divsplit' || k === 't.dps' || k === 'c.div') {
    for (const m of app.state.mv.values()) if (m.kind === 'dividend') { const x = divInfo(m); ev.push({ d: x.d, isin: m.isin, net: x.netEur, wh: x.whEur, tax: x.tax, fx: x.fxCost, ps: x.perShare, ccy: x.ccy }); }
  } else if (k === 'p.dep') {
    for (const m of app.state.mv.values()) if (m.kind === 'deposit' || m.kind === 'withdrawal') ev.push({ d: m.date, v: eurOfMv(m) });
  } else if (k === 'p.trades' || k === 't.net') {
    for (const t of app.state.tx.values()) if (!t.corporate) ev.push({ d: t.date, isin: t.isin, buy: t.qty > 0 ? -t.total : 0, sell: t.qty < 0 ? t.total : 0 });
  } else if (k === 'p.real' || k === 't.real' || k === 'c.real') {
    for (const s of sales) ev.push({ d: s.date, isin: s.isin, v: s.pl });
  } else if (k === 'p.costs' || k === 'c.costs') {
    for (const t of app.state.tx.values()) if (!t.corporate) ev.push({ d: t.date, fee: -(t.fee || 0), afx: -(t.autofx || 0) });
    for (const m of app.state.mv.values()) {
      if (m.kind === 'connection') ev.push({ d: m.date, conn: -eurOfMv(m) });
      if (m.kind === 'dividend') { const x = divInfo(m); if (x.fxCost) ev.push({ d: x.d, dfx: x.fxCost }); }
    }
  }
  return ev;
}
const CB_COST_PARTS = [['fee', 'Commissioni', PALETTE[0]], ['afx', 'Cambio AutoFX', PALETTE[1]], ['conn', 'Canoni di connessione', PALETTE[2]], ['dfx', 'Cambio sui dividendi', PALETTE[3]]];

// Calcola i dati del grafico: { kind, xs|labels|rows, series, fmt, axis, note }
function cbData(spec) {
  const m = cbMetric(spec.m);
  const H = history(); const pts = H.points;
  if (!pts.length) return { err: 'Importa prima i movimenti di DEGIRO.' };
  const [from, to] = m.noPeriod ? [M.today(), M.today()] : cbRange(spec, pts[0].d);
  if (from > to) return { err: 'Nel periodo scelto non ci sono dati.' };
  const g = cbGroup(spec, m, from, to);
  const sel = m.t ? cbSel(spec) : [];
  const T = Object.fromEntries(cbTitles().map((x) => [x.isin, x]));
  const notes = [];
  const fmts = {
    eur: { ax: kfmt, cap: (v) => eur(v, Math.abs(v) < 1000 ? 2 : 0) },
    eurp: { ax: (v) => fmt(v, v < 100 ? 1 : 0), cap: (v) => eur(v, 2, { mask: false }) },
    local: { ax: (v) => fmt(v, v < 100 ? 1 : 0), cap: (v, i) => cur(v, i ? T[i].ccy : 'USD') },
    local4: { ax: (v) => fmt(v, 2), cap: (v, i) => cur(v, i ? T[i].ccy : 'USD', 4) },
    pct: { ax: (v) => pct(v, 0), cap: (v) => pct(v, 1) },
    idx: { ax: (v) => fmt(v, 0), cap: (v) => fmt(v, 1) },
    qty: { ax: (v) => fmt(v, 0), cap: (v) => fmt(v, 0) },
  };
  const F = fmts[m.u];
  const series = [];
  if (m.kind === 'level') {
    let P = pts.filter((p) => p.d >= from && p.d <= to);
    const before = pts.filter((p) => p.d < from).pop(); if (before && (!P.length || P[0].d > from)) P = [before, ...P];
    if (P.length < 2) return { err: 'Servono almeno due settimane di dati nel periodo.' };
    // indice di rendimento sui punti settimanali, poi campionato
    let idx = null;
    if (m.k === 'p.idx') { idx = [100]; for (let i = 1; i < P.length; i++) { const fl = P[i].deposits - P[i - 1].deposits; idx.push(idx[i - 1] * (P[i - 1].total > 0 ? (P[i].total - fl) / P[i - 1].total : 1)); } }
    // un punto per gruppo: l'ultimo
    const keep = []; for (let i = 0; i < P.length; i++) { const k = cbKey(P[i].d, g); if (i === P.length - 1 || cbKey(P[i + 1].d, g) !== k) keep.push(i); }
    const S = keep.map((i) => P[i]);
    const xs = S.map((p) => p.d);
    const pos = (p, isin) => p.pos[isin];
    if (m.k === 'p.total') series.push({ name: 'Valore del conto', values: S.map((p) => p.total), color: C.me });
    if (m.k === 'p.split') series.push({ name: 'Titoli', values: S.map((p) => p.stocks), color: PALETTE[0] }, { name: 'Liquidità', values: S.map((p) => p.cash), color: PALETTE[3] });
    if (m.k === 'p.vsdep') series.push({ name: 'Valore del conto', values: S.map((p) => p.total), color: C.me }, { name: 'Versati', values: S.map((p) => p.deposits), color: C.ref, dash: true });
    if (m.k === 'p.gain') series.push({ name: 'Guadagno', values: S.map((p) => p.total - p.deposits), color: C.pos, neg: C.neg });
    if (m.k === 'p.idx') {
      series.push({ name: 'Il tuo portafoglio', values: keep.map((i) => idx[i]), color: C.me });
      const b0 = cbSpy(S[0].d, true); if (b0) series.push({ name: 'S&P 500 in €', values: S.map((p) => { const v = cbSpy(p.d, true); return v ? v / b0 * 100 : null; }), color: C.spx });
      else notes.push('L\'S&P 500 compare quando arriva il suo storico da Alpha Vantage.');
      notes.push('Base 100 all\'inizio del periodo. Il portafoglio è misurato senza l\'effetto dei versamenti (TWR).');
    }
    for (const isin of sel) {
      const t = T[isin]; const nm = t.tk; const color = cbColor(isin, sel);
      let vals;
      if (m.k === 't.px' || m.k === 't.pxe' || m.k === 't.idx' || m.k === 't.gap') {
        if (!M.getSeries(t.tk)) notes.push(`Manca lo storico dei prezzi di ${nm}: arriva da Alpha Vantage.`);
        vals = S.map((p) => cbPriceAt(t.tk, p.d));
        if (m.k === 't.pxe') vals = S.map((p, i) => (vals[i] == null ? null : vals[i] / (t.ccy === 'EUR' ? 1 : p.d >= M.today() ? M.fxNow(t.ccy) : (M.fx(t.ccy, p.d) || M.fxLatest(t.ccy) || 1))));
        if (m.k === 't.idx') { const b = vals.find((v) => v != null); vals = vals.map((v) => (v == null || !b ? null : v / b * 100)); }
        if (m.k === 't.gap') {
          const info = secInfo(isin); const o = info.ticker ? app.state.opp.get(info.ticker) : null; const entry = Number(o ? o.entry : (info.hedge || {}).entry) || null;
          if (!entry) { notes.push(`${nm}: manca il prezzo d'ingresso del fondo.`); continue; }
          vals = vals.map((v) => (v == null ? null : v / entry - 1));
        }
      } else if (m.k === 't.val') vals = S.map((p) => (pos(p, isin) ? pos(p, isin).v : null));
      else if (m.k === 't.cost') vals = S.map((p) => (pos(p, isin) ? pos(p, isin).c : null));
      else if (m.k === 't.pl') vals = S.map((p) => (pos(p, isin) ? pos(p, isin).v - pos(p, isin).c : null));
      else if (m.k === 't.plp') vals = S.map((p) => (pos(p, isin) && pos(p, isin).c ? pos(p, isin).v / pos(p, isin).c - 1 : null));
      else if (m.k === 't.w') vals = S.map((p) => (pos(p, isin) && p.stocks ? pos(p, isin).v / p.stocks : null));
      else if (m.k === 't.qty') vals = S.map((p) => (pos(p, isin) ? pos(p, isin).q : 0));
      series.push({ name: nm, isin, values: vals, color, ...(m.k === 't.pl' && sel.length === 1 ? { neg: C.neg } : {}) });
    }
    if (m.bench && spec.bench) {
      const b0 = cbSpy(S[0].d, false);
      if (b0) series.push({ name: 'S&P 500', values: S.map((p) => { const v = cbSpy(p.d, false); return v ? v / b0 * 100 : null; }), color: C.ref, dash: true });
      else notes.push('L\'S&P 500 compare quando arriva il suo storico da Alpha Vantage.');
    }
    if (m.k === 't.idx') notes.push('Base 100 al primo prezzo del periodo, in dollari (dividendi esclusi per i titoli, inclusi per l\'S&P 500).');
    if (m.k === 't.px' && sel.length === 1) {
      const isin = sel[0];
      const tr = [...app.state.tx.values()].filter((t) => t.isin === isin && !t.corporate && t.date >= xs[0] && t.date <= xs[xs.length - 1]);
      return { kind: 'level', g, xs, series, F, notes, labels: S.map((p) => cbLabel(cbKey(p.d, g), g)), longs: S.map((p) => p.d),
        markers: tr.map((t) => ({ x: t.date, y: t.price, kind: t.qty > 0 ? 'buy' : 'sell', title: `${t.qty > 0 ? 'Acquisto' : 'Vendita'} di ${fmt(Math.abs(t.qty), 0)} a ${fmt(t.price)} il ${dShort(t.date)}` })) };
    }
    if (!series.length) return { err: m.t ? 'Scegli almeno un titolo.' : 'Nessun dato.' };
    return { kind: 'level', g, xs, series, F, notes, labels: S.map((p) => cbLabel(cbKey(p.d, g), g)), longs: S.map((p) => p.d) };
  }
  const ev = cbEvents(m.k).filter((e) => e.d >= from && e.d <= to);
  if (m.kind === 'flow') {
    const B = cbBuckets(from, to, g); const ix = Object.fromEntries(B.map((k, i) => [k, i]));
    const sum = (filter, val) => { const a = Array(B.length).fill(0); for (const e of ev) if (filter(e)) { const i = ix[cbKey(e.d, g)]; if (i != null) a[i] += val(e) || 0; } return a; };
    if (m.k === 'p.div') series.push({ name: 'Dividendi netti', values: sum(() => true, (e) => e.net), color: C.pos });
    if (m.k === 'p.divsplit') series.push({ name: 'Netto', values: sum(() => true, (e) => e.net), color: PALETTE[0] }, { name: 'Ritenuta USA', values: sum(() => true, (e) => e.wh), color: PALETTE[1] }, { name: 'Imposta Italia', values: sum(() => true, (e) => e.tax), color: PALETTE[3] }, { name: 'Costo del cambio', values: sum(() => true, (e) => e.fx), color: PALETTE[6] });
    if (m.k === 'p.dep') series.push({ name: 'Versamenti', values: sum(() => true, (e) => e.v), color: C.main, neg: C.neg });
    if (m.k === 'p.trades') series.push({ name: 'Acquisti', values: sum(() => true, (e) => e.buy), color: PALETTE[0] }, { name: 'Vendite', values: sum(() => true, (e) => e.sell), color: PALETTE[1] });
    if (m.k === 'p.real') series.push({ name: 'Plus e minus', values: sum(() => true, (e) => e.v), color: C.pos, neg: C.neg });
    if (m.k === 'p.costs') for (const [k, n, c] of CB_COST_PARTS) { const v = sum(() => true, (e) => e[k]); if (v.some((x) => x)) series.push({ name: n, values: v, color: c }); }
    for (const isin of sel) {
      const f = (e) => e.isin === isin; const name = T[isin].tk, color = cbColor(isin, sel);
      if (m.k === 't.div') series.push({ name, isin, values: sum(f, (e) => e.net), color });
      if (m.k === 't.dps') series.push({ name, isin, values: sum(f, (e) => e.ps), color });
      if (m.k === 't.net') series.push({ name, isin, values: sum(f, (e) => e.buy - e.sell), color });
      if (m.k === 't.real') series.push({ name, isin, values: sum(f, (e) => e.v), color });
    }
    if (m.k === 't.dps' && sel.some((i) => T[i].ccy !== T[sel[0]].ccy)) notes.push('Attenzione: titoli in valute diverse.');
    if (!series.length) return { err: m.t ? 'Scegli almeno un titolo.' : 'Nessun dato nel periodo.' };
    if (spec.type === 'line') { for (const s of series) { let c = 0; s.values = s.values.map((v) => (c += v)); } notes.push('Linee cumulate: ogni punto somma tutto il periodo fino a lì.'); }
    const kd = (k) => (g === 'w' ? k : g === 'm' ? k + '-15' : g === 'q' ? `${k.slice(0, 4)}-${String(Number(k.slice(-1)) * 3 - 1).padStart(2, '0')}-15` : k + '-07-01');
    const xs = B.map(kd); const lab = Object.fromEntries(B.map((k, i) => [xs[i], cbLabel(k, g)]));
    return { kind: 'flow', g, xs, xlab: (d) => lab[d] || d, labels: B.map((k) => cbLabel(k, g)), longs: B.map((k) => cbLabel(k, g, true)), keys: B, series, F, notes };
  }
  // Composizione
  let rows = [];
  const endP = pts.filter((p) => p.d <= to).pop();
  if (m.k === 'c.w' && endP) rows = Object.entries(endP.pos).map(([isin, x]) => ({ isin, label: tickerOfIsin(isin), value: x.v }));
  if (m.k === 'c.pl' && endP) rows = Object.entries(endP.pos).map(([isin, x]) => ({ isin, label: tickerOfIsin(isin), value: x.v - x.c, sub: x.c ? pct(x.v / x.c - 1, 1) : '' }));
  if (m.k === 'c.sec') { const sect = {}; for (const r of app.val.rows) { const mm = r.ticker && M.getMetrics(r.ticker); const k = (mm && mm.industry) || 'Settore non disponibile'; sect[k] = (sect[k] || 0) + (r.mv ?? r.costEur); } rows = Object.entries(sect).map(([label, value]) => ({ label, value })); }
  if (m.k === 'c.div' || m.k === 'c.real') { const by = {}; for (const e of ev) by[e.isin] = (by[e.isin] || 0) + (m.k === 'c.div' ? e.net : e.v); rows = Object.entries(by).map(([isin, value]) => ({ isin, label: tickerOfIsin(isin), value })); }
  if (m.k === 'c.costs') rows = CB_COST_PARTS.map(([k, label, color]) => ({ label, color, value: ev.reduce((a, e) => a + (e[k] || 0), 0) })).filter((r) => r.value > 0.004);
  rows = rows.filter((r) => Math.abs(r.value) > 0.004).sort((a, b) => b.value - a.value);
  if (!rows.length) return { err: 'Nessun dato nel periodo.' };
  const all = cbTitles().map((x) => x.isin);
  rows.forEach((r, i) => { if (!r.color) r.color = r.isin && all.length <= PALETTE.length ? cbColor(r.isin, []) : PALETTE[i % PALETTE.length]; });
  if (spec.type === 'donut' && rows.length > 8) { const rest = rows.slice(7); rows = [...rows.slice(0, 7), { label: `Altri (${rest.length})`, value: rest.reduce((a, r) => a + r.value, 0), color: CB_GRAY }]; }
  const when = m.k === 'c.sec' ? 'oggi' : (m.k === 'c.w' || m.k === 'c.pl') ? 'al ' + dShort(endP ? endP.d : to) : `dal ${dShort(from)} al ${dShort(to)}`;
  return { kind: 'comp', rows, F, notes, when };
}

function cbAutoName(spec) {
  const m = cbMetric(spec.m);
  const sel = m.t ? cbSel(spec).map((i) => tickerOfIsin(i)) : [];
  return m.l + (sel.length && sel.length <= 3 ? ' · ' + sel.join(', ') : sel.length ? ` · ${sel.length} titoli` : '');
}
function cbPeriodLabel(spec) {
  const p = spec.p || 'tutto';
  if (p === 'date') return `${spec.da ? 'dal ' + dShort(spec.da) : ''}${spec.a ? ' al ' + dShort(spec.a) : ''}`.trim() || 'date a scelta';
  return { tutto: 'dall\'inizio', '1m': 'ultimo mese', '3m': 'ultimi 3 mesi', '6m': 'ultimi 6 mesi', ytd: 'da inizio anno', '1a': 'ultimi 12 mesi' }[p] || p.slice(1);
}
// Disegna il grafico (o un messaggio) alla larghezza indicata.
function cbChart(spec, w, h) {
  const m = cbMetric(spec.m);
  let D; try { D = cbData(spec); } catch (e) { D = { err: 'Non riesco a calcolare questo grafico: ' + e.message }; }
  if (D.err) return `<p class="note" style="font-size:14.5px;padding:24px 0;text-align:center">${esc(D.err)}</p>`;
  const notes = [...new Set(D.notes)].map((n) => `<p class="note">${esc(n)}</p>`).join('');
  const type = m.types.includes(spec.type) ? spec.type : m.types[0];
  const isinOf = (s) => s.isin;
  if (D.kind === 'comp') {
    const tot = D.rows.reduce((a, r) => a + r.value, 0);
    const body = type === 'donut'
      ? donut(D.rows, { label: m.l, fmt: (v) => eur(v, Math.abs(v) < 1000 ? 2 : 0), center: app.hide ? '' : eur(tot, 0) })
      : barsH(D.rows.map((r) => ({ label: r.label, sub: r.sub || (m.neg ? '' : pct(r.value / tot, 1, false)), value: r.value, text: eur(r.value, 0, { signed: !!m.neg }), href: r.isin ? '#/t/' + encodeURIComponent(r.isin) : null })), { diverging: !!m.neg, label: m.l });
    return `<p class="note" style="margin:0 0 8px">${esc(D.when)}</p>${body}${notes}`;
  }
  // I nomi restano sempre, anche senza valore in quella data: la didascalia fa da legenda.
  const capItems = (i) => D.series.map((s) => `<span class="ci"><i style="background:${s.color}"></i>${esc(s.name)}${s.values[i] == null ? '' : ' ' + D.F.cap(s.values[i], isinOf(s))}</span>`).join('');
  if (type === 'line' || type === 'area') {
    const long = cbDays(D.xs[0], D.xs[D.xs.length - 1]) > 300;
    return lineChart({ xs: D.xs, width: w, height: h, label: m.l,
      series: D.series.map((s) => ({ ...s, area: type === 'area', areaOp: D.series.length > 1 ? 0.14 : 0.1 })),
      markers: D.markers, hlines: m.u === 'idx' ? [{ y: 100, label: '', color: C.line, dash: '2 3' }] : (m.u === 'pct' && m.k !== 't.w') || m.k === 't.pl' || m.k === 'p.gain' ? [{ y: 0, label: '', color: C.line, dash: '2 3' }] : [],
      yfmt: D.F.ax, xfmt: D.kind === 'flow' ? D.xlab : (d) => { const [y, mo] = d.split('-'); return MESI[Number(mo) - 1] + (long ? " '" + y.slice(2) : ''); },
      capfmt: (i) => `<strong>${esc(D.kind === 'flow' ? D.longs[i] : dShort(D.longs[i]))}</strong>${capItems(i)}` }) + notes;
  }
  // barre: xs per i livelli diventano le etichette dei gruppi
  const series = D.series.map((s) => ({ ...s, values: s.values.map((v) => v || 0) }));
  return barChart({ labels: D.labels, series, stacked: type === 'stack', width: w, height: h, label: m.l, yfmt: D.F.ax,
    capfmt: (i) => `<strong>${esc(D.kind === 'flow' ? D.longs[i] : cbLabel(cbKey(D.longs[i], D.g), D.g, true))}</strong>${capItems(i)}${type === 'stack' && series.length > 1 && m.u === 'eur' ? `<span class="ci">Totale ${eur(series.reduce((a, s) => a + s.values[i], 0), 0)}</span>` : ''}` }) + notes;
}

function cbList() { return [...(app.state.chart || new Map()).values()].sort((a, b) => (a.at || 0) - (b.at || 0)); }
function viewCharts() {
  const list = cbList();
  const presets = `<div class="cb-presets">${CB_PRESETS.map((p, i) => `<button type="button" class="cb-pre" data-preset="${i}"><strong>${esc(p.name)}</strong><span>${esc(CB_TYPES[p.type])}${cbMetric(p.m).noPeriod ? '' : ' · ' + esc(cbPeriodLabel(p))}</span></button>`).join('')}</div>`;
  const cards = list.map((c) => `<section class="card cb-card"><div class="trend-h"><div style="min-width:0"><div class="t1 cb-t">${esc(c.name || cbAutoName(c))}</div><div class="note" style="margin:2px 0 0">${cbMetric(c.m).kind === 'comp' ? '' : esc(cbPeriodLabel(c)) + ' · ' + esc(CB_TYPES[c.type] || '')}</div></div>
    <div style="display:flex;gap:2px;flex:none"><a class="iconbtn sm" href="#/grafici/${encodeURIComponent(c.id)}" aria-label="Modifica">${ICON.edit}</a><button type="button" class="iconbtn sm" data-expand="cb" data-arg="${esc(c.id)}" aria-label="Ingrandisci">${ICON.expand}</button></div></div>
    ${cbChart(c, cw(window.innerWidth >= 900 ? 0.5 : 1), 190)}</section>`).join('');
  return `<header class="hero"><a class="back" href="#/altro">${ICON.back}Altro</a><div class="top"><h1 style="margin:0">Grafici</h1><a class="btn light" href="#/grafici/nuovo">+ Nuovo</a></div></header>
  <div class="pad wrap">${list.length ? `<div class="grid2">${cards}</div><h2 class="sec" style="margin-top:22px">Idee da cui partire</h2>${presets}`
    : `<div class="card"><p style="margin:0 0 6px;font-size:15px;line-height:1.45">Costruisci i grafici che ti servono: scegli i dati (del portafoglio o dei singoli titoli), il periodo, come raggrupparli e il tipo di grafico. Quelli che salvi restano qui, sempre aggiornati, anche sugli altri dispositivi.</p></div>
       <h2 class="sec" style="margin-top:18px">Idee da cui partire</h2>${presets}`}</div>`;
}
function cbDefault() { return { m: 't.idx', isins: null, bench: true, p: '1a', g: 'auto', type: 'line', name: '' }; }
function viewCbEdit(id) {
  if (!app.cbDraft || app.cbDraft._for !== id) {
    const saved = id !== 'nuovo' && app.state.chart.get(id);
    app.cbDraft = { ...(saved || app._cbPreset || cbDefault()), _for: id };
    app._cbPreset = null;
  }
  const s = app.cbDraft, m = cbMetric(s.m);
  if (!m.types.includes(s.type)) s.type = m.types[0];
  const T = cbTitles(); const sel = cbSel(s);
  const groups = [...new Set(CB_METRICS.map((x) => x.g))];
  const opt = groups.map((g) => `<optgroup label="${esc(g)}">${CB_METRICS.filter((x) => x.g === g).map((x) => `<option value="${x.k}" ${x.k === s.m ? 'selected' : ''}>${esc(x.l)}</option>`).join('')}</optgroup>`).join('');
  const years = [...new Set(history().points.map((p) => p.d.slice(0, 4)))].sort().reverse();
  const ps = [['tutto', 'Sempre'], ['1m', '1 mese'], ['3m', '3 mesi'], ['6m', '6 mesi'], ['ytd', 'Da inizio anno'], ['1a', '12 mesi'], ...years.map((y) => ['y' + y, y]), ['date', 'Date…']];
  const chip = (attr, k, l, on) => `<button type="button" class="chip ${on ? 'on' : ''}" ${attr}="${esc(k)}" aria-pressed="${on}">${esc(l)}</button>`;
  const autoG = cbGroup({ ...s, g: 'auto' }, m, ...(() => { const pts = history().points; return pts.length ? cbRange(s, pts[0].d) : [M.today(), M.today()]; })());
  return `<header class="hero"><a class="back" href="#/grafici">${ICON.back}Grafici</a><h1>${id === 'nuovo' ? 'Nuovo grafico' : 'Modifica grafico'}</h1></header>
  <div class="pad wrap narrow">
  <div class="card cb-prev"><div class="trend-h"><div class="t1 cb-t">${esc(s.name || cbAutoName(s))}</div><button type="button" class="iconbtn sm" data-expand="cb" data-arg="__draft" aria-label="Ingrandisci">${ICON.expand}</button></div>${cbChart(s, cw(), 170)}</div>
  <div class="card cb-form">
    <label class="cb-l">Dati<select id="cb-m">${opt}</select></label>
    ${m.t ? `<div class="cb-l">Titoli <span class="muted">${sel.length} di massimo 8${s.isins && s.isins.length ? '' : ' · ora: quelli in portafoglio'}</span></div>
      <div class="chips">${T.filter((x) => x.held || app.cbSold || sel.includes(x.isin)).map((x) => `<button type="button" class="chip cb-tk ${sel.includes(x.isin) ? 'on' : ''}" data-cbt="${esc(x.isin)}" aria-pressed="${sel.includes(x.isin)}"><i style="background:${sel.includes(x.isin) ? cbColor(x.isin, sel) : 'transparent'}"></i>${esc(x.tk)}${x.held ? '' : ' <small>venduto</small>'}</button>`).join('')}${T.some((x) => !x.held) ? `<button type="button" class="more" id="cb-sold" style="margin-left:4px">${app.cbSold ? 'Nascondi i titoli venduti' : `+ titoli venduti (${T.filter((x) => !x.held).length})`}</button>` : ''}</div>
      ${m.bench ? `<label class="check" style="margin-top:10px"><input type="checkbox" id="cb-bench" ${s.bench ? 'checked' : ''}> Confronta con l'S&P 500</label>` : ''}` : ''}
    ${m.noPeriod ? '' : `<div class="cb-l">Periodo</div><div class="chips">${ps.map(([k, l]) => chip('data-cbp', k, l, (s.p || 'tutto') === k)).join('')}</div>
      ${s.p === 'date' ? `<div class="cb-dates"><label>Dal<input type="date" id="cb-da" value="${esc(s.da || '')}"></label><label>Al<input type="date" id="cb-a" value="${esc(s.a || '')}"></label></div>` : ''}`}
    ${m.kind === 'comp' ? '' : `<div class="cb-l">Raggruppa per</div><div class="chips">${CB_GROUPS.map(([k, l]) => chip('data-cbg', k, k === 'auto' ? `${l} (${CB_GROUPS.find((x) => x[0] === autoG)[1].toLowerCase()})` : l, (s.g || 'auto') === k)).join('')}</div>`}
    <div class="cb-l">Tipo di grafico</div><div class="chips">${m.types.map((k) => chip('data-cbtype', k, m.kind === 'flow' && k === 'line' ? 'Linea cumulata' : CB_TYPES[k], s.type === k)).join('')}</div>
    <label class="cb-l">Nome<input id="cb-name" value="${esc(s.name || '')}" placeholder="${esc(cbAutoName(s))}"></label>
    <div class="cb-act"><button type="button" class="btn" id="cb-save">${id === 'nuovo' ? 'Salva il grafico' : 'Salva le modifiche'}</button>
      ${id !== 'nuovo' ? `<button type="button" class="btn light" id="cb-del">${ICON.trash} Elimina</button>` : ''}</div>
  </div></div>`;
}
function wireCharts2(sub) {
  document.querySelectorAll('[data-preset]').forEach((b) => b.onclick = () => { app._cbPreset = { ...CB_PRESETS[Number(b.dataset.preset)] }; app.cbDraft = null; location.hash = '#/grafici/nuovo'; });
  if (!sub) return;
  const s = app.cbDraft; if (!s) return;
  const re = () => { app._keepScroll = true; render(); };
  const mm = $('#cb-m'); if (mm) mm.onchange = () => { const old = cbMetric(s.m), nw = cbMetric(mm.value); s.m = mm.value; if (!nw.types.includes(s.type)) s.type = nw.types[0]; if (old.kind !== nw.kind) s.g = 'auto'; re(); };
  document.querySelectorAll('[data-cbt]').forEach((b) => b.onclick = () => {
    const cur = cbSel(s); const i = b.dataset.cbt;
    let next = cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i];
    if (next.length > 8) { toast('Al massimo 8 titoli per grafico'); return; }
    s.isins = next.length ? next : []; if (!next.length) s.isins = ['__none'];
    re();
  });
  const so = $('#cb-sold'); if (so) so.onclick = () => { app.cbSold = !app.cbSold; re(); };
  const bc = $('#cb-bench'); if (bc) bc.onchange = () => { s.bench = bc.checked; re(); };
  document.querySelectorAll('[data-cbp]').forEach((b) => b.onclick = () => { s.p = b.dataset.cbp; re(); });
  document.querySelectorAll('[data-cbg]').forEach((b) => b.onclick = () => { s.g = b.dataset.cbg; re(); });
  document.querySelectorAll('[data-cbtype]').forEach((b) => b.onclick = () => { s.type = b.dataset.cbtype; re(); });
  ['cb-da', 'cb-a'].forEach((k) => { const el = $('#' + k); if (el) el.onchange = () => { s[k === 'cb-da' ? 'da' : 'a'] = el.value; re(); }; });
  const nm = $('#cb-name'); if (nm) nm.oninput = () => { s.name = nm.value.trim(); const t = $('.cb-prev .cb-t'); if (t) t.textContent = s.name || cbAutoName(s); };
  const sv = $('#cb-save'); if (sv) sv.onclick = async () => {
    const id = sub === 'nuovo' ? Date.now().toString(36) : sub;
    const old = app.state.chart.get(id);
    const rec = { id, name: s.name || '', m: s.m, isins: (s.isins || null), bench: !!s.bench, p: s.p || 'tutto', da: s.da || '', a: s.a || '', g: s.g || 'auto', type: s.type, at: old ? old.at : Date.now() };
    if (rec.isins && rec.isins[0] === '__none') rec.isins = null;
    await app.store.put('chart:' + id, rec); app.state.chart.set(id, rec); syncSoon();
    app.cbDraft = null; toast('Grafico salvato'); location.hash = '#/grafici';
  };
  const dl = $('#cb-del'); if (dl) dl.onclick = async () => {
    const rec = app.state.chart.get(sub); if (!rec) return;
    await app.store.remove('chart:' + sub); app.state.chart.delete(sub); syncSoon(); app.cbDraft = null;
    location.hash = '#/grafici';
    undoToast('Grafico eliminato', async () => { await app.store.put('chart:' + rec.id, rec); app.state.chart.set(rec.id, rec); syncSoon(); render(); });
  };
}

// ---------- Composizione e risultati ----------
function analysisBlock() {
  const v = app.val; if (!v.rows.length) return '';
  const weights = treemap(v.rows.map((r) => ({ label: r.ticker || r.name, value: r.mv ?? r.costEur, g: r.plPct, text: pct(r.weight, 1, false), sub: r.plPct != null ? pct(r.plPct, 1) : '', title: `${r.short || r.name}: ${pct(r.weight, 1, false)} del portafoglio, ${pct(r.plPct, 1)}`, href: '#/t/' + encodeURIComponent(r.isin) })), { width: cw(window.innerWidth >= 900 ? 0.5 : 1), height: window.innerWidth >= 900 ? 340 : 270, label: 'Peso e guadagno dei titoli' });
  const sect = {};
  for (const r of v.rows) { const m = r.ticker && M.getMetrics(r.ticker); const k = (m && m.industry) || 'Settore non disponibile'; sect[k] = (sect[k] || 0) + (r.mv ?? r.costEur); }
  const sectors = Object.entries(sect).sort((a, b) => b[1] - a[1]).map(([k, val]) => ({ label: k, value: val / v.value, text: pct(val / v.value, 1, false) }));
  const pl = v.rows.filter((r) => r.pl != null).sort((a, b) => b.pl - a.pl).map((r) => ({ label: r.ticker || r.name, sub: pct(r.plPct, 1), value: r.pl, text: eur(r.pl, 0, { signed: true }), href: '#/t/' + encodeURIComponent(r.isin) }));
  const years = Object.keys(app.res.fiscal).sort();
  const yrs = years.map((y) => { const f = app.res.fiscal[y], d = app.res.div[y]; return { label: y, sub: d ? 'dividendi netti ' + eur(d.netEur - d.tax[app.state.cfg.taxMode || 'netto'], 0) : '', value: f.result, text: eur(f.result, 0, { signed: true }) }; });
  return `<section style="margin-top:16px"><div class="sechead"><h2 class="sec">Composizione e risultati</h2><a class="more" href="#/grafici">Crea un grafico ›</a></div>
  <div class="grid2">
    <div class="card"><div class="ct">Mappa del portafoglio</div>${weights}</div>
    <div class="card"><div class="ct">Quanto pesa ogni settore</div>${barsH(sectors, { label: 'Peso per settore' })}${sectors.length === 1 && sectors[0].label === 'Settore non disponibile' ? '<p class="note">I settori arrivano da Finnhub al prossimo aggiornamento.</p>' : ''}</div>
    <div class="card"><div class="ct">Chi guadagna e chi perde<small>Guadagno o perdita latente per titolo</small></div>${barsH(pl, { diverging: true, label: 'Guadagno o perdita per titolo' })}</div>
    <div class="card"><div class="ct">Plus e minus realizzate<small>Anno per anno</small></div>${barsH(yrs, { diverging: true, label: 'Risultato per anno' })}<p class="note">Risultato fiscale dell'anno (quello dichiarato, se l'hai inserito in Fisco e minus).</p></div>
  </div></section>`;
}

// ---------- Grafico del titolo ----------
function priceChartSvg(isin, w, h) {
  const r = app.val.rows.find((x) => x.isin === isin); if (!r) return '';
  const info = secInfo(isin); const opp = info.ticker ? app.state.opp.get(info.ticker) : null;
  const entry = opp ? opp.entry : (info.hedge || {}).entry;
  const tk = r.ticker; const s = tk ? M.getSeries(tk) : null;
  if (!s || !s.length) return '';
  const trades = [...app.state.tx.values()].filter((t) => t.isin === isin && !t.corporate).sort((a, b) => a.date.localeCompare(b.date));
  const start = M.addDays(trades.length ? trades[0].date : M.today(), -182);
  const pts = s.filter(([d]) => d >= start);
  if (r.price != null && (!pts.length || pts[pts.length - 1][0] < M.today())) pts.push([M.today(), r.price]);
  const xs = pts.map((p) => p[0]);
  const markers = trades.filter((t) => t.date >= xs[0]).map((t) => ({ x: t.date, y: t.price, kind: t.qty > 0 ? 'buy' : 'sell', title: `${t.qty > 0 ? 'Acquisto' : 'Vendita'} di ${fmt(Math.abs(t.qty), 0)} a ${fmt(t.price)} il ${dShort(t.date)}` }));
  const hl = [{ y: r.avgLocal, label: 'Medio ' + fmt(r.avgLocal), color: C.ink, dash: '5 4' }];
  if (entry) hl.push({ y: Number(entry), label: 'Fondo ' + fmt(Number(entry)), color: C.alt, dash: '2 3' });
  const first = pts[0][1];
  return lineChart({ xs, width: w, height: h, label: `Prezzo di ${tk} con acquisti e vendite`, series: [{ name: tk, values: pts.map((p) => p[1]), color: C.main, area: false }],
      markers, hlines: hl, yfmt: (v) => fmt(v, v < 100 ? 1 : 0), xfmt: (d) => { const [y, m] = d.split('-'); return MESI[Number(m) - 1] + " '" + y.slice(2); },
      capfmt: (i) => `<strong>${dShort(pts[i][0])}</strong><span class="ci">${cur(pts[i][1], r.ccy)}</span><span class="${clsP(pts[i][1] / first - 1)}">${pct(pts[i][1] / first - 1, 1)}</span>` });
}
function priceChart(isin, r) {
  const svg = priceChartSvg(isin, cw(window.innerWidth >= 900 ? 2 / 3 : 1), 190);
  if (!svg) return `<section class="card"><div class="ct">Andamento del prezzo</div><p class="note">${M.keys().alphavantage ? 'Il grafico compare appena arriva lo storico dei prezzi da Alpha Vantage.' : 'Per il grafico serve la chiave Alpha Vantage (Altro → Impostazioni).'}</p></section>`;
  return `<section class="card"><div class="trend-h"><div class="ct">Andamento del prezzo<small>Chiusure settimanali</small></div><button type="button" class="iconbtn sm" data-expand="price" data-arg="${esc(isin)}" aria-label="Ingrandisci il grafico">${ICON.expand}</button></div>${svg}</section>`;
}

// ---------- Opportunità ----------
function oppCalc(o) {
  const q = M.getQuotes()[o.ticker] || {}; const m = M.getMetrics(o.ticker) || {};
  const price = q.price ?? null;
  const disc = o.entry && price != null ? (o.entry - price) / o.entry : null; // positivo = sotto il prezzo d'ingresso del fondo
  const fundBets = o.fundShares && o.entry ? o.fundShares * o.entry : null;
  const shareCo = o.fundShares && price != null && m.mcap ? (o.fundShares * price) / (m.mcap * 1e6) : null;
  const pos = app.res.positions.find((p) => p.ticker === o.ticker);
  const row = pos ? app.val.rows.find((r) => r.isin === pos.isin) : null;
  return { q, m, price, disc, fundBets, shareCo, pos, invested: pos ? pos.costEur : 0, value: row ? row.mv : null, dayPct: q.prevClose ? price / q.prevClose - 1 : null, name: m.name || o.name || '' };
}
// Pesi del budget. `pins` sono i pesi fissati a mano, in percentuale ({ GOOGL: 40 }): gli altri titoli si dividono
// il resto in proporzione al fondo, quindi il totale resta 100 anche se un titolo entra o esce dal budget.
function budgetShares(list, pins) {
  const sum = list.reduce((a, x) => a + x.bets, 0);
  const isPin = (x) => pins && Number.isFinite(pins[x.tk]);
  const fixed = list.filter(isPin), free = list.filter((x) => !isPin(x));
  const pinSum = fixed.reduce((a, x) => a + pins[x.tk], 0), freeBets = free.reduce((a, x) => a + x.bets, 0);
  const rest = Math.max(0, 100 - pinSum);
  // Tutti fissati ma il totale non fa 100 (un titolo è uscito dal budget), oppure fissati oltre 100: riproporziona.
  const scale = pinSum > 0 && (pinSum > 100 || !free.length) ? 100 / pinSum : 1;
  const out = new Map();
  for (const x of list) {
    const w = isPin(x) ? pins[x.tk] * scale : freeBets ? rest * x.bets / freeBets : rest / free.length;
    out.set(x.tk, { fund: sum ? x.bets / sum : 0, share: w / 100, pinned: isPin(x) });
  }
  return { by: out, pinSum, rest, nFree: free.length, rescaled: Math.abs(scale - 1) > 0.0005 };
}
const budgetItems = () => [...app.state.opp.values()].filter((o) => o.budget).map((o) => { const c = oppCalc(o); return { tk: o.ticker, o, c, bets: c.fundBets || 0 }; });
const budgetPins = () => { const w = app.state.cfg.weights; return w && Object.keys(w).length ? w : null; };
// Scostamento dal previsto: «−54% | −8.718 €». La percentuale è sul previsto di quel titolo; senza previsto restano gli euro.
function gapText(planned, invested) {
  const d = invested - planned; if (Math.abs(d) <= 0.5) return '0 €';
  const p = planned > 0.5 ? d / planned * 100 : null, n = p == null ? 0 : Math.abs(p);
  return (p == null ? '' : `${p < 0 ? '−' : '+'}${fmt(n, n < 9.95 ? 1 : 0).replace(/,0$/, '')}% | `) + eur(d, 0, { signed: true });
}
function budgetRows() {
  const list = budgetItems(), tot = app.state.cfg.budget || 0, sh = budgetShares(list, budgetPins());
  return list.map(({ tk, o, c }) => { const { share, fund, pinned } = sh.by.get(tk); return { o, c, share, fund, pinned, planned: tot * share, fundPlanned: tot * fund, delta: tot * share - c.invested }; }).sort((a, b) => b.planned - a.planned);
}
// Pagina per fissare i pesi a mano. La bozza resta in app.wDraft finché non salvi o esci.
const parsePct = (x) => { const t = String(x ?? '').trim().replace('%', '').replace(',', '.'); if (!t) return null; const v = Number(t); return Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v * 10) / 10)) : null; };
const pTxt = (w) => fmt(w * 100, 1).replace(/,0$/, '');
function viewWeights() {
  const list = budgetItems(), tot = app.state.cfg.budget || 0;
  const head = `<header class="hero"><a class="back" href="#/opportunita">${ICON.back}Opportunità</a><h1>Pesi del budget</h1></header>`;
  if (!list.length) return head + '<div class="pad wrap narrow"><div class="card stack"><p class="note">Nessun titolo nel budget.</p><a class="btn block" href="#/opportunita/titoli">Scegli i titoli</a></div></div>';
  if (!app.wDraft) app.wDraft = Object.fromEntries(Object.entries(budgetPins() || {}).filter(([k]) => list.some((x) => x.tk === k)));
  const sh = budgetShares(list, null);
  list.sort((a, b) => b.bets - a.bets);
  return head + `<div class="pad wrap narrow">
    <div class="card wtot"><div><div class="ct">Totale</div><div class="wsum" id="w-sum" role="status"></div></div><button type="button" class="btn" id="w-save">Salva</button></div>
    <p class="note" style="margin:0 0 10px">Scrivi il peso che vuoi: quel titolo resta fissato e gli altri si dividono il resto in proporzione al fondo.</p>
    <div class="card">${list.map(({ tk, c }) => { const f = sh.by.get(tk).fund; return `<div class="wr" data-w="${esc(tk)}">
      <div class="wl"><strong>${esc(tk)}</strong> <span>${esc(c.name)}</span></div>
      <div class="wc"><button type="button" data-step="-1" aria-label="Riduci ${esc(tk)} di un punto">−</button><label><input inputmode="decimal" autocomplete="off" aria-label="Peso di ${esc(tk)} in percentuale"><span>%</span></label><button type="button" data-step="1" aria-label="Aumenta ${esc(tk)} di un punto">+</button></div>
      <div class="wf"><span><i></i>Fondo <strong>${pTxt(f)}%</strong>${tot ? ' · ' + eur(tot * f, 0) : ''}</span><span class="wy"></span></div>
      <div class="wp"><button type="button" class="more" data-pin></button></div></div>`; }).join('')}</div>
    <a class="btn light block" href="#/opportunita/titoli" style="margin-top:10px">Aggiungi o togli titoli</a>
    <button type="button" class="btn light block" id="w-reset" style="margin-top:10px">Torna ai pesi del fondo</button></div>`;
}
function wireWeights() {
  const list = budgetItems(), tot = app.state.cfg.budget || 0, D = app.wDraft; if (!list.length || !D) return;
  const rows = [...document.querySelectorAll('[data-w]')];
  let cur = null;
  const paint = (skip) => {
    cur = budgetShares(list, D);
    const over = cur.pinSum > 100.05, short = !cur.nFree && cur.pinSum < 99.95;
    for (const r of rows) {
      const tk = r.dataset.w, x = cur.by.get(tk), w = x.pinned ? D[tk] / 100 : x.share, inp = r.querySelector('input');
      if (inp !== skip) inp.value = pTxt(w);
      r.classList.toggle('pin', x.pinned);
      r.querySelector('.wy').innerHTML = tot ? `Tuo <strong>${eur(tot * w, 0)}</strong>` : '';
      const b = r.querySelector('[data-pin]'); b.textContent = x.pinned ? 'Fissato · rendi automatico' : 'Automatico · fissa'; b.setAttribute('aria-pressed', x.pinned);
    }
    const bad = over || short, sum = over || short ? cur.pinSum : 100;
    $('#w-sum').innerHTML = `<strong class="${bad ? 'down' : ''}">${pTxt(sum / 100)}%</strong><span class="${bad ? 'down' : ''}">${over ? 'togli ' + pTxt(sum / 100 - 1) + ' punti' : short ? 'mancano ' + pTxt(1 - sum / 100) + ' punti' : Object.keys(D).length ? `${Object.keys(D).length} fissat${Object.keys(D).length === 1 ? 'o' : 'i'}, ${cur.nFree} automatic${cur.nFree === 1 ? 'o' : 'i'}` : 'come il fondo'}</span>`;
    $('#w-save').disabled = bad; $('#w-reset').disabled = !Object.keys(D).length;
  };
  for (const r of rows) {
    const tk = r.dataset.w, inp = r.querySelector('input');
    const now = () => D[tk] ?? Math.round(cur.by.get(tk).share * 1000) / 10;
    inp.onfocus = () => inp.select();
    inp.oninput = () => { const v = parsePct(inp.value); if (v == null) delete D[tk]; else D[tk] = v; paint(inp); };
    inp.onblur = () => paint();
    inp.onkeydown = (e) => { if (e.key === 'Enter') inp.blur(); };
    r.querySelectorAll('[data-step]').forEach((b) => b.onclick = () => { const s = Number(b.dataset.step), v = now(); D[tk] = Math.min(100, Math.max(0, s > 0 ? Math.floor(v + 1e-6) + 1 : Math.ceil(v - 1e-6) - 1)); paint(); });
    r.querySelector('[data-pin]').onclick = () => { if (tk in D) delete D[tk]; else D[tk] = now(); paint(); };
  }
  $('#w-reset').onclick = () => { for (const k of Object.keys(D)) delete D[k]; paint(); };
  $('#w-save').onclick = async () => { await saveCfg({ weights: Object.keys(D).length ? { ...D } : null }); toast('Pesi salvati'); location.hash = '#/opportunita'; };
  paint();
}
// Quali titoli stanno nel budget: quelli seguiti e quelli in portafoglio, anche se non sono nella lista.
// La scelta resta in app.pick finché non salvi o esci.
const inBudget = (t) => !!app.state.opp.get(t)?.budget;
function viewPick() {
  const all = new Map();
  for (const o of app.state.opp.values()) { const c = oppCalc(o); all.set(o.ticker, { tk: o.ticker, name: c.name, inv: c.invested }); }
  for (const p of app.res.positions) if (p.ticker && !all.has(p.ticker)) { const r = app.val.rows.find((x) => x.isin === p.isin); all.set(p.ticker, { tk: p.ticker, name: (r && (r.short || r.name)) || p.name || '', inv: p.costEur }); }
  if (!app.pick) app.pick = { on: new Set([...all.keys()].filter(inBudget)), q: '' };
  const L = [...all.values()].sort((x, y) => x.tk.localeCompare(y.tk));
  const row = (x) => `<label class="pk" data-find="${esc((x.tk + ' ' + x.name).toLowerCase())}"><input type="checkbox" value="${esc(x.tk)}" ${app.pick.on.has(x.tk) ? 'checked' : ''}><span class="w"><span class="wl"><strong>${esc(x.tk)}</strong> <span>${esc(x.name)}</span></span><span class="n">${x.inv ? `Hai investito ${eur(x.inv, 0)}` : ''}</span></span></label>`;
  const G = [['Nel budget', (x) => inBudget(x.tk)], ['In portafoglio, fuori dal budget', (x) => !inBudget(x.tk) && x.inv], ['Altri titoli seguiti', (x) => !inBudget(x.tk) && !x.inv]];
  return `<header class="hero"><a class="back" href="#/opportunita">${ICON.back}Opportunità</a><h1>Titoli nel budget</h1></header><div class="pad wrap narrow">
    <div class="card wtot"><div><div class="ct">Scelti</div><div class="wsum" id="pk-sum" role="status"></div></div><button type="button" class="btn" id="pk-save">Salva</button></div>
    <label class="field" style="margin-bottom:6px">Cerca<input type="search" id="pk-q" autocomplete="off" autocapitalize="characters" value="${esc(app.pick.q)}"></label>
    ${G.map(([h, f]) => { const l = L.filter(f); return l.length ? `<section class="card pkg"><div class="ct">${h}</div>${l.map(row).join('')}</section>` : ''; }).join('')}
    <p class="note" id="pk-none" hidden>Nessun titolo trovato.</p>
    <a class="btn light block" href="#/opportunita/nuovo?budget=1" style="margin-top:14px">Aggiungi un titolo che non è in elenco</a></div>`;
}
function wirePick() {
  const P = app.pick; if (!P) return;
  const diff = () => ({ add: [...P.on].filter((t) => !inBudget(t)), del: [...app.state.opp.values()].filter((o) => o.budget && !P.on.has(o.ticker)).map((o) => o.ticker) });
  const paint = () => {
    const d = diff(), t = [d.add.length ? `+${d.add.join(', ')}` : '', d.del.length ? `−${d.del.join(', ')}` : ''].filter(Boolean).join('  ');
    $('#pk-sum').innerHTML = `<strong>${P.on.size}</strong><span>${esc(t || 'nessuna modifica')}</span>`; $('#pk-save').disabled = !t;
  };
  const find = () => {
    const s = P.q.trim().toLowerCase(); let n = 0;
    document.querySelectorAll('.pk').forEach((e) => { e.hidden = !!s && !e.dataset.find.includes(s); if (!e.hidden) n++; });
    document.querySelectorAll('.pkg').forEach((g) => { g.hidden = !g.querySelector('.pk:not([hidden])'); }); $('#pk-none').hidden = n > 0;
  };
  document.querySelectorAll('.pk input').forEach((c) => c.onchange = () => { if (c.checked) P.on.add(c.value); else P.on.delete(c.value); paint(); });
  $('#pk-q').oninput = (e) => { P.q = e.target.value; find(); };
  $('#pk-save').onclick = async () => {
    const d = diff(), old = [...d.add, ...d.del].map((t) => [t, app.state.opp.get(t)]);
    for (const [t, o] of old) {
      const r = app.val.rows.find((x) => x.ticker === t);
      await putOpp(t, { ...(o || { ticker: t, name: (r && (r.short || r.name)) || '', fund: '', entry: null, fundShares: null }), budget: P.on.has(t) });
    }
    const zero = budgetRows().filter((x) => d.add.includes(x.o.ticker) && x.share < 0.0005).map((x) => x.o.ticker);
    location.hash = zero.length ? '#/opportunita/pesi' : '#/opportunita';
    const msg = [d.add.length ? `${d.add.join(', ')} nel budget` : '', d.del.length ? `${d.del.join(', ')} fuori dal budget` : ''].filter(Boolean).join(', ');
    undoToast(zero.length ? `${msg}. Ora assegna il peso a ${zero.join(', ')}` : msg, async () => { for (const [t, o] of old) await putOpp(t, o); app.wDraft = null; app._keepScroll = true; render(); }, 9000);
  };
  paint(); find();
}
// Salva un titolo seguito, o lo toglie se non c'era.
async function putOpp(t, o) {
  if (o) { await app.store.put('opp:' + t, o); app.state.opp.set(t, o); } else { await app.store.remove('opp:' + t); app.state.opp.delete(t); }
  syncSoon();
}
function viewOpps(f, order) {
  const list = [...app.state.opp.values()].map((o) => ({ o, c: oppCalc(o) }));
  const head = `<header class="hero"><h1>Opportunità</h1>`;
  if (!list.length) return head + `</header><div class="pad wrap narrow"><div class="card stack"><p style="margin:0;font-size:15px;line-height:1.45">Qui segui i titoli comprati dai grandi fondi e quanto il prezzo è lontano dal loro ingresso. Per caricare la tua lista, importa il file <strong>opportunita.json</strong> da Altro → Importa, oppure aggiungi un titolo a mano.</p>
    <a class="btn block" href="#/altro/importa">Importa la lista</a><a class="btn light block" href="#/opportunita/nuovo">Aggiungi un titolo</a></div></div>`;
  const under = list.filter((x) => x.c.disc != null && x.c.disc > 0).length;
  const br = budgetRows(); const tot = app.state.cfg.budget || 0; const inv = br.reduce((a, x) => a + x.c.invested, 0);
  const retKey = (t) => { const b = bestReturn(t); return b ? b.r + (b.full ? 100 : 0) : -999; }; // chi non ha 10 anni di storia va dopo gli altri
  let rows = list.filter(({ o, c }) => f === 'sconto' ? c.disc > 0 : f === 'budget' ? o.budget : f === 'miei' ? !!c.pos : true);
  rows.sort((a, b) => order === 'nome' ? a.o.ticker.localeCompare(b.o.ticker) : order === 'fondo' ? (b.c.fundBets || 0) - (a.c.fundBets || 0) : order === 'rendimento' ? retKey(b.o.ticker) - retKey(a.o.ticker) : (b.c.disc ?? -9) - (a.c.disc ?? -9));
  const maxD = Math.min(0.5, Math.max(0.05, ...rows.map((x) => Math.abs(x.c.disc || 0)))); // oltre il 50% la barra resta piena
  const items = rows.map(({ o, c }) => {
    const w = c.disc == null ? 0 : Math.min(50, Math.max(0.5, Math.abs(c.disc) / maxD * 50));
    return `<div class="oppw"><a class="opp" href="#/opportunita/${encodeURIComponent(o.ticker)}">
      <div class="l1"><span class="who"><span class="tk">${esc(o.ticker)}</span>${o.budget ? '<span class="dot-b" title="Nel budget"></span>' : ''}<span class="nm">${esc(c.name)}</span></span>
      <span class="hb div" aria-hidden="true"><i class="${c.disc < 0 ? 'neg' : 'pos'}" style="${c.disc < 0 ? `right:50%;width:${w}%` : `left:50%;width:${w}%`}"></i><em></em></span>
      <span class="pct ${c.disc > 0 ? 'up' : c.disc < 0 ? 'down' : ''}">${c.disc == null ? '—' : (c.disc > 0 ? '−' : '+') + fmt(Math.abs(c.disc) * 100, 1) + '%'}</span></div>
      <div class="l3"><span><strong>${c.price != null ? cur(c.price, 'USD') : '—'}</strong> <span class="${clsP(c.dayPct)}">${c.dayPct != null ? arrowP(c.dayPct) + pct(Math.abs(c.dayPct), 1, false) : ''}</span></span><span>${o.entry ? `ingresso ${cur(o.entry, 'USD')}${o.year ? `, ${esc([o.quarter, o.year].filter(Boolean).join(' '))}` : ''}` : esc(o.fund || '')}</span></div>
      ${(() => { const b = bestReturn(o.ticker); return b || c.invested ? `<div class="l3"><span>${b ? `${b.full ? 'In 10 anni' : `In ${yearsTxt(b.years)}`} <strong class="${clsP(b.r)}">${pct(b.r, 1)}</strong> annuo` : ''}</span>${c.invested ? `<span class="mine">Hai investito ${eur(c.invested, 0)}</span>` : ''}</div>` : ''; })()}
    </a>${app.oppEdit ? `<button type="button" class="opp-x" data-del="${esc(o.ticker)}" aria-label="Togli ${esc(o.ticker)} dalla lista" title="Togli dalla lista">${ICON.trash}</button>` : ''}</div>`;
  }).join('');
  const fs = [['tutte', 'Tutte'], ['sconto', 'Sotto l\'ingresso'], ['budget', 'Nel budget'], ['miei', 'In portafoglio']];
  const os = [['sconto', 'Sconto'], ['rendimento', 'Rendimento 10 anni'], ['fondo', 'Peso del fondo'], ['nome', 'Nome']];
  const qs = (ff, oo) => `#/opportunita?f=${ff}&o=${oo}`;
  return head + `<div class="stats">
      <div><div class="lbl">Sotto l'ingresso</div><div class="v">${under} su ${list.length}</div><div class="s">titoli seguiti</div></div>
      <div><div class="lbl">Budget</div><div class="v">${eur(tot, 0)}</div><div class="s">${br.length} titoli</div></div>
      <div><div class="lbl">Investiti</div><div class="v">${eur(inv, 0)}</div><div class="s">${tot ? pct(inv / tot, 0, false) + ' del budget' : ''}</div></div>
    </div>${liquidityBlock(br)}</header>
  <div class="pad wrap"><div class="cols rev">
  <section class="side-col"><div class="card" style="margin-bottom:14px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:4px 10px;flex-wrap:wrap"><div class="ct" style="display:flex;align-items:center;gap:2px">Budget <button type="button" class="iconbtn sm" data-info="budget" aria-label="Come si divide il budget">${ICON.info}</button></div>
    <label class="n" style="font-size:13.5px;color:var(--muted);display:flex;align-items:center;gap:6px">Totale € <input id="budget" inputmode="decimal" value="${tot ? fmt(tot, 0) : ''}" aria-label="Budget totale in euro" style="width:96px;height:34px;text-align:right;border:1px solid var(--edge);border-radius:4px;padding:0 8px;font-family:var(--sans)"></label></div>
    ${br.length ? pairedBars(br.map((x) => ({ label: x.o.ticker, a: x.planned, b: x.c.invested, aText: eur(x.planned, 0), bText: eur(x.c.invested, 0), ref: x.fundPlanned, refText: `fondo ${pTxt(x.fund)}%`, pctText: pTxt(x.share) + '%', note: gapText(x.planned, x.c.invested), href: '#/opportunita/' + encodeURIComponent(x.o.ticker) })), { aName: 'Previsto', bName: 'Investito', refName: budgetPins() ? 'Fondo' : '', total: (() => { const p = br.reduce((s, x) => s + x.planned, 0), i = br.reduce((s, x) => s + x.c.invested, 0); return { over: i > p, aText: eur(p, 0), bText: eur(i, 0), note: gapText(p, i) }; })() }) + `<a class="btn light block" href="#/opportunita/pesi" style="margin-top:14px">${ICON.edit}Modifica pesi</a><a class="btn light block" href="#/opportunita/titoli" style="margin-top:10px">Aggiungi o togli titoli</a>` : '<p class="note">Nessun titolo nel budget.</p><a class="btn light block" href="#/opportunita/titoli">Scegli i titoli</a>'}
    ${(() => { const out = br.length ? app.res.positions.filter((p) => p.ticker && !app.state.opp.get(p.ticker)?.budget).map((p) => esc(p.ticker)) : []; return out.length ? `<p class="note" style="margin-top:12px">In portafoglio ma fuori dal budget: <strong>${out.join(', ')}</strong></p>` : ''; })()}
  </div></section>
  <section>
    ${(() => { const open = app.filtOpen === '#/opportunita'; const n = (f !== 'tutte' ? 1 : 0) + (order !== 'sconto' ? 1 : 0);
      const sum = `${(fs.find(([k]) => k === f) || [, ''])[1]} · ordinate per ${((os.find(([k]) => k === order) || [, ''])[1] || '').toLowerCase()}`;
      return `<div class="fhead light"><button type="button" class="fsum" data-ftoggle="#/opportunita" aria-expanded="${open}">${esc(sum)}</button>
      <button type="button" class="fbtn ${open ? 'on' : ''}" data-ftoggle="#/opportunita" aria-expanded="${open}" aria-label="${open ? 'Chiudi i filtri' : 'Apri i filtri'}">${ICON.filter}<span>Filtri</span>${n ? `<b>${n}</b>` : ''}</button></div>
      ${open ? `<div class="fpanel light"><div class="flbl">Mostra</div><div class="chips" role="group" aria-label="Filtro">${fs.map(([k, l]) => `<a class="chip ${k === f ? 'on' : ''}" href="${qs(k, order)}">${l}</a>`).join('')}</div>
      <div class="flbl">Ordina per</div><div class="chips" role="group" aria-label="Ordine">${os.map(([k, l]) => `<a class="chip ${k === order ? 'on' : ''}" href="${qs(f, k)}">${l}</a>`).join('')}</div>
      ${n ? `<a class="freset" href="${qs('tutte', 'sconto')}">Azzera i filtri</a>` : ''}</div>` : ''}<div style="height:8px"></div>`; })()}
    <div class="trend-h" style="align-items:center"><span class="n muted" style="font-size:13.5px;display:flex;align-items:center;gap:4px">Distanza dall'ingresso del fondo <button type="button" class="iconbtn sm" data-info="sconto" aria-label="Cosa indica">${ICON.info}</button></span>
      <button type="button" class="more" id="opp-edit">${app.oppEdit ? 'Fine' : 'Modifica'}</button></div>
    <div class="card">${items || '<p class="note" style="padding:12px 14px">Nessun titolo con questo filtro.</p>'}</div>
    <a class="btn light block" href="#/opportunita/nuovo" style="margin-top:6px">Aggiungi un titolo</a>
  </section>
</div></div>`;
}
function viewOppDetail(tk) {
  const isNew = tk === 'nuovo';
  const o = isNew ? { ticker: '', fund: 'Berkshire Hathaway', budget: /[?&]budget=1/.test(location.hash) } : app.state.opp.get(tk);
  if (!o) return `<div class="pad wrap"><p>Titolo non trovato.</p></div>`;
  const c = isNew ? { m: {} } : oppCalc(o);
  const m = c.m || {};
  const head = `<header class="hero"><a class="back" href="#/opportunita">${ICON.back}Opportunità</a>
    ${isNew || !c.name ? '' : `<div class="lbl">${esc(o.ticker)}</div>`}<h1>${isNew ? 'Nuovo titolo' : esc(c.name || o.ticker)}</h1>
    ${!isNew && c.price != null ? `<div style="display:flex;align-items:baseline;gap:10px;margin-top:8px;flex-wrap:wrap"><span class="big" style="font-size:32px">${cur(c.price, 'USD')}</span><span class="n ${clsP(c.dayPct)}" style="font-size:15px;font-weight:600">${c.dayPct != null ? arrowP(c.dayPct) + pct(c.dayPct) : ''}</span></div>` : ''}</header>`;
  const vals = isNew ? '' : `<section class="card">
    <div class="ct">Rispetto al fondo</div>
    <div class="kv"><span>Ingresso ${esc(o.fund || '')}</span><strong>${o.entry ? cur(o.entry, 'USD') : '—'} ${esc([o.quarter, o.year].filter(Boolean).join(' '))}</strong></div>
    <div class="kv"><span>Distanza dal prezzo d'ingresso</span><strong class="${c.disc > 0 ? 'up' : c.disc < 0 ? 'down' : ''}">${c.disc == null ? '—' : c.disc > 0 ? 'sconto ' + pct(c.disc, 1, false) : 'sopra di ' + pct(-c.disc, 1, false)}</strong></div>
    <div class="kv"><span>Investito dal fondo (stima)</span><strong>${c.fundBets ? cur(c.fundBets / 1e6, 'USD', 0) + ' mln' : '—'}</strong></div>
    <div class="kv"><span>Quota della società</span><strong>${c.shareCo != null ? pct(c.shareCo, 2, false) : '—'}</strong></div>
    ${(() => { const b = o.budget && budgetRows().find((x) => x.o.ticker === o.ticker); return b ? `<div class="kv"><span>Peso nel budget</span><strong>${pTxt(b.share)}% · fondo ${pTxt(b.fund)}%</strong></div>` : ''; })()}
    <div class="ct" style="margin-top:12px">Ultime 52 settimane</div>
    ${rangeBar({ lo: m.lo52, hi: m.hi52, price: c.price, entry: o.entry, fmt: (v) => fmt(v, 2) }) || '<p class="note">Dato non ancora disponibile.</p>'}
    <div class="legend"><span><i class="box" style="background:var(--ink)"></i>prezzo</span><span><i class="box in"></i>ingresso del fondo</span></div>
    <div class="cards2" style="margin-top:10px">
      <div><div class="kv"><span>P/E</span><strong>${m.pe != null ? fmt(m.pe, 1) : '—'}</strong></div><div class="kv"><span>EPS</span><strong>${m.eps != null ? cur(m.eps, 'USD') : '—'}</strong></div></div>
      <div><div class="kv"><span>Beta</span><strong>${m.beta != null ? fmt(m.beta, 2) : '—'}</strong></div><div class="kv"><span>Capitaliz.</span><strong>${m.mcap ? fmt(m.mcap / 1000, 1) + ' mld $' : '—'}</strong></div></div>
    </div>
    ${c.pos ? `<a class="btn light block" href="#/t/${encodeURIComponent(c.pos.isin)}" style="margin-top:10px">Apri la tua posizione (${fmt(c.pos.qty, 0)} azioni)</a>` : ''}
  </section>`;
  const v = (x, d = 2) => (x == null || x === '' ? '' : fmt(Number(x), d).replace(/\./g, ''));
  const form = `<form class="card stack" id="f-opp" style="margin-top:10px">
    <div class="ct">${isNew ? 'Dati del titolo' : 'Modifica'}</div>
    ${isNew ? `<label class="field">Ticker (es. AAPL)<input name="ticker" required autocapitalize="characters" autocomplete="off"></label>` : ''}
    <div class="cards2">
      <label class="field">Fondo<input class="small" name="fund" value="${esc(o.fund || '')}"></label>
      <label class="field">Prezzo d'ingresso ($)<input class="small" name="entry" inputmode="decimal" value="${v(o.entry)}"></label>
      <label class="field">Trimestre<select class="small" name="quarter">${['', 'Q1', 'Q2', 'Q3', 'Q4'].map((q) => `<option ${q === (o.quarter || '') ? 'selected' : ''}>${q}</option>`).join('')}</select></label>
      <label class="field">Anno<input class="small" name="year" inputmode="numeric" value="${esc(o.year || '')}"></label>
      <label class="field" style="grid-column:1/-1">Azioni detenute dal fondo<input class="small" name="fundShares" inputmode="numeric" value="${v(o.fundShares, 0)}"></label>
      <label class="field">Tuo obiettivo (€)<input class="small" name="target" inputmode="decimal" value="${v(o.target, 0)}"></label>
      <label class="field">Al prossimo crollo (€)<input class="small" name="crash" inputmode="decimal" value="${v(o.crash, 0)}"></label>
    </div>
    <label class="n" style="display:flex;gap:10px;align-items:center;min-height:40px;font-size:15px"><input type="checkbox" name="budget" ${o.budget ? 'checked' : ''}> Nel budget investimenti</label>
    <button class="btn block">Salva</button>
    ${isNew ? '' : '<button type="button" class="btn light block" id="opp-del">Togli dalla lista</button>'}
    <div class="err" id="opp-err"></div>
  </form>`;
  return head + `<div class="pad wrap narrow">${vals}${isNew ? '' : returnsCard(o.ticker, c.pos ? c.pos.isin : null)}${form}</div>`;
}
function wireOpps(tk) {
  const ed = $('#opp-edit'); if (ed) ed.onclick = () => { app.oppEdit = !app.oppEdit; app._keepScroll = true; render(); };
  // Togli un titolo direttamente dall'elenco, con la possibilità di annullare.
  document.querySelectorAll('[data-del]').forEach((btn) => btn.onclick = async () => {
    const t = btn.dataset.del; const o = app.state.opp.get(t); if (!o) return;
    await app.store.remove('opp:' + t); app.state.opp.delete(t); syncSoon();
    app._keepScroll = true; render();
    undoToast(`${t} tolto dalla lista${o.budget ? ' e dal budget' : ''}`, async () => { await app.store.put('opp:' + t, o); app.state.opp.set(t, o); syncSoon(); app._keepScroll = true; render(); });
  });
  const b = $('#budget');
  if (b) b.onchange = async () => { await saveCfg({ budget: parseNum(b.value) || 0 }); app._keepScroll = true; render(); };
  const f = $('#f-opp'); if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const ticker = tk === 'nuovo' ? String(fd.get('ticker') || '').trim().toUpperCase().replace('-', '.') : tk;
    if (!ticker) return;
    if (tk === 'nuovo' && app.state.opp.has(ticker)) { $('#opp-err').textContent = 'Questo titolo è già nella lista.'; return; }
    const cur = app.state.opp.get(ticker) || {};
    const o = { ...cur, ticker, fund: String(fd.get('fund') || '').trim(), entry: parseNum(fd.get('entry')), quarter: String(fd.get('quarter') || ''), year: parseNum(fd.get('year')),
      fundShares: parseNum(fd.get('fundShares')), target: parseNum(fd.get('target')), crash: parseNum(fd.get('crash')), budget: fd.get('budget') === 'on' };
    await app.store.put('opp:' + ticker, o); app.state.opp.set(ticker, o); syncSoon();
    if (cur.budget && !o.budget) undoToast(`${ticker} è fuori dal budget`, async () => { await putOpp(ticker, { ...app.state.opp.get(ticker), budget: true }); app._keepScroll = true; render(); }, 9000);
    else toast('Salvato');
    if (tk === 'nuovo') { location.hash = '#/opportunita/' + encodeURIComponent(ticker); M.updateQuotes([ticker]).then(() => M.updateMetrics([ticker])).then(() => { recompute(); softRender(); }).catch(() => {}); }
    else { recompute(); app._keepScroll = true; render(); }
  };
  const d = $('#opp-del');
  if (d) d.onclick = async () => { const old = app.state.opp.get(tk); await putOpp(tk, null); location.hash = '#/opportunita'; undoToast(`${tk} tolto dalla lista${old?.budget ? ' e dal budget' : ''}`, async () => { await putOpp(tk, old); app._keepScroll = true; render(); }, 9000); };
}

boot().catch((e) => { $('#root').innerHTML = `<div class="gate"><h1>Errore</h1><p>${esc(e.message)}</p></div>`; });
