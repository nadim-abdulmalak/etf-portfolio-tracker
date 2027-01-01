import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { DEMO, supabase } from './supabase';
import { readSnapshot, writeSnapshot } from './snapshot';

// Ids of rows shown before the database has confirmed them.
const TEMP = 'temp-';
export const isPending = (t) => String(t.id).startsWith(TEMP);

// Sort key: date desc, then created_at desc — matches the initial fetchAll ordering.
function compareTx(a, b) {
  const d = String(b.date).localeCompare(String(a.date));
  if (d !== 0) return d;
  return String(b.created_at || '').localeCompare(String(a.created_at || ''));
}

function insertSorted(arr, row) {
  const next = [...arr, row];
  next.sort(compareTx);
  return next;
}

export function applyRealtimeEvent(prev, payload) {
  switch (payload.eventType) {
    case 'INSERT': {
      const row = payload.new;
      if (prev.some((r) => r.id === row.id)) return prev;
      return insertSorted(prev, row);
    }
    case 'UPDATE': {
      const row = payload.new;
      const idx = prev.findIndex((r) => r.id === row.id);
      if (idx === -1) return insertSorted(prev, row);
      const copy = prev.slice();
      copy[idx] = row;
      copy.sort(compareTx);
      return copy;
    }
    case 'DELETE': {
      const id = payload.old?.id;
      if (!prev.some((r) => r.id === id)) return prev;
      return prev.filter((r) => r.id !== id);
    }
    default:
      return prev;
  }
}

// Map a Supabase channel status to a UI-friendly sync state.
export function syncStatusFromChannel(status) {
  if (status === 'SUBSCRIBED') return 'live';
  if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') return 'error';
  return 'connecting';
}

// Refetch when the tab regains visibility or the browser comes back online —
// safety net for Realtime events missed while backgrounded/offline.
export function attachRefetchTriggers(refetch) {
  const onVisibility = () => {
    if (document.visibilityState === 'visible') refetch();
  };
  const onOnline = () => refetch();
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', onOnline);
  };
}

