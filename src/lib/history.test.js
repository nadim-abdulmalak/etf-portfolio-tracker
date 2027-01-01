import { buildPortfolioHistory } from './history';

describe('buildPortfolioHistory', () => {
  it('returns [] for empty transactions', () => {
    expect(buildPortfolioHistory([], {})).toEqual([]);
  });

  it('computes value as shares × close price on buy day', () => {
    const txs = [
      { id: '1', etf: 'A', date: '2025-01-02', price: '100', quantity: '2', created_at: '2025-01-02T00:00:00Z' },
    ];
    const histories = { A: [{ date: '2025-01-02', close: 110 }] };
    const result = buildPortfolioHistory(txs, histories);
    expect(result[0].date).toBe('2025-01-02');
    expect(result[0].value).toBeCloseTo(220, 1);
    expect(result[0].invested).toBeCloseTo(200, 1);
  });

  it('skips Saturday and Sunday', () => {
    // 2025-06-28 = Saturday, 2025-06-29 = Sunday
    const txs = [
      { id: '1', etf: 'A', date: '2025-06-27', price: '100', quantity: '1', created_at: '2025-06-27T00:00:00Z' },
    ];
    const histories = {
      A: [
        { date: '2025-06-27', close: 100 },
        { date: '2025-06-30', close: 102 },
      ],
    };
    const result = buildPortfolioHistory(txs, histories);
    const dates = result.map((r) => r.date);
    expect(dates).not.toContain('2025-06-28');
    expect(dates).not.toContain('2025-06-29');
    expect(dates).toContain('2025-06-27');
    expect(dates).toContain('2025-06-30');
  });

  it('subtracts sell proceeds from invested', () => {
    const txs = [
      { id: '1', etf: 'A', date: '2025-01-02', price: '100', quantity: '5',  created_at: '2025-01-02T00:00:00Z' },
      { id: '2', etf: 'A', date: '2025-01-03', price: '120', quantity: '-2', created_at: '2025-01-03T00:00:00Z' },
    ];
    const histories = {
      A: [
        { date: '2025-01-02', close: 100 },
        { date: '2025-01-03', close: 120 },
      ],
    };
    const result = buildPortfolioHistory(txs, histories);
    const day2 = result.find((r) => r.date === '2025-01-03');
    // After sell: invested = 500 - 240 = 260; value = 3 * 120 = 360
    expect(day2.invested).toBeCloseTo(260, 1);
    expect(day2.value).toBeCloseTo(360, 1);
  });

  it('skips days with no price data (market holiday)', () => {
    const txs = [
      { id: '1', etf: 'A', date: '2025-01-02', price: '100', quantity: '1', created_at: '2025-01-02T00:00:00Z' },
    ];
    const histories = {
      // 2025-01-03 is a weekday but no price data (simulated holiday)
      A: [{ date: '2025-01-02', close: 100 }],
    };
    const result = buildPortfolioHistory(txs, histories);
    const dates = result.map((r) => r.date);
    expect(dates).not.toContain('2025-01-03');
  });

  it('handles multiple ETFs on the same day', () => {
    const txs = [
      { id: '1', etf: 'A', date: '2025-01-02', price: '100', quantity: '1', created_at: '2025-01-02T00:00:00Z' },
      { id: '2', etf: 'B', date: '2025-01-02', price: '200', quantity: '1', created_at: '2025-01-02T00:00:01Z' },
    ];
    const histories = {
      A: [{ date: '2025-01-02', close: 110 }],
      B: [{ date: '2025-01-02', close: 220 }],
    };
    const result = buildPortfolioHistory(txs, histories);
    expect(result[0].value).toBeCloseTo(330, 1);
    expect(result[0].invested).toBeCloseTo(300, 1);
  });

  it('carries the last close forward when one ticker is missing a day', () => {
    const txs = [
      { id: '1', etf: 'A', date: '2025-01-02', price: '100', quantity: '1' },
      { id: '2', etf: 'B', date: '2025-01-02', price: '200', quantity: '1' },
    ];
    const result = buildPortfolioHistory(txs, {
      A: [{ date: '2025-01-02', close: 110 }, { date: '2025-01-03', close: 111 }],
      B: [{ date: '2025-01-02', close: 220 }],
    });
    // 111 + 220, not 111 — B did not become worthless for a day.
    expect(result.find((r) => r.date === '2025-01-03').value).toBe(331);
  });

  it('holds a ticker with no history at its purchase price', () => {
    const txs = [
      { id: '1', etf: 'A', date: '2025-01-02', price: '100', quantity: '1' },
      { id: '2', etf: 'B', date: '2025-01-02', price: '200', quantity: '1' },
    ];
    const [first] = buildPortfolioHistory(txs, { A: [{ date: '2025-01-02', close: 110 }] });
    expect(first.value).toBe(310);
  });

  it('assigns a weekend trade to the next trading day', () => {
    const txs = [
      { id: '1', etf: 'A', date: '2025-01-03', price: '100', quantity: '1' },
      { id: '2', etf: 'A', date: '2025-01-05', price: '100', quantity: '1' },
    ];
    const result = buildPortfolioHistory(txs, {
      A: [{ date: '2025-01-03', close: 100 }, { date: '2025-01-06', close: 100 }],
    });
    expect(result.map((r) => [r.date, r.inflow])).toEqual([['2025-01-03', 100], ['2025-01-06', 100]]);
  });
});
