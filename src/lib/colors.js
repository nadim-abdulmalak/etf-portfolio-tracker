import { firstBuys } from './performance';

// Checked for colour-blind separation and contrast against this app's
// background. The ORDER is part of what was checked — neighbours are the pairs
// most likely to sit side by side — so append rather than reshuffle.
// The values, one set per theme, are in index.css.
const SLOTS = [1, 2, 3, 4, 5, 6, 7].map((n) => `var(--series-${n})`);
const FIXED = { VOO: SLOTS[0], QQQ: SLOTS[1], VIG: SLOTS[2] };
export const NEUTRAL = 'hsl(var(--muted-foreground))';
// The portfolio as a whole is no one holding, so it never borrows a ticker's colour.
export const INK = 'hsl(var(--foreground))';
export const GAIN = 'hsl(var(--gain))';
export const LOSS = 'hsl(var(--loss))';

/**
 * A colour per ticker, by order of first purchase — so a ticker keeps its colour
 * on every chart, and buying something new never repaints the others. Beyond
 * seven they go neutral rather than reuse a colour that already means something.
 */
export function tickerColors(transactions) {
  const colors = { ...FIXED };
  let next = Object.keys(FIXED).length;
  Object.entries(firstBuys(transactions))
    .sort(([a, x], [b, y]) => x.localeCompare(y) || a.localeCompare(b))
    .forEach(([etf]) => {
      if (!colors[etf]) colors[etf] = SLOTS[next++] ?? NEUTRAL;
    });
  return colors;
}
