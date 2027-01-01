import { computePortfolio, dayChange, missingPriceTickers } from './fifo';

// Invented transactions. Expected totals below were worked out by hand:
//   VOO  bought 1.5@500 + 0.5@520 + 0.25@525 + 2@540 + 1.25@600  -> 5.5 shares, cost 2971.25
//   QQQ  bought 0.5@400 + 0.25@420 = 305, sold 0.75@480 = 360     -> gain 55
//   VIG  bought 0.4@180 + 0.2@190 = 110, sold 0.6@210 = 126       -> gain 16
const SEED = [
  { id: '1',  etf: 'VOO', date: '2025-02-03', price: '500.0000', quantity: '1.5000',  created_at: '2025-02-03T00:00:01Z' },
  { id: '2',  etf: 'QQQ', date: '2025-02-03', price: '400.0000', quantity: '0.5000',  created_at: '2025-02-03T00:00:02Z' },
  { id: '3',  etf: 'VIG', date: '2025-02-03', price: '180.0000', quantity: '0.4000',  created_at: '2025-02-03T00:00:03Z' },
  { id: '4',  etf: 'VOO', date: '2025-03-03', price: '520.0000', quantity: '0.5000',  created_at: '2025-03-03T00:00:01Z' },
  { id: '5',  etf: 'QQQ', date: '2025-03-03', price: '420.0000', quantity: '0.2500',  created_at: '2025-03-03T00:00:02Z' },
  { id: '6',  etf: 'VOO', date: '2025-03-03', price: '525.0000', quantity: '0.2500',  created_at: '2025-03-03T00:00:03Z' },
  { id: '7',  etf: 'VOO', date: '2025-05-05', price: '540.0000', quantity: '2.0000',  created_at: '2025-05-05T00:00:01Z' },
  { id: '8',  etf: 'VIG', date: '2025-05-05', price: '190.0000', quantity: '0.2000',  created_at: '2025-05-05T00:00:02Z' },
  { id: '9',  etf: 'QQQ', date: '2026-04-10', price: '480.0000', quantity: '-0.7500', created_at: '2026-04-10T00:00:01Z' },
  { id: '10', etf: 'VIG', date: '2026-04-10', price: '210.0000', quantity: '-0.6000', created_at: '2026-04-10T00:00:02Z' },
  { id: '11', etf: 'VOO', date: '2026-05-04', price: '600.0000', quantity: '1.2500',  created_at: '2026-05-04T00:00:01Z' },
];

const PRICES = { VOO: 640, QQQ: 500, VIG: 220 };

describe('computePortfolio — seed data verification', () => {
  let result;
  beforeAll(() => { result = computePortfolio(SEED, PRICES); });

  it('VOO sharesHeld ≈ 5.5 (sum of all VOO buys)', () => {
    expect(result.positions.VOO.sharesHeld).toBeCloseTo(5.5, 3);
  });

  it('QQQ sharesHeld = 0 (fully sold)', () => {
    expect(result.positions.QQQ.sharesHeld).toBe(0);
  });

  it('VIG sharesHeld = 0 (fully sold)', () => {
    expect(result.positions.VIG.sharesHeld).toBe(0);
  });

  it('QQQ realized proceeds ≈ $360', () => {
    expect(result.realized.QQQ.proceeds).toBeCloseTo(360, 1);
  });

  it('QQQ realized costBasis ≈ $305', () => {
    expect(result.realized.QQQ.costBasis).toBeCloseTo(305, 1);
  });

  it('QQQ realized P/L ≈ $55', () => {
    expect(result.realized.QQQ.pl).toBeCloseTo(55, 1);
  });

  it('VIG realized proceeds ≈ $126', () => {
    expect(result.realized.VIG.proceeds).toBeCloseTo(126, 1);
  });

  it('VIG realized P/L ≈ $16', () => {
    expect(result.realized.VIG.pl).toBeCloseTo(16, 1);
  });

  it('summary realizedPL ≈ $71', () => {
    expect(result.summary.realizedPL).toBeCloseTo(71, 1);
  });

  it('summary netCashDeployed = totalInvested - sellProceeds', () => {
    const sellProceeds = (result.realized.QQQ?.proceeds ?? 0) + (result.realized.VIG?.proceeds ?? 0);
    expect(result.summary.netCashDeployed).toBeCloseTo(result.summary.totalInvested - sellProceeds, 1);
    expect(result.summary.netCashDeployed).toBeCloseTo(2900.25, 2);
  });
});

