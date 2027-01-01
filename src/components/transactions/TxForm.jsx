import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented } from '@/components/ui/segmented';
import { localDate, rowProblem } from '@/lib/ledger';
import { fmt$, fmtShares } from '@/lib/format';

const CUSTOM = 'custom';

function toForm(tx, tickers) {
  if (!tx) {
    return { etf: tickers[0] ?? CUSTOM, customEtf: '', type: 'buy', date: localDate(), price: '', shares: '', notes: '' };
  }
  const qty = parseFloat(tx.quantity);
  const known = tickers.includes(tx.etf);
  return {
    etf: known ? tx.etf : CUSTOM,
    customEtf: known ? '' : tx.etf,
    type: qty < 0 ? 'sell' : 'buy',
    date: tx.date,
    price: String(parseFloat(tx.price)),
    shares: String(Math.abs(qty)),
    notes: tx.notes || '',
  };
}

/**
 * `check(row)` returns a reason the row can't be saved, or null.
 * `onSubmit(row)` may reject; the message is shown here and the form stays open
 * with everything typed still in it.
 */
export function TxForm({ initial, tickers, prices, sharesHeld, check, onSubmit, onCancel, onDelete }) {
  const [form, setForm] = useState(() => toForm(initial, tickers));
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setError(null); };

  const etf = form.etf === CUSTOM ? form.customEtf.trim().toUpperCase() : form.etf;
  const price = parseFloat(form.price);
  const shares = parseFloat(form.shares);
  const held = sharesHeld(etf);
  const live = prices[etf];
  const filled = etf && form.date && form.price !== '' && form.shares !== '';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const row = {
      etf,
      date: form.date,
      price,
      quantity: form.type === 'sell' ? -Math.abs(shares) : Math.abs(shares),
      notes: form.notes.trim() || null,
    };
    const problem = rowProblem(row) || check(row);
    if (problem) { setError(problem); return; }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(row);
    } catch (err) {
      setError(`Not saved — ${err?.message || 'the database did not respond'}`);
      setSaving(false);
    }
  };

  const hint = 'focus-ring mt-1 min-h-[2rem] rounded-sm text-sm font-medium text-gain hover:underline underline-offset-4';

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div>
        <span id={`${id}-type`} className="field-label">Type</span>
        <Segmented
          aria-labelledby={`${id}-type`}
          value={form.type}
          onChange={(v) => set('type', v)}
          className="flex"
          options={[
            { value: 'buy', label: 'Buy', className: 'data-[state=on]:text-gain' },
            { value: 'sell', label: 'Sell', className: 'data-[state=on]:text-loss' },
          ]}
        />
      </div>
      <div>
        <label id={`${id}-etf`} className="field-label">ETF</label>
        <Select value={form.etf} onValueChange={(v) => set('etf', v)}>
          <SelectTrigger aria-labelledby={`${id}-etf`}><SelectValue /></SelectTrigger>
          <SelectContent>
            {tickers.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
            <SelectItem value={CUSTOM}>Other…</SelectItem>
          </SelectContent>
        </Select>
        {form.etf === CUSTOM && (
          <Input
            className="mt-2"
            placeholder="Ticker symbol, e.g. SCHD"
            aria-label="Ticker symbol"
            autoCapitalize="characters"
            autoCorrect="off"
            value={form.customEtf}
            onChange={(e) => set('customEtf', e.target.value.toUpperCase())}
          />
        )}
      </div>
      <div>
        <label htmlFor={`${id}-date`} className="field-label">Date</label>
        <Input id={`${id}-date`} type="date" max={localDate()} value={form.date} onChange={(e) => set('date', e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-price`} className="field-label">Price per share</label>
          <Input id={`${id}-price`} type="number" inputMode="decimal" step="any" min="0" placeholder="0.00" value={form.price} onChange={(e) => set('price', e.target.value)} />
          {live > 0 && (
            <button type="button" className={hint} onClick={() => set('price', live.toFixed(2))}>Use {fmt$(live)}</button>
          )}
        </div>
        <div>
          <label htmlFor={`${id}-shares`} className="field-label">Shares</label>
          <Input id={`${id}-shares`} type="number" inputMode="decimal" step="any" min="0" placeholder="0.0000" value={form.shares} onChange={(e) => set('shares', e.target.value)} />
          {form.type === 'sell' && !initial && held > 0 && (
            <button type="button" className={hint} onClick={() => set('shares', fmtShares(held))}>Sell all {fmtShares(held)}</button>
          )}
        </div>
      </div>
      {price > 0 && shares > 0 && (
        <p className="flex items-baseline justify-between rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
          {form.type === 'sell' ? 'Proceeds' : 'Cost'}
          <span className="text-lg font-semibold text-foreground">{fmt$(price * shares)}</span>
        </p>
      )}
      <div>
        <label htmlFor={`${id}-notes`} className="field-label">Notes (optional)</label>
        <Input id={`${id}-notes`} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
      </div>
      {error && <p role="alert" className="text-sm text-loss">{error}</p>}
      <DialogFooter>
        {onDelete && (
          <Button type="button" variant="ghost" className="text-loss hover:text-loss sm:mr-auto" onClick={onDelete}>Delete…</Button>
        )}
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={!filled || saving}>{saving ? 'Saving…' : 'Save'}</Button>
      </DialogFooter>
    </form>
  );
}
