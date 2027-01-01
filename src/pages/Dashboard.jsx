import { memo, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus } from 'lucide-react';
import {
  AreaChart, Area, CartesianGrid, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { Figures, Notice, Panel, Ticker, axisTick, crosshair, gainColor, gridStroke } from '@/components/common';
import { BENCHMARK, usePortfolio } from '@/lib/portfolio';
import { periodChange } from '@/lib/performance';
import { localDate } from '@/lib/ledger';
import { GAIN, LOSS, NEUTRAL, tickerColors } from '@/lib/colors';
import { fmt$, fmtAxis$, fmtDate, fmtDay, fmtGain, fmtMonth, fmtPct, fmtShares } from '@/lib/format';
import { cn } from '@/lib/utils';

const daysAgo = (n) => () => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDate(d);
};

const RANGES = [
  { value: '1M', label: '1M', from: daysAgo(30), phrase: 'over the past month' },
  { value: '3M', label: '3M', from: daysAgo(90), phrase: 'over the past 3 months' },
  { value: '6M', label: '6M', from: daysAgo(180), phrase: 'over the past 6 months' },
  { value: 'YTD', label: 'YTD', from: () => `${new Date().getFullYear()}-01-01`, phrase: 'this year' },
  { value: '1Y', label: '1Y', from: daysAgo(365), phrase: 'over the past year' },
  { value: 'All', label: 'All', from: null, phrase: 'since the first purchase' },
];

// The headline above the chart shows the value under the pointer, so the
// tooltip only has to say which day that is. Reporting from here rather than
// from mouse events covers touch and the arrow keys as well.
function ScrubLabel({ active, payload, onScrub }) {
  const point = active && payload?.length ? payload[0].payload : null;
  useEffect(() => { onScrub(point); }, [point, onScrub]);
  if (!point) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-xl">
      <p className="font-medium">{fmtDate(point.date)}</p>
      <p className="mt-0.5 text-muted-foreground">{fmt$(point.invested)} invested</p>
    </div>
  );
}

// Memoised because the headline re-renders the page on every pointer move.
const ValueChart = memo(function ValueChart({ data, color, onScrub }) {
  const last = data.at(-1);
  const spansYears = data[0].date.slice(0, 4) !== last.date.slice(0, 4);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={gridStroke} vertical={false} />
        <XAxis dataKey="date" tick={axisTick} tickFormatter={spansYears ? fmtMonth : fmtDay} minTickGap={56} tickLine={false} axisLine={{ stroke: gridStroke }} tickMargin={8} />
        <YAxis tick={axisTick} tickFormatter={fmtAxis$} width={64} axisLine={false} tickLine={false} />
        <Tooltip cursor={crosshair} content={<ScrubLabel onScrub={onScrub} />} isAnimationActive={false} />
        <Area type="linear" dataKey="value" name="Value" stroke={color} fill={color} fillOpacity={0.1} strokeWidth={2} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: 'hsl(var(--background))' }} isAnimationActive={false} />
        <Area type="stepAfter" dataKey="invested" name="Invested" stroke={NEUTRAL} fill="none" strokeWidth={1.5} strokeDasharray="4 4" dot={false} activeDot={false} isAnimationActive={false} />
        <ReferenceDot x={last.date} y={last.value} r={4} fill={color} stroke="hsl(var(--background))" strokeWidth={2} />
      </AreaChart>
    </ResponsiveContainer>
  );
});

function MoreLink({ to, children }) {
  return (
    <Link to={to} className="focus-ring group -my-2 inline-flex min-h-[2.75rem] items-center gap-1 rounded-sm text-sm font-medium text-muted-foreground transition-colors hover:text-foreground md:min-h-0 md:py-2">
      {children}
      <ArrowRight aria-hidden className="h-4 w-4" />
    </Link>
  );
}

