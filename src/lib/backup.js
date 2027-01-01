import Papa from 'papaparse';

// The transactions table is the only copy of the portfolio's history, and the
// Supabase free plan has no point-in-time recovery. These helpers produce a
// file the user physically holds, which is the one backup that survives losing
// access to the database entirely.
//
// Two formats, on purpose:
//   CSV  — human-readable, opens in Excel, and re-importable through the
//          existing CSV importer in pages/Transactions.jsx (headers must stay
//          in sync with the ones handleCsv reads).
//   JSON — full fidelity, including id and created_at, which CSV deliberately
//          drops. This is the format to restore from.

// Must match the headers handleCsv parses in pages/Transactions.jsx.
export const CSV_HEADERS = ['ETF', 'Date', 'Price bought', 'Quantity', 'Notes'];

export function toBackupCsv(transactions) {
  const rows = transactions.map((t) => ({
    ETF: t.etf,
    Date: t.date,
    'Price bought': t.price,
    Quantity: t.quantity,
    Notes: t.notes ?? '',
  }));
  return Papa.unparse(rows, { columns: CSV_HEADERS });
}

export function toBackupJson(transactions) {
  // Sorted oldest-first and key-ordered so two backups of the same data produce
  // byte-identical files — otherwise every diff is noise and a real change hides.
  const rows = [...transactions]
    .sort((a, b) => {
      const d = String(a.date).localeCompare(String(b.date));
      if (d !== 0) return d;
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    })
    .map((t) => ({
      id: t.id,
      etf: t.etf,
      date: t.date,
      price: t.price,
      quantity: t.quantity,
      notes: t.notes ?? null,
      created_at: t.created_at ?? null,
    }));
  return JSON.stringify(rows, null, 2);
}

// YYYY-MM-DD in local time — toISOString() would shift the date across the
// dateline for anyone west of UTC and label a backup with the wrong day.
export function backupStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function downloadFile(filename, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Writes both formats. Throws on an empty set rather than producing a file:
// a backup containing zero transactions looks like success and is worse than
// no backup at all, because it's what a caller checks before deleting.
export function downloadBackup(transactions, { stamp = backupStamp() } = {}) {
  if (!Array.isArray(transactions) || transactions.length === 0) {
    throw new Error('Nothing to back up — refusing to write an empty backup file.');
  }
  downloadFile(`nido-transactions-${stamp}.csv`, toBackupCsv(transactions), 'text/csv;charset=utf-8');
  downloadFile(`nido-transactions-${stamp}.json`, toBackupJson(transactions), 'application/json');
  return transactions.length;
}
