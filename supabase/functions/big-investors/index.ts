// big-investors — piccolo ponte tra The Portfolio e gli archivi pubblici della SEC.
// Serve perché la SEC non permette alle pagine web di leggere i suoi file direttamente.
// Legge solo dati pubblici (SEC EDGAR e OpenFIGI) e non tocca le tabelle del database.
// Risponde soltanto a chi ha fatto l'accesso al progetto Supabase.
//
// Installazione: Supabase → Edge Functions → Deploy a new function → Via Editor →
// nome «big-investors» → incolla tutto questo file → Deploy.

// La SEC chiede a ogni programma di presentarsi con un nome e un contatto.
const UA = Deno.env.get('SEC_CONTACT') || 'The Portfolio marcodalmas@users.noreply.github.com';
const ORIGINS = ['https://marcodalmas.github.io', 'http://localhost:8000'];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
// Al massimo 8 richieste al secondo (il limite della SEC è 10).
async function sec(url) {
  for (let i = 0; i < 3; i++) {
    const slot = Math.max(Date.now(), last + 125); last = slot;
    await wait(slot - Date.now());
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate' } });
    if (r.ok) return r;
    await r.body?.cancel();
    if (r.status === 429 || r.status >= 500) { await wait(1500 * (i + 1)); continue; }
    throw new Error(`SEC: errore ${r.status}`);
  }
  throw new Error('La SEC non risponde, riprova tra qualche minuto');
}

// ---------- Lettura dell'XML ----------
const unx = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&').trim();
const P = '(?:[\\w.-]+:)?'; // prefisso facoltativo, es. ns1:
const tag = (x, t) => { const m = x.match(new RegExp(`<${P}${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${P}${t}>`, 'i')); return m ? unx(m[1]) : ''; };
const raw = (x, t) => { const m = x.match(new RegExp(`<${P}${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${P}${t}>`, 'i')); return m ? m[1] : ''; };
const all = (x, t) => [...x.matchAll(new RegExp(`<${P}${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${P}${t}>`, 'gi'))].map((m) => m[1]);
const num = (s) => { const v = parseFloat(String(s).replace(/,/g, '')); return Number.isFinite(v) ? v : 0; };
const val = (x, t) => { const r = raw(x, t); return tag(r, 'value') || (/</.test(r) ? '' : unx(r)); };
// 03-31-2025 o 03/31/2025 → 2025-03-31
const iso = (d) => { const m = String(d).match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/); return m ? `${m[3]}-${m[1]}-${m[2]}` : /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : ''; };

const cikOk = (c) => { if (!/^\d{1,10}$/.test(String(c))) throw new Error('Codice CIK non valido'); return String(Number(c)); };
const accOk = (a) => { if (!/^\d{10}-\d{2}-\d{6}$/.test(String(a))) throw new Error('Numero di deposito non valido'); return a; };
const txt = async (cik, acc) => (await sec(`https://www.sec.gov/Archives/edgar/data/${cikOk(cik)}/${accOk(acc).replace(/-/g, '')}/${acc}.txt`)).text();

// 13F: righe sommate per CUSIP (lo stesso titolo può comparire più volte, una per società controllata).
export function parse13F(doc, filed) {
  const k = filed && filed < '2023-01-03' ? 1000 : 1; // fino al 2022 i valori erano in migliaia di dollari
  const by = new Map();
  for (const x of all(doc, 'infoTable')) {
    const cusip = tag(x, 'cusip').toUpperCase().padStart(9, '0'), pc = tag(x, 'putCall').toUpperCase().slice(0, 4), prn = /PRN/i.test(tag(x, 'sshPrnamtType')) ? 'PRN' : '';
    const key = cusip + pc + prn;
    const r = by.get(key) || { c: cusip, n: tag(x, 'nameOfIssuer'), k: tag(x, 'titleOfClass'), s: 0, v: 0, t: pc || prn };
    r.s += num(tag(x, 'sshPrnamt')); r.v += num(tag(x, 'value')) * k;
    by.set(key, r);
  }
  return { rows: [...by.values()], amend: tag(doc, 'amendmentType').toUpperCase() };
}

