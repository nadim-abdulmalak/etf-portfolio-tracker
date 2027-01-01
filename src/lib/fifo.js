/**
 * Pure FIFO portfolio computation engine.
 */

/**
 * Oldest first; within one day, buys before sells.
 *
 * Rows only carry a date, and created_at is when a row was typed in, not when
 * the trade happened — so entering a same-day sell before its buy used to throw
 * "position is short". Lots are consumed oldest-first either way, so putting
 * the day's buys first cannot change any result that was already valid.
 */
export function byTradeOrder(a, b) {
  const d = a.date.localeCompare(b.date);
  if (d !== 0) return d;
  const side = (parseFloat(a.quantity) < 0) - (parseFloat(b.quantity) < 0);
  return side !== 0 ? side : (a.created_at || '').localeCompare(b.created_at || '');
}

export function computePortfolio(transactions, livePrices) {
  const sorted = [...transactions].sort(byTradeOrder);

  const lots = {};
  const realized = {};
  const realizedEvents = [];

  for (const tx of sorted) {
    const etf = tx.etf;
    const qty = parseFloat(tx.quantity);
    const px = parseFloat(tx.price);

    if (!lots[etf]) lots[etf] = [];
    if (!realized[etf]) realized[etf] = { proceeds: 0, costBasis: 0 };

    if (qty > 0) {
      lots[etf].push({ date: tx.date, buyPrice: px, quantity: qty, remainingQty: qty });
    } else {
      let remaining = Math.abs(qty);
      const sellQty = remaining;
      const sellProceeds = sellQty * px;
      let sellCostBasis = 0;
      realized[etf].proceeds += sellProceeds;

      for (const lot of lots[etf]) {
        if (remaining <= 1e-9) break;
        if (lot.remainingQty <= 1e-9) continue;
        const consumed = Math.min(lot.remainingQty, remaining);
        const consumedCost = consumed * lot.buyPrice;
        realized[etf].costBasis += consumedCost;
        sellCostBasis += consumedCost;
        lot.remainingQty = Math.max(0, lot.remainingQty - consumed);
        remaining -= consumed;
      }

      if (remaining > 1e-6) {
        throw new Error(
          `Cannot sell ${sellQty} ${etf} on ${tx.date}: position is short by ${remaining.toFixed(4)} shares`
        );
      }

      realizedEvents.push({
        etf,
        date: tx.date,
        proceeds: r2(sellProceeds),
        costBasis: r2(sellCostBasis),
        pl: r2(sellProceeds - sellCostBasis),
      });
    }
  }

  const positions = {};
  for (const etf of Object.keys(lots)) {
    const activeLots = lots[etf].filter((l) => l.remainingQty > 1e-9);
    const sharesHeld = activeLots.reduce((s, l) => s + l.remainingQty, 0);
    const costBasis = activeLots.reduce((s, l) => s + l.remainingQty * l.buyPrice, 0);
    const avgCost = sharesHeld > 0 ? costBasis / sharesHeld : 0;
    const currentPrice = livePrices[etf] ?? 0;
    const currentValue = sharesHeld * currentPrice;
    const unrealizedPL = currentValue - costBasis;

    positions[etf] = {
      lots: activeLots,
      sharesHeld: r4(sharesHeld),
      avgCost: r2(avgCost),
      currentPrice,
      currentValue: r2(currentValue),
      unrealizedPL: r2(unrealizedPL),
      unrealizedPLPct: costBasis > 0 ? r2((unrealizedPL / costBasis) * 100) : 0,
      costBasis: r2(costBasis),
    };
  }

  const realizedOut = {};
  for (const etf of Object.keys(realized)) {
    if (realized[etf].proceeds > 0) {
      const { proceeds, costBasis } = realized[etf];
      const pl = proceeds - costBasis;
      realizedOut[etf] = {
        proceeds: r2(proceeds),
        costBasis: r2(costBasis),
        pl: r2(pl),
        plPct: costBasis > 0 ? r2((pl / costBasis) * 100) : 0,
      };
    }
  }

  const totalValue = Object.values(positions).reduce((s, p) => s + p.currentValue, 0);
  const totalCostBasis = Object.values(positions).reduce((s, p) => s + p.costBasis, 0);
  const unrealizedPL = totalValue - totalCostBasis;
  const realizedPL = Object.values(realizedOut).reduce((s, r) => s + r.pl, 0);

  const totalInvested = sorted
    .filter((tx) => parseFloat(tx.quantity) > 0)
    .reduce((s, tx) => s + parseFloat(tx.quantity) * parseFloat(tx.price), 0);

  const sellProceeds = Object.values(realizedOut).reduce((s, r) => s + r.proceeds, 0);

  const netCash = totalInvested - sellProceeds;
  const totalPL = unrealizedPL + realizedPL;

  return {
    positions,
    realized: realizedOut,
    realizedEvents,
    summary: {
      totalValue: r2(totalValue),
      totalCostBasis: r2(totalCostBasis),
      unrealizedPL: r2(unrealizedPL),
      unrealizedPLPct: totalCostBasis > 0 ? r2((unrealizedPL / totalCostBasis) * 100) : 0,
      realizedPL: r2(realizedPL),
      totalPL: r2(totalPL),
      // Against the money actually put in, so it covers the same realized +
      // unrealized gain as totalPL. Null once more has come out than went in,
      // where a percentage stops meaning anything.
      totalPLPct: netCash > 0 ? r2((totalPL / netCash) * 100) : null,
      netCashDeployed: r2(netCash),
      totalInvested: r2(totalInvested),
    },
  };
}

