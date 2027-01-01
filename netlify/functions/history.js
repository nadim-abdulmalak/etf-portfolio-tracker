import { TICKER_RE, exchangeDate, fetchChart, json } from '../lib/yahoo.js';

const FROM_RE = /^\d{4}-\d{2}-\d{2}$/;

export default async (req) => {
  const url = new URL(req.url);
  const ticker = (url.searchParams.get('ticker') || '').trim().toUpperCase();
  const from = (url.searchParams.get('from') || '').trim();

  if (!TICKER_RE.test(ticker)) {
    return json({ history: [], error: 'invalid ticker' }, 400);
  }
  const start = FROM_RE.test(from) ? new Date(from).getTime() : NaN;
  if (!Number.isFinite(start)) {
    return json({ history: [], error: 'invalid from date' }, 400);
  }

  try {
    const result = await fetchChart(ticker, {
      interval: '1d',
      period1: Math.floor(start / 1000),
      period2: Math.floor(Date.now() / 1000),
      events: 'div,splits',
    });

    const offset = result.meta?.gmtoffset ?? 0;
    const closes = result.indicators?.quote?.[0]?.close || [];
    const history = (result.timestamp || [])
      .map((ts, i) => ({ date: exchangeDate(ts, offset), close: closes[i] }))
      .filter((d) => d.close != null);

    const byDate = (a, b) => a.date.localeCompare(b.date);
    const dividends = Object.values(result.events?.dividends || {})
      .map((d) => ({ date: exchangeDate(d.date, offset), amount: d.amount }))
      .sort(byDate);
    const splits = Object.values(result.events?.splits || {})
      .map((s) => ({ date: exchangeDate(s.date, offset), ratio: s.numerator / s.denominator }))
      .filter((s) => Number.isFinite(s.ratio) && s.ratio > 0)
      .sort(byDate);

    return json({ history, dividends, splits, error: null }, 200, 300);
  } catch (err) {
    return json({ history: [], error: err?.message || 'fetch failed' }, 502);
  }
};

export const config = { path: '/api/history' };
