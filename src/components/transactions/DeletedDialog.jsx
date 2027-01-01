import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchArchive } from '@/lib/data';
import { restorableRows } from '@/lib/ledger';
import { fmt$, fmtDate, fmtShares } from '@/lib/format';

export function DeletedDialog({ open, onClose, ...rest }) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="grid-rows-[auto_1fr]">
        <DialogHeader>
          <DialogTitle>Recently deleted</DialogTitle>
          <DialogDescription>Deleted transactions stay here until you restore them.</DialogDescription>
        </DialogHeader>
        {/* Mounted per opening, so the list is never one from an earlier visit. */}
        <DeletedList {...rest} />
      </DialogContent>
    </Dialog>
  );
}

function DeletedList({ transactions, check, onRestore }) {
  const [archive, setArchive] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    fetchArchive()
      .then((rows) => current && setArchive(rows))
      .catch((err) => current && setError(`Couldn't load deleted transactions — ${err?.message || 'no connection'}`));
    return () => { current = false; };
  }, []);

  const rows = archive ? restorableRows(archive, transactions) : [];

  const restore = async (picked) => {
    const problem = check(picked);
    if (problem) {
      setError(`Can't restore: ${problem}. Restoring the matching purchase first may fix this.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onRestore(picked);
    } catch (err) {
      setError(`Not restored — ${err?.message || 'the database did not respond'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-0 overflow-y-auto space-y-3">
      {error && <p role="alert" className="text-sm text-loss">{error}</p>}
      {!archive && !error && <Skeleton className="h-24 w-full" />}
      {archive && rows.length === 0 && <p className="text-sm text-muted-foreground">Nothing to restore.</p>}
      {rows.length > 1 && (
        <Button variant="outline" size="sm" disabled={busy} onClick={() => restore(rows)}>Restore all {rows.length}</Button>
      )}
      <ul className="divide-y">
        {rows.map((r) => {
          const qty = parseFloat(r.quantity);
          return (
            <li key={r.archive_id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div>
                <p>
                  <span className="font-medium">{r.etf}</span> {qty < 0 ? 'sell' : 'buy'}{' '}
                  {fmtShares(Math.abs(qty))} at {fmt$(parseFloat(r.price))}
                </p>
                <p className="text-xs text-muted-foreground">
                  {fmtDate(r.date)}, deleted {new Date(r.deleted_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                </p>
              </div>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => restore([r])}>Restore</Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
