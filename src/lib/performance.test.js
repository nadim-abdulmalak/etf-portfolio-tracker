import {
  adjustForSplits, benchmarkValue, estimateDividends, firstBuys, growthIndex, maxDrawdown,
  moneyWeightedReturn, monthlyNetInvested, normalizePerformance, periodChange,
} from './performance';
import { buildPortfolioHistory } from './history';
import { computePortfolio } from './fifo';

const tx = (etf, date, price, quantity) => ({ id: `${etf}${date}${quantity}`, etf, date, price: String(price), quantity: String(quantity) });

describe('normalizePerformance', () => {
  const history = {
    VOO: [{ date: '2026-01-02', close: 100 }, { date: '2026-02-02', close: 110 }, { date: '2026-03-02', close: 120 }],
    SPY: [{ date: '2026-01-02', close: 500 }, { date: '2026-02-02', close: 550 }, { date: '2026-03-02', close: 600 }],
  };

  it('anchors to the first buy when rows arrive newest-first, as they do from the database', () => {
    const rows = [tx('VOO', '2026-03-02', 120, 1), tx('VOO', '2026-01-02', 100, 1)];
    expect(firstBuys(rows)).toEqual({ VOO: '2026-01-02' });
    const { data } = normalizePerformance(rows, history);
    expect(data).toEqual([
      { date: '2026-01-02', VOO: 100, SPY: 100 },
      { date: '2026-02-02', VOO: 110, SPY: 110 },
      { date: '2026-03-02', VOO: 120, SPY: 120 },
    ]);
  });

  it('lists only tickers that have something to draw', () => {
    const { tickers } = normalizePerformance([tx('VOO', '2026-01-02', 100, 1), tx('XYZ', '2026-01-02', 9, 1)], history);
    expect(tickers.sort()).toEqual(['SPY', 'VOO']);
  });

  it('handles an empty log', () => {
    expect(normalizePerformance([], {})).toEqual({ data: [], tickers: [] });
  });
});

describe('growthIndex and periodChange', () => {
  it('ignores deposits: doubling the money in is not a gain', () => {
    const series = [
      { date: 'a', value: 100, inflow: 100, outflow: 0 },
      { date: 'b', value: 200, inflow: 100, outflow: 0 },
      { date: 'c', value: 220, inflow: 0, outflow: 0 },
    ];
    expect(growthIndex(series).map((p) => p.index)).toEqual([1, 1, 1.1]);
    const change = periodChange(series);
    expect(change.gain).toBeCloseTo(20);
    expect(change.pct).toBeCloseTo(10);
  });

  it('counts the gain on a final full sale', () => {
    const rows = [tx('A', '2026-01-05', 100, 1), tx('A', '2026-01-06', 150, -1)];
    const series = buildPortfolioHistory(rows, {
      A: [{ date: '2026-01-05', close: 100 }, { date: '2026-01-06', close: 150 }],
    });
    expect(series.at(-1)).toMatchObject({ date: '2026-01-06', value: 0, invested: -50 });
    expect(periodChange(series)).toMatchObject({ gain: 50 });
    expect(growthIndex(series).at(-1).index).toBeCloseTo(1.5);
  });

  it('measures a sub-range from its own first day', () => {
    const series = [
      { date: 'b', value: 200, inflow: 150, outflow: 0 },
      { date: 'c', value: 210, inflow: 0, outflow: 0 },
    ];
    expect(periodChange(series).gain).toBeCloseTo(10);
    expect(periodChange(series).pct).toBeCloseTo(5);
    expect(periodChange(series.slice(0, 1))).toBeNull();
  });
});

describe('periodChange over the whole series', () => {
  it('includes the first day, measured from the purchase price', () => {
    const series = [
      { date: 'a', value: 105, inflow: 100, outflow: 0 },
      { date: 'b', value: 110, inflow: 0, outflow: 0 },
    ];
    expect(periodChange(series, { whole: true }).gain).toBeCloseTo(10);
    expect(periodChange(series, { whole: true }).pct).toBeCloseTo(10);
    expect(periodChange(series).gain).toBeCloseTo(5);
  });
});

describe('maxDrawdown', () => {
  it('finds the deepest fall from a high, not the lowest point', () => {
    const values = [100, 120, 90, 130, 117];
    const series = values.map((value, i) => ({ date: `d${i}`, value, inflow: i ? 0 : 100, outflow: 0 }));
    const d = maxDrawdown(series);
    expect(d.pct).toBeCloseTo(-25);
    expect([d.from, d.to]).toEqual(['d1', 'd2']);
  });
});

