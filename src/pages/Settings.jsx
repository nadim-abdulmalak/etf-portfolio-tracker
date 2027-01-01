import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from '@/components/ui/dialog';
import { Segmented } from '@/components/ui/segmented';
import { PageHeader } from '@/components/common';
import { usePortfolio } from '@/lib/portfolio';
import { useAuth } from '@/lib/auth';
import { downloadBackup } from '@/lib/backup';
import { THEMES, useTheme } from '@/lib/theme';
import { TICKER_RE } from '@/lib/ledger';
import { X, Plus, Download } from 'lucide-react';

const INTERVALS = [
  { label: '30 seconds', value: '30000' },
  { label: '1 minute', value: '60000' },
  { label: '5 minutes', value: '300000' },
];
const MIN_PASSWORD = 12;

function Row({ title, description, children }) {
  return (
    <section className="grid gap-x-10 gap-y-4 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-1 max-w-prose break-words text-sm text-muted-foreground">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export default function Settings() {
  const { settings, onSettingsChange, transactions, synced, clearAll } = usePortfolio();
  const { user, signOut, changePassword } = useAuth();
  const [theme, setTheme] = useTheme();
  // The list may be the copy saved on this device. Backing that up, or wiping
  // the database on the strength of it, could lose whatever it is missing.
  const locked = !synced;
  const [newTicker, setNewTicker] = useState('');
  const [tickerError, setTickerError] = useState(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [cleared, setCleared] = useState(null);
  const [deleteInput, setDeleteInput] = useState('');
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState(null);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pw, setPw] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState(null);
  const [exportMsg, setExportMsg] = useState(null);

  // The same helper the Clear All guard uses, on its own button — a backup you
  // physically hold is the only one that survives losing database access.
  const handleExport = () => {
    try {
      const n = downloadBackup(transactions);
      setExportMsg({ ok: true, text: `Downloaded ${n} transactions as CSV and JSON.` });
    } catch (err) {
      setExportMsg({ ok: false, text: err?.message || 'Could not write the backup file.' });
    }
  };

  // Changing the password from inside the app means never depending on
  // dashboard access to rotate it.
  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (pw.length < MIN_PASSWORD) {
      setPwMsg({ ok: false, text: `Use at least ${MIN_PASSWORD} characters.` });
      return;
    }
    if (pw !== pwConfirm) {
      setPwMsg({ ok: false, text: "Passwords don't match." });
      return;
    }
    setPwSaving(true);
    setPwMsg(null);
    try {
      await changePassword(pwCurrent, pw);
    } catch (err) {
      setPwMsg({ ok: false, text: err?.message || 'Could not update password' });
      return;
    } finally {
      setPwSaving(false);
    }
    setPwCurrent('');
    setPw('');
    setPwConfirm('');
    setPwMsg({ ok: true, text: 'Password updated.' });
  };

  const addTicker = () => {
    const t = newTicker.trim().toUpperCase();
    if (!t) return;
    if (!TICKER_RE.test(t)) { setTickerError(`"${t}" isn't a valid ticker.`); return; }
    if (settings.tickers.includes(t)) { setTickerError(`${t} is already tracked.`); return; }
    onSettingsChange({ ...settings, tickers: [...settings.tickers, t] });
    setNewTicker('');
  };

  const removeTicker = (t) => {
    onSettingsChange({ ...settings, tickers: settings.tickers.filter((x) => x !== t) });
  };

  const closeClear = () => {
    setClearOpen(false);
    setDeleteInput('');
    setClearError(null);
  };

  const handleClearAll = async () => {
    if (deleteInput !== 'DELETE') return;
    setClearing(true);
    setClearError(null);

    // Take the backup before the delete, not after — if the download fails
    // (empty set, blocked by the browser) the wipe must not happen at all.
    // Runs first and synchronously so the click is still the trigger.
    try {
      downloadBackup(transactions);
    } catch (err) {
      setClearError(
        `Backup failed, so nothing was deleted: ${err?.message || 'could not write the backup file'}`
      );
      setClearing(false);
      return;
    }

    const count = transactions.length;
    try {
      await clearAll();
      closeClear();
      setCleared(count);
    } catch (err) {
      setClearError(`Nothing was deleted: ${err?.message || 'the database did not respond'}`);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" />

      <div className="divide-y rounded-xl border bg-card">
        <Row title="Appearance" description="Applies to this device.">
          <Segmented aria-label="Appearance" value={theme} onChange={setTheme} options={THEMES} className="max-sm:flex" />
        </Row>

        <Row title="Watchlist" description="Prices shown beside the menu. Anything you hold is always priced, listed here or not.">
          {settings.tickers.length > 0 && (
            <ul className="mb-3 flex flex-wrap gap-2">
              {settings.tickers.map((t) => (
                <li key={t} className="flex items-center rounded-lg bg-muted pl-3 text-sm font-medium">
                  {t}
                  <button
                    type="button"
                    onClick={() => removeTicker(t)}
                    aria-label={`Remove ${t}`}
                    className="focus-ring flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground md:h-8 md:w-8"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Input
              placeholder="Add ticker, e.g. SCHD"
              value={newTicker}
              aria-label="Add ticker"
              autoCapitalize="characters"
              autoCorrect="off"
              onChange={(e) => { setNewTicker(e.target.value.toUpperCase()); setTickerError(null); }}
              onKeyDown={(e) => e.key === 'Enter' && addTicker()}
              className="sm:max-w-[14rem]"
            />
            <Button variant="outline" onClick={addTicker}><Plus /> Add</Button>
          </div>
          {tickerError && <p className="mt-2 text-sm text-loss" role="alert">{tickerError}</p>}
        </Row>

        <Row title="Refresh prices every">
          <Segmented
            aria-label="Refresh prices every"
            value={String(settings.refreshInterval)}
            onChange={(v) => onSettingsChange({ ...settings, refreshInterval: Number(v) })}
            options={INTERVALS}
            className="max-sm:flex"
          />
        </Row>

        <Row title="Currency">
          <p className="text-sm">US dollars <span className="text-muted-foreground">(LBP is not available yet)</span></p>
        </Row>
      </div>

      <div className="divide-y rounded-xl border bg-card">
        <Row title="Account" description={user?.email}>
          <Button variant="outline" onClick={signOut}>Sign Out</Button>
        </Row>

        <Row title="Password" description={`At least ${MIN_PASSWORD} characters.`}>
          <form onSubmit={handleChangePassword} className="space-y-3 sm:max-w-xs">
            <input type="text" autoComplete="username" value={user?.email ?? ''} readOnly hidden />
            {[
              ['Current password', 'current-password', pwCurrent, setPwCurrent],
              ['New password', 'new-password', pw, setPw],
              ['Repeat new password', 'new-password', pwConfirm, setPwConfirm],
            ].map(([label, autoComplete, value, onChange]) => (
              <Input
                key={label}
                type="password"
                autoComplete={autoComplete}
                placeholder={label}
                aria-label={label}
                value={value}
                onChange={(e) => onChange(e.target.value)}
              />
            ))}
            <Button type="submit" variant="outline" disabled={pwSaving || !pwCurrent || !pw || !pwConfirm}>
              {pwSaving ? 'Saving…' : 'Update'}
            </Button>
            {pwMsg && <p className={`text-sm ${pwMsg.ok ? 'text-gain' : 'text-loss'}`} role="alert">{pwMsg.text}</p>}
          </form>
        </Row>
      </div>

      <div className="divide-y rounded-xl border bg-card">
        <Row
          title="Backup"
          description={locked
            ? "Unavailable while the database is unreachable — the transaction list can't be read, so it can't be backed up."
            : `Download all ${transactions.length} transactions as CSV and JSON. Either file can be imported again on the Transactions page, which skips anything already there. The JSON is the more complete of the two.`}
        >
          <Button variant="outline" onClick={handleExport} disabled={locked || transactions.length === 0}>
            <Download /> Export Transactions
          </Button>
          {exportMsg && <p className={`mt-2 text-sm ${exportMsg.ok ? 'text-gain' : 'text-loss'}`} role="status">{exportMsg.text}</p>}
        </Row>

        <Row
          title="Delete everything"
          description={locked
            ? "Unavailable while the database is unreachable — the transaction list can't be read, so it can't be safely deleted."
            : `Delete all ${transactions.length} transactions. A backup downloads to this device first, and they stay under Recently deleted on the Transactions page, so this can be undone.`}
        >
          <Button variant="destructive" disabled={locked || transactions.length === 0} onClick={() => { setCleared(null); setClearOpen(true); }}>
            Clear All Transactions
          </Button>
          {cleared !== null && (
            <p role="status" className="mt-3 text-sm text-muted-foreground">
              Deleted {cleared} transactions. To bring them back, open Transactions, then Recently deleted.
            </p>
          )}
        </Row>
      </div>

      <Dialog open={clearOpen} onOpenChange={(v) => !v && closeClear()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Clear All Transactions?</DialogTitle>
            <DialogDescription>
              This deletes all {transactions.length} transactions from Supabase. A CSV and JSON
              backup will download to this device first — if that download fails, nothing is
              deleted. Type DELETE to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Type DELETE to confirm"
            aria-label="Type DELETE to confirm"
            value={deleteInput}
            onChange={(e) => setDeleteInput(e.target.value)}
            autoFocus
          />
          {clearError && (
            <p className="text-sm text-loss" role="alert">
              {clearError}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={closeClear}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={deleteInput !== 'DELETE' || clearing}
              onClick={handleClearAll}
            >
              {clearing ? 'Deleting…' : 'Delete All'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
