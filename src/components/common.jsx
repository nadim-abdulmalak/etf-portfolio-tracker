import { TableHead } from '@/components/ui/table';
import { cn } from '@/lib/utils';

export const gainColor = (n) => (n > 0 ? 'text-gain' : n < 0 ? 'text-loss' : '');

export function PageHeader({ title, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{title}</h1>
      {children && <div className="flex flex-wrap gap-2 max-sm:w-full">{children}</div>}
    </div>
  );
}

export function Panel({ title, description, action, className, bodyClassName, children, ...props }) {
  return (
    <section className={cn('rounded-xl border bg-card', className)} {...props}>
      {title && (
        <div className="flex items-baseline justify-between gap-4 px-4 pt-4 sm:px-6 sm:pt-5">
          <div>
            <h2 className="text-base font-semibold">{title}</h2>
            {description && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{description}</p>}
          </div>
          {action}
        </div>
      )}
      <div className={cn('px-4 pb-4 pt-4 sm:px-6 sm:pb-6', bodyClassName)}>{children}</div>
    </section>
  );
}

export function Notice({ children, tone = 'warn', className, ...props }) {
  return (
    <div
      role="status"
      className={cn(
        'rounded-lg border px-4 py-3 text-sm',
        tone === 'loss' ? 'border-loss/30 bg-loss/10' : 'border-warn/30 bg-warn/10',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * Supporting figures in one strip: label-and-value rows on a phone, columns
 * above that. `items`: { label, value, tone, detail }.
 */
export function Figures({ items, className }) {
  return (
    <dl
      className={cn(
        'grid divide-y rounded-xl border bg-card md:divide-x md:divide-y-0',
        items.length === 4 ? 'md:grid-cols-2 xl:grid-cols-4 md:max-xl:[&>*:nth-child(3)]:border-l-0 md:max-xl:[&>*:nth-child(n+3)]:border-t' : 'md:grid-cols-3',
        className
      )}
    >
      {items.map(({ label, value, tone, detail }) => (
        <div key={label} className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1 px-4 py-3.5 sm:px-6 md:block md:py-5">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className={cn('text-lg font-semibold tracking-tight md:mt-1 md:text-2xl', tone)}>{value}</dd>
          {detail && <dd className="col-span-2 text-xs text-muted-foreground md:mt-1 md:text-sm">{detail}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** Ticker with its chart colour, the same everywhere a holding is named. */
export function Ticker({ etf, color, className }) {
  return (
    <span className={cn('inline-flex items-center gap-2 align-middle font-semibold', className)}>
      <span aria-hidden className="h-4 w-1 rounded-full" style={{ background: color }} />
      {etf}
    </span>
  );
}

export function SortHead({ k, sort, onSort, align, children }) {
  const active = sort.key === k;
  return (
    <TableHead
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={align === 'right' ? 'text-right' : ''}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn('focus-ring select-none rounded-sm py-1 hover:text-foreground', active && 'text-foreground')}
      >
        {children} {active ? (sort.dir === 'asc' ? '↑' : '↓') : ''}
      </button>
    </TableHead>
  );
}

// Tooltip rows lead with the value; the coloured stroke carries identity so the
// text can stay in a readable text colour.
export function ChartTooltip({ active, payload, label, title = (l) => l, format }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="space-y-1.5 rounded-lg border bg-popover px-3 py-2.5 text-xs shadow-xl">
      <p className="text-muted-foreground">{title(label)}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-2">
          <span className="inline-block h-0.5 w-3 rounded" style={{ background: p.color || p.stroke || p.fill }} />
          <span className="font-semibold">{format(p.value)}</span>
          <span className="text-muted-foreground">{p.name}</span>
        </p>
      ))}
    </div>
  );
}

export const axisTick = { fontSize: 12, fill: 'hsl(var(--muted-foreground))' };
export const gridStroke = 'hsl(var(--border))';
export const crosshair = { stroke: 'hsl(var(--muted-foreground))', strokeWidth: 1 };
export const barCursor = { fill: 'hsl(var(--muted))', opacity: 0.6 };
