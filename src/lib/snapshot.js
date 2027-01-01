// Last-known transactions and prices, kept on this device so the app opens
// instantly and still opens with no connection. Never a source of truth: the
// database replaces it on the first successful fetch, and nothing destructive
// or backup-related may run off it (see `synced` in portfolio.jsx).

const KEY = 'nido-snapshot-v1';

export function readSnapshot(userId) {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    return s && s.userId === userId && Array.isArray(s.transactions) ? s : null;
  } catch {
    return null;
  }
}

export function writeSnapshot(userId, patch) {
  try {
    const base = readSnapshot(userId) || { userId, transactions: [], prices: {} };
    localStorage.setItem(KEY, JSON.stringify({ ...base, ...patch }));
  } catch {
    // Storage full or blocked. The app works without it, just slower to open.
  }
}

export function clearSnapshot() {
  try {
    localStorage.removeItem(KEY);
    // The service worker's offline copy of price history names what is held.
    globalThis.caches?.delete('nido-data-v1');
  } catch {
    // Nothing stored, nothing to clear.
  }
}
