import { byTradeOrder } from './fifo';

// Return and income calculations on top of the daily series from history.js.
// Everything here is price-only unless it says otherwise; dividends are
// reported separately because they are estimated, not recorded.

const DAY = 86400000;
const utc = (s) => new Date(`${s}T00:00:00Z`).getTime();
const isBuy = (t) => parseFloat(t.quantity) > 0;

export function firstBuys(transactions) {
  const first = {};
  for (const t of transactions) {
    if (isBuy(t) && (!first[t.etf] || t.date < first[t.etf])) first[t.etf] = t.date;
  }
  return first;
}

/**
 * Each ticker indexed to 100 on the day it was first bought; the benchmark on
 * the day anything was.
 *
 * Takes the minimum date rather than the first row encountered: transactions
 * arrive newest-first, so "first encountered" is the most recent buy.
 */
export function normalizePerformance(transactions, historyByTicker, benchmark = 'SPY') {
  const anchors = firstBuys(transactions);
  const start = Object.values(anchors).sort()[0];
  if (!start) return { data: [], tickers: [] };
  anchors[benchmark] = start;

  const points = new Map();
  const tickers = [];
  for (const [etf, anchor] of Object.entries(anchors)) {
    let base = null;
    for (const { date, close } of historyByTicker[etf] || []) {
      if (date < anchor || !(close > 0)) continue;
      base ??= close;
      if (!points.has(date)) points.set(date, { date });
      points.get(date)[etf] = Math.round((close / base) * 10000) / 100;
    }
    if (base !== null) tickers.push(etf);
  }
  return {
    data: [...points.values()].sort((a, b) => a.date.localeCompare(b.date)),
    tickers,
  };
}

/**
 * Time-weighted growth index from the daily series: 1 = start, 1.1 = +10%.
 * Removes the effect of when and how much was deposited, which makes it the
 * fair number to hold against an index.
 */
export function growthIndex(series) {
  let index = 1;
  return series.map((p, i) => {
    // Money in is treated as present all day, money out as leaving at the
    // close. That keeps the base positive even on a day everything is sold.
    const base = (i === 0 ? 0 : series[i - 1].value) + (p.inflow || 0);
    if (base > 0) index *= (p.value + (p.outflow || 0)) / base;
    return { date: p.date, index };
  });
}

/**
 * Gain in dollars and time-weighted percent across a slice of the series,
 * measured from the slice's first close. Pass `whole` for the full series, so
 * the first day counts from the purchase price instead.
 */
export function periodChange(series, { whole = false } = {}) {
  if (whole && series.length) {
    const net = series.reduce((s, p) => s + p.inflow - p.outflow, 0);
    return {
      gain: series[series.length - 1].value - net,
      pct: (growthIndex(series)[series.length - 1].index - 1) * 100,
    };
  }
  if (series.length < 2) return null;
  const rest = series.slice(1);
  const net = rest.reduce((s, p) => s + (p.inflow || 0) - (p.outflow || 0), 0);
  const growth = growthIndex([{ ...series[0], inflow: series[0].value, outflow: 0 }, ...rest]);
  return {
    gain: series[series.length - 1].value - series[0].value - net,
    pct: (growth[growth.length - 1].index - 1) * 100,
  };
}

/** Deepest fall from a previous high, as a negative percent of the growth index. */
export function maxDrawdown(series) {
  let peak = null;
  let worst = { pct: 0, from: null, to: null };
  for (const { date, index } of growthIndex(series)) {
    if (!peak || index > peak.index) peak = { date, index };
    const pct = (index / peak.index - 1) * 100;
    if (pct < worst.pct) worst = { pct, from: peak.date, to: date };
  }
  return worst;
}

/**
 * Annualised money-weighted return (XIRR), in percent.
 * Bisection rather than Newton: slower, but it cannot diverge.
 * Null when there is under 90 days of history — annualising a few weeks turns
 * noise into a headline.
 */
