import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Shows what a file would do before it does it. `plan` is null when closed. */
export function ImportDialog({ plan, check, onImport, onClose }) {
  return (
    <Dialog open={Boolean(plan)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        {plan && <Review key={plan.filename} plan={plan} check={check} onImport={onImport} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function Review({ plan, check, onImport, onClose }) {
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const { filename, fresh, duplicates, errors } = plan;
  const problem = fresh.length ? check(fresh) : null;

  const handleImport = async () => {
    setSaving(true);
    setError(null);
    try {
      await onImport(fresh);
    } catch (err) {
      setError(`Nothing was imported — ${err?.message || 'the database did not respond'}`);
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Import transactions</DialogTitle>
        <DialogDescription className="break-all">{filename}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3 text-sm">
        <p>{fresh.length ? `${count(fresh.length, 'new transaction')} will be added.` : 'There is nothing new in this file.'}</p>
        {duplicates.length > 0 && (
          <p className="text-muted-foreground">{count(duplicates.length, 'transaction')} already recorded, so skipped.</p>
        )}
        {errors.length > 0 && (
          <div className="rounded-lg border border-warn/30 bg-warn/10 p-3">
            <p className="font-medium mb-1">{count(errors.length, 'problem')}, left out:</p>
            <ul className="max-h-32 overflow-y-auto space-y-0.5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
        {problem && <p role="alert" className="text-loss">Can't import: {problem}</p>}
        {error && <p role="alert" className="text-loss">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>{fresh.length ? 'Cancel' : 'Close'}</Button>
        {fresh.length > 0 && (
          <Button onClick={handleImport} disabled={saving || Boolean(problem)}>
            {saving ? 'Importing…' : `Import ${fresh.length}`}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