// Form 3, 4 e 5: operazioni con data, quantità e prezzo effettivo.
export function parseOwnership(doc, cik) {
  const x = raw(doc, 'ownershipDocument');
  const owners = all(x, 'rptOwnerCik').map((c) => String(Number(unx(c))));
  if (!owners.includes(String(Number(cik)))) return { skip: true }; // operazioni di amministratori, non dell'investitore
  const tx = all(x, 'nonDerivativeTransaction').map((t) => ({
    title: val(t, 'securityTitle'), d: iso(val(t, 'transactionDate')), code: tag(t, 'transactionCode'),
    s: num(val(t, 'transactionShares')), p: num(val(t, 'transactionPricePerShare')), ad: val(t, 'transactionAcquiredDisposedCode'),
    after: num(val(t, 'sharesOwnedFollowingTransaction')),
  }));
  const hold = all(x, 'nonDerivativeHolding').map((t) => ({ title: val(t, 'securityTitle'), after: num(val(t, 'sharesOwnedFollowingTransaction')) }));
  return { issuer: tag(x, 'issuerName'), sym: tag(x, 'issuerTradingSymbol').toUpperCase(), d: iso(tag(x, 'periodOfReport')), tx, hold };
}

// 13D e 13G: quota complessiva dichiarata.
export function parse13DG(doc, cik) {
  const subj = (doc.split(/SUBJECT COMPANY:/)[1] || '').split(/FILED BY:/)[0];
  const sCik = (subj.match(/CENTRAL INDEX KEY:\s*(\d+)/) || [])[1];
  if (sCik && Number(sCik) === Number(cik)) return { skip: true }; // altri azionisti che dichiarano una quota nell'investitore
  const issuer = tag(doc, 'issuerName') || ((subj.match(/COMPANY CONFORMED NAME:\s*([^\n\r]+)/) || [])[1] || '').trim();
  const people = [...all(doc, 'coverPageHeaderReportingPersonDetails'), ...all(doc, 'reportingPersonInfo')];
  let s = 0, pct = 0, found = false;
  for (const p of people) {
    const q = num(tag(p, 'reportingPersonBeneficiallyOwnedAggregateNumberOfShares') || tag(p, 'aggregateAmountOwned'));
    const c = num(tag(p, 'classPercent') || tag(p, 'percentOfClass'));
    found = true; if (q >= s) { s = q; pct = Math.max(pct, c); }
  }
  return { issuer, cusip: (tag(doc, 'issuerCusipNumber') || tag(doc, 'issuerCUSIP') || tag(doc, 'issuerCusip')).toUpperCase(), d: iso(tag(doc, 'eventDateRequiresFilingThisStatement') || tag(doc, 'dateOfEvent')), s: found ? s : null, pct: found ? pct : null };
}

// N-PORT: portafoglio completo di un fondo, comprese le azioni quotate fuori dagli Stati Uniti.
export function parseNport(doc) {
  const rows = all(doc, 'invstOrSec').filter((x) => /^E/.test(tag(x, 'assetCat'))).map((x) => {
    const isin = (x.match(/<(?:[\w.-]+:)?isin\s+value="([^"]+)"/i) || [])[1] || '';
    return { n: tag(x, 'name'), c: tag(x, 'cusip').toUpperCase(), i: isin, s: num(tag(x, 'balance')), v: num(tag(x, 'valUSD')), w: num(tag(x, 'pctVal')) / 100, co: tag(x, 'invCountry') };
  });
  return { rows, period: iso(tag(doc, 'repPdDate')), series: tag(doc, 'seriesName'), net: num(tag(doc, 'netAssets')) };
}

const EV = /^(3|4|5|(SC|SCHEDULE) 13[DG]|10-K|10-Q|8-K|N-CSRS?)(\/A)?$/;
const flat = (r) => (r.accessionNumber || []).map((acc, i) => ({ acc, form: r.form[i], filed: r.filingDate[i], period: r.reportDate[i] || '', doc: r.primaryDocument[i] || '' }));

