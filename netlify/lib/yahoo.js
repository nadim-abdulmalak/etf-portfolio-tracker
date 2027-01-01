// Shared by the price and history functions. Lives outside netlify/functions so
// Netlify bundles it into them instead of publishing it as an endpoint.

export const TICKER_RE = /^[A-Z][A-Z0-9.\-]{0,9}$/;

// Yahoo serves the same data from two hosts and occasionally rate-limits one.
const HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];

// Netlify kills a function at 10s. Two tries at 4s each leaves time to answer
// with a real error instead of a gateway timeout.
const TIMEOUT_MS = 4000;

export async function fetchChart(ticker, params) {
  let lastError;
  for (const host of HOSTS) {
    try {
      const res = await fetch(
        `https://${host}/v8/finance/chart/${encodeURIComponent(ticker)}?${new URLSearchParams(params)}`,
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(TIMEOUT_MS) }
      );
      // An unknown ticker is unknown on both hosts.
      if (res.status === 404) throw Object.assign(new Error('unknown ticker'), { final: true });
      if (!res.ok) throw new Error(`upstream HTTP ${res.status}`);
      const result = (await res.json())?.chart?.result?.[0];
      if (!result) throw new Error('no result');
      return result;
    } catch (err) {
      lastError = err;
      if (err.final) break;
    }
  }
  throw lastError;
}

// Calendar date at the exchange, not in UTC.
export const exchangeDate = (seconds, gmtoffset = 0) =>
  new Date((seconds + gmtoffset) * 1000).toISOString().slice(0, 10);

export function json(body, status, maxAge = 0) {
  return new Response(JSON.stringify(body), {
    status,
    // No Access-Control-Allow-Origin: the app reaches this through the /api/*
    // rewrite in netlify.toml, so the browser sees it as same-origin and needs
    // no CORS grant. A wildcard here only let other sites use it as a proxy.
    //
    // Only complete answers are cacheable. Caching a failure would keep the
    // outage banner up after the outage had ended.
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': status === 200 && maxAge ? `public, max-age=${maxAge}` : 'no-store',
    },
  });
}
