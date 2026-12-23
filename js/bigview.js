// bigview.js — Big Investors: pagine, scaricamento dei depositi SEC e conferme.
// I dati arrivano dalla funzione «big-investors» su Supabase e si salvano cifrati nell'archivio, come tutto il resto.
import { PRESETS, IDEAS, build, moves, byPeriod, isTxForm, isStake, nextDue, splitsFor } from './investors.js';

const MAX_ROWS = 400; // oltre è un gestore indicizzato: migliaia di titoli, poco utile qui
const FN_PATH = 'supabase/functions/big-investors/index.ts';

export function bigInvestors(X) {
  const { app, M, $, esc, fmt, cur, pct, clsP, dShort, ICON, toast, syncSoon, render, softRender, barChart, cw } = X;
  const S = () => app.state;
  const prog = new Map(); let running = false, cache = new Map(), errMsg = '', noFn = false, found = null;
  const here = () => location.hash.startsWith('#/investitori');
  const redraw = () => { if (here()) softRender(); };
  const dirty = () => { cache.clear(); syncSoon(); };

  // ---------- Archivio ----------
  async function put(kind, id, obj) { await app.store.put(`${kind}:${id}`, obj); S()[kind].set(id, obj); dirty(); }
  async function del(kind, id) { await app.store.remove(`${kind}:${id}`); S()[kind].delete(id); dirty(); }
  const invs = () => [...S().inv.values()].sort((a, b) => (a.at || 0) - (b.at || 0));
  const of = (kind, cik) => [...S()[kind].values()].filter((x) => x.cik === cik);
  const saveInv = (cik, patch) => put('inv', cik, { ...S().inv.get(cik), ...patch });
  const cmap = () => S().cmap.get('main') || {};
  const call = async (b) => { app.sync.fnName = S().cfg.biFn || ''; try { const r = await app.sync.fn(b); noFn = false; return r; } catch (e) { if (e.code === 'nofn') noFn = true; throw e; } };
  const ready = () => app.sync.configured && app.sync.loggedIn;

  function data(cik) {
    if (cache.has(cik)) return cache.get(cik);
    const inv = S().inv.get(cik);
    const splits = {}; for (const [k, v] of S().qpx) if (v.splits) splits[k] = v.splits;
    for (const [k, v] of Object.entries(inv.splits || {})) splits[k] = [...(splits[k] || []), ...v];
    const qavg = {}; for (const [k, v] of S().qpx) if (v.q) qavg[k] = v.q;
    const B = build({ snaps: of('q13', cik), map: cmap(), events: of('iev', cik), qavg, splits, manual: inv.manual || {}, anchors: inv.anchors || {}, noSplit: inv.noSplit || {} });
    cache.set(cik, B); return B;
  }

  // ---------- Scaricamento ----------
  const step = (cik, t, i, n) => { prog.set(cik, { t, i, n }); const el = $(`[data-prog="${cik}"]`); if (el) el.innerHTML = progHtml(cik); };
  async function fetchPeriod(cik, period, items) {
    const { rows } = await call({ a: 'holdings', cik, items });
    if (rows.length > MAX_ROWS) throw new Error(`Questo gestore dichiara ${fmt(rows.length, 0)} titoli: il limite è ${MAX_ROWS}.`);
    return { cik, period, filed: items.map((x) => x.filed).sort().pop(), accs: items.map((x) => x.acc), rows };
  }
  async function mapCusips(cik) {
    const need = () => { const m = cmap(), out = new Set(); for (const s of [...of('q13', cik), ...of('inp', cik)].sort((a, b) => b.period.localeCompare(a.period))) for (const r of s.rows) if (!(r.c in m)) out.add(r.c); return [...out]; };
    let todo = need(); const tot = todo.length; let idle = 0;
    while (todo.length && idle < 3) {
      step(cik, 'Riconosco i titoli', tot - todo.length, tot);
      const r = await call({ a: 'map', cusips: todo.slice(0, 60) });
      const got = Object.keys(r.map).length;
      if (got) await put('cmap', 'main', { ...cmap(), ...r.map });
      idle = got ? 0 : idle + 1;
      if (r.busy) { step(cik, 'Riconosco i titoli (pausa di un minuto: limite del servizio gratuito)', tot - todo.length, tot); await new Promise((x) => setTimeout(x, 61000)); }
      todo = need();
    }
  }
  async function addEvents(cik, list) {
    const cut = M.addDays(M.today(), -550);
    const fresh = list.filter((e) => !S().iev.has(`${cik}-${e.acc}`) && !((S().inv.get(cik).skipEv || []).includes(e.acc)));
    const rich = fresh.filter((e) => isTxForm(e.form) || isStake(e.form)).sort((a, b) => b.filed.localeCompare(a.filed)).slice(0, 250);
    const plain = fresh.filter((e) => !isTxForm(e.form) && !isStake(e.form) && e.filed >= cut);
    if (plain.length) { await app.store.putMany(plain.map((e) => [`iev:${cik}-${e.acc}`, { cik, ...e }])); plain.forEach((e) => S().iev.set(`${cik}-${e.acc}`, { cik, ...e })); dirty(); }
    const skip = [];
    for (let i = 0; i < rich.length; i += 12) {
      step(cik, 'Leggo i Form 3/4/5 e 13D/13G', i, rich.length);
      const part = rich.slice(i, i + 12);
      const { items } = await call({ a: 'events', cik, items: part });
      const ok = [];
      for (const r of items) { const e = part.find((x) => x.acc === r.acc); if (r.skip) skip.push(r.acc); else if (!r.err) ok.push([`${cik}-${r.acc}`, { cik, ...e, ...r }]); }
      if (ok.length) { await app.store.putMany(ok.map(([k, v]) => ['iev:' + k, v])); ok.forEach(([k, v]) => S().iev.set(k, v)); dirty(); }
    }
    if (skip.length) await saveInv(cik, { skipEv: [...(S().inv.get(cik).skipEv || []), ...skip].slice(-1500) });
    return fresh.length - skip.length;
  }
  async function addNport(cik) {
    const fund = S().inv.get(cik).fund; if (!fund) return 0;
    const { np } = await call({ a: 'list', cik: fund.cik });
    const last = [...byPeriod(np)].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 5);
    let n = 0;
    for (const [period, items] of last) {
      const f = items.sort((a, b) => b.filed.localeCompare(a.filed))[0], id = `${cik}-${period}`, old = S().npt.get(id);
      if (old && old.acc === f.acc) continue;
      if (new Set(items.map((x) => x.filed)).size === 1 && items.length > 2) throw new Error(`${fund.name} raccoglie più fondi in un solo deposito: per ora si può collegare solo chi ne ha uno.`);
      step(cik, 'Leggo il portafoglio completo del fondo', n, last.length);
      const r = await call({ a: 'nport', cik: fund.cik, acc: f.acc });
      if (r.rows.length > MAX_ROWS) throw new Error(`${fund.name} ha troppi titoli per questa pagina.`);
      await put('npt', id, { cik, period, acc: f.acc, filed: f.filed, net: r.net, rows: r.rows }); n++;
    }
    return n;
  }
  // Primo caricamento: tutta la storia disponibile, dal trimestre più recente. Se si interrompe, riparte da dove era.
  async function loadAll(cik) {
    step(cik, 'Cerco i depositi', 0, 0);
    const L = await call({ a: 'list', cik, full: true });
    const per = [...byPeriod(L.q13)].sort((a, b) => b[0].localeCompare(a[0]));
    if (!per.length && !S().inv.get(cik).fund) throw new Error('Questo nome non ha depositi 13F.');
    let i = 0;
    for (const [period, items] of per) {
      step(cik, 'Scarico i trimestri', i++, per.length);
      if (S().q13.has(`${cik}-${period}`)) continue;
      const s = await fetchPeriod(cik, period, items);
      if (s.rows.length) await put('q13', `${cik}-${period}`, s);
      if (i === 2) redraw();
    }
    await mapCusips(cik); await addEvents(cik, L.ev); await addNport(cik);
    await saveInv(cik, { loaded: true, checked: Date.now(), seen: M.today() });
  }
  async function check(cik) {
    const inv = S().inv.get(cik); let n = 0;
    if (!inv.loaded) { await loadAll(cik); return { first: true }; }
    step(cik, 'Controllo i nuovi depositi', 0, 0);
    const L = await call({ a: 'list', cik });
    const mine = of('q13', cik), first = mine.map((s) => s.period).sort()[0] || '';
    const known = new Set([...mine, ...of('inp', cik)].flatMap((s) => s.accs).concat(inv.skip || []));
    for (const [period, items] of byPeriod(L.q13)) {
      if (period < first || items.every((x) => known.has(x.acc))) continue;
      const s = await fetchPeriod(cik, period, items); if (!s.rows.length) continue;
      const id = `${cik}-${period}`;
      // I depositi che compongono il trimestre possono non essere tutti nell'elenco recente: si tengono anche quelli già noti.
      s.accs = [...new Set([...s.accs, ...((S().q13.get(id) || {}).accs || [])])];
      await put(inv.auto ? 'q13' : 'inp', id, s); n++;
    }
    if (n) await mapCusips(cik);
    const ev = await addEvents(cik, L.ev); await addNport(cik);
    await saveInv(cik, { checked: Date.now() });
    return { n, ev };
  }
  async function run(list, manual) {
    if (running) { if (manual) toast('Aggiornamento già in corso'); return; }
    if (!ready() || !list.length) return;
    running = true; errMsg = '';
    let n = 0, ev = 0;
    try {
      for (const inv of list) {
        try { const r = await check(inv.cik); n += r.n || 0; ev += r.ev || 0; if (r.n && inv.auto) toast(`${inv.name}: nuovo trimestre aggiunto`); }
        catch (e) { errMsg = `${inv.name}: ${e.message}`; if (noFn) break; }
        finally { prog.delete(inv.cik); }
      }
      if (manual && !errMsg) toast(n ? `${n} ${n === 1 ? 'aggiornamento' : 'aggiornamenti'} del 13F` : ev ? `${ev} nuovi documenti` : 'Nessuna novità dalla SEC', 3500);
    } finally { running = false; redraw(); }
  }
  // All'apertura dell'app: controllo dei depositi al massimo ogni 6 ore, poi i dati che affinano i prezzi medi.
  async function tick() {
    await run(invs().filter((i) => !i.loaded || Date.now() - (i.checked || 0) > 6 * 3600 * 1000));
    await refine();
  }
  async function refine() {
    let left = 8;
    const spare = () => left > 0 && M.avLeft() > 8 && !M.avStatus().blockedUntil;
    // Prima i possibili frazionamenti, che falsano le variazioni.
    for (const inv of invs()) for (const h of data(inv.cik).hints) {
      const q = S().qpx.get(h.tk) || {}; if (!h.tk || q.splits || !spare()) continue;
      left--; const r = await M.splitList(h.tk); if (r) { await put('qpx', h.tk, { ...S().qpx.get(h.tk), splits: r }); redraw(); }
    }
    const want = invs().flatMap((i) => [...data(i.cik).titles.values()].filter((t) => t.sh && t.tk && !t.opt && t.needQ)).sort((a, b) => b.val - a.val);
    const lastQ = nextDue(M.addDays(M.today(), -50));
    for (const t of want) {
      const q = S().qpx.get(t.tk) || {};
      if (q.at && (Object.keys(q.q || {}).length === 0 || !lastQ || q.q[lastQ.period] || Date.now() - q.at < 30 * 864e5)) continue;
      if (!spare()) break;
      left--; const r = await M.quarterAverages(t.tk); if (r) { await put('qpx', t.tk, { ...S().qpx.get(t.tk), q: r, at: Date.now() }); redraw(); }
    }
  }
  let pricing = false;
  async function prices(tks) {
    if (pricing || !M.keys().finnhub) return; pricing = true;
    try {
      const q = M.getQuotes(); const old = [...new Set(tks)].filter((t) => t && (!q[t] || Date.now() - (q[t].fetched || 0) > 15 * 60000));
      for (let i = 0; i < old.length && here(); i += 8) { await M.updateQuotes(old.slice(i, i + 8)); redraw(); }
      if (here()) await M.updateMetrics([...new Set(tks)].filter(Boolean).slice(0, 40), redraw);
    } catch {} finally { pricing = false; }
  }

  // ---------- Formati ----------
  const big = (v, c = '$') => (v == null ? '—' : v >= 1e9 ? fmt(v / 1e9, 1) + ' mld ' + c : v >= 1e6 ? fmt(v / 1e6, 0) + ' mln ' + c : fmt(v, 0) + ' ' + c);
  const sh = (v) => (v >= 1e6 ? fmt(v / 1e6, v >= 1e8 ? 1 : 2) + ' mln' : fmt(v, 0));
  const qn = (p) => `${p.slice(8, 10)}.${p.slice(5, 7)}.${p.slice(0, 4)}`;
  const qs = (p) => `T${Math.ceil(Number(p.slice(5, 7)) / 3)} ${p.slice(0, 4)}`;
  const sp = (v, d = 1) => (v == null ? '—' : v === 0 ? '=' : (v > 0 ? '+' : '−') + fmt(Math.abs(v) * 100, Math.abs(v) >= 10 ? 0 : d) + '%');
  const nm = (t) => { const m = t.tk && M.getMetrics(t.tk), s = t.name || ''; return (m && m.name) || (/[a-z]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s.&-])([a-z])/g, (x) => x.toUpperCase())); };
  const label = (t) => (t.tk || nm(t)) + (t.opt ? ' ' + (t.opt === 'PRN' ? 'obbl.' : t.opt) : '');
  const url = (cik, acc) => `https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, '')}/${acc}-index.htm`;
  const px = (t) => { const q = t.tk && !t.opt && M.getQuotes()[t.tk]; return q ? q.price : null; };
  const now = (t) => (t.live ? t.live.sh : t.sh);
  const avgOf = (t) => (t.live && t.live.avg != null ? t.live.avg : t.avg);
  const covOf = (t) => (t.live && t.live.cov != null ? t.live.cov : t.cov);
  // Nelle tabelle il medio compare solo se copre almeno metà delle azioni: su poche azioni ingannerebbe.
  const avgT = (t) => (covOf(t) >= 0.5 ? avgOf(t) : null);
  const wt = (w) => (w > 0 && w < 0.0005 ? '<0,1%' : pct(w, 1, false));
  const HOW = { reale: 'prezzo reale (Form 4)', misto: 'in parte prezzo reale (Form 4)', media: 'media del trimestre', estremi: 'media inizio-fine trimestre', fine: 'prezzo di fine trimestre', mano: 'scritto da te', vicino: 'stimato dai Form 4 vicini' };
  const $u = (v) => cur(v, 'USD');
  // Il conto fatto per quella tranche, con i numeri.
  function howTxt(c) {
    const d = c.det; if (!d) return '';
    const e = d.base === 'media' ? `prezzi del trimestre pesati per i volumi scambiati = ${$u(d.e)}` : d.base === 'estremi' ? `(${fmt(d.a)} inizio + ${fmt(d.b)} fine) ÷ 2 = ${$u(d.e)}` : `valore ÷ azioni nel 13F = ${$u(d.e)}`;
    return d.rest <= c.d * 0.02 ? `media delle operazioni del Form 4, pesata per le azioni = ${$u(d.p4)}` : d.q4 ? `${sh(d.q4)} az. a ${$u(d.p4)} (Form 4), ${sh(d.rest)} az.: ${e}` : e;
  }
  // Da dove viene il prezzo medio complessivo: quota di azioni per metodo.
  function mixTxt(t) {
    const tot = now(t); if (!tot) return '';
    const l = ['reale', 'vicino', 'media', 'estremi', 'fine', 'mano'].map((k) => [HOW[k], ((t.parts || {})[k] || 0) / tot]); l.push(['prezzo non noto, escluse dal calcolo', (t.unk || 0) / tot]);
    return l.filter(([, v]) => v > 0.004).map(([k, v]) => `<div class="kv"><span>${k}</span><span>${pct(v, 0, false)}</span></div>`).join('');
  }
  const KIND = { new: ['Nuovo', 'up'], up: ['Aumentato', 'up'], down: ['Ridotto', 'down'], out: ['Venduto', 'down'], conv: ['Convertito', ''] };
  function progHtml(cik) { const p = prog.get(cik); return p ? `<div class="bi-prog"><span>${esc(p.t)}${p.n ? ` · ${p.i} di ${p.n}` : '…'}</span>${p.n ? `<i><b style="width:${(p.i / p.n) * 100}%"></b></i>` : ''}</div>` : ''; }
  const held = (tk) => tk && app.res.positions.find((p) => p.ticker === tk);
  const current = (B) => { const l = [...B.titles.values()].filter((t) => now(t) > 0); const v = (t) => now(t) * (px(t) ?? t.px ?? 0); const tot = l.filter((t) => !t.opt).reduce((a, t) => a + v(t), 0); return { list: l.sort((a, b) => v(b) - v(a)), v, tot }; };

  // ---------- Elenco ----------
  const setup = () => {
    if (!ready()) return `<section class="card stack"><div class="ct">Prima di iniziare</div><p class="bi-p">Big Investors legge i depositi della SEC attraverso il tuo database Supabase. Attiva la sincronizzazione su questo dispositivo.</p><a class="btn block" href="#/altro/impostazioni">Apri le impostazioni</a></section>`;
    if (!noFn) return '';
    return `<section class="card stack"><div class="ct">Da fare una volta sola</div><p class="bi-p">La SEC non si lascia leggere direttamente da una pagina web. Serve una piccola funzione nel tuo progetto Supabase:</p>
      <ol class="bi-ol"><li>Tocca «Copia il codice».</li><li>Su Supabase apri <strong>Edge Functions → Deploy a new function → Via Editor</strong>.</li><li><strong>Prima</strong> di pubblicarla scrivi <strong>big-investors</strong> come nome, sostituisci il testo di esempio con il codice copiato e tocca <strong>Deploy</strong>.</li></ol>
      <button type="button" class="btn block" id="bi-copy">Copia il codice</button><button type="button" class="btn light block" id="bi-retry">Fatto, riprova</button>
      ${errMsg ? `<div class="err" role="alert">${esc(errMsg)}</div>` : ''}
      <details class="bi-fix" ${app.biTried ? 'open' : ''}><summary>L'hai già installata e non funziona?</summary>
      <p class="bi-p">1. Su Supabase apri <strong>Edge Functions</strong>, tocca la funzione e copia il suo indirizzo (Endpoint URL). Può essere diverso dal nome che le hai dato. Incollalo qui:</p>
      <form id="bi-url" class="stack"><label class="field">Indirizzo della funzione<input class="small" name="u" autocomplete="off" autocapitalize="off" value="${esc(S().cfg.biFn || '')}" placeholder="https://….supabase.co/functions/v1/…"></label><button class="btn light block">Salva e riprova</button><div class="err" id="bi-uerr" role="alert"></div></form>
      <p class="bi-p">2. Se l'indirizzo è giusto, nella stessa pagina apri <strong>Details</strong> (o Settings), disattiva <strong>Verify JWT</strong> e salva. L'accesso resta protetto: lo controlla la funzione.</p></details></section>`;
  };
  function pendingCards() {
    return [...S().inp.entries()].map(([id, s]) => {
      const inv = S().inv.get(s.cik); if (!inv) return '';
      const fix = S().q13.has(id);
      return `<a class="card bi-new" href="#/investitori/${s.cik}?v=conferma&q=${s.period}"><span><strong>${esc(inv.name)}</strong> · ${fix ? 'rettifica del' : 'nuovo 13F al'} ${qn(s.period)}</span><small>Depositato il ${dShort(s.filed)}. Guarda cosa cambia e conferma.</small></a>`;
    }).join('');
  }
  function viewList() {
    const list = invs(), due = nextDue(M.today());
    const rows = list.map((inv) => {
      const B = data(inv.cik), n = B.periods.length, c = current(B), m = moves(B, n - 1), k = (x) => m.filter((y) => x.includes(y.kind)).length;
      const news = of('iev', inv.cik).filter((e) => e.filed > (inv.seen || '')).length;
      return `<a class="bi-inv" href="#/investitori/${inv.cik}"><span class="l1"><strong>${esc(inv.name)}</strong><span>${n ? big(c.tot) : ''}</span></span>
        <span class="l2">${n ? `${c.list.length} titoli · dati al ${qn(B.periods[n - 1])}` : 'Dati non ancora scaricati'}</span>
        ${n > 1 ? `<span class="l2">${[[['new'], 'nuov'], [['up'], 'aumentat'], [['down'], 'ridott'], [['out'], 'vendut']].map(([x, l]) => (k(x) ? `${k(x)} ${l}${k(x) === 1 ? 'o' : 'i'}` : '')).filter(Boolean).join(' · ') || 'nessun movimento'}</span>` : ''}
        ${news ? `<span class="bi-tag">${news} ${news === 1 ? 'documento nuovo' : 'documenti nuovi'}</span>` : ''}<span data-prog="${inv.cik}">${progHtml(inv.cik)}</span></a>`;
    }).join('');
    const miss = PRESETS.filter((p) => !S().inv.has(p.cik)), ideas = IDEAS.filter((p) => !S().inv.has(p.cik));
    return `<header class="hero"><div class="top"><span class="brand">Big Investors</span>${list.length ? `<button type="button" class="iconbtn" id="bi-ref" aria-label="Controlla i nuovi depositi">${ICON.refresh}</button>` : ''}</div>
      ${due && list.length ? `<div class="meta-line" style="margin-top:12px">Prossimo 13F: dati al ${qn(due.period)}, da depositare entro il ${dShort(due.due)}</div>` : ''}</header>
    <div class="pad wrap"><div class="cols"><section>${setup()}${errMsg && !noFn ? `<div class="err" role="alert" style="margin:0 4px 10px">${esc(errMsg)}</div>` : ''}${pendingCards()}
      ${list.length ? `<div class="card">${rows}</div>` : `<div class="card"><p class="bi-p" style="margin:0">Segui i portafogli dei grandi investitori dai loro depositi alla SEC: posizioni, movimenti di ogni trimestre e una stima del prezzo medio d'acquisto.</p></div>`}
      ${common(list)}</section>
      <section class="stack bi-side">
      <form class="card stack" id="bi-search"><div class="ct">Aggiungi un investitore</div>
        ${miss.length ? `<div class="chips">${miss.map((p) => `<button type="button" class="chip" data-preset="${p.cik}">+ ${esc(p.name)}</button>`).join('')}</div>` : ''}
        <label class="field">Nome del gestore, come registrato alla SEC<input class="small" name="q" autocomplete="off" value="${esc(found ? found.q : '')}"></label><button class="btn light block">Cerca</button>
        <div id="bi-res">${found ? resHtml() : ''}</div></form>
      ${ideas.length ? `<div class="card list"><div class="ct" style="padding-top:12px">Altri value investor</div>${ideas.slice(0, app.biIdeas ? 99 : 5).map((p) => `<div class="row"><div class="w"><div class="t1">${esc(p.name)}</div><div class="t2">${esc(p.why)}</div></div><button type="button" class="btn light" data-preset="${p.cik}" aria-label="Aggiungi ${esc(p.name)}">Aggiungi</button></div>`).join('')}${ideas.length > 5 && !app.biIdeas ? '<button type="button" class="more" id="bi-ideas">Mostra tutti</button>' : ''}</div>` : ''}</section></div></div>`;
  }
  const resHtml = () => (found.items.length ? found.items.map((x, i) => `<div class="row bi-res"><div class="w"><div class="t1">${esc(x.name)}</div><div class="t2">${x.q13 ? `ultimo 13F al ${qn(x.q13)}` : ''}${x.q13 && x.np ? ' · ' : ''}${x.np ? `fondo, N-PORT al ${qn(x.np)}` : ''}</div></div>${x.q13 && !S().inv.has(x.cik) ? `<button type="button" class="btn light" data-add="${i}">Aggiungi</button>` : ''}</div>`).join('') : '<p class="note">Nessun gestore trovato con depositi 13F. Prova con il nome della società di gestione.</p>');
  function common(list) {
    const m = new Map();
    for (const inv of list) for (const t of data(inv.cik).titles.values()) if (t.tk && !t.opt && now(t) > 0) { if (!m.has(t.tk)) m.set(t.tk, []); m.get(t.tk).push({ inv, t }); }
    const rows = [...m].map(([tk, a]) => ({ tk, a, me: held(tk) })).filter((x) => x.a.length > 1 || x.me).sort((x, y) => (!!y.me - !!x.me) || y.a.length - x.a.length || Math.max(...y.a.map((z) => z.t.w)) - Math.max(...x.a.map((z) => z.t.w)));
    if (!rows.length) return '';
    return `<div class="sechead" style="margin-top:20px"><h2 class="sec">In comune</h2><span class="n muted" style="font-size:13.5px">tra loro e con te</span></div><div class="card">${rows.slice(0, 40).map(({ tk, a, me }) => `<a class="bi-inv" href="#/investitori/${a[0].inv.cik}/${encodeURIComponent(a[0].t.key)}"><span class="l1"><strong>${esc(tk)}</strong><span>${me ? '<span class="bi-tag me">in portafoglio</span>' : ''}</span></span>${a.map(({ inv, t }) => `<span class="l2">${esc(inv.name)}: ${wt(t.w)}${avgT(t) != null ? ` · medio stimato ${cur(avgT(t), 'USD')}` : ''}</span>`).join('')}</a>`).join('')}</div>`;
  }

  // ---------- Pagina dell'investitore ----------
  function viewInv(cik, P) {
    const inv = S().inv.get(cik); if (!inv) return `<div class="pad wrap"><p>Investitore non trovato.</p><a href="#/investitori">Torna a Big Investors</a></div>`;
    const v = P.get('v') || 'posizioni'; if (v === 'conferma') return viewConfirm(inv, P.get('q'));
    const B = data(cik), n = B.periods.length, last = B.periods[n - 1], c = current(B);
    const link = (k, l) => `<a class="chip ${v === k ? 'on' : ''}" href="#/investitori/${cik}?v=${k}">${l}</a>`;
    const head = `<header class="hero"><a class="back" href="#/investitori">${ICON.back}Big Investors</a><h1>${esc(inv.name)}</h1>
      ${n ? `<div class="big" style="font-size:34px;margin-top:8px">${big(c.tot)}</div><div class="meta-line">ai prezzi di oggi · ${big(B.total[last])} al ${qn(last)}</div>` : ''}
      <div class="chips seg" style="margin-top:16px">${link('posizioni', 'Posizioni')}${link('movimenti', 'Movimenti')}${link('novita', 'Documenti')}${link('opzioni', 'Opzioni')}</div></header>`;
    const wait = `<span data-prog="${cik}">${progHtml(cik)}</span>`;
    let body;
    if (v === 'opzioni') body = viewOpts(inv, B);
    else if (!n) body = noFn || !ready() ? '' : `<div class="card"><p class="bi-p" style="margin:0">Sto scaricando la storia dalla SEC. Puoi continuare a usare l'app: se si interrompe, riprende da dove era.</p></div>`;
    else body = v === 'movimenti' ? viewMoves(inv, B, P.get('q')) : v === 'novita' ? viewDocs(inv) : viewPos(inv, B, c);
    return head + `<div class="pad wrap">${setup()}${pendingCards()}${wait}${errMsg && !noFn ? `<div class="err" role="alert">${esc(errMsg)}</div>` : ''}${body}</div>`;
  }
  function viewPos(inv, B, c) {
    const rows = c.list.map((t) => {
      const l = t.q[t.q.length - 1], p = px(t), a = avgT(t), m = t.tk && M.getMetrics(t.tk), g = p && a ? p / a - 1 : null, w = t.opt || !c.tot ? null : c.v(t) / c.tot;
      const isNew = !(t.live && t.live.pct) && !l.prev && l.sh && !l.first, dq = t.live && t.live.pct ? t.live.pct : l.pct, q = t.tk && M.getQuotes()[t.tk], day = q && q.price && q.prevClose ? q.price / q.prevClose - 1 : null;
      const arrow = (x) => `${x > 0 ? '▲' : '▼'} ${fmt(Math.abs(x) * 100, Math.abs(x) >= 10 ? 0 : 1)}%`;
      const chg = isNew ? ' <span class="up">nuovo</span>' : dq && Math.abs(dq) >= 0.0005 ? ` <span class="${clsP(dq)}">${arrow(dq)}</span>` : '';
      return `<a class="tr inv" href="#/investitori/${inv.cik}/${encodeURIComponent(t.key)}"><span style="min-width:0"><span class="t">${esc(label(t))}${held(t.tk) ? '<span class="dot-b" title="Nel tuo portafoglio"></span>' : ''}</span><span class="nm">${sh(now(t))}${chg}<span class="wide"> · ${esc(nm(t))}</span></span></span>
      <span class="r"><span class="a">${w == null ? '—' : wt(w)}</span><span class="b">${t.opt ? '' : 'era ' + wt(t.w)}</span></span>
      <span class="r"><span class="a">${p != null ? cur(p, 'USD') : t.px ? cur(t.px, 'USD') : '—'}</span><span class="b ${Math.abs(day || 0) < 0.0005 ? '' : clsP(day)}">${day == null ? '&nbsp;' : Math.abs(day) < 0.0005 ? '0,0%' : arrow(day)}</span></span>
      <span class="r"><span class="a ${clsP(g)}" style="font-weight:600">${g == null ? '<span class="muted" style="font-weight:400">n.d.</span>' : sp(g)}</span><span class="b">${a != null ? 'medio ' + fmt(a) + (covOf(t) < 0.98 ? '*' : '') : '&nbsp;'}</span></span>
      <span class="r wide"><span class="a">${big(c.v(t))}</span><span class="b">valore</span></span><span class="r wide"><span class="a">${big(t.val)}</span><span class="b">al trimestre</span></span>
      <span class="r wide"><span class="a">${m && m.divYield ? pct(m.divYield, 2, false) : '—'}</span><span class="b">rend. dividendo</span></span><span class="r wide"><span class="a">${m && m.divYield && p ? cur(m.divYield * p, 'USD') : '—'}</span><span class="b">dividendo/az.</span></span></a>`;
    }).join('');
    const star = c.list.some((t) => avgT(t) != null && covOf(t) < 0.98), none = c.list.some((t) => avgT(t) == null && !t.opt);
    return `<div class="tbl"><div class="tr inv head"><span>Titolo e azioni</span><span class="r">Peso</span><span class="r">Prezzo</span><span class="r">Guadagno</span><span class="r wide">Oggi</span><span class="r wide">13F</span><span class="r wide">Dividendo</span><span class="r wide">Per azione</span></div>${rows}</div>
      <p class="note" style="">▲ e ▼ accanto alle azioni: quante ne ha comprate o vendute nell'ultimo trimestre o dopo. «Era»: il peso al ${qn(B.periods[B.periods.length - 1])}. Guadagno: prezzo di oggi rispetto al prezzo medio d'acquisto, che è stimato perché il 13F non lo dice.${star ? ' L’asterisco indica che vale solo per una parte delle azioni.' : ''}${none ? ' «n.d.»: più di metà delle azioni è stata comprata prima dei dati disponibili.' : ''} <button type="button" class="more" id="bi-how">Come si calcola</button></p>
      ${oppCard(inv, B)}${outside(inv, B)}`;
  }
  // Titoli che il 13F non mostra: quote dichiarate a mano e, per i fondi, il portafoglio completo N-PORT.
  function outside(inv, B) {
    const ex = inv.extra || [], np = of('npt', inv.cik).sort((a, b) => b.period.localeCompare(a.period)); let h = '';
    if (np[0]) {
      const S13 = of('q13', inv.cik).find((s) => s.period === B.periods[B.periods.length - 1]), cs = new Set((S13 ? S13.rows : []).map((r) => r.c)), id = (r) => r.i || r.c + r.n, prev = np[1] ? new Map(np[1].rows.map((r) => [id(r), r])) : null;
      const cur0 = np[0].rows.filter((r) => !cs.has(r.c) && r.s > 0).sort((a, b) => b.v - a.v);
      if (cur0.length) h += `<div class="sechead" style="margin-top:20px"><h2 class="sec">Fuori dal 13F</h2><span class="n muted" style="font-size:13.5px">N-PORT al ${qn(np[0].period)}</span></div><div class="card list">${cur0.map((r) => { const o = prev && prev.get(id(r)); return `<div class="row"><div class="w"><div class="t1">${esc(r.n)}</div><div class="t2">${sh(r.s)} az. · ${esc(r.co)}${prev ? ' · ' + (o ? 'azioni ' + sp(r.s / o.s - 1) : 'nuovo') : ''}</div></div><div class="amt">${pct(r.w, 1, false)}<small>${big(r.v)}</small></div></div>`; }).join('')}</div><p class="note" style="">Peso sul patrimonio di ${esc(inv.fund ? inv.fund.name : 'questo fondo')}, che è solo una parte di quanto gestisce la società.</p>`;
    }
    if (ex.length) h += `<div class="sechead" style="margin-top:20px"><h2 class="sec">Quote fuori dagli USA</h2></div><div class="card list">${ex.map((x) => `<div class="row"><div class="w"><div class="t1">${esc(x.n)}${x.t ? ` <span class="muted">${esc(x.t)}</span>` : ''}</div><div class="t2">aggiornata al ${dShort(x.d)}</div></div><div class="amt">${fmt(x.pct, 1)}%<small>della società</small></div></div>`).join('')}</div><p class="note" style="">Queste quote non passano dalla SEC e non si aggiornano da sole: si modificano in Opzioni.</p>`;
    return h;
  }
  function oppDiff(inv, B) {
    const w = inv.name.toLowerCase().split(/[\s(]/)[0];
    return [...S().opp.values()].filter((o) => (o.fund || '').toLowerCase().includes(w)).map((o) => ({ o, t: B.titles.get(o.ticker) })).filter(({ o, t }) => t && now(t) > 0 && Math.abs(now(t) - (o.fundShares || 0)) > 0.5);
  }
  // Due casi diversi: azioni cambiate rispetto a quelle in lista, oppure mai inserite nella scheda.
  function oppCard(inv, B) {
    const l = oppDiff(inv, B); if (!l.length) return '';
    const ch = l.filter(({ o }) => o.fundShares > 0), miss = l.filter(({ o }) => !(o.fundShares > 0)), bud = l.filter(({ o }) => o.budget).map(({ o }) => esc(o.ticker));
    const row = ({ o, t }, sub, val, small) => `<div class="row"><div class="w"><div class="t1">${esc(o.ticker)} <span class="muted">${esc(o.name || nm(t))}</span></div>${sub ? `<div class="t2">${sub}</div>` : ''}</div><div class="amt">${val}${small ? `<small>${small}</small>` : ''}</div></div>`;
    const block = (h, p, rows) => `<div class="bi-opp"><h3>${h}</h3><p>${p}</p><div class="list">${rows}</div></div>`;
    const note = bud.length ? `Nel budget viene ricalcolato il peso del fondo, perché ${bud.length === 1 ? 'ne fa parte' : 'ne fanno parte'} ${bud.join(', ')}. I pesi che hai fissato tu non cambiano.` : 'Il budget non cambia, perché nessuno di questi titoli ne fa parte.';
    return `<section class="card stack" style="margin-top:14px"><div class="ct">Le tue Opportunità<small>Quante azioni possiede ${esc(inv.name)}, secondo gli ultimi documenti</small></div>
      ${ch.length ? block('Sono cambiate', 'Rispetto al numero scritto nella tua lista.', ch.map((x) => row(x, `prima ${sh(x.o.fundShares)}, ora ${sh(now(x.t))}`, sp(now(x.t) / x.o.fundShares - 1, Math.abs(now(x.t) / x.o.fundShares - 1) < 0.001 ? 2 : 1), 'azioni')).join('')) : ''}
      ${miss.length ? block('Mancano nella tua lista', 'Non avevi ancora scritto quante azioni ha il fondo.', miss.map((x) => row(x, '', sh(now(x.t)), 'azioni')).join('')) : ''}
      <button type="button" class="btn light block" id="bi-opp">Copia questi numeri nelle Opportunità</button><p class="note">${note} I prezzi d'ingresso restano i tuoi.</p></section>`;
  }
  function moveRow(inv, { t, c, kind }) {
    const [l, k] = KIND[kind];
    return `<a class="bi-inv" href="#/investitori/${inv.cik}/${encodeURIComponent(t.key)}"><span class="l1"><span><strong>${esc(label(t))}</strong> <span class="bi-k ${k}">${l}</span></span><span class="${kind === 'conv' ? '' : k}">${kind === 'conv' ? 'in ' + esc(c.conv) : kind === 'new' ? sh(c.sh) : kind === 'out' ? '−100%' : sp(c.pct)}</span></span>
      <span class="l2">${kind === 'new' ? 'nuova posizione' : kind === 'out' || kind === 'conv' ? `da ${sh(c.prev)}` : `${sh(c.prev)} → ${sh(c.sh)}`}${c.bp ? ` · a circa ${cur(c.bp, 'USD')}` : ''}${c.imp && kind !== 'conv' ? ` · ${sp(c.imp, 2)} del portafoglio` : ''}</span>
      ${c.split ? `<span class="l2">Tiene conto del frazionamento ${splitTxt(c.split)}</span>` : ''}${c.convIn ? `<span class="l2">Comprende ${sh(c.convIn)} azioni ricevute in cambio di altre</span>` : ''}${c.hint ? '<span class="bi-tag warn">possibile frazionamento, da verificare</span>' : ''}</a>`;
  }
  const splitTxt = (f) => (f >= 1 ? `${fmt(f, 0)} a 1` : `1 a ${fmt(1 / f, 0)}`);
  function viewMoves(inv, B, q) {
    const i = Math.max(1, B.periods.indexOf(q) >= 0 ? B.periods.indexOf(q) : B.periods.length - 1), m = moves(B, i);
    const live = i === B.periods.length - 1 ? [...B.titles.values()].filter((t) => t.live && t.live.sh !== t.live.from) : [];
    return `${live.length ? `<div class="sechead"><h2 class="sec">Dopo il ${qn(B.periods[i])}</h2><span class="n muted" style="font-size:13.5px">dai Form 4</span></div><div class="card" style="padding:0;margin-bottom:18px">${live.map((t) => `<a class="bi-inv" href="#/investitori/${inv.cik}/${encodeURIComponent(t.key)}"><span class="l1"><strong>${esc(label(t))}</strong><span class="${clsP(t.live.pct)}">${sp(t.live.pct)}</span></span><span class="l2">${sh(t.live.from)} → ${sh(t.live.sh)} al ${dShort(t.live.d)}${t.live.bp ? ` · acquisti a ${cur(t.live.bp, 'USD')} (reale)` : ''}</span></a>`).join('')}</div>` : ''}
      <label class="field bi-sel">Trimestre<select id="bi-q" class="small">${B.periods.map((p, k) => (k ? `<option value="${p}" ${k === i ? 'selected' : ''}>${qs(p)}, al ${qn(p)}</option>` : '')).reverse().join('')}</select></label>
      <div class="card">${m.map((x) => moveRow(inv, x)).join('') || '<p class="note" style="padding:12px 14px">Nessun movimento in questo trimestre.</p>'}</div>
      <p class="note" style="">Dal più importante per il portafoglio. I prezzi sono stime, tranne quelli dei Form 4.</p>`;
  }
  const FORM = (f) => (/^4/.test(f) ? 'Operazioni con prezzi' : /^3/.test(f) ? 'Primo ingresso oltre il 10%' : /^5/.test(f) ? 'Riepilogo annuale delle operazioni' : /13D/.test(f) ? 'Quota oltre il 5%, con intenzioni attive' : /13G/.test(f) ? 'Quota oltre il 5%' : /10-K/.test(f) ? 'Bilancio annuale' : /10-Q/.test(f) ? 'Bilancio trimestrale' : /N-CSR/.test(f) ? 'Relazione del fondo' : 'Comunicato su fatti rilevanti');
  function evText(e) {
    if (e.tx && e.tx.length) {
      const g = (c) => e.tx.filter((x) => x.code === c && x.s), p = (l) => { const s = l.reduce((a, x) => a + x.s, 0); return `${sh(s)} az. a ${cur(l.reduce((a, x) => a + x.s * x.p, 0) / s, 'USD')}`; };
      const b = g('P'), s = g('S'), l = e.tx[e.tx.length - 1];
      return [b.length && `acquisto di ${p(b)}`, s.length && `vendita di ${p(s)}`, !b.length && !s.length && 'altre operazioni', l.after && `ne possiede ${sh(l.after)}`].filter(Boolean).join(' · ');
    }
    if (e.s != null) return e.s ? `${sh(e.s)} azioni${e.pct ? `, ${fmt(e.pct, 1)}% della società` : ''}` : 'quota azzerata';
    if (e.hold && e.hold.length) return `possiede ${sh(e.hold.reduce((a, x) => a + x.after, 0))} azioni`;
    return '';
  }
  const evRow = (cik, e, seen) => `<a class="row" href="${url(cik, e.acc)}" target="_blank" rel="noopener"><div class="w"><div class="t1">${e.issuer ? esc((e.sym || '').split(/[\s,;]/)[0] || e.issuer) + ' · ' : ''}${esc(e.form)}${seen && e.filed > seen ? ' <span class="bi-tag">nuovo</span>' : ''}</div><div class="t2">${FORM(e.form)}${evText(e) ? ': ' + evText(e) : ''}</div></div><span class="n muted" style="font-size:13.5px;white-space:nowrap">${dShort(e.filed)}</span></a>`;
  function viewDocs(inv) {
    const f = app.biForm || 'tutti', l = of('iev', inv.cik).filter((e) => (f === 'op' ? isTxForm(e.form) : f === 'quote' ? isStake(e.form) : f === 'bil' ? !isTxForm(e.form) && !isStake(e.form) : true)).sort((a, b) => b.filed.localeCompare(a.filed) || b.acc.localeCompare(a.acc));
    const n = app.biMore || 40;
    return `<div class="chips" role="group" aria-label="Tipo di documento">${[['tutti', 'Tutti'], ['op', 'Operazioni (3/4/5)'], ['quote', 'Quote (13D/13G)'], ['bil', 'Bilanci e altro']].map(([k, t]) => `<button type="button" class="chip ${f === k ? 'on' : ''}" data-form="${k}">${t}</button>`).join('')}</div>
      <div class="card list" style="margin-top:10px">${l.slice(0, n).map((e) => evRow(inv.cik, e, app.biSeen || inv.seen)).join('') || '<p class="note" style="padding:12px 0">Nessun documento di questo tipo.</p>'}</div>
      ${l.length > n ? '<button type="button" class="btn light block" id="bi-more" style="margin-top:8px">Mostra altri</button>' : ''}<p class="note" style="">Ogni riga apre il documento originale sul sito della SEC, in inglese.</p>`;
  }
  function viewOpts(inv, B) {
    const i = inv.extra || [];
    return `<div class="stack" style="max-width:760px"><section class="card stack"><div class="ct">Nuovi 13F</div>
      ${[[false, 'Su mia conferma: prima vedo cosa cambia'], [true, 'In automatico, appena depositati']].map(([v, l]) => `<label class="n bi-radio"><input type="radio" name="bi-auto" value="${v}" ${!!inv.auto === v ? 'checked' : ''}> ${l}</label>`).join('')}
      <p class="note">Form 4, 13D/13G e gli altri documenti si aggiungono sempre da soli.${inv.checked ? ` Ultimo controllo: ${new Date(inv.checked).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}.` : ''}</p>
      <button type="button" class="btn light block" id="bi-check">Controlla ora</button></section>
      <form class="card stack" id="bi-fund"><div class="ct">Fondo collegato (N-PORT)</div><p class="note" style="margin:0">Se l'investitore gestisce un fondo comune americano, il modulo N-PORT mostra anche i titoli fuori dagli USA.</p>
      ${inv.fund ? `<div class="kv"><span>${esc(inv.fund.name)}</span><button type="button" class="more" id="bi-unfund">Scollega</button></div>` : `<label class="field">Nome del fondo<input class="small" name="q" autocomplete="off"></label><button class="btn light block">Cerca</button><div id="bi-fres"></div>`}</form>
      <form class="card stack" id="bi-extra"><div class="ct">Quote scritte a mano</div>${i.map((x, k) => `<div class="kv"><span>${esc(x.n)} · ${fmt(x.pct, 2)}% al ${dShort(x.d)}</span><button type="button" class="more" data-xdel="${k}">Togli</button></div>`).join('')}
      <div class="cards2"><label class="field">Società<input class="small" name="n" required></label><label class="field">Codice (facoltativo)<input class="small" name="t"></label><label class="field">Quota %<input class="small" name="pct" inputmode="decimal" required></label><label class="field">Al giorno<input class="small" type="date" name="d" value="${M.today()}" required></label></div>
      <button class="btn light block">Aggiungi o aggiorna</button></form>
      <section class="card stack"><div class="ct">Dati</div><button type="button" class="btn light block" id="bi-csv" ${B.periods.length ? '' : 'disabled'}>Esporta per Numbers o Excel (CSV)</button><button type="button" class="btn light block" id="bi-del" style="color:var(--down)">Smetti di seguire ${esc(inv.name)}</button></section></div>`;
  }
  function viewConfirm(inv, period) {
    const id = `${inv.cik}-${period}`, s = S().inp.get(id);
    const top = `<header class="hero"><a class="back" href="#/investitori">${ICON.back}Big Investors</a><h1>${esc(inv.name)}</h1><div class="meta-line">${s ? `13F al ${qn(period)}, depositato il ${dShort(s.filed)}` : ''}</div></header>`;
    if (!s) return top + `<div class="pad wrap"><div class="card"><p class="bi-p" style="margin:0">Questo aggiornamento è già stato gestito.</p></div></div>`;
    const old = S().q13.get(id), base = data(inv.cik);
    const splits = {}; for (const [k, v] of S().qpx) if (v.splits) splits[k] = v.splits;
    const B = build({ snaps: [...of('q13', inv.cik).filter((x) => x.period !== period), s], map: cmap(), events: of('iev', inv.cik), splits, manual: inv.manual || {}, anchors: inv.anchors || {}, noSplit: inv.noSplit || {} }), i = B.periods.indexOf(period);
    let m = moves(B, i), what = 'Rispetto al trimestre precedente';
    if (old) { what = 'Cosa cambia con la rettifica'; const k = base.periods.indexOf(period), was = (key) => { const t = base.titles.get(key); return t && t.q[k] ? t.q[k].sh : 0; };
      m = [...B.titles.values()].filter((t) => t.q[i].sh !== was(t.key)).map((t) => ({ t, kind: !was(t.key) ? 'new' : t.q[i].sh ? (t.q[i].sh > was(t.key) ? 'up' : 'down') : 'out', c: { sh: t.q[i].sh, prev: was(t.key), pct: was(t.key) ? t.q[i].sh / was(t.key) - 1 : null, bp: null, imp: null } })); }
    return top + `<div class="pad wrap" style="max-width:760px"><div class="card bi-ok"><button type="button" class="btn block" id="bi-yes">Conferma e aggiorna</button><button type="button" class="btn light block" id="bi-no">Scarta</button></div>
      <div class="sechead" style="margin-top:16px"><h2 class="sec">${what}</h2></div><div class="card">${m.map((x) => moveRow(inv, x)).join('') || '<p class="note" style="padding:12px 14px">Nessuna differenza nelle azioni.</p>'}</div>
      <p class="note" style="">Totale dichiarato ${big(B.total[period])}. <a href="${url(inv.cik, s.accs[0])}" target="_blank" rel="noopener">Documento originale</a></p></div>`;
  }

  // ---------- Pagina del titolo ----------
  function viewTitle(cik, key) {
    const inv = S().inv.get(cik), B = inv && data(cik), t = B && B.titles.get(key);
    if (!t) return `<div class="pad wrap"><p>Titolo non trovato.</p><a href="#/investitori">Torna a Big Investors</a></div>`;
    const p = px(t), a = avgOf(t), cov = covOf(t), g = p && a ? p / a - 1 : null, first = t.q.findIndex((c) => c.sh > 0), sp0 = splitsFor(t.tk, { [t.tk]: [...((S().qpx.get(t.tk) || {}).splits || []), ...((inv.splits || {})[t.tk] || [])] });
    const adj = (c) => c.sh * sp0.reduce((f, [d, r]) => (d > c.period ? f * r : f), 1);
    const qq = t.q.slice(first), lab = qq.map((c) => qs(c.period)), vals = qq.map(adj);
    if (t.live) { lab.push('Form 4'); vals.push(t.live.sh); }
    const hist = qq.slice().reverse().filter((c) => c.d || c.first || c.conv || c.split || c.convIn);
    const evs = of('iev', cik).filter((e) => e.sym && e.sym.split(/[\s,;]+/).some((s) => s.replace(/[/-]/, '.') === t.tk) || (e.cusip && cmap()[e.cusip] === t.tk && t.tk)).sort((x, y) => y.filed.localeCompare(x.filed));
    const others = invs().filter((i) => i.cik !== cik).map((i) => ({ i, t: data(i.cik).titles.get(key) })).filter((x) => x.t && now(x.t) > 0), me = held(t.tk), hint = t.q.find((c) => c.hint);
    const y = a != null && t.tk && M.getMetrics(t.tk);
    return `<header class="hero"><a class="back" href="#/investitori/${cik}">${ICON.back}${esc(inv.name)}</a>${t.tk ? `<div class="lbl">${esc(label(t))}</div>` : ''}<h1>${esc(t.tk ? nm(t) : label(t))}</h1>${p != null ? `<div class="big" style="font-size:32px;margin-top:8px">${cur(p, 'USD')}</div>` : ''}</header>
    <div class="pad wrap"><div class="cols"><section><section class="card">
      <div class="ct">Posizione di ${esc(inv.name)}</div>
      <div class="kv"><span>Azioni</span><strong>${now(t) ? fmt(now(t), 0) : 'venduta'}</strong></div>
      <div class="kv"><span>Ultimo dato</span><strong>${t.live ? `Form 4, ${dShort(t.live.d)}` : `13F, ${qn(B.periods[B.periods.length - 1])}`}</strong></div>
      ${t.w ? `<div class="kv"><span>Peso al ${qn(B.periods[B.periods.length - 1])}</span><strong>${pct(t.w, 2, false)}</strong></div>` : ''}
      ${t.opt || !now(t) ? '' : `<div class="kv"><span>Prezzo medio d'acquisto (stima)</span><span><strong>${a != null ? cur(a, 'USD') : 'non noto'}</strong> <button type="button" class="more bi-e" id="bi-avg">Modifica</button></span></div>
      ${(inv.anchors || {})[key] ? `<div class="note" style="margin:0 0 4px">Fissato da te a ${cur(inv.anchors[key].v, 'USD')} il ${dShort(inv.anchors[key].on)}. I nuovi acquisti lo aggiornano.</div>` : ''}
      ${a != null ? `<div class="kv"><span>${cov < 0.5 ? 'Prezzo di oggi su questa media' : 'Prezzo di oggi sul medio'}</span><strong class="${clsP(g)}">${sp(g)}</strong></div>${y && y.divYield && p ? `<div class="kv"><span>Dividendo sul prezzo medio</span><strong>${pct((y.divYield * p) / a, 2, false)}</strong></div>` : ''}` : ''}`}
      ${!t.opt && now(t) ? `<div class="ct" style="margin-top:14px">Metodo, per quota di azioni</div>${mixTxt(t)}` : ''}
      ${me ? `<a class="btn light block" href="#/t/${encodeURIComponent(me.isin)}" style="margin-top:10px">Apri la tua posizione (${fmt(me.qty, 0)} azioni)</a>` : ''}
      ${t.tk && !t.opt && now(t) ? (S().opp.has(t.tk) ? `<a class="btn light block" href="#/opportunita/${encodeURIComponent(t.tk)}" style="margin-top:8px">Apri in Opportunità</a>` : '<button type="button" class="btn light block" id="bi-follow" style="margin-top:8px">Segui in Opportunità</button>') : ''}
      </section>
      ${hint ? `<section class="card stack bi-warn"><div class="ct">Possibile frazionamento</div><p class="bi-p">Nel ${qs(hint.period)} il prezzo e le azioni si sono mossi come in un frazionamento ${splitTxt(hint.hint)}. È corretto?</p><div class="bi-2"><button type="button" class="btn" data-split="${hint.period}|${hint.hint}">Sì, correggi</button><button type="button" class="btn light" data-nosplit="${hint.period}">No</button></div></section>` : ''}
      <section class="card"><div class="ct">Azioni per trimestre</div>${barChart({ labels: lab, series: [{ name: 'Azioni', values: vals, color: 'var(--c-1)' }], width: cw(window.innerWidth >= 900 ? 2 / 3 : 1), height: 180, label: `Azioni di ${label(t)} per trimestre`, yfmt: (v) => (v >= 1e6 ? fmt(v / 1e6, 0) + 'M' : v >= 1e3 ? fmt(v / 1e3, 0) + 'k' : fmt(v, 0)), capfmt: (i) => `<strong>${lab[i]}</strong><span class="ci">${fmt(vals[i], 0)} azioni</span>` })}</section>
      <section class="card"><div class="trend-h"><div class="ct">Acquisti e vendite</div><button type="button" class="more" id="bi-how">Come si calcola</button></div>
      ${t.live ? `<div class="bi-h"><div><strong>Dopo il ${qn(B.periods[B.periods.length - 1])}</strong><span class="${clsP(t.live.pct)}">${sp(t.live.pct)}</span></div><p>${sh(t.live.from)} → ${sh(t.live.sh)}${t.live.bp ? ` · ${sh(t.live.bs)} comprate a <b>${cur(t.live.bp, 'USD')}</b>, ${HOW[t.live.how]}` : ''}${t.live.bp && t.live.sh - t.live.from - t.live.bs > 1 ? ` · altre ${sh(t.live.sh - t.live.from - t.live.bs)} senza prezzo dichiarato, stimate allo stesso prezzo` : ''}${t.live.avg != null ? ` · nuovo medio <b>${cur(t.live.avg, 'USD')}</b>` : ''}</p>${t.live.auto ? '<button type="button" class="more" data-tr="L">Modifica il prezzo</button>' : ''}</div>` : ''}
      ${hist.map((c) => `<div class="bi-h"><div><strong>${qs(c.period)}</strong><span class="${clsP(c.d)}">${c.conv ? 'convertito in ' + esc(c.conv) : c.first ? 'già in portafoglio' : !c.prev ? 'nuovo' : !c.sh ? 'venduto' : c.d ? sp(c.pct) : ''}</span></div>
        <p>${c.first ? `${sh(c.sh)} azioni nel primo trimestre disponibile` : c.prev && c.sh && c.d ? `${sh(c.prev)} → ${sh(c.sh)}` : c.sh ? `${sh(c.sh)} azioni` : `da ${sh(c.prev)}`}${c.split ? ` · frazionamento ${splitTxt(c.split)}` : ''}${c.convIn ? ` · ${sh(c.convIn)} ricevute in cambio` : ''}${c.d > 0 && c.avg != null ? ` · nuovo medio <b>${cur(c.avg, 'USD')}</b>` : ''}</p>${c.bp ? `<p>Prezzo <b>${cur(c.bp, 'USD')}</b>, ${HOW[c.how]}${c.how === 'mano' ? (c.auto ? `. Calcolato: ${cur(c.auto, 'USD')}` : '') : `<br><span class="muted">${howTxt(c)}</span>`}</p>` : ''}${!t.opt && (c.d > 0 || c.first) ? `<button type="button" class="more" data-tr="${c.period}">${c.bp ? 'Modifica il prezzo' : 'Scrivi il prezzo medio di allora'}</button>` : ''}</div>`).join('')}</section></section>
    <section class="stack bi-side">
      ${others.length ? `<div class="card"><div class="ct">Lo hanno anche</div>${others.map(({ i, t: o }) => `<div class="kv"><a href="#/investitori/${i.cik}/${encodeURIComponent(key)}">${esc(i.name)}</a><strong>${wt(o.w)}</strong></div>`).join('')}</div>` : ''}
      ${evs.length ? `<div class="card list"><div class="ct">Documenti SEC</div>${evs.slice(0, 15).map((e) => evRow(cik, e)).join('')}</div>` : ''}</section></div></div>`;
  }
  const HOWTO = `<h2>Come si calcola il prezzo medio</h2>
    <p><strong>Nuovo medio</strong> = (medio precedente × azioni già possedute + prezzo × azioni comprate) ÷ azioni totali. Le vendite non lo cambiano, i frazionamenti sono corretti.</p>
    <p>Il 13F non dice a quanto si è comprato. Per ogni acquisto l'app usa il dato migliore che trova, e lo scrive accanto:</p>
    <p><strong>1. Prezzo reale</strong>. Media dei prezzi dei Form 4, pesata per le azioni di ogni operazione.</p>
    <p><strong>2. Media del trimestre</strong>. Per ogni settimana si prende (massimo + minimo + chiusura) ÷ 3, poi si fa la media pesata per i volumi scambiati. Arriva un po' alla volta, perché il servizio gratuito ha un limite giornaliero.</p>
    <p><strong>3. Media inizio-fine trimestre</strong>. (Prezzo di fine trimestre precedente + prezzo di fine trimestre) ÷ 2. I due prezzi vengono dal 13F: valore ÷ azioni.</p>
    <p><strong>4. Prezzo di fine trimestre</strong>. Solo per i titoli nuovi, finché non arriva la media del trimestre.</p>
    <p>Le azioni comprate prima dei dati disponibili restano fuori dal calcolo finché non scrivi tu il prezzo. Puoi correggere ogni acquisto e anche il medio complessivo.</p>`;

  // ---------- Azioni ----------
  async function add(o) {
    await put('inv', o.cik, { cik: o.cik, name: o.name, fund: o.fund || null, extra: o.extra || [], auto: false, loaded: false, at: Date.now() });
    found = null; location.hash = '#/investitori/' + o.cik; run([S().inv.get(o.cik)]);
  }
  function csv(cik) {
    const inv = S().inv.get(cik), B = data(cik), n1 = (v, d = 0) => (v == null ? '' : v.toFixed(d).replace('.', ',')), q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const from = Math.max(0, B.periods.length - 40), per = B.periods.slice(from);
    const L = [['Società', 'Ticker', ...per.flatMap((p) => ['Azioni ' + qn(p), 'Variazione']), 'Prezzo oggi', 'Prezzo medio stimato', 'Quota stimata %', 'Dividendo/azione', 'Valore', 'Peso %'].map(q).join(';')];
    const c = current(B);
    for (const t of [...c.list, ...[...B.titles.values()].filter((x) => !now(x))]) {
      const m = t.tk && M.getMetrics(t.tk), p = px(t);
      L.push([q(nm(t)), q(label(t)), ...t.q.slice(from).flatMap((x) => [n1(x.sh), x.pct == null ? (x.d > 0 ? 'nuovo' : '') : n1(x.pct * 100, 2) + '%']), n1(p, 2), n1(avgOf(t), 2), n1(covOf(t) * 100), m && m.divYield && p ? n1(m.divYield * p, 2) : '', now(t) ? n1(c.v(t)) : '', now(t) && !t.opt ? n1((c.v(t) / c.tot) * 100, 2) : ''].join(';'));
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + L.join('\r\n')], { type: 'text/csv' })); a.download = `big-investors-${inv.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${M.today()}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const keep = () => { app._keepScroll = true; render(); };
  const on = (s, ev, f) => { const e = $(s); if (e) e[ev] = f; };
  const each = (s, f) => document.querySelectorAll(s).forEach((b) => { b.onclick = () => f(b); });
  function wire(cik, key, P) {
    on('#bi-how', 'onclick', () => X.openSheet(HOWTO));
    on('#bi-ref', 'onclick', () => run(invs(), true));
    on('#bi-url', 'onsubmit', async (e) => { e.preventDefault(); const v = String(new FormData(e.target).get('u')).trim(), err = (m) => { $('#bi-uerr').textContent = m; };
      let name = v; if (/^https?:/i.test(v)) { let u; try { u = new URL(v); } catch { return err('Indirizzo non valido.'); }
        const mine = new URL(app.sync.cfg.url).host; if (u.host.split('.')[0] !== mine.split('.')[0]) return err(`Questa funzione sta in un altro progetto Supabase. The Portfolio usa ${mine}: installala lì.`);
        name = u.pathname.split('/').filter(Boolean).pop() || ''; }
      if (!/^[\w-]+$/.test(name) || /^v1$/.test(name)) return err('Incolla l’indirizzo completo della funzione, che finisce con il suo nome.');
      document.activeElement.blur(); await X.saveCfg({ biFn: name }); noFn = false; errMsg = ''; app.biTried = true; const l = invs(); if (l.length) run(l, true); keep(); });
    on('#bi-retry', 'onclick', () => { app.biTried = true; noFn = false; errMsg = ''; const l = invs(); if (l.length) run(l, true); keep(); });
    on('#bi-copy', 'onclick', async () => { try { const t = fetch(FN_PATH, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(); return r.text(); });
      // Safari vuole la copia legata al tocco: si passa la promessa, non il testo già scaricato.
      if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': t.then((x) => new Blob([x], { type: 'text/plain' })) })]); else await navigator.clipboard.writeText(await t);
      toast('Codice copiato'); } catch { toast('Copia non riuscita: il codice è nel repository, in ' + FN_PATH, 6000); } });
    each('[data-preset]', (b) => add([...PRESETS, ...IDEAS].find((p) => p.cik === b.dataset.preset)));
    on('#bi-ideas', 'onclick', () => { app.biIdeas = true; keep(); });
    const search = (form, out, draw) => { on(form, 'onsubmit', async (e) => { e.preventDefault(); const q = String(new FormData(e.target).get('q') || '').trim(); if (!q) return; $(out).innerHTML = '<p class="note">Cerco…</p>';
      try { draw(q, (await call({ a: 'search', q })).items); } catch (er) { if (noFn) keep(); else $(out).innerHTML = `<div class="err">${esc(er.message)}</div>`; } }); };
    const wireAdd = () => each('[data-add]', (b) => add(found.items[Number(b.dataset.add)]));
    search('#bi-search', '#bi-res', (q, items) => { found = { q, items }; $('#bi-res').innerHTML = resHtml(); wireAdd(); }); wireAdd();
    if (!cik) return;
    const inv = S().inv.get(cik); if (!inv) return; const B = data(cik), v = P.get('v');
    if (!inv.loaded && !running && !noFn && !errMsg) run([inv]);
    if (key) {
      const t = B.titles.get(key); if (!t) return; if (t.tk) prices([t.tk]);
      on('#bi-follow', 'onclick', async () => { const a = avgOf(t), i = t.q.findIndex((c) => c.d > 0), c = i > 0 ? t.q[i] : null; const o = { ticker: t.tk, name: nm(t), fund: inv.name, entry: a != null ? Math.round(a * 100) / 100 : null, quarter: c ? 'Q' + Math.ceil(Number(c.period.slice(5, 7)) / 3) : '', year: c ? Number(c.period.slice(0, 4)) : null, fundShares: now(t), budget: false };
        await app.store.put('opp:' + t.tk, o); S().opp.set(t.tk, o); syncSoon(); toast(`${t.tk} aggiunto alle Opportunità`); keep(); });
      const edit = (title, note, val, had, save) => {
        X.openSheet(`<h2>${title}</h2><p>${note}</p><form class="stack" id="bi-ed"><label class="field">Prezzo in dollari<input name="p" inputmode="decimal" value="${val != null ? fmt(val).replace(/\./g, '') : ''}" required></label><button class="btn block">Salva</button>${had ? '<button type="button" class="btn light block" id="bi-auto2">Torna al prezzo calcolato</button>' : ''}<div class="err" id="bi-eer" role="alert"></div></form>`);
        const close = async (v) => { await save(v); $('#sheet').remove(); toast(v ? 'Prezzo salvato' : 'Prezzo calcolato ripristinato'); keep(); };
        $('#bi-ed').onsubmit = (e) => { e.preventDefault(); const v = X.parseNum(new FormData(e.target).get('p')); if (!(v > 0)) { $('#bi-eer').textContent = 'Scrivi un prezzo maggiore di zero.'; return; } close(v); };
        on('#bi-auto2', 'onclick', () => close(null));
      };
      each('[data-tr]', (b) => {
        const last = B.periods[B.periods.length - 1], live = b.dataset.tr === 'L', id = live ? 'L' + last : b.dataset.tr, man = (inv.manual || {})[key] || {}, c = live ? null : t.q.find((x) => x.period === id);
        const auto = live ? t.live.auto : c.auto, val = live ? t.live.bp : c.bp;
        edit(live ? `Acquisti dopo il ${qn(last)}` : c.first ? `Azioni già in portafoglio al ${qn(id)}` : `Acquisti del ${qs(id)}`, auto ? `Prezzo calcolato: ${$u(auto)}. Se ne scrivi un altro, il medio e tutti quelli successivi si ricalcolano.` : 'Per queste azioni il prezzo non è noto. Se lo scrivi, entrano nel calcolo del medio.', val, id in man, async (v) => { const m = { ...man }; if (v) m[id] = v; else delete m[id]; await saveInv(cik, { manual: { ...(S().inv.get(cik).manual || {}), [key]: m } }); });
      });
      on('#bi-avg', 'onclick', () => { const an = (inv.anchors || {})[key], d = t.live ? t.live.d : B.periods[B.periods.length - 1];
        edit('Prezzo medio complessivo', `Sostituisce il medio calcolato su tutte le ${sh(now(t))} azioni possedute al ${dShort(d)}. I prossimi acquisti lo aggiorneranno con la media ponderata.`, avgOf(t), !!an, async (v) => { const a = { ...(S().inv.get(cik).anchors || {}) }; if (v) a[key] = { v, d, s: now(t), on: M.today() }; else delete a[key]; await saveInv(cik, { anchors: a }); }); });
      each('[data-split]', async (b) => { const [p, k] = b.dataset.split.split('|'); await saveInv(cik, { splits: { ...(inv.splits || {}), [t.tk]: [...((inv.splits || {})[t.tk] || []), [p, Number(k)]] } }); keep(); });
      each('[data-nosplit]', async (b) => { await saveInv(cik, { noSplit: { ...(inv.noSplit || {}), [key]: [...((inv.noSplit || {})[key] || []), b.dataset.nosplit] } }); keep(); });
      return;
    }
    if (!v || v === 'posizioni') prices(current(B).list.filter((t) => !t.opt).map((t) => t.tk));
    if (v === 'novita') { if (app.biSeenOf !== cik) { app.biSeenOf = cik; app.biSeen = inv.seen; } if (inv.loaded && inv.seen !== M.today()) saveInv(cik, { seen: M.today() }); } else { app.biSeenOf = null; app.biSeen = null; app.biMore = 0; }
    on('#bi-q', 'onchange', (e) => { location.hash = `#/investitori/${cik}?v=movimenti&q=${e.target.value}`; });
    each('[data-form]', (b) => { app.biForm = b.dataset.form; app.biMore = 0; keep(); });
    on('#bi-more', 'onclick', () => { app.biMore = (app.biMore || 40) + 60; keep(); });
    document.querySelectorAll('input[name=bi-auto]').forEach((r) => { r.onchange = async () => { await saveInv(cik, { auto: r.value === 'true' }); toast(r.value === 'true' ? 'I nuovi 13F entrano da soli' : 'Ti chiederò conferma'); }; });
    on('#bi-check', 'onclick', () => { toast('Controllo…'); run([S().inv.get(cik)], true); });
    on('#bi-unfund', 'onclick', async () => { for (const s of of('npt', cik)) await del('npt', `${cik}-${s.period}`); await saveInv(cik, { fund: null }); keep(); });
    search('#bi-fund', '#bi-fres', (q, items) => { const l = items.filter((x) => x.np); $('#bi-fres').innerHTML = l.length ? l.map((x, i) => `<div class="row bi-res"><div class="w"><div class="t1">${esc(x.name)}</div><div class="t2">N-PORT al ${qn(x.np)}</div></div><button type="button" class="btn light" data-fund="${i}">Collega</button></div>`).join('') : '<p class="note">Nessun fondo con questo nome.</p>';
      each('[data-fund]', async (b) => { const x = l[Number(b.dataset.fund)]; await saveInv(cik, { fund: { cik: x.cik, name: x.name } }); keep(); run([S().inv.get(cik)], true); }); });
    on('#bi-extra', 'onsubmit', async (e) => { e.preventDefault(); const f = new FormData(e.target), n = String(f.get('n')).trim(), p = Number(String(f.get('pct')).replace(',', '.')); if (!n || !(p >= 0)) return toast('Controlla la quota'); document.activeElement.blur();
      await saveInv(cik, { extra: [...(inv.extra || []).filter((x) => x.n.toLowerCase() !== n.toLowerCase()), { n, t: String(f.get('t')).trim(), pct: p, d: f.get('d') }] }); keep(); });
    each('[data-xdel]', async (b) => { await saveInv(cik, { extra: inv.extra.filter((_, i) => i !== Number(b.dataset.xdel)) }); keep(); });
    on('#bi-csv', 'onclick', () => csv(cik));
    on('#bi-del', 'onclick', async (e) => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tocca di nuovo per confermare'; return; } if (running) return toast('Aspetta la fine dell’aggiornamento');
      for (const k of ['q13', 'inp', 'iev', 'npt']) for (const [id, x] of [...S()[k]]) if (x.cik === cik) await del(k, id); await del('inv', cik); location.hash = '#/investitori'; });
    on('#bi-opp', 'onclick', async () => { const l = oppDiff(inv, B), old = l.map(({ o }) => o); const set = async (a) => { for (const o of a) { await app.store.put('opp:' + o.ticker, o); S().opp.set(o.ticker, o); } syncSoon(); keep(); };
      await set(l.map(({ o, t }) => ({ ...o, fundShares: now(t) }))); X.undoToast('Opportunità aggiornate', () => set(old)); });
    const pid = `${cik}-${P.get('q')}`, s = S().inp.get(pid);
    on('#bi-yes', 'onclick', async () => { await put('q13', pid, s); await del('inp', pid); toast('Trimestre aggiunto'); location.hash = `#/investitori/${cik}?v=movimenti&q=${s.period}`; });
    on('#bi-no', 'onclick', async () => { await saveInv(cik, { skip: [...(inv.skip || []), ...s.accs] }); await del('inp', pid); location.hash = '#/investitori'; X.undoToast('Aggiornamento scartato', async () => { await saveInv(cik, { skip: (S().inv.get(cik).skip || []).filter((a) => !s.accs.includes(a)) }); await put('inp', pid, s); keep(); }); });
  }
  return { tick, reset: () => cache.clear(), view: (parts, P) => (parts[2] ? viewTitle(parts[1], decodeURIComponent(parts[2])) : parts[1] ? viewInv(parts[1], P) : viewList()), wire: (parts, P) => wire(parts[1], parts[2] ? decodeURIComponent(parts[2]) : null, P) };
}
