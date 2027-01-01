import { afterEach, describe, expect, it, vi } from 'vitest';
import prices from './functions/prices.js';
import history from './functions/history.js';

const chart = (result) => new Response(JSON.stringify({ chart: { result: [result] } }));
const call = async (fn, path) => {
  const res = await fn(new Request(`http://x${path}`));
  return { status: res.status, cache: res.headers.get('Cache-Control'), body: await res.json() };
};
// 2026-12-24 01:30 UTC is still the 23rd in New York.
const LATE = Date.UTC(2026, 11, 24, 1, 30) / 1000;

afterEach(() => vi.unstubAllGlobals());

describe('/api/prices', () => {
  it('returns previous close and the exchange-local session date', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      chart({ meta: { regularMarketPrice: 110, chartPreviousClose: 100, regularMarketTime: LATE, gmtoffset: -18000 } })));
    const { status, body, cache } = await call(prices, '/api/prices?tickers=voo');
    expect(status).toBe(200);
    expect(cache).toMatch(/max-age/);
    expect(body.prices.VOO).toEqual({ price: 110, previousClose: 100, changePercent: 10, marketDate: '2026-12-23' });
  });

  it('retries on the second host', async () => {
    const fetchMock = vi.fn(async (u) =>
      String(u).includes('query1') ? new Response('', { status: 429 }) : chart({ meta: { regularMarketPrice: 5 } }));
    vi.stubGlobal('fetch', fetchMock);
    expect((await call(prices, '/api/prices?tickers=VOO')).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('answers 207 for a partial failure and never caches it', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u) =>
      String(u).includes('/BAD?') ? new Response('', { status: 404 }) : chart({ meta: { regularMarketPrice: 5 } })));
    const { status, body, cache } = await call(prices, '/api/prices?tickers=VOO,BAD');
    expect([status, body.errors, cache]).toEqual([207, ['BAD'], 'no-store']);
  });

  it('answers 502 when nothing could be priced', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect((await call(prices, '/api/prices?tickers=VOO,$$')).status).toBe(502);
  });
});

describe('/api/history', () => {
  it('returns closes, dividends and splits', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => chart({
      meta: { gmtoffset: -18000 },
      timestamp: [LATE, LATE + 86400],
      indicators: { quote: [{ close: [10, null] }] },
      events: {
        dividends: { x: { date: LATE, amount: 1.5 } },
        splits: { y: { date: LATE, numerator: 8, denominator: 1 } },
      },
    })));
    const { body } = await call(history, '/api/history?ticker=VOO&from=2026-01-01');
    expect(body).toEqual({
      history: [{ date: '2026-12-23', close: 10 }],
      dividends: [{ date: '2026-12-23', amount: 1.5 }],
      splits: [{ date: '2026-12-23', ratio: 8 }],
      error: null,
    });
  });

  it('rejects bad input without calling out', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await call(history, '/api/history?ticker=../x&from=2026-01-01')).status).toBe(400);
    expect((await call(history, '/api/history?ticker=VOO&from=2026-99-99')).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