describe('computePortfolio — unit cases', () => {
  it('partial sell leaves correct remaining shares and realized P/L', () => {
    const txs = [
      { id: 'a', etf: 'X', date: '2025-01-01', price: '100', quantity: '10', created_at: '2025-01-01T00:00:00Z' },
      { id: 'b', etf: 'X', date: '2025-02-01', price: '150', quantity: '-3',  created_at: '2025-02-01T00:00:00Z' },
    ];
    const r = computePortfolio(txs, { X: 200 });
    expect(r.positions.X.sharesHeld).toBeCloseTo(7, 4);
    expect(r.realized.X.pl).toBeCloseTo(150, 2); // (150-100)*3
    expect(r.positions.X.currentValue).toBeCloseTo(1400, 1); // 7*200
  });

  it('sell spanning multiple lots', () => {
    const txs = [
      { id: 'a', etf: 'Y', date: '2025-01-01', price: '100', quantity: '2', created_at: '2025-01-01T00:00:00Z' },
      { id: 'b', etf: 'Y', date: '2025-01-02', price: '110', quantity: '2', created_at: '2025-01-02T00:00:00Z' },
      { id: 'c', etf: 'Y', date: '2025-01-03', price: '130', quantity: '-3', created_at: '2025-01-03T00:00:00Z' },
    ];
    const r = computePortfolio(txs, { Y: 150 });
    // FIFO: consumes 2@100 then 1@110 → realized = (130-100)*2 + (130-110)*1 = 60+20 = 80
    expect(r.realized.Y.pl).toBeCloseTo(80, 2);
    expect(r.positions.Y.sharesHeld).toBeCloseTo(1, 4);
    expect(r.positions.Y.costBasis).toBeCloseTo(110, 2); // remaining 1 share @ 110
  });

  it('throws on oversell (selling more than held)', () => {
    const txs = [
      { id: 'a', etf: 'Z', date: '2025-01-01', price: '100', quantity: '1',  created_at: '2025-01-01T00:00:00Z' },
      { id: 'b', etf: 'Z', date: '2025-01-02', price: '150', quantity: '-2', created_at: '2025-01-02T00:00:00Z' },
    ];
    expect(() => computePortfolio(txs, { Z: 200 })).toThrow(/short by/);
  });

  it('emits one realizedEvent per sell with per-sell cost basis', () => {
    const txs = [
      { id: 'a', etf: 'W', date: '2025-01-01', price: '100', quantity: '2', created_at: '2025-01-01T00:00:00Z' },
      { id: 'b', etf: 'W', date: '2025-02-01', price: '120', quantity: '-1', created_at: '2025-02-01T00:00:00Z' },
      { id: 'c', etf: 'W', date: '2026-03-01', price: '140', quantity: '-1', created_at: '2026-03-01T00:00:00Z' },
    ];
    const r = computePortfolio(txs, { W: 150 });
    expect(r.realizedEvents).toHaveLength(2);
    expect(r.realizedEvents[0]).toMatchObject({ etf: 'W', date: '2025-02-01' });
    expect(r.realizedEvents[0].pl).toBeCloseTo(20, 2); // (120-100)*1
    expect(r.realizedEvents[1]).toMatchObject({ etf: 'W', date: '2026-03-01' });
    expect(r.realizedEvents[1].pl).toBeCloseTo(40, 2); // (140-100)*1
  });
});

