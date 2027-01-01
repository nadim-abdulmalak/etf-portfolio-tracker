import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine, ResponsiveContainer,
} from 'recharts';
import {
  ChartTooltip, Figures, Notice, PageHeader, Panel, Ticker, axisTick, barCursor, crosshair, gainColor, gridStroke,
} from '@/components/common';
import { BENCHMARK, usePortfolio } from '@/lib/portfolio';
import { monthlyNetInvested, normalizePerformance } from '@/lib/performance';
import { localDate } from '@/lib/ledger';
import { INK, tickerColors } from '@/lib/colors';
import { fmt$, fmtAxis$, fmtDate, fmtGain, fmtMonth, fmtPct, fmtShares } from '@/lib/format';
import { cn } from '@/lib/utils';

const num = 'text-right whitespace-nowrap';
const legendText = (name) => <span className="text-xs text-muted-foreground">{name}</span>;

// One scale for every bar across both lists, so their lengths compare.
function LotList({ rows, title, description, scale, colors }) {
  return (
    <Panel title={title} description={description}>
      <ul className="-my-3 divide-y">
        {rows.map((r, i) => (
          <li key={i} className="py-3">
            <div className="flex items-center justify-between gap-4">
              <p className="flex items-center gap-3">
                <Ticker etf={r.etf} color={colors[r.etf]} />
                <span className="text-sm text-muted-foreground">{fmtDate(r.date)}</span>
              </p>
              <p className={cn('font-semibold', gainColor(r.returnPct))}>{fmtPct(r.returnPct)}</p>
            </div>
            <div aria-hidden className="mt-2 h-1.5 rounded-full bg-muted">
              <div
                className={cn('h-full rounded-full', r.returnPct < 0 ? 'bg-loss' : 'bg-gain')}
                style={{ width: `${Math.max(1.5, (Math.abs(r.returnPct) / scale) * 100)}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {fmtShares(r.shares)} at {fmt$(r.buyPrice)}, now worth {fmt$(r.currentValue)}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default function Analytics() {
  const {
    transactions, adjusted, loading, historyLoading, historyFailed, historyByTicker, portfolio, stats,
    unpriced, dividends, unavailable,
  } = usePortfolio();

  const [allDividends, setAllDividends] = useState(false);

  const colors = useMemo(() => ({ ...tickerColors(transactions), [BENCHMARK]: INK }), [transactions]);
  const { data: normalized, tickers } = useMemo(
    () => normalizePerformance(adjusted, historyByTicker, BENCHMARK),
    [adjusted, historyByTicker]
  );
  const monthly = useMemo(() => monthlyNetInvested(transactions, localDate()), [transactions]);

  const gainsByYear = useMemo(() => {
    const byYear = {};
    for (const e of portfolio?.realizedEvents ?? []) {
      const year = e.date.slice(0, 4);
      byYear[year] ??= { year };
      byYear[year][e.etf] = Math.round(((byYear[year][e.etf] ?? 0) + e.pl) * 100) / 100;
    }
    return Object.values(byYear).sort((a, b) => a.year.localeCompare(b.year));
  }, [portfolio]);
  const realizedEtfs = [...new Set((portfolio?.realizedEvents ?? []).map((e) => e.etf))];

  // Best / worst open lots by unrealized return %
  const lots = useMemo(() => {
    // An unpriced ticker would rank as a uniform -100% and crowd out the
    // genuine worst performers. Leave it out until a price arrives.
    return Object.entries(portfolio?.positions ?? {})
      .filter(([etf]) => !unpriced.includes(etf))
      .flatMap(([etf, pos]) => pos.lots.map((lot) => ({
        etf,
        date: lot.date,
        buyPrice: lot.buyPrice,
        shares: lot.remainingQty,
        currentValue: lot.remainingQty * pos.currentPrice,
        returnPct: (pos.currentPrice / lot.buyPrice - 1) * 100,
      })))
      .sort((a, b) => b.returnPct - a.returnPct);
  }, [portfolio, unpriced]);

  const busy = loading || historyLoading;

  if (!busy && !transactions.length) {
    return (
      <div className="space-y-6">
        <PageHeader title="Analytics" />
        <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
          {unavailable ? 'Unavailable while the database is unreachable.' : 'Analytics appear once there is a transaction to analyse.'}
        </p>
      </div>
    );
  }

  const best = lots.slice(0, 5);
  // Never the same purchase in both lists.
  const weakest = lots.length > 5 ? lots.slice(Math.max(5, lots.length - 5)).reverse() : [];
  const lotScale = Math.max(...[...best, ...weakest].map((l) => Math.abs(l.returnPct)), 1);
  const chartHeight = 240;

  return (
    <div className="space-y-6">
      <PageHeader title="Analytics" />

      {historyFailed.length > 0 && (
        <Notice>
          Historical prices unavailable for {historyFailed.join(', ')} — returns can't be
          calculated, and the performance chart may be incomplete.
        </Notice>
      )}

      {busy ? <Skeleton className="h-32 w-full rounded-xl" /> : (
        <Figures
          items={[
            {
              label: 'Annual return',
              value: stats?.annual == null ? '—' : fmtPct(stats.annual),
              tone: stats?.annual == null ? '' : gainColor(stats.annual),
              detail: stats && stats.annual == null ? 'needs 90 days of history' : 'per year on your money, before dividends',
            },
            {
              label: `Versus ${BENCHMARK}`,
              value: stats?.ahead == null ? '—' : fmtGain(stats.ahead),
              tone: stats?.ahead == null ? '' : gainColor(stats.ahead),
              detail: stats?.ahead == null
                ? 'same deposits, same days'
                : `the same deposits in ${BENCHMARK} would be ${fmt$(stats.benchmark)}`,
            },
            {
              label: 'Biggest drop',
              value: stats ? fmtPct(stats.drawdown.pct).replace('+', '') : '—',
              detail: stats?.drawdown.from ? `${fmtDate(stats.drawdown.from)} to ${fmtDate(stats.drawdown.to)}` : 'from a previous high',
            },
            {
              label: 'Dividends (estimated)',
              value: stats ? fmt$(dividends.total) : '—',
              detail: 'before tax, not counted in any P/L',
            },
          ]}
        />
      )}

      <Panel
        title="Performance by ticker"
        description={`Price indexed to 100 on the day you first bought each one. ${BENCHMARK} starts with your first purchase.`}
      >
        {busy ? <Skeleton className="h-80 w-full" /> : (
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={normalized} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={gridStroke} vertical={false} />
              <XAxis dataKey="date" tick={axisTick} tickFormatter={fmtMonth} minTickGap={48} tickLine={false} axisLine={{ stroke: gridStroke }} tickMargin={8} />
              <YAxis tick={axisTick} width={36} domain={['auto', 'auto']} axisLine={false} tickLine={false} />
              <Tooltip cursor={crosshair} content={<ChartTooltip title={fmtDate} format={(v) => v.toFixed(1)} />} isAnimationActive={false} />
              <Legend formatter={legendText} iconType="plainline" wrapperStyle={{ paddingTop: 12 }} />
              {/* The benchmark goes on top: a dashed line can share the space with
                  a holding that tracks it, a solid one would hide it. */}
              {[...tickers].sort((a, b) => (a === BENCHMARK) - (b === BENCHMARK)).map((etf) => (
                <Line
                  key={etf}
                  type="linear"
                  dataKey={etf}
                  stroke={colors[etf]}
                  dot={false}
                  strokeWidth={etf === BENCHMARK ? 1.5 : 2}
                  strokeDasharray={etf === BENCHMARK ? '4 4' : undefined}
                  connectNulls
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        {monthly.length > 0 && (
          <Panel
            title="Net invested per month"
            description={`${fmt$(monthly.reduce((s, m) => s + m.net, 0) / monthly.length)} a month on average`}
          >
            <ResponsiveContainer width="100%" height={chartHeight}>
              <BarChart data={monthly} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={gridStroke} vertical={false} />
                <XAxis dataKey="month" tick={axisTick} tickFormatter={fmtMonth} minTickGap={16} tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis tick={axisTick} tickFormatter={fmtAxis$} width={64} axisLine={false} tickLine={false} />
                <Tooltip cursor={barCursor} content={<ChartTooltip title={fmtMonth} format={fmt$} />} isAnimationActive={false} />
                <ReferenceLine y={0} stroke={gridStroke} />
                <Bar dataKey="net" name="Net invested" fill={INK} fillOpacity={0.75} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </Panel>
        )}

        {gainsByYear.length > 0 && (
          <Panel title="Realized gains by year" description="Profit locked in by selling, oldest shares first">
            <ResponsiveContainer width="100%" height={chartHeight}>
              <BarChart data={gainsByYear} barGap={2} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={gridStroke} vertical={false} />
                <XAxis dataKey="year" tick={axisTick} tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis tick={axisTick} tickFormatter={fmtAxis$} width={64} axisLine={false} tickLine={false} />
                <Tooltip cursor={barCursor} content={<ChartTooltip format={fmtGain} />} isAnimationActive={false} />
                <Legend formatter={legendText} iconSize={8} wrapperStyle={{ paddingTop: 12 }} />
                <ReferenceLine y={0} stroke={gridStroke} />
                {realizedEtfs.map((etf) => (
                  <Bar key={etf} dataKey={etf} fill={colors[etf]} barSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </Panel>
        )}
      </div>

      {best.length > 0 && (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          <LotList rows={best} title={weakest.length ? 'Best purchases' : 'Purchases by return'} description="Highest return first, among the shares you still hold" scale={lotScale} colors={colors} />
          {weakest.length > 0 && <LotList rows={weakest} title="Weakest purchases" description="Lowest return, drawn to the same scale" scale={lotScale} colors={colors} />}
        </div>
      )}

      {dividends.events.length > 0 && (
        <Panel
          title="Estimated dividends"
          description="Shares you held going into each ex-dividend date, times the published amount. What reached your account will be lower if tax was withheld."
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-0">Ex-date</TableHead>
                <TableHead>ETF</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Shares</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Per share</TableHead>
                <TableHead className="pr-0 text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {dividends.events.slice(0, allDividends ? undefined : 5).map((e) => (
                <TableRow key={e.etf + e.date}>
                  <TableCell className="whitespace-nowrap pl-0">
                    {fmtDate(e.date)}
                    <span className="mt-0.5 block text-xs text-muted-foreground sm:hidden">{fmtShares(e.shares)} at ${e.perShare.toFixed(3)}</span>
                  </TableCell>
                  <TableCell><Ticker etf={e.etf} color={colors[e.etf]} /></TableCell>
                  <TableCell className={cn(num, 'hidden sm:table-cell')}>{fmtShares(e.shares)}</TableCell>
                  <TableCell className={cn(num, 'hidden sm:table-cell')}>${e.perShare.toFixed(3)}</TableCell>
                  <TableCell className={cn(num, 'pr-0 font-medium')}>{fmt$(e.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {dividends.events.length > 5 && (
            <Button variant="ghost" size="sm" className="-ml-3 mt-2" onClick={() => setAllDividends((v) => !v)}>
              {allDividends ? 'Show fewer' : `Show all ${dividends.events.length}`}
            </Button>
          )}
        </Panel>
      )}
    </div>
  );
}
