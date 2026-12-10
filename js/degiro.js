// degiro.js — Lettura degli export CSV di DEGIRO (Transazioni ed Estratto conto), in italiano o in inglese.
// Ogni riga diventa un oggetto con un id stabile: reimportare un file già caricato non crea doppioni.

export function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

// "1.234,56" → 1234.56 · "-2310,00" → -2310 · "1,0994" → 1.0994 · "1234.56" → 1234.56
export function num(s) {
  s = String(s ?? '').trim().replace(/\s/g, '');
  if (!s) return 0;
  const hasC = s.includes(','), hasD = s.includes('.');
  if (hasC && hasD) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (hasC) s = s.replace(',', '.');
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : 0;
}

// "10-11-2026" → "2026-11-10"
export function isoDate(s) {
  const m = String(s || '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (!m) return String(s || '').trim();
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function hash(str) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
  }
  return h1.toString(36) + h2.toString(36);
}

// Riconosce il tipo di file dall'intestazione.
export function detectKind(rows) {
  const h = (rows[0] || []).map((x) => x.trim().toLowerCase());
  if (!h.length) return null;
  const has = (...ks) => ks.some((k) => h.some((x) => x.startsWith(k)));
  if (has('quantità', 'quantity', 'aantal') && has('id ordine', 'order id', 'order-id')) return 'transactions';
  if (has('descrizione', 'description', 'omschrijving') && has('data valore', 'value date', 'valutadatum')) return 'account';
  if (has('prodotto', 'product') && has('quantità', 'quantity') && !has('id ordine', 'order id')) return 'portfolio';
  return null;
}

// Transazioni: Data, Ora, Prodotto, ISIN, Borsa rif., Borsa, Quantità, Quotazione, (valuta), Valore locale, (valuta),
// Valore EUR, Tasso di cambio, Commissione AutoFX, Costi di transazione EUR, Totale EUR, ID Ordine
export function parseTransactions(text) {
  const rows = parseCSV(text);
  if (detectKind(rows) !== 'transactions') throw new Error('Questo non sembra il file «Transazioni» di DEGIRO.');
  const out = [], seen = new Map();
  for (const r of rows.slice(1)) {
    if (!r[0] || !r[3]) continue;
    const t = {
      date: isoDate(r[0]), time: (r[1] || '').trim(), product: (r[2] || '').trim(), isin: (r[3] || '').trim(),
      exchange: (r[4] || '').trim(), venue: (r[5] || '').trim(), qty: num(r[6]), price: num(r[7]), ccy: (r[8] || 'EUR').trim() || 'EUR',
      local: num(r[9]), eur: num(r[11]), rate: num(r[12]) || 1, autofx: num(r[13]), fee: num(r[14]), total: num(r[15]),
      orderId: (r[16] || '').trim(),
    };
    const base = [t.date, t.time, t.isin, t.qty, t.price, t.local, t.fee, t.orderId].join('|');
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    t.id = 'tx_' + hash(base + '#' + n);
    t.corporate = !t.orderId; // cambio ISIN e altre operazioni societarie: nessun ordine
    out.push(t);
  }
  return out;
}

const KINDS = [
  ['withholding', /^(ritenuta sul dividendo|dividend tax|dividendbelasting)/i],
  ['dividend', /^(dividendo|dividend)$/i],
  ['deposit', /^(deposito( flatex)?|flatex deposit|deposit|ideal deposit|storting)/i],
  ['withdrawal', /^(prelievo flatex|flatex withdrawal|withdrawal|terugstorting|prelievo$)/i],
  ['connection', /(costi di connessione|connection fee|aansluitingskosten)/i],
  ['tradefee', /(costi di transazione|transaction (costs|fee)|transactiekosten)/i],
  ['interest', /(interest income|interessi)/i],
  ['promo', /(promozione|promotion|rebate)/i],
  ['fx', /^(credito fx|prelievo fx|fx credit|fx debit|valuta creditering|valuta debitering)/i],
  ['sweep', /(cash sweep|trasferisci (sul|dal) tuo conto|transfer (to|from) your)/i],
  ['trade', /^(acquisto|vendita|buy|sell|koop|verkoop|cambio isin|isin change)/i],
];

// Estratto conto: Data, Ora, Data Valore, Prodotto, ISIN, Descrizione, Tasso FX, Valuta, Importo, Valuta, Saldo, ID Ordine
export function parseAccount(text) {
  const rows = parseCSV(text);
  if (detectKind(rows) !== 'account') throw new Error('Questo non sembra il file «Estratto conto» di DEGIRO.');
  const out = [], seen = new Map();
  for (const r of rows.slice(1)) {
    if (!r[0]) continue;
    const desc = (r[5] || '').trim();
    const m = {
      date: isoDate(r[0]), time: (r[1] || '').trim(), valueDate: isoDate(r[2] || r[0]), product: (r[3] || '').trim(),
      isin: (r[4] || '').trim(), desc, fxRate: num(r[6]), ccy: (r[7] || '').trim(), amount: num(r[8]), orderId: (r[11] || '').trim(),
    };
    if (m.isin === 'NLFLATEXACNT') m.isin = '';
    m.kind = (KINDS.find(([, re]) => re.test(desc)) || ['other'])[0];
    const base = [m.date, m.time, m.valueDate, m.isin, desc, m.ccy, m.amount, m.orderId].join('|');
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    m.id = 'mv_' + hash(base + '#' + n);
    out.push(m);
  }
  return out;
}