// The price API going down must never look like a loss. These lock in the
// split between figures the transaction log can answer on its own and figures
// that genuinely need a live quote.
describe('price outage', () => {
  it('still computes realized P/L and net cash deployed with no prices at all', () => {
    const withPrices = computePortfolio(SEED, { VOO: 640, QQQ: 480, VIG: 210 });
    const noPrices = computePortfolio(SEED, {});

    // Transaction-derived — identical either way.
    expect(noPrices.summary.realizedPL).toBeCloseTo(withPrices.summary.realizedPL, 2);
    expect(noPrices.summary.netCashDeployed).toBeCloseTo(withPrices.summary.netCashDeployed, 2);
    expect(noPrices.summary.totalInvested).toBeCloseTo(withPrices.summary.totalInvested, 2);

    // And they are real numbers, not an incidental zero.
    expect(noPrices.summary.realizedPL).not.toBe(0);
    expect(noPrices.summary.netCashDeployed).toBeGreaterThan(0);
  });

  it('flags every held ticker that has no usable price', () => {
    const p = computePortfolio(SEED, {});
    // VOO is still held; QQQ and VIG were fully sold on 2026-04-10.
    expect(missingPriceTickers(p, {})).toEqual(['VOO']);
  });

  it('ignores sold-out positions, which have no current value to get wrong', () => {
    const p = computePortfolio(SEED, { VOO: 640 });
    expect(missingPriceTickers(p, { VOO: 640 })).toEqual([]);
  });

  it('treats a zero or missing price as unusable, not as a valid quote', () => {
    const p = computePortfolio(SEED, { VOO: 0 });
    expect(missingPriceTickers(p, { VOO: 0 })).toEqual(['VOO']);
    expect(missingPriceTickers(p, {})).toEqual(['VOO']);
    expect(missingPriceTickers(p, { VOO: undefined })).toEqual(['VOO']);
  });

  it('reports partial outages so a understated total can be suppressed', () => {
    const txs = [
      { id: 'a', etf: 'AAA', date: '2025-01-01', price: '10', quantity: '1', created_at: '2025-01-01T00:00:00Z' },
      { id: 'b', etf: 'BBB', date: '2025-01-01', price: '20', quantity: '1', created_at: '2025-01-01T00:00:01Z' },
    ];
    const p = computePortfolio(txs, { AAA: 12 });
    expect(missingPriceTickers(p, { AAA: 12 })).toEqual(['BBB']);
  });

  it('returns nothing for a null portfolio', () => {
    expect(missingPriceTickers(null, {})).toEqual([]);
    expect(missingPriceTickers(undefined)).toEqual([]);
  });
});

describe('totalPLPct', () => {
  const tx = (date, price, quantity) => ({ etf: 'A', date, price: String(price), quantity: String(quantity) });

  it('covers realized and unrealized gains, like the dollar figure beside it', () => {
    // $200 in, $150 out: $50 net. Realized +50, unrealized +50.
    const { summary } = computePortfolio([tx('2026-01-01', 100, 2), tx('2026-02-01', 150, -1)], { A: 150 });
    expect(summary.totalPL).toBe(100);
    expect(summary.netCashDeployed).toBe(50);
    expect(summary.totalPLPct).toBe(200);
  });

  it('is null when more has come out than went in', () => {
    const { summary } = computePortfolio([tx('2026-01-01', 100, 2), tx('2026-02-01', 300, -1)], { A: 300 });
    expect(summary.totalPLPct).toBeNull();
  });
});

describe('dayChange', () => {
  const buy = (etf, date, price, quantity) => ({ etf, date, price: String(price), quantity: String(quantity) });
  const quote = { price: 110, previousClose: 100, marketDate: '2026-03-02' };

  it('totals across positions', () => {
    const p = computePortfolio([buy('A', '2026-01-01', 50, 2), buy('B', '2026-01-01', 50, 1)], { A: 110, B: 95 });
    const d = dayChange(p, { A: quote, B: { price: 95, previousClose: 100, marketDate: '2026-03-02' } });
    expect(d).toMatchObject({ change: 15, pct: 5, marketDate: '2026-03-02' });
    expect(d.byTicker.B).toEqual({ change: -5, pct: -5 });
  });

  it('counts shares bought this session from their purchase price', () => {
    const p = computePortfolio([buy('A', '2026-03-02', 108, 1)], { A: 110 });
    expect(dayChange(p, { A: quote }).change).toBe(2);
  });

  it('is null rather than partial when a holding has no quote', () => {
    const p = computePortfolio([buy('A', '2026-01-01', 50, 1), buy('B', '2026-01-01', 50, 1)], { A: 110 });
    expect(dayChange(p, { A: quote })).toBeNull();
  });
});
