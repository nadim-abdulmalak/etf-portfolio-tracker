import {
  changeProblem, isRealDate, ledgerProblem, localDate, parseCsv, parseImport, parseJson, restorableRows,
  rowProblem, splitDuplicates, toRestore,
} from './ledger';
import { toBackupCsv, toBackupJson } from './backup';

const tx = (over = {}) => ({
  id: 'a', etf: 'VOO', date: '2026-01-05', price: '100.0000', quantity: '1.0000',
  notes: null, created_at: '2026-01-05T10:00:00Z', ...over,
});

describe('row validation', () => {
  const ok = { etf: 'VOO', date: '2026-01-05', price: 100, quantity: 1 };
  it.each([
    ['a valid buy', {}, null],
    ['a valid sell', { quantity: -1 }, null],
    ['a class-share ticker', { etf: 'BRK.B' }, null],
    ['a bad ticker', { etf: '$$$' }, /ticker/],
    ['an impossible date', { date: '2026-02-31' }, /real/],
    ['a future date', { date: '2026-12-31' }, /future/],
    ['a zero price', { price: 0 }, /price/],
    ['a missing price', { price: NaN }, /price/],
    ['zero shares', { quantity: 0 }, /shares/],
    ['shares the database would round to zero', { quantity: 0.00001 }, /shares/],
  ])('%s', (_name, over, expected) => {
    const got = rowProblem({ ...ok, ...over }, '2026-06-01');
    if (expected) expect(got).toMatch(expected);
    else expect(got).toBeNull();
  });

  it('checks calendar dates', () => {
    expect(isRealDate('2024-02-29')).toBe(true);
    expect(isRealDate('2026-02-29')).toBe(false);
    expect(isRealDate('5/1/2026')).toBe(false);
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('ledgerProblem and changeProblem', () => {
  const buy = tx();
  const sell = tx({ id: 'b', date: '2026-02-05', quantity: '-1.0000' });

  it('catches an oversell', () => {
    expect(ledgerProblem([buy, sell])).toBeNull();
    expect(ledgerProblem([sell])).toMatch(/short/);
  });

  it('accepts a same-day sell that was typed in before its buy', () => {
    const early = tx({ id: 'b', quantity: '-1', created_at: '2026-01-05T09:00:00Z' });
    expect(ledgerProblem([early, buy])).toBeNull();
  });

  it('blocks deleting a buy that a later sell depends on', () => {
    expect(changeProblem([buy, sell], [sell])).toMatch(/short/);
  });

  it('never blocks edits to a log that is already broken', () => {
    expect(changeProblem([sell], [sell, tx({ id: 'c', etf: 'QQQ' })])).toBeNull();
  });
});

describe('importing', () => {
  it('re-importing an export adds nothing', () => {
    const live = [tx(), tx({ id: 'b', quantity: '-0.5000', date: '2026-02-01', notes: 'x' })];
    for (const [name, content] of [['b.csv', toBackupCsv(live)], ['b.json', toBackupJson(live)]]) {
      const { rows, errors } = parseImport(name, content);
      expect(errors).toEqual([]);
      expect(rows).toHaveLength(2);
      expect(splitDuplicates(rows, live).fresh).toEqual([]);
    }
  });

  it('counts identical rows instead of collapsing them', () => {
    const row = { etf: 'VOO', date: '2026-01-05', price: 100, quantity: 1 };
    const { fresh, duplicates } = splitDuplicates([row, { ...row }], [tx()]);
    expect([fresh.length, duplicates.length]).toEqual([1, 1]);
  });

  it('restores id and created_at from JSON but never user_id', () => {
    const { rows } = parseJson(JSON.stringify([{ ...tx(), user_id: 'someone' }]));
    expect(rows[0]).toMatchObject({ id: 'a', created_at: '2026-01-05T10:00:00Z' });
    expect(rows[0]).not.toHaveProperty('user_id');
  });

  it('reports bad rows by line and keeps the good ones', () => {
    const { rows, errors } = parseCsv(
      '\uFEFFETF,Date,Price bought,Quantity\nvoo,2026-01-05,100,1\nVOO,2026-02-31,100,1\nVOO,2026-01-05,12abc,1'
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].etf).toBe('VOO');
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(/^Row 3/);
    expect(errors[1]).toMatch(/^Row 4/);
  });

  it('explains a file with the wrong shape', () => {
    expect(parseCsv('a,b\n1,2').errors[0]).toMatch(/Missing columns: ETF/);
    expect(parseJson('{').errors[0]).toMatch(/not valid JSON/);
    expect(parseJson('{}').errors[0]).toMatch(/list/);
  });
});

describe('recycle bin', () => {
  it('hides restored rows and lists repeat deletions once, newest first', () => {
    const archive = [
      { ...tx({ id: 'x' }), archive_id: 1, deleted_at: '2026-01-01' },
      { ...tx({ id: 'x' }), archive_id: 2, deleted_at: '2026-03-01' },
      { ...tx({ id: 'y' }), archive_id: 3, deleted_at: '2026-02-01' },
      { ...tx({ id: 'live' }), archive_id: 4, deleted_at: '2026-04-01' },
    ];
    expect(restorableRows(archive, [tx({ id: 'live' })]).map((r) => r.archive_id)).toEqual([2, 3]);
  });

  it('sends back only real columns', () => {
    const row = toRestore({ ...tx(), archive_id: 1, deleted_at: 'z', user_id: 'u' });
    expect(Object.keys(row).sort()).toEqual(['created_at', 'date', 'etf', 'id', 'notes', 'price', 'quantity']);
  });
});
