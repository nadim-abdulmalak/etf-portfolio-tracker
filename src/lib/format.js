const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export const fmt$ = (n) => usd.format(n ?? 0);
export const fmtPct = (n) => `${(n ?? 0) >= 0 ? '+' : ''}${(n ?? 0).toFixed(2)}%`;
export const fmtShares = (n) => (n ?? 0).toFixed(4);

// Gains carry an explicit plus, so direction never depends on colour alone.
export const fmtGain = (n) => `${(n ?? 0) > 0 ? '+' : ''}${usd.format(n ?? 0)}`;
export const fmtAxis$ = (n) => whole.format(n);

const utcDate = (s) => new Date(`${s}T00:00:00Z`);
export const fmtDay = (s) =>
  utcDate(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const fmtDate = (s) =>
  utcDate(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const fmtMonth = (s) =>
  utcDate(`${s.slice(0, 7)}-01`).toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });

export const fmtMonthLong = (s) =>
  utcDate(`${s.slice(0, 7)}-01`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

// Time alone when it was today, otherwise the day too — "Updated 9:14 PM" on
// data from last Tuesday reads as current.
export const fmtWhen = (d, now = new Date()) =>
  d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString()
    : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
