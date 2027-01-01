import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { PageHeader, Panel, Ticker, gainColor } from '@/components/common';
import { usePortfolio } from '@/lib/portfolio';
import { tickerColors } from '@/lib/colors';
import { fmt$, fmtDate, fmtGain, fmtPct, fmtShares } from '@/lib/format';
import { cn } from '@/lib/utils';

const num = 'text-right whitespace-nowrap';

function Lots({ lots, price }) {
  const known = price > 0;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-0">Bought</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Shares left</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Paid</TableHead>
          <TableHead className="text-right">P/L</TableHead>
          <TableHead className="pr-0 text-right">Return</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lots.map((l, i) => {
          const pl = l.remainingQty * (price - l.buyPrice);
          const tone = known && gainColor(pl);
          return (
            <TableRow key={i}>
              <TableCell className="whitespace-nowrap pl-0">
                {fmtDate(l.date)}
                {/* The two columns a phone has no room for. */}
                <span className="mt-0.5 block text-xs text-muted-foreground sm:hidden">
                  {fmtShares(l.remainingQty)} at {fmt$(l.buyPrice)}
                </span>
              </TableCell>
              <TableCell className={cn(num, 'hidden sm:table-cell')}>{fmtShares(l.remainingQty)}</TableCell>
              <TableCell className={cn(num, 'hidden sm:table-cell')}>{fmt$(l.buyPrice)}</TableCell>
              <TableCell className={cn(num, tone)}>{known ? fmtGain(pl) : '—'}</TableCell>
              <TableCell className={cn(num, 'pr-0', tone)}>{known ? fmtPct((price / l.buyPrice - 1) * 100) : '—'}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function Holding({ p, stale, day, color, weight, expanded, onToggle }) {
  const details = [
    { label: 'Shares', value: fmtShares(p.sharesHeld) },
    { label: 'Average cost', value: fmt$(p.avgCost) },
    { label: 'Live price', value: stale ? '—' : fmt$(p.currentPrice) },
    { label: 'Last session', value: day ? fmtGain(day.change) : '—', tone: day && gainColor(day.change) },
  ];
  return (
    <section aria-label={p.etf} className="rounded-xl border bg-card">
      <div className="px-4 pt-4 sm:px-6 sm:pt-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3><Ticker etf={p.etf} color={color} className="text-xl" /></h3>
            {weight !== null && <p className="mt-1 text-sm text-muted-foreground">{weight.toFixed(1)}% of portfolio</p>}
          </div>
          <div className="text-right">
            <p className="text-xl font-semibold tracking-tight sm:text-2xl">{stale ? '—' : fmt$(p.currentValue)}</p>
            {!stale && (
              <p className={cn('mt-1 text-sm font-medium', gainColor(p.unrealizedPL))}>
                {fmtGain(p.unrealizedPL)} ({fmtPct(p.unrealizedPLPct)})
              </p>
            )}
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-4">
          {details.map((d) => (
            <div key={d.label}>
              <dt className="text-xs text-muted-foreground">{d.label}</dt>
              <dd className={cn('mt-0.5 font-medium', d.tone)}>{d.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="focus-ring mt-4 flex h-12 w-full items-center justify-between rounded-b-xl border-t px-4 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground sm:px-6"
      >
        <span>{p.lots.length} {p.lots.length === 1 ? 'purchase' : 'purchases'} still held<span className="sr-only"> in {p.etf}</span></span>
        <ChevronDown aria-hidden className={cn('h-4 w-4 transition-transform duration-200 ease-out', expanded && 'rotate-180')} />
      </button>
      {expanded && <div className="border-t px-4 pb-2 sm:px-6"><Lots lots={p.lots} price={p.currentPrice} /></div>}
    </section>
  );
}

export default function Positions() {
  const { transactions, loading, portfolio, unpriced, today, unavailable, noFigures } = usePortfolio();
  const [openEtf, setOpenEtf] = useState(null);

  const colors = useMemo(() => tickerColors(transactions), [transactions]);
  const missing = useMemo(() => new Set(unpriced), [unpriced]);
  const total = portfolio?.summary.totalValue ?? 0;

  const openPositions = useMemo(() => {
    if (!portfolio) return [];
    return Object.entries(portfolio.positions)
      .filter(([, p]) => p.sharesHeld > 0)
      .map(([etf, p]) => ({ etf, ...p }))
      .sort((a, b) => b.currentValue - a.currentValue || a.etf.localeCompare(b.etf));
  }, [portfolio]);

  const realizedRows = useMemo(
    () => Object.entries(portfolio?.realized ?? {}).map(([etf, r]) => ({ etf, ...r })),
    [portfolio]
  );
  const realizedTotal = realizedRows.reduce(
    (s, r) => ({ proceeds: s.proceeds + r.proceeds, costBasis: s.costBasis + r.costBasis, pl: s.pl + r.pl }),
    { proceeds: 0, costBasis: 0, pl: 0 }
  );
  // Shares of a total that is missing a holding would all be wrong.
  const showWeights = !missing.size && total > 0 && openPositions.length > 1;

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Positions" />
        <Skeleton className="h-52 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Positions" />

      {showWeights && (
        <div className="flex h-3 gap-0.5" role="img" aria-label={openPositions.map((p) => `${p.etf} ${((p.currentValue / total) * 100).toFixed(1)}%`).join(', ')}>
          {openPositions.map((p) => (
            <div key={p.etf} className="first:rounded-l-full last:rounded-r-full" style={{ flexGrow: p.currentValue, flexBasis: 0, background: colors[p.etf] }} />
          ))}
        </div>
      )}

      <h2 className="sr-only">Open positions</h2>
      {openPositions.length === 0 ? (
        <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
          {unavailable ? 'Unavailable while the database is unreachable.' : noFigures ? 'Unavailable until the transaction above is fixed.' : 'Nothing held right now.'}
        </p>
      ) : (
        <div className="space-y-4">
          {openPositions.map((p) => (
            <Holding
              key={p.etf}
              p={p}
              // No live price means the engine valued this holding at 0 —
              // show nothing rather than a 100% loss.
              stale={missing.has(p.etf)}
              day={today?.byTicker[p.etf]}
              color={colors[p.etf]}
              weight={showWeights ? (p.currentValue / total) * 100 : null}
              expanded={openEtf === p.etf}
              onToggle={() => setOpenEtf((e) => (e === p.etf ? null : p.etf))}
            />
          ))}
        </div>
      )}

      {realizedRows.length > 0 && (
        <Panel title="Realized gains" description="Profit from shares you have already sold, oldest shares first.">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-0">ETF</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Cost</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Sold for</TableHead>
                <TableHead className="text-right">P/L</TableHead>
                <TableHead className="pr-0 text-right">Return</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...realizedRows, {
                etf: 'Total',
                ...realizedTotal,
                plPct: realizedTotal.costBasis > 0 ? (realizedTotal.pl / realizedTotal.costBasis) * 100 : 0,
              }].map((r, i) => (
                <TableRow key={r.etf} className={i === realizedRows.length ? 'font-semibold' : ''}>
                  <TableCell className="pl-0">
                    {i === realizedRows.length ? 'Total' : <Ticker etf={r.etf} color={colors[r.etf]} />}
                    <span className="mt-0.5 block text-xs font-normal text-muted-foreground sm:hidden">
                      {fmt$(r.costBasis)} sold for {fmt$(r.proceeds)}
                    </span>
                  </TableCell>
                  <TableCell className={cn(num, 'hidden sm:table-cell')}>{fmt$(r.costBasis)}</TableCell>
                  <TableCell className={cn(num, 'hidden sm:table-cell')}>{fmt$(r.proceeds)}</TableCell>
                  <TableCell className={cn(num, gainColor(r.pl))}>{fmtGain(r.pl)}</TableCell>
                  <TableCell className={cn(num, 'pr-0', gainColor(r.pl))}>{fmtPct(r.plPct)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
