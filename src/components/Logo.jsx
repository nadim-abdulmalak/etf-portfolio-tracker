import { cn } from '@/lib/utils';

export function Logo({ className }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <img src="/favicon.svg" alt="" className="h-8 w-8 rounded-lg ring-1 ring-white/10" />
      <span className="text-lg font-semibold tracking-tight">Nido</span>
    </span>
  );
}
