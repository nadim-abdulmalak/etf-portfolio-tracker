import { TICKER_RE, exchangeDate, fetchChart, json } from '../lib/yahoo.js';

const MAX_TICKERS = 50;

export default async (req) => {
  const url = new URL(req.url);
  const raw = (url.searchParams.get('tickers') || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const tickers = [...new Set(raw)].filter((t) => TICKER_RE.test(t)).slice(0, MAX_TICKERS);
  const invalid = raw.filter((t) => !TICKER_RE.test(t));

  if (!tickers.length) {
    return json({ prices: {}, errors: invalid }, invalid.length ? 400 : 200);
  }

  const results = await Promise.allSettled(
    tickers.map(async (ticker) => {
      const { meta } = await fetchChart(ticker, { interval: '1d', range: '1d' });
      const price = meta?.regularMarketPrice ?? meta?.chartPreviousClose;
      if (!(price > 0)) throw new Error('no price');
      const previousClose = meta.chartPreviousClose ?? meta.previousClose ?? null;
      const changePercent = previousClose ? ((price - previousClose) / previousClose) * 100 : 0;
      return [ticker, {
        price,
        previousClose,
        changePercent: Math.round(changePercent * 100) / 100,
        // Which session this price belongs to, so "today" is never claimed on a
        // weekend, a holiday, or before the open.
        marketDate: meta.regularMarketTime ? exchangeDate(meta.regularMarketTime, meta.gmtoffset) : null,
      }];
    }),
  );

  const prices = {};
  const errors = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      const [ticker, val] = r.value;
      prices[ticker] = val;
    } else {
      errors.push(tickers[i]);
    }
  });
  invalid.forEach((t) => errors.push(t));

  // 207 Multi-Status when some tickers failed; 200 when all succeeded.
  const status = errors.length === 0 ? 200 : Object.keys(prices).length === 0 ? 502 : 207;
  return json({ prices, errors }, status, 15);
};

export const config = { path: '/api/prices' };