const ACTIONS = {
  // Cerca un gestore per nome: tiene solo chi deposita davvero un 13F o un N-PORT.
  async search({ q }) {
    q = String(q || '').trim().slice(0, 80);
    if (q.length < 2) return { items: [] };
    let hits;
    if (/^\d{4,10}$/.test(q)) hits = [{ _id: q }];
    else hits = ((await (await sec(`https://efts.sec.gov/LATEST/search-index?keysTyped=${encodeURIComponent(q)}`)).json()).hits || {}).hits || [];
    const items = [];
    for (const h of hits.slice(0, 10)) {
      const j = await (await sec(`https://data.sec.gov/submissions/CIK${cikOk(h._id).padStart(10, '0')}.json`)).json().catch(() => null);
      if (!j) continue;
      const f = flat(j.filings.recent), q13 = f.find((x) => x.form === '13F-HR'), np = f.find((x) => x.form === 'NPORT-P');
      if (q13 || np) items.push({ cik: cikOk(h._id), name: j.name, q13: q13 ? q13.period : null, np: np ? np.period : null });
    }
    return { items: items.sort((a, b) => String(b.q13 || '').localeCompare(String(a.q13 || ''))) };
  },
  // Elenco dei depositi. full = anche gli archivi più vecchi (dal 2013, quando il 13F è diventato leggibile dai programmi).
  async list({ cik, full }) {
    const base = `https://data.sec.gov/submissions/`;
    const j = await (await sec(`${base}CIK${cikOk(cik).padStart(10, '0')}.json`)).json();
    let f = flat(j.filings.recent);
    if (full) for (const o of j.filings.files || []) if (o.filingTo >= '2013-07-01' && /^CIK[\w.-]+\.json$/.test(o.name)) f = f.concat(flat(await (await sec(base + o.name)).json()));
    f = f.filter((x) => x.filed >= '2013-07-01');
    return { name: j.name, q13: f.filter((x) => /^13F-HR(\/A)?$/.test(x.form)), np: f.filter((x) => /^NPORT-P(\/A)?$/.test(x.form)), ev: f.filter((x) => EV.test(x.form)) };
  },
  // Un trimestre: deposito principale, eventuale versione corretta e titoli aggiunti dopo (riservatezza scaduta).
  async holdings({ cik, items }) {
    let rows = [], base = false;
    const list = [...items].slice(0, 12).sort((a, b) => a.filed.localeCompare(b.filed) || a.acc.localeCompare(b.acc));
    for (const it of list) {
      const p = parse13F(await txt(cik, it.acc), it.filed);
      if (!/\/A$/.test(it.form) || /RESTATEMENT/.test(p.amend) || !base) { if (p.rows.length) { rows = p.rows; base = true; } continue; }
      for (const r of p.rows) { const x = rows.find((y) => y.c === r.c && y.t === r.t); if (x) { x.s += r.s; x.v += r.v; } else rows.push(r); }
    }
    return { rows };
  },
  async events({ cik, items }) {
    const out = [];
    for (const it of items.slice(0, 12)) {
      const f = String(it.form);
      try {
        const doc = await txt(cik, it.acc);
        out.push({ acc: it.acc, ...(/13[DG]/.test(f) ? parse13DG(doc, cik) : parseOwnership(doc, cik)) });
      } catch (e) { out.push({ acc: it.acc, err: String(e.message || e) }); }
    }
    return { items: out };
  },
  async nport({ cik, acc }) { return parseNport(await txt(cik, acc)); },
  // Dal CUSIP al ticker (OpenFIGI, gratuito e senza chiave: 10 codici per richiesta, 25 richieste al minuto).
  async map({ cusips }) {
    const out = {}; const list = [...new Set(cusips)].filter((c) => /^[A-Z0-9]{9}$/.test(c)).slice(0, 60);
    for (let i = 0; i < list.length; i += 10) {
      const part = list.slice(i, i + 10);
      const r = await fetch('https://api.openfigi.com/v3/mapping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(part.map((c) => ({ idType: /^[A-Z]/.test(c) ? 'ID_CINS' : 'ID_CUSIP', idValue: c, exchCode: 'US' }))) });
      if (!r.ok) { await r.body?.cancel(); return { map: out, busy: true }; }
      (await r.json()).forEach((x, n) => { const t = x.data && x.data[0] && x.data[0].ticker; out[part[n]] = t ? t.replace('/', '.') : ''; });
    }
    return { map: out, busy: false };
  },
};

async function logged(req) {
  const auth = req.headers.get('Authorization') || '';
  if (!/^Bearer .{20,}/.test(auth)) return false;
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: auth, apikey: req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '' } });
  const u = r.ok ? await r.json() : null;
  return !!(u && u.id);
}

Deno.serve(async (req) => {
  const o = req.headers.get('Origin') || '';
  const h = { 'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json' };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  const send = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: h });
  try {
    if (req.method !== 'POST') return send({ error: 'Metodo non ammesso' }, 405);
    if (!(await logged(req))) return send({ error: 'Accesso al database non effettuato' }, 401);
    const b = await req.json();
    const fn = Object.hasOwn(ACTIONS, b.a) ? ACTIONS[b.a] : null;
    if (!fn) return send({ error: 'Richiesta sconosciuta' }, 400);
    return send(await fn(b));
  } catch (e) { return send({ error: String((e && e.message) || e) }, 502); }
});
