import { createContext, useCallback, useContext, useMemo } from 'react';
import { useAuth } from './auth';
import { useLivePrices, usePortfolioHistory, useTransactions } from './data';
import { computePortfolio, dayChange, missingPriceTickers } from './fifo';
import { buildPortfolioHistory } from './history';
import { adjustForSplits, benchmarkValue, estimateDividends, maxDrawdown, moneyWeightedReturn } from './performance';

// One source of data for every page. Each page used to call useTransactions()
// for itself, which meant a refetch and a second realtime connection on every
// navigation, and separate error states — so Retry in the outage banner cleared
// the banner while the page underneath still held its own failed fetch.

export const BENCHMARK = 'SPY';

const PortfolioContext = createContext(null);

export function PortfolioProvider({ settings, onSettingsChange, children }) {
  const { user } = useAuth();
  const ledger = useTransactions(user?.id);
  const { transactions } = ledger;

  const ownTickers = useMemo(
    () => [...new Set(transactions.map((t) => t.etf))].sort(),
    [transactions]
  );
  const firstDate = useMemo(
    () => transactions.reduce((min, t) => (!min || t.date < min ? t.date : min), null),
    [transactions]
  );
  const priceTickers = useMemo(
    () => [...new Set([...settings.tickers, ...ownTickers])],
    [settings.tickers, ownTickers]
  );
  const historyTickers = useMemo(
    () => [...new Set([...ownTickers, BENCHMARK])],
    [ownTickers]
  );

  const live = useLivePrices(priceTickers, settings.refreshInterval, user?.id);
  const history = usePortfolioHistory(historyTickers, firstDate);
  const { historyByTicker, splitsByTicker, dividendsByTicker } = history;

  // Every calculation runs on this, never on the raw rows. The Transactions
  // page is the exception: it shows what was recorded.
  const prepare = useCallback(
    (rows) => adjustForSplits(rows, splitsByTicker, historyByTicker),
    [splitsByTicker, historyByTicker]
  );
  const adjusted = useMemo(() => prepare(transactions), [prepare, transactions]);

  // Deliberately NOT gated on prices being present. Realized P/L and Net Cash
  // Deployed are derived from the transaction log alone, so a dead price API
  // must not take them down with it.
  const { portfolio, ledgerError } = useMemo(() => {
    if (!adjusted.length) return { portfolio: null, ledgerError: null };
    try {
      return { portfolio: computePortfolio(adjusted, live.plainPrices), ledgerError: null };
    } catch (err) {
      return { portfolio: null, ledgerError: err.message };
    }
  }, [adjusted, live.plainPrices]);

  const series = useMemo(
    () => (portfolio ? buildPortfolioHistory(adjusted, historyByTicker) : []),
    [portfolio, adjusted, historyByTicker]
  );
  const unpriced = useMemo(
    () => missingPriceTickers(portfolio, live.plainPrices),
    [portfolio, live.plainPrices]
  );
  const today = useMemo(() => dayChange(portfolio, live.prices), [portfolio, live.prices]);
  const dividends = useMemo(
    () => estimateDividends(adjusted, dividendsByTicker),
    [adjusted, dividendsByTicker]
  );

  // These all depend on the daily series, so one missing ticker spoils them.
  const stats = useMemo(() => {
    if (!series.length || history.failedTickers.length) return null;
    const last = series.at(-1);
    const benchmark = benchmarkValue(series, historyByTicker[BENCHMARK]);
    return {
      annual: moneyWeightedReturn(adjusted, last.value, last.date),
      drawdown: maxDrawdown(series),
      benchmark,
      ahead: benchmark === null ? null : last.value - benchmark,
    };
  }, [series, history.failedTickers, historyByTicker, adjusted]);

  const value = {
    ...ledger,
    ...live,
    settings,
    onSettingsChange,
    ownTickers,
    adjusted,
    prepare,
    portfolio,
    // Until splits are known a perfectly good log can look oversold, so hold
    // the accusation back until the history request has settled.
    ledgerError: history.settled ? ledgerError : null,
    series,
    stats,
    unpriced,
    today,
    dividends,
    historyByTicker,
    historyLoading: history.loading,
    historyFailed: history.failedTickers,
    // With no transactions AND a fetch error, every figure would render as a
    // confident $0.00 — an outage must not be mistakable for a wiped portfolio.
    unavailable: Boolean(ledger.error) && !transactions.length,
    // Same rule for a log that can't be totalled: no figures beats zeros.
    noFigures: !portfolio && (Boolean(ledger.error) || transactions.length > 0),
    // Safe to back up or delete: the list on screen is the database's own.
    synced: Boolean(ledger.syncedAt) && !ledger.error,
  };

  return <PortfolioContext.Provider value={value}>{children}</PortfolioContext.Provider>;
}

export function usePortfolio() {
  const ctx = useContext(PortfolioContext);
  if (!ctx) throw new Error('usePortfolio must be used inside a PortfolioProvider');
  return ctx;
}