export function useTransactions(userId) {
  const [cached] = useState(() => readSnapshot(userId));
  const [transactions, setTransactions] = useState(cached?.transactions ?? []);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState(null);
  const [syncStatus, setSyncStatus] = useState('connecting');
  // When the list last came from the database. Until then it is only the copy
  // saved on this device, which must not be backed up or used to justify a wipe.
  const [syncedAt, setSyncedAt] = useState(null);
  const latest = useRef(0);

  const fetchAll = useCallback(async () => {
    const seq = ++latest.current;
    const { data, error: err } = await supabase
      .from('transactions')
      .select('*')
      .order('date', { ascending: false })
      .order('created_at', { ascending: false });
    // A slower, older request must not overwrite a newer one.
    if (seq !== latest.current) return;
    // Keep the last-known rows on failure rather than blanking the portfolio —
    // and always clear a stale error once a fetch succeeds.
    if (err) setError(err);
    else {
      setError(null);
      setTransactions(data || []);
      setSyncedAt(new Date());
    }
    setLoading(false);
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // Safety net for Realtime events missed while the tab was hidden or offline.
  useEffect(() => attachRefetchTriggers(fetchAll), [fetchAll]);

  useEffect(() => {
    if (!syncedAt) return;
    writeSnapshot(userId, {
      transactions: transactions.filter((t) => !isPending(t)),
      savedAt: new Date().toISOString(),
    });
  }, [transactions, syncedAt, userId]);

  useEffect(() => {
    // The demo keeps its data in this tab, so there is nothing to listen to.
    if (DEMO) {
      setSyncStatus('live');
      return undefined;
    }
    let connectedBefore = false;
    const channel = supabase
      .channel(`transactions-sync-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'transactions' },
        (payload) => {
          setTransactions((prev) => applyRealtimeEvent(prev, payload));
        }
      )
      .subscribe((status) => {
        setSyncStatus(syncStatusFromChannel(status));
        if (status === 'SUBSCRIBED') {
          // Changes made while the channel was down are never replayed.
          if (connectedBefore) fetchAll();
          connectedBefore = true;
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('Realtime channel status:', status);
        }
      });
    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchAll]);

  const addTransaction = useCallback(async (row) => {
    const tempId = `${TEMP}${Date.now()}`;
    setTransactions((prev) => insertSorted(prev, { ...row, id: tempId, created_at: new Date().toISOString() }));
    const { data, error: err } = await supabase.from('transactions').insert([row]).select().single();
    setTransactions((prev) => {
      const rest = prev.filter((t) => t.id !== tempId);
      // Upsert rather than swap: a realtime echo or a refetch may already have
      // delivered the real row, or already have dropped the temporary one.
      return err ? rest : applyRealtimeEvent(rest, { eventType: 'UPDATE', new: data });
    });
    if (err) throw err;
    return data;
  }, []);

  const updateTransaction = useCallback(async (id, row) => {
    let snapshot;
    setTransactions((prev) => {
      snapshot = prev.find((t) => t.id === id);
      return prev.map((t) => (t.id === id ? { ...t, ...row } : t)).sort(compareTx);
    });
    const { data, error: err } = await supabase.from('transactions').update(row).eq('id', id).select().single();
    if (err) {
      if (snapshot) setTransactions((prev) => prev.map((t) => (t.id === id ? snapshot : t)).sort(compareTx));
      throw err;
    }
    setTransactions((prev) => applyRealtimeEvent(prev, { eventType: 'UPDATE', new: data }));
    return data;
  }, []);

  const deleteTransaction = useCallback(async (id) => {
    let snapshot;
    setTransactions((prev) => {
      snapshot = prev.find((t) => t.id === id);
      return prev.filter((t) => t.id !== id);
    });
    const { error: err } = await supabase.from('transactions').delete().eq('id', id);
    if (err) {
      if (snapshot) setTransactions((prev) => applyRealtimeEvent(prev, { eventType: 'INSERT', new: snapshot }));
      throw err;
    }
  }, []);

  // One statement, so it is all or nothing — there is no partial import.
  const bulkInsert = useCallback(async (rows) => {
    const { data, error: err } = await supabase
      .from('transactions')
      // Without this, a column only some rows have is sent as null for the rest,
      // and a null id fails the whole import.
      .insert(rows, { defaultToNull: false })
      .select();
    if (err) throw err;
    await fetchAll();
    return data;
  }, [fetchAll]);

  const clearAll = useCallback(async () => {
    // PostgREST refuses an unfiltered delete; this filter matches every row.
    const { error: err } = await supabase
      .from('transactions')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');
    if (err) throw err;
    await fetchAll();
  }, [fetchAll]);

  return {
    transactions, loading, error, syncStatus, syncedAt, savedAt: cached?.savedAt ?? null,
    refetch: fetchAll, addTransaction, updateTransaction, deleteTransaction, bulkInsert, clearAll,
  };
}

export async function fetchArchive() {
  const { data, error } = await supabase
    .from('transactions_archive')
    .select('*')
    .order('deleted_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

// prices: { VOO: { price, previousClose, changePercent, marketDate }, ... }
export function useLivePrices(tickers, intervalMs = 60000, userId = null) {
  const [cached] = useState(() => readSnapshot(userId));
  const [prices, setPrices] = useState(cached?.prices ?? {});
  const [priceError, setPriceError] = useState(false);
  const [failedTickers, setFailedTickers] = useState([]);
  const [lastUpdated, setLastUpdated] = useState(
    cached?.pricedAt ? new Date(cached.pricedAt) : null
  );
  // True until the first fetch settles either way. "No price yet" and "the
  // price API is down" look identical in `prices`, but only the second one
  // should be reported to the user as an outage.
  const [pricesLoading, setPricesLoading] = useState(true);
  const lastKnown = useRef(cached?.prices ?? {});
  const tickerKey = tickers.join(',');

  const fetchPrices = useCallback(async () => {
    if (!tickerKey) { setPricesLoading(false); return; }
    try {
      const res = await fetch(`/api/prices?tickers=${encodeURIComponent(tickerKey)}`);
      // 207 means some tickers succeeded and others failed — still parse the body.
      if (!res.ok && res.status !== 207) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      const fresh = body?.prices || {};
      const errors = Array.isArray(body?.errors) ? body.errors : [];
      lastKnown.current = { ...lastKnown.current, ...fresh };
      setPrices({ ...lastKnown.current });
      setFailedTickers(errors);
      setPriceError(errors.length > 0);
      const now = new Date();
      setLastUpdated(now);
      if (userId) writeSnapshot(userId, { prices: lastKnown.current, pricedAt: now.toISOString() });
    } catch {
      setPriceError(true);
      setFailedTickers(tickerKey.split(','));
    } finally {
      setPricesLoading(false);
    }
  }, [tickerKey, userId]);

  useEffect(() => {
    fetchPrices();
    // No point spending battery and function calls on a tab nobody is looking
    // at; it catches up the moment it is visible again.
    const id = setInterval(() => {
      if (document.visibilityState !== 'hidden') fetchPrices();
    }, intervalMs);
    const detach = attachRefetchTriggers(fetchPrices);
    return () => { clearInterval(id); detach(); };
  }, [fetchPrices, intervalMs]);

  // Plain prices for FIFO engine: { VOO: 678.04 }
  const plainPrices = useMemo(
    () => Object.fromEntries(
      Object.entries(prices).map(([k, v]) => [k, typeof v === 'object' ? (v.price ?? 0) : v])
    ),
    [prices]
  );

  return { prices, plainPrices, priceError, failedTickers, lastUpdated, pricesLoading };
}

const HISTORY_MAX_AGE = 15 * 60 * 1000;

async function fetchHistory(ticker, fromDate) {
  try {
    const r = await fetch(
      `/api/history?ticker=${encodeURIComponent(ticker)}&from=${encodeURIComponent(fromDate)}`,
    );
    const body = await r.json();
    const history = Array.isArray(body?.history) ? body.history : [];
    if (!r.ok || body?.error || !history.length) return { ticker, ok: false };
    return { ticker, ok: true, history, dividends: body.dividends || [], splits: body.splits || [] };
  } catch {
    return { ticker, ok: false };
  }
}

export function usePortfolioHistory(tickers, fromDate) {
  const [byTicker, setByTicker] = useState({});
  const [failedTickers, setFailedTickers] = useState([]);
  const [settledKey, setSettledKey] = useState(null);
  const [refreshCount, setRefreshCount] = useState(0);
  const fetchedAt = useRef(0);
  const key = tickers.length && fromDate ? `${tickers.join(',')}@${fromDate}` : '';

  useEffect(() => {
    if (!key) return undefined;
    let current = true;
    const [list, from] = key.split('@');
    Promise.all(list.split(',').map((t) => fetchHistory(t, from))).then((results) => {
      if (!current) return;
      fetchedAt.current = Date.now();
      // Keep an earlier good answer for a ticker whose refresh failed.
      setByTicker((prev) => Object.fromEntries(
        results.map((r) => [r.ticker, r.ok ? r : prev[r.ticker]]).filter(([, r]) => r)
      ));
      setFailedTickers(results.filter((r) => !r.ok).map((r) => r.ticker));
      setSettledKey(key);
    });
    return () => { current = false; };
  }, [key, refreshCount]);

  // An installed app can stay open for days; today's bar should not.
  useEffect(() => attachRefetchTriggers(() => {
    if (Date.now() - fetchedAt.current > HISTORY_MAX_AGE) setRefreshCount((n) => n + 1);
  }), []);

  const pick = (field) => Object.fromEntries(Object.entries(byTicker).map(([t, r]) => [t, r[field]]));
  const { historyByTicker, dividendsByTicker, splitsByTicker } = useMemo(() => ({
    historyByTicker: pick('history'),
    dividendsByTicker: pick('dividends'),
    splitsByTicker: pick('splits'),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [byTicker]);

  return {
    historyByTicker, dividendsByTicker, splitsByTicker, failedTickers,
    // Only the very first load is a loading state. Adding a trade in a new
    // ticker refetches, but should not blank a chart that is already drawn.
    loading: Boolean(key) && settledKey === null,
    settled: settledKey === key,
  };
}
