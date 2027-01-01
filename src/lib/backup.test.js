// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import Papa from 'papaparse';
import {
  CSV_HEADERS,
  toBackupCsv,
  toBackupJson,
  backupStamp,
  downloadBackup,
} from './backup';

const tx = (over = {}) => ({
  id: '11111111-2222-4333-8444-555555555555',
  etf: 'VOO',
  date: '2025-02-03',
  price: '500.2500',
  quantity: '1.2500',
  notes: null,
  created_at: '2026-05-01T09:00:00.000000+00:00',
  ...over,
});

describe('toBackupCsv', () => {
  it('emits exactly the headers the CSV importer reads', () => {
    const [header] = toBackupCsv([tx()]).split('\n');
    expect(header.trim()).toBe(CSV_HEADERS.join(','));
  });

  it('produces rows that pass the importer validation rules', () => {
    // Mirrors handleCsv in pages/Transactions.jsx. If the importer's rules
    // change and the export stops satisfying them, this fails — which is the
    // point: an export nobody can import back is not a backup.
    const TICKER_RE = /^[A-Z][A-Z0-9.\-]{0,9}$/;
    const csv = toBackupCsv([tx(), tx({ etf: 'QQQ', quantity: '-0.7500', notes: 'partial sell' })]);
    const { data } = Papa.parse(csv, { header: true, skipEmptyLines: true });

    expect(data).toHaveLength(2);
    for (const row of data) {
      const etf = row['ETF']?.trim().toUpperCase();
      const price = parseFloat(row['Price bought']);
      const quantity = parseFloat(row['Quantity']);
      expect(TICKER_RE.test(etf)).toBe(true);
      expect(row['Date']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(price).toBeGreaterThan(0);
      expect(Number.isNaN(quantity)).toBe(false);
    }
  });

  it('round-trips negative quantities, so sells survive a restore', () => {
    const csv = toBackupCsv([tx({ quantity: '-0.7500' })]);
    const { data } = Papa.parse(csv, { header: true, skipEmptyLines: true });
    expect(parseFloat(data[0]['Quantity'])).toBe(-0.7500);
  });

  it('writes notes as an empty cell rather than the string "null"', () => {
    const csv = toBackupCsv([tx({ notes: null })]);
    const { data } = Papa.parse(csv, { header: true, skipEmptyLines: true });
    expect(data[0]['Notes']).toBe('');
  });
});

describe('toBackupJson', () => {
  it('keeps id and created_at, which CSV drops', () => {
    const [row] = JSON.parse(toBackupJson([tx()]));
    expect(row.id).toBe('11111111-2222-4333-8444-555555555555');
    expect(row.created_at).toBe('2026-05-01T09:00:00.000000+00:00');
  });

  it('is byte-identical regardless of input order, so diffs show real changes only', () => {
    const a = tx({ id: 'a', date: '2025-01-01' });
    const b = tx({ id: 'b', date: '2026-01-01' });
    expect(toBackupJson([a, b])).toBe(toBackupJson([b, a]));
  });

  it('sorts oldest-first', () => {
    const rows = JSON.parse(
      toBackupJson([tx({ id: 'new', date: '2026-01-01' }), tx({ id: 'old', date: '2025-01-01' })])
    );
    expect(rows.map((r) => r.id)).toEqual(['old', 'new']);
  });

  it('normalises a missing notes field to null', () => {
    const [row] = JSON.parse(toBackupJson([{ id: 'x', etf: 'VOO', date: '2025-01-01', price: '1', quantity: '1' }]));
    expect(row.notes).toBeNull();
  });
});

describe('backupStamp', () => {
  it('uses local calendar date, not UTC', () => {
    // 2026-03-01T02:00 local. toISOString() on a UTC+3 machine would say
    // 2026-02-28 and label the backup with the wrong day.
    expect(backupStamp(new Date(2026, 2, 1, 2, 0, 0))).toBe('2026-03-01');
  });

  it('zero-pads month and day', () => {
    expect(backupStamp(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('downloadBackup', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refuses to write an empty backup', () => {
    expect(() => downloadBackup([])).toThrow(/refusing to write an empty backup/i);
    expect(() => downloadBackup(undefined)).toThrow();
  });

  it('writes both a csv and a json file and reports the row count', () => {
    const created = [];
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} });
    vi.spyOn(document.body, 'appendChild').mockImplementation((el) => {
      created.push(el.download);
      el.click = () => {};
      el.remove = () => {};
      return el;
    });

    const count = downloadBackup([tx(), tx({ id: 'b' })], { stamp: '2026-08-05' });

    expect(count).toBe(2);
    expect(created).toEqual([
      'nido-transactions-2026-08-05.csv',
      'nido-transactions-2026-08-05.json',
    ]);
  });
});