/**
 * Open-position tickers with no usable live price.
 *
 * computePortfolio falls back to a price of 0 for an unpriced ticker, which is
 * arithmetically convenient but reads as "this holding is worth nothing". Any
 * figure derived from a price must therefore be suppressed rather than shown
 * when this returns a non-empty list — see the price-independent/price-derived
 * split in Dashboard.
 *
 * Only tickers actually held matter: a fully sold-out position has no current
 * value to get wrong, and a tracked-but-unowned ticker never contributes.
 */
export function missingPriceTickers(portfolio, livePrices = {}) {
  if (!portfolio) return [];
  return Object.entries(portfolio.positions)
    .filter(([etf, p]) => p.sharesHeld > 0 && !(livePrices[etf] > 0))
    .map(([etf]) => etf)
    .sort();
}

/**
 * Dollar change since the previous close, per position and in total.
 * Shares bought during that same session only count from their purchase price.
 *
 * quotes: { VOO: { price, previousClose, marketDate } }
 * Returns null if any holding lacks a quote — a partial total would look whole.
 */
export function dayChange(portfolio, quotes = {}) {
  if (!portfolio) return null;
  const byTicker = {};
  let before = 0;
  let total = 0;
  let marketDate = null;
  for (const [etf, p] of Object.entries(portfolio.positions)) {
    if (!(p.sharesHeld > 0)) continue;
    const q = quotes[etf];
    if (!(q?.price > 0) || !(q?.previousClose > 0)) return null;
    let base = 0;
    let change = 0;
    for (const lot of p.lots) {
      const from = q.marketDate && lot.date === q.marketDate ? lot.buyPrice : q.previousClose;
      base += lot.remainingQty * from;
      change += lot.remainingQty * (q.price - from);
    }
    byTicker[etf] = { change: r2(change), pct: r2((change / base) * 100) };
    before += base;
    total += change;
    if (q.marketDate && (!marketDate || q.marketDate > marketDate)) marketDate = q.marketDate;
  }
  if (!(before > 0)) return null;
  return { change: r2(total), pct: r2((total / before) * 100), marketDate, byTicker };
}

const r2 = (n) => Math.round(n * 100) / 100;
const r4 = (n) => Math.round(n * 10000) / 10000;
