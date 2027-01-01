import { byTradeOrder } from './fifo';

/**
 * Reconstructs daily portfolio value from first transaction date to today.
 *
 * @param {Array} transactions
 * @param {Object} priceHistories  { ETF: [{ date: "YYYY-MM-DD", close: number }] }
 * @returns {Array} [{ date, value, invested, inflow, outflow }] weekdays with
 *   price data, sorted ASC. inflow/outflow are the money moved since the
 *   previous point, so a weekend trade lands on the next trading day.
 */
export function buildPortfolioHistory(transactions, priceHistories) {
  if (!transactions.length) return [];

  const priceLookup = {};
  for (const [etf, history] of Object.entries(priceHistories)) {
    priceLookup[etf] = {};
    for (const { date, close } of history) {
      priceLookup[etf][date] = close;
    }
  }

  const sorted = [...transactions].sort(byTradeOrder);

  const firstDate = new Date(sorted[0].date + 'T00:00:00Z');
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const sharesHeld = {};
  // Last price seen per ticker. One ticker missing a close on a day the others
  // traded used to be valued at zero, drawing a cliff that never happened. A
  // trade seeds it, so a ticker with no history at all sits at its cost.
  const lastPrice = {};
  let cumulativeInvested = 0;
  let inflow = 0;
  let outflow = 0;
  let txIdx = 0;
  const result = [];

  for (let d = new Date(firstDate); d <= today; d.setUTCDate(d.getUTCDate() + 1)) {
    const dateStr = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay();

    while (txIdx < sorted.length && sorted[txIdx].date <= dateStr) {
      const tx = sorted[txIdx];
      const etf = tx.etf;
      const qty = parseFloat(tx.quantity);
      const px = parseFloat(tx.price);

      if (!sharesHeld[etf]) sharesHeld[etf] = 0;

      if (qty > 0) {
        sharesHeld[etf] += qty;
        cumulativeInvested += qty * px;
        inflow += qty * px;
      } else {
        sharesHeld[etf] = Math.max(0, sharesHeld[etf] + qty);
        cumulativeInvested -= Math.abs(qty) * px;
        outflow += Math.abs(qty) * px;
      }
      lastPrice[etf] = px;
      txIdx++;
    }

    if (dow === 0 || dow === 6) continue;

    const etfsHeld = Object.keys(sharesHeld).filter((e) => sharesHeld[e] > 1e-9);
    if (!etfsHeld.length) {
      // Close the series out at zero on the day everything was sold, so the
      // final sale counts toward returns instead of vanishing from the chart.
      if (outflow > 0 && result.length) {
        result.push({
          date: dateStr,
          value: 0,
          invested: Math.round(cumulativeInvested * 100) / 100,
          inflow,
          outflow,
        });
        inflow = 0;
        outflow = 0;
      }
      continue;
    }

    let value = 0;
    let hasAnyPrice = false;
    for (const etf of etfsHeld) {
      const close = priceLookup[etf]?.[dateStr];
      if (close !== undefined) {
        lastPrice[etf] = close;
        hasAnyPrice = true;
      }
      value += sharesHeld[etf] * lastPrice[etf];
    }

    if (hasAnyPrice && value > 0) {
      result.push({
        date: dateStr,
        value: Math.round(value * 100) / 100,
        invested: Math.round(cumulativeInvested * 100) / 100,
        inflow,
        outflow,
      });
      inflow = 0;
      outflow = 0;
    }
  }

  return result;
}