function Holdings({ holdings, missing, total, colors }) {
  return (
    <Panel title="Holdings" action={<MoreLink to="/positions">All positions</MoreLink>}>
      <ul className="-my-3 divide-y">
        {holdings.map(([etf, p]) => {
          // The engine values an unpriced holding at 0; show nothing instead.
          const stale = missing.has(etf);
          const weight = !missing.size && total > 0 ? (p.currentValue / total) * 100 : null;
          return (
            <li key={etf} className="py-3.5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <Ticker etf={etf} color={colors[etf]} />
                  <p className="mt-1 text-sm text-muted-foreground">{fmtShares(p.sharesHeld)} shares</p>
                </div>
                <div className="text-right">
                  <p className="font-semibold">{stale ? '—' : fmt$(p.currentValue)}</p>
                  {!stale && (
                    <p className={cn('mt-1 text-sm', gainColor(p.unrealizedPL))}>
                      {fmtGain(p.unrealizedPL)} ({fmtPct(p.unrealizedPLPct)})
                    </p>
                  )}
                </div>
              </div>
              {weight !== null && holdings.length > 1 && (
                <div className="mt-3 flex items-center gap-3 text-xs text-muted-foreground">
                  <div aria-hidden className="h-1.5 flex-1 rounded-full bg-muted">
                    <div className="h-full rounded-full" style={{ width: `${weight}%`, background: colors[etf] }} />
                  </div>
                  {weight.toFixed(1)}% of portfolio
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Performance({ stats }) {
  const { annual, ahead, benchmark, drawdown } = stats;
  const rows = [
    annual !== null && { label: 'Annual return', detail: 'on your money, before dividends', value: fmtPct(annual), tone: gainColor(annual) },
    ahead !== null && {
      label: `${ahead < 0 ? 'Behind' : 'Ahead of'} ${BENCHMARK}`,
      detail: `the same deposits would be ${fmt$(benchmark)}`,
      value: fmtGain(ahead),
      tone: gainColor(ahead),
    },
    drawdown.from && {
      label: 'Biggest drop',
      detail: `${fmtDate(drawdown.from)} to ${fmtDate(drawdown.to)}`,
      value: fmtPct(drawdown.pct),
    },
  ].filter(Boolean);
  if (!rows.length) return null;
  return (
    <Panel title="Performance" action={<MoreLink to="/analytics">Analytics</MoreLink>}>
      <dl className="-my-3 divide-y">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-4 py-3">
            <dt>
              {r.label}
              <span className="mt-0.5 block text-sm text-muted-foreground">{r.detail}</span>
            </dt>
            <dd className={cn('text-lg font-semibold', r.tone)}>{r.value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function RecentActivity({ transactions, colors }) {
  return (
    <Panel title="Recent activity" action={<MoreLink to="/transactions">All transactions</MoreLink>}>
      <ul className="-my-3 divide-y">
        {transactions.slice(0, 5).map((t) => {
          const qty = parseFloat(t.quantity);
          const price = parseFloat(t.price);
          return (
            <li key={t.id} className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2">
                  <span className="text-muted-foreground">{qty < 0 ? 'Sold' : 'Bought'}</span>
                  <Ticker etf={t.etf} color={colors[t.etf]} />
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {fmtShares(Math.abs(qty))} at {fmt$(price)}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-medium">{fmt$(Math.abs(qty * price))}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{fmtDate(t.date)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export default function Dashboard() {
  const {
    transactions, loading, pricesLoading, portfolio, series, stats, today, unpriced, unavailable, noFigures,
    historyLoading, historyFailed,
  } = usePortfolio();
  const [range, setRange] = useState('All');
  const [scrub, setScrub] = useState(null);

  const { from, phrase } = RANGES.find((r) => r.value === range);
  const chartData = useMemo(() => {
    const start = from?.();
    return start ? series.filter((d) => d.date >= start) : series;
  }, [series, from]);
  // A range reaching back past the first purchase is the whole history.
  const change = useMemo(
    () => periodChange(chartData, { whole: chartData.length === series.length }),
    [chartData, series]
  );
  const colors = useMemo(() => tickerColors(transactions), [transactions]);
  const missing = useMemo(() => new Set(unpriced), [unpriced]);
  const holdings = useMemo(
    () => Object.entries(portfolio?.positions ?? {})
      .filter(([, p]) => p.sharesHeld > 0)
      .sort(([a, x], [b, y]) => y.currentValue - x.currentValue || a.localeCompare(b)),
    [portfolio]
  );

  const s = portfolio?.summary;
  // An unpriced holding is valued at 0 by the FIFO engine, so anything derived
  // from a live price is a fabrication while the price API is down.
  // Transaction-derived figures stay trustworthy.
  const pricesUnavailable = unpriced.length > 0;
  const noPriced = noFigures || pricesUnavailable;

  if (!loading && !unavailable && !transactions.length) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="sr-only">Dashboard</h1>
        <h2 className="text-2xl font-semibold tracking-tight">Add your first trade</h2>
        <p className="mt-2 text-muted-foreground">
          Your value, returns and history are worked out from what you bought and sold. Enter a trade, or import a CSV or backup file.
        </p>
        <Button asChild className="mt-6"><Link to="/transactions">Go to Transactions</Link></Button>
      </div>
    );
  }

  const hasChart = !loading && !historyLoading && chartData.length >= 2;

  return (
    <>
    <h1 className="sr-only">Dashboard</h1>
    <div className="space-y-6 md:space-y-8">
      {!unavailable && !pricesLoading && pricesUnavailable && (
        <Notice>
          No live price for {unpriced.join(', ')} — current value and total P/L are
          unavailable. Realized P/L and Net Cash Deployed come from your transaction
          log and are unaffected.
        </Notice>
      )}

      {historyFailed.length > 0 && (
        <Notice>
          Historical prices unavailable for {historyFailed.join(', ')} — the chart values
          {' '}{historyFailed.length > 1 ? 'them' : 'it'} at the last known price.
        </Notice>
      )}

      <section aria-label="Summary" className="space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">
              {scrub ? `Value on ${fmtDate(scrub.date)}` : 'Portfolio value'}
            </p>
            {loading ? <Skeleton className="mt-2 h-12 w-56 md:h-14" /> : (
              <p className="mt-1 text-[2.75rem] font-semibold leading-none tracking-tight md:text-6xl">
                {scrub ? fmt$(scrub.value) : noPriced ? '—' : fmt$(s?.totalValue)}
              </p>
            )}
            {/* Always one line tall, so scrubbing never moves the chart. */}
            <p className="mt-3 min-h-[1.5rem] text-muted-foreground">
              {scrub ? (
                <>
                  <span className={cn('font-medium', gainColor(scrub.value - scrub.invested))}>{fmtGain(scrub.value - scrub.invested)}</span>
                  {' '}{scrub.value < scrub.invested ? 'loss' : 'profit'} by then
                </>
              ) : !noPriced && today && (
                <>
                  <span className={cn('font-medium', gainColor(today.change))}>{fmtGain(today.change)} ({fmtPct(today.pct)})</span>{' '}
                  {today.marketDate && today.marketDate !== localDate() ? `on ${fmtDay(today.marketDate)}` : 'today'}
                </>
              )}
            </p>
          </div>
          <Button asChild>
            <Link to="/transactions?add=1"><Plus /><span>Add <span className="max-sm:sr-only">transaction</span></span></Link>
          </Button>
        </div>

        <div>
          <div className="h-[260px] md:h-[340px]">
            {loading || historyLoading ? (
              <Skeleton className="h-full w-full" />
            ) : hasChart ? (
              <ValueChart data={chartData} color={change?.gain < 0 ? LOSS : GAIN} onScrub={setScrub} />
            ) : (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">
                {unavailable || !series.length ? 'No price history to draw right now.' : 'Not enough trading days in this range yet.'}
              </div>
            )}
          </div>
          <div className="mt-4 flex flex-col gap-4 md:flex-row-reverse md:items-center md:justify-between">
            <Segmented
              aria-label="Chart range"
              value={range}
              onChange={(r) => { setRange(r); setScrub(null); }}
              options={RANGES}
              itemClassName="max-md:px-1"
            />
            <div className="text-sm text-muted-foreground">
              {change && (
                <p>
                  <span className={cn('font-medium', gainColor(change.gain))}>{fmtGain(change.gain)}</span> {phrase}.
                  {/* Not a percentage of that dollar figure: most of the money
                      arrived later and has had less time to grow. */}
                  {' '}The investments themselves returned{' '}
                  <span className={cn('font-medium', gainColor(change.pct))}>{fmtPct(change.pct)}</span>.
                </p>
              )}
              <p className="mt-1.5 flex gap-4 text-xs">
                <span className="flex items-center gap-1.5"><span aria-hidden className={cn('h-0.5 w-4 rounded', change?.gain < 0 ? 'bg-loss' : 'bg-gain')} /> Value</span>
                <span className="flex items-center gap-1.5"><span aria-hidden className="w-4 border-t-2 border-dashed border-muted-foreground" /> Invested</span>
              </p>
            </div>
          </div>
        </div>

        {loading ? <Skeleton className="h-28 w-full rounded-xl" /> : (
          <Figures
            items={[
              {
                label: 'Total P/L',
                value: noPriced ? '—' : fmt$(s?.totalPL),
                tone: noPriced ? '' : gainColor(s?.totalPL ?? 0),
                detail: !noPriced && s?.totalPLPct != null && <><span>{fmtPct(s.totalPLPct)}</span> of net cash deployed</>,
              },
              {
                label: 'Realized P/L',
                value: noFigures ? '—' : fmt$(s?.realizedPL),
                tone: noFigures ? '' : gainColor(s?.realizedPL ?? 0),
                detail: 'from completed sales',
              },
              {
                label: 'Net cash deployed',
                value: noFigures ? '—' : fmt$(s?.netCashDeployed),
                detail: 'buys minus sale proceeds',
              },
            ]}
          />
        )}
      </section>

      {!loading && transactions.length > 0 && (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          <div className="space-y-6">
            {holdings.length > 0 && <Holdings holdings={holdings} missing={missing} total={s?.totalValue ?? 0} colors={colors} />}
            {stats && <Performance stats={stats} />}
          </div>
          <RecentActivity transactions={transactions} colors={colors} />
        </div>
      )}
    </div>
    </>
  );
}