describe('moneyWeightedReturn', () => {
  it('is the plain annual rate for a single deposit', () => {
    expect(moneyWeightedReturn([tx('A', '2025-01-01', 100, 1)], 110, '2026-01-01')).toBeCloseTo(10, 4);
  });

  it('annualises: 21% over two years is 10% a year', () => {
    expect(moneyWeightedReturn([tx('A', '2023-01-01', 100, 1)], 121, '2024-12-31')).toBeCloseTo(10, 4);
  });

  it('handles losses and refuses to annualise a few weeks', () => {
    expect(moneyWeightedReturn([tx('A', '2025-01-01', 100, 1)], 80, '2026-01-01')).toBeCloseTo(-20, 4);
    expect(moneyWeightedReturn([tx('A', '2025-12-20', 100, 1)], 110, '2026-01-01')).toBeNull();
  });
});

describe('benchmarkValue', () => {
  it('invests the same net cash on the same days', () => {
    const series = [
      { date: '2026-01-05', value: 100, inflow: 100, outflow: 0 },
      { date: '2026-01-06', value: 200, inflow: 100, outflow: 0 },
      { date: '2026-01-07', value: 150, inflow: 0, outflow: 60 },
    ];
    const spy = [
      { date: '2026-01-05', close: 10 }, { date: '2026-01-06', close: 20 }, { date: '2026-01-07', close: 30 },
    ];
    // 10 units, then 5 more, then 2 sold: 13 × 30
    expect(benchmarkValue(series, spy)).toBeCloseTo(390);
    expect(benchmarkValue(series, [])).toBeNull();
  });
});

describe('estimateDividends', () => {
  const divs = { VOO: [{ date: '2026-03-27', amount: 2 }, { date: '2026-06-26', amount: 3 }] };

  it('uses the shares held going into each ex-date', () => {
    const rows = [tx('VOO', '2026-01-02', 100, 2), tx('VOO', '2026-03-27', 100, 5), tx('VOO', '2026-05-01', 100, -4)];
    const { events, total } = estimateDividends(rows, divs);
    // 2 × $2 (the ex-date buy earns nothing), then 3 × $3
    expect(events.map((e) => e.amount)).toEqual([9, 4]);
    expect(total).toBe(13);
  });

  it('pays nothing once sold out', () => {
    expect(estimateDividends([tx('VOO', '2026-01-02', 1, 1), tx('VOO', '2026-02-02', 1, -1)], divs).total).toBe(0);
  });
});

describe('monthlyNetInvested', () => {
  it('nets sells, keeps empty months, and crosses a year end', () => {
    const rows = [tx('A', '2025-11-03', 100, 1), tx('A', '2026-01-05', 100, 2), tx('A', '2026-01-20', 110, -1)];
    expect(monthlyNetInvested(rows, '2026-02-01')).toEqual([
      { month: '2025-11', net: 100 }, { month: '2025-12', net: 0 },
      { month: '2026-01', net: 90 }, { month: '2026-02', net: 0 },
    ]);
  });
});

describe('adjustForSplits', () => {
  const splits = { A: [{ date: '2026-04-21', ratio: 8 }] };
  const history = { A: [{ date: '2026-01-02', close: 100 }, { date: '2026-04-21', close: 110 }] };

  it('restates earlier trades without changing what they cost', () => {
    const [row] = adjustForSplits([tx('A', '2026-01-02', 800, 1)], splits, history);
    expect(row).toMatchObject({ price: 100, quantity: 8 });
    const p = computePortfolio([row], { A: 110 });
    expect(p.positions.A.costBasis).toBe(800);
    expect(p.positions.A.unrealizedPL).toBe(80);
  });

  it('leaves rows alone that are already in post-split shares', () => {
    const row = tx('A', '2026-01-02', 100.5, 8);
    expect(adjustForSplits([row], splits, history)[0]).toBe(row);
  });

  it('leaves trades on or after the split date, and other tickers, alone', () => {
    const rows = [tx('A', '2026-04-21', 110, 1), tx('B', '2026-01-02', 50, 1)];
    expect(adjustForSplits(rows, splits, history)).toEqual(rows);
  });
});