export function moneyWeightedReturn(transactions, value, asOf) {
  const flows = transactions.map((t) => ({
    t: utc(t.date),
    amount: -parseFloat(t.quantity) * parseFloat(t.price),
  }));
  if (!flows.length) return null;
  const start = Math.min(...flows.map((f) => f.t));
  const end = utc(asOf);
  if ((end - start) / DAY < 90) return null;
  flows.push({ t: end, amount: value });

  const npv = (rate) =>
    flows.reduce((s, f) => s + f.amount / (1 + rate) ** ((f.t - start) / DAY / 365), 0);
  let lo = -0.9999;
  let hi = 10;
  if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return ((lo + hi) / 2) * 100;
}

/**
 * What the same deposits and withdrawals, on the same days, would be worth in
 * the benchmark. Flows on a day with no benchmark close use the next one.
 */
export function benchmarkValue(series, benchmarkHistory = []) {
  if (!series.length || !benchmarkHistory.length) return null;
  const closes = [...benchmarkHistory].sort((a, b) => a.date.localeCompare(b.date));
  const lastDate = series[series.length - 1].date;
  let units = 0;
  for (const p of series) {
    const net = (p.inflow || 0) - (p.outflow || 0);
    if (!net) continue;
    const at = closes.find((c) => c.date >= p.date);
    if (!at) return null;
    units += net / at.close;
  }
  const final = closes.filter((c) => c.date <= lastDate).pop();
  return final ? units * final.close : null;
}

/**
 * Dividends the holdings would have paid: shares held going into each ex-date
 * times the per-share amount. Gross, before any withholding tax — an estimate
 * from public data, not a record of cash received.
 */
export function estimateDividends(transactions, dividendsByTicker) {
  const events = [];
  for (const [etf, dividends] of Object.entries(dividendsByTicker || {})) {
    const own = transactions.filter((t) => t.etf === etf);
    for (const { date, amount } of dividends || []) {
      // Strictly before: buying on the ex-date does not earn that dividend.
      const shares = own
        .filter((t) => t.date < date)
        .reduce((s, t) => s + parseFloat(t.quantity), 0);
      if (shares > 1e-6) events.push({ etf, date, shares, perShare: amount, amount: shares * amount });
    }
  }
  events.sort((a, b) => b.date.localeCompare(a.date));
  return { events, total: events.reduce((s, e) => s + e.amount, 0) };
}

/** Net cash invested per calendar month, with quiet months kept as zeros. */
export function monthlyNetInvested(transactions, today) {
  if (!transactions.length) return [];
  const sorted = [...transactions].sort(byTradeOrder);
  const totals = {};
  for (const t of sorted) {
    const m = t.date.slice(0, 7);
    totals[m] = (totals[m] || 0) + parseFloat(t.quantity) * parseFloat(t.price);
  }
  const out = [];
  let [y, m] = sorted[0].date.split('-').map(Number);
  const end = today.slice(0, 7);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > end) break;
    out.push({ month: key, net: Math.round((totals[key] || 0) * 100) / 100 });
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/**
 * Restate trades made before a share split in today's shares.
 *
 * Yahoo's prices are already split-adjusted, but a trade is recorded as it
 * happened. Without this, an 8-for-1 split reads as an 87% loss overnight.
 *
 * A row may also have been entered in post-split terms already, so the recorded
 * price is compared with that day's adjusted close: near it means the row is
 * already adjusted, near close × ratio means it is not.
 */
export function adjustForSplits(transactions, splitsByTicker = {}, historyByTicker = {}) {
  return transactions.map((t) => {
    const factor = (splitsByTicker[t.etf] || [])
      .filter((s) => s.date > t.date && s.ratio > 0)
      .reduce((f, s) => f * s.ratio, 1);
    if (factor === 1) return t;

    const price = parseFloat(t.price);
    const close = (historyByTicker[t.etf] || []).filter((h) => h.date <= t.date).pop()?.close;
    if (close > 0) {
      const off = (target) => Math.abs(Math.log(price / target));
      if (off(close) < off(close * factor)) return t;
    }
    return { ...t, price: price / factor, quantity: parseFloat(t.quantity) * factor };
  });
}
