import Papa from 'papaparse';
import { computePortfolio } from './fifo';

// Rules about the transaction log itself: what a valid row is, whether a change
// would leave the log impossible (selling shares that were never held), and how
// a backup or CSV file maps onto what is already in the database.

export const TICKER_RE = /^[A-Z][A-Z0-9.\-]{0,9}$/;

const pad = (n) => String(n).padStart(2, '0');

// Local calendar date. toISOString() would report tomorrow for an evening trade
// entered west of UTC, and yesterday for an early one entered east of it.
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// The regex alone accepts 2026-02-31, which Postgres rejects — and because a
// bulk insert is a single statement, one such row fails the entire import.
export function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// Returns an error string, or null when the row is fine to store.
export function rowProblem({ etf, date, price, quantity }, today = localDate()) {
  if (!etf) return 'missing ticker';
  if (!TICKER_RE.test(etf)) return `invalid ticker "${etf}"`;
  if (!date) return 'missing date';
  if (!isRealDate(date)) return `date "${date}" must be a real YYYY-MM-DD date`;
  if (date > today) return `date ${date} is in the future`;
  if (!(price > 0) || !Number.isFinite(price)) return 'price must be above 0';
  if (!Number.isFinite(quantity) || Math.abs(quantity) < 0.0001) {
    return 'shares must be at least 0.0001';
  }
  return null;
}

// Null when every sell is covered by earlier buys, otherwise the reason.
export function ledgerProblem(transactions) {
  try {
    computePortfolio(transactions, {});
    return null;
  } catch (err) {
    return err.message;
  }
}

/**
 * Would moving from `current` to `next` break the log?
 *
 * Only reports a problem the change *introduces*. If the log is already broken,
 * every edit has to stay possible or there would be no way to repair it.
 */
export function changeProblem(current, next, prepare = (t) => t) {
  const after = ledgerProblem(prepare(next));
  if (!after) return null;
  return ledgerProblem(prepare(current)) ? null : after;
}

// Compared at the database's own precision, so 500.25 and "500.2500" match.
const keyOf = (t) =>
  [t.etf, t.date, Number(t.price).toFixed(4), Number(t.quantity).toFixed(4)].join('|');

/**
 * Split incoming rows into genuinely new ones and ones already recorded.
 *
 * Rows with an id (JSON backups) match on id. Otherwise the match is by content
 * and counted, not just present/absent: two identical buys on the same day are
 * legitimate, so a file with two of them against a database holding one yields
 * exactly one new row.
 */
export function splitDuplicates(rows, existing) {
  const ids = new Set(existing.map((t) => t.id));
  const counts = new Map();
  for (const t of existing) counts.set(keyOf(t), (counts.get(keyOf(t)) || 0) + 1);

  const fresh = [];
  const duplicates = [];
  for (const row of rows) {
    const k = keyOf(row);
    const left = counts.get(k) || 0;
    if ((row.id && ids.has(row.id)) || left > 0) {
      if (left > 0) counts.set(k, left - 1);
      duplicates.push(row);
    } else {
      fresh.push(row);
    }
  }
  return { fresh, duplicates };
}

function collect(rawRows, read, label) {
  const rows = [];
  const errors = [];
  rawRows.forEach((raw, i) => {
    const row = read(raw || {});
    const problem = rowProblem(row);
    if (problem) errors.push(`${label(i)}: ${problem}`);
    else rows.push(row);
  });
  return { rows, errors };
}

const num = (v) => (v === '' || v == null ? NaN : Number(String(v).trim()));
const text = (v) => String(v ?? '').trim();

export function parseCsv(content) {
  const { data, meta } = Papa.parse(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.replace(/^\uFEFF/, '').trim(),
  });
  const missing = ['ETF', 'Date', 'Price bought', 'Quantity'].filter(
    (h) => !(meta.fields || []).includes(h)
  );
  if (missing.length) {
    return { rows: [], errors: [`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`] };
  }
  return collect(
    data,
    (r) => ({
      etf: text(r.ETF).toUpperCase(),
      date: text(r.Date),
      price: num(r['Price bought']),
      quantity: num(r.Quantity),
      notes: text(r.Notes) || null,
    }),
    // +2: one for the header line, one because people count from 1.
    (i) => `Row ${i + 2}`
  );
}

// Reads both the app's own JSON export and a raw dump of the table.
// user_id is dropped on purpose: the database stamps the signed-in owner itself.
export function parseJson(content) {
  let data;
  try {
    data = JSON.parse(content);
  } catch {
    return { rows: [], errors: ['This file is not valid JSON.'] };
  }
  if (!Array.isArray(data)) return { rows: [], errors: ['Expected a list of transactions.'] };
  return collect(
    data,
    (r) => {
      const row = {
        etf: text(r.etf).toUpperCase(),
        date: text(r.date),
        price: num(r.price),
        quantity: num(r.quantity),
        notes: text(r.notes) || null,
      };
      if (r.id) row.id = r.id;
      if (r.created_at) row.created_at = r.created_at;
      return row;
    },
    (i) => `Entry ${i + 1}`
  );
}

export function parseImport(filename, content) {
  return /\.json$/i.test(filename) ? parseJson(content) : parseCsv(content);
}

// The archive keeps one row per deletion, so something deleted, restored and
// deleted again appears twice, and a restored row stays listed. Show only what
// is actually still missing, newest deletion first.
export function restorableRows(archive, live) {
  const seen = new Set(live.map((t) => t.id));
  return [...archive]
    .sort((a, b) => String(b.deleted_at).localeCompare(String(a.deleted_at)))
    .filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });
}

// Keeps id and created_at, so a restored row is the same row, not a copy.
export const toRestore = ({ id, etf, date, price, quantity, notes, created_at }) => ({
  id, etf, date, price, quantity, notes: notes ?? null, created_at,
});
