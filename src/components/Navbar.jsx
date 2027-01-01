import { Link, useLocation } from 'react-router-dom';
import { ArrowLeftRight, ChartNoAxesCombined, House, Layers, Settings } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { gainColor } from '@/components/common';
import { usePortfolio } from '@/lib/portfolio';
import { fmt$, fmtPct, fmtWhen } from '@/lib/format';
import { cn } from '@/lib/utils';

export const LINKS = [
  { to: '/', label: 'Dashboard', icon: House },
  { to: '/positions', label: 'Positions', icon: Layers },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/analytics', label: 'Analytics', icon: ChartNoAxesCombined },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const SYNC = {
  live: { dot: 'bg-gain', label: 'Live', title: 'Realtime sync connected' },
  connecting: { dot: 'bg-muted-foreground', label: 'Connecting', title: 'Realtime sync connecting…' },
  error: { dot: 'bg-warn', label: 'Sync off', title: 'Realtime sync disconnected — data refreshes on tab focus' },
};

function Status({ priceError, lastUpdated, syncStatus }) {
  const sync = SYNC[syncStatus];
  return (
    <div className="flex items-center gap-3 whitespace-nowrap text-xs text-muted-foreground lg:flex-col lg:items-start lg:gap-1.5">
      {lastUpdated && (
        <span className="flex items-center gap-1.5">
          <span className={cn('h-1.5 w-1.5 rounded-full', priceError ? 'bg-warn' : 'bg-gain')} />
          Prices {fmtWhen(lastUpdated)}
        </span>
      )}
      <span className="flex items-center gap-1.5" title={sync?.title}>
        <span className={cn('h-1.5 w-1.5 rounded-full', sync?.dot)} />
        {sync?.label}
      </span>
    </div>
  );
}

function Watchlist({ tickers, prices, className }) {
  const rows = tickers.filter((t) => prices[t]?.price > 0);
  if (!rows.length) return null;
  return (
    <section aria-label="Watchlist" className={className}>
      <h2 className="hidden px-3 pb-2 text-xs font-medium text-muted-foreground lg:block">Watchlist</h2>
      <ul className="flex gap-5 overflow-x-auto [scrollbar-width:none] lg:block lg:overflow-visible">
        {rows.map((t) => {
          const { price, changePercent } = prices[t];
          return (
            <li key={t} className="flex shrink-0 items-baseline gap-2 text-sm lg:px-3 lg:py-1.5">
              <span className="font-semibold lg:flex-1">{t}</span>
              <span className="text-muted-foreground">{fmt$(price)}</span>
              {changePercent != null && (
                <span className={cn('lg:w-14 lg:text-right', gainColor(changePercent))}>{fmtPct(changePercent)}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * A sidebar on wide screens; on narrow ones a slim top bar plus tabs along the
 * bottom edge. Always the logo's dark navy, in both themes: iOS draws a white
 * status bar over the installed app and would vanish on a light header.
 */
export function Navbar() {
  const { prices, priceError, failedTickers, lastUpdated, syncStatus, settings } = usePortfolio();
  const { pathname } = useLocation();

  return (
    // No transform or backdrop-filter here: either would trap the fixed tab bar
    // inside this element.
    <header className="dark sticky top-0 z-40 border-b bg-[#0a131d] text-foreground safe-top lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-60 lg:flex-col lg:border-b-0 lg:border-r lg:px-3">
      <div className="flex h-14 items-center justify-between gap-4 safe-x [--safe-x-extra:1rem] lg:mb-3 lg:h-20 lg:[--safe-x-extra:0.75rem]">
        <Logo />
        <div className="lg:hidden"><Status priceError={priceError} lastUpdated={lastUpdated} syncStatus={syncStatus} /></div>
      </div>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t bg-[#0a131d] pb-[env(safe-area-inset-bottom)] lg:static lg:flex lg:flex-col lg:gap-1 lg:border-0 lg:p-0"
      >
        {LINKS.map(({ to, label, icon: Icon }) => {
          const current = pathname === to;
          return (
            <Link
              key={to}
              to={to}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'focus-ring relative flex h-16 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium transition-colors duration-150 lg:h-11 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-lg lg:px-3 lg:text-sm',
                current
                  ? 'text-foreground before:absolute before:inset-x-5 before:top-0 before:h-0.5 before:rounded-b before:bg-gain lg:bg-muted lg:before:hidden'
                  : 'text-muted-foreground hover:text-foreground lg:hover:bg-muted/50'
              )}
            >
              <Icon aria-hidden className={cn('h-5 w-5 lg:h-[1.125rem] lg:w-[1.125rem]', current && 'text-gain')} strokeWidth={1.75} />
              {label}
            </Link>
          );
        })}
      </nav>

      <Watchlist
        tickers={settings.tickers}
        prices={prices}
        className={cn(
          'border-t px-4 py-2.5 lg:mt-6 lg:block lg:min-h-0 lg:overflow-y-auto lg:px-0 lg:pt-6',
          // On a phone the space is worth it on the dashboard only.
          pathname !== '/' && 'hidden'
        )}
      />

      <div className="mt-auto hidden px-3 py-5 lg:block">
        <Status priceError={priceError} lastUpdated={lastUpdated} syncStatus={syncStatus} />
      </div>

      {priceError && (
        <div role="status" className="border-t border-warn/30 bg-warn/10 px-4 py-2 text-xs text-warn lg:mb-4 lg:rounded-lg lg:border">
          {failedTickers.length > 0
            ? `Price data unavailable for ${failedTickers.join(', ')} — showing last known values`
            : 'Live prices unavailable — showing last known prices'}
        </div>
      )}
    </header>
  );
}
