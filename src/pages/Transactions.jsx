import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader, SortHead, Ticker } from '@/components/common';
import { TxForm } from '@/components/transactions/TxForm';
import { ImportDialog } from '@/components/transactions/ImportDialog';
import { DeletedDialog } from '@/components/transactions/DeletedDialog';
import { usePortfolio } from '@/lib/portfolio';
import { isPending } from '@/lib/data';
import { changeProblem, parseImport, splitDuplicates, toRestore } from '@/lib/ledger';
import { tickerColors } from '@/lib/colors';
import { fmt$, fmtDate, fmtMonthLong, fmtShares } from '@/lib/format';
import { cn } from '@/lib/utils';
import { History, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';

const ALL = 'all';
const valueOf = (t) => Math.abs(parseFloat(t.price) * parseFloat(t.quantity));
const SORT_BY = {
  date: (t) => `${t.date} ${t.created_at || ''}`,
  etf: (t) => t.etf,
  price: (t) => parseFloat(t.price),
  quantity: (t) => parseFloat(t.quantity),
  value: valueOf,
};

const describe = (t) =>
  `${t.etf} ${parseFloat(t.quantity) < 0 ? 'sell' : 'buy'} of ${fmtShares(Math.abs(parseFloat(t.quantity)))} shares on ${fmtDate(t.date)}`;

// A minus on the amount as well as the word, so a sale never relies on colour.
function Side({ sell }) {
  return <span className={cn('text-sm', sell ? 'font-medium text-loss' : 'text-muted-foreground')}>{sell ? 'Sell' : 'Buy'}</span>;
}

const monthNet = (net) => `${fmt$(Math.abs(net))} ${net < 0 ? 'taken out' : 'invested'}`;

function RowActions({ tx, onEdit, onDelete }) {
  const pending = isPending(tx);
  return (
    <div className="flex justify-end text-muted-foreground">
      <Button variant="ghost" size="icon" className="h-8 w-8" disabled={pending} aria-label={`Edit ${describe(tx)}`} onClick={() => onEdit(tx)}>
        <Pencil />
      </Button>
      <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-loss" disabled={pending} aria-label={`Delete ${describe(tx)}`} onClick={() => onDelete(tx)}>
        <Trash2 />
      </Button>
    </div>
  );
}

export default function Transactions() {
  const {
    transactions, loading, unavailable, portfolio, plainPrices, prepare, ownTickers, settings,
    addTransaction, updateTransaction, deleteTransaction, bulkInsert,
  } = usePortfolio();
  const [params, setParams] = useSearchParams();
  const [sort, setSort] = useState({ key: 'date', dir: 'desc' });
  const [query, setQuery] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [editTx, setEditTx] = useState(null);
  const [deleteTx, setDeleteTx] = useState(null);
  const [deleteError, setDeleteError] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [plan, setPlan] = useState(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const fileRef = useRef(null);

  // In the URL, so a filtered view survives a reload.
  const ticker = params.get('ticker') || ALL;
  const setTicker = (t) => setParams(t === ALL ? {} : { ticker: t }, { replace: true });

  // The dashboard's Add button links here. Dropped from the URL straight away,
  // so a reload or the back button doesn't open the form again.
  useEffect(() => {
    if (!params.has('add')) return;
    setAddOpen(true);
    setParams({}, { replace: true });
  }, [params, setParams]);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(id);
  }, [toast]);

  // Most recently traded first, because the form starts on the first one and the
  // next trade is nearly always in the same ticker as the last.
  const formTickers = useMemo(
    () => [...new Set([...transactions.map((t) => t.etf), ...settings.tickers])],
    [transactions, settings.tickers]
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const by = SORT_BY[sort.key];
    const dir = sort.dir === 'asc' ? 1 : -1;
    return transactions
      .filter((t) => ticker === ALL || t.etf === ticker)
      .filter((t) => !q || `${t.etf} ${t.date} ${t.notes || ''}`.toLowerCase().includes(q))
      .sort((a, b) => {
        const x = by(a);
        const y = by(b);
        return dir * (typeof x === 'string' ? x.localeCompare(y) : x - y);
      });
  }, [transactions, ticker, query, sort]);

  // In date order the list reads as a statement, month by month. Any other
  // order would scatter the months, so it stays one plain list.
  const groups = useMemo(() => {
    if (sort.key !== 'date') return [{ month: null, rows: visible }];
    const out = [];
    for (const t of visible) {
      const month = t.date.slice(0, 7);
      if (out.at(-1)?.month !== month) out.push({ month, rows: [], net: 0 });
      out.at(-1).rows.push(t);
      out.at(-1).net += parseFloat(t.price) * parseFloat(t.quantity);
    }
    return out;
  }, [visible, sort.key]);
  const colors = useMemo(() => tickerColors(transactions), [transactions]);

  const toggleSort = (key) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }));

  // Selling more than was held makes every total uncomputable, so each way of
  // changing the log is checked against the log it would produce.
  const without = (id) => transactions.filter((t) => t.id !== id);
  const checkNext = (next) => changeProblem(transactions, next, prepare);
  const checkAdding = (rows) => checkNext([...transactions, ...rows]);

  const confirmDelete = async () => {
    const tx = deleteTx;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteTransaction(tx.id);
      setDeleteTx(null);
      setToast({
        text: `Deleted ${describe(tx)}.`,
        action: 'Undo',
        run: async () => {
          await bulkInsert([toRestore(tx)]);
          setToast({ text: 'Restored.' });
        },
      });
    } catch (err) {
      setDeleteError(`Not deleted — ${err?.message || 'the database did not respond'}`);
    } finally {
      setDeleting(false);
    }
  };

  const runToast = async () => {
    try {
      await toast.run();
    } catch {
      setToast({ text: "Couldn't undo. The transaction is still under Recently deleted." });
    }
  };

  const handleFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const { rows, errors } = parseImport(file.name, await file.text());
    setPlan({ filename: file.name, errors, ...splitDuplicates(rows, transactions) });
  };

  const deleteProblem = deleteTx ? checkNext(without(deleteTx.id)) : null;
  const empty = unavailable
    ? 'Unavailable while the database is unreachable.'
    : transactions.length ? 'No transactions match.' : 'No transactions yet.';

  return (
    <div className="space-y-6">
      <PageHeader title="Transactions">
        <Button variant="ghost" size="sm" className="max-sm:flex-1" onClick={() => setTrashOpen(true)}>
          <History /> Recently deleted
        </Button>
        <Button variant="outline" size="sm" className="max-sm:flex-1" onClick={() => fileRef.current?.click()} disabled={unavailable}>
          <Upload /> Import
        </Button>
        <input ref={fileRef} type="file" accept=".csv,.json" className="hidden" aria-label="Import a CSV or JSON file" onChange={handleFile} />
        <Button size="sm" className="order-first w-full sm:order-none sm:w-auto" onClick={() => setAddOpen(true)}>
          <Plus /> Add Transaction
        </Button>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-3">
        <Select value={ticker} onValueChange={setTicker}>
          <SelectTrigger className="w-32" aria-label="Filter by ticker"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All tickers</SelectItem>
            {ownTickers.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            className="pl-9"
            placeholder="Search"
            aria-label="Search dates and notes"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {!loading && transactions.length > 0 && (
          <p className="text-sm text-muted-foreground max-sm:w-full" aria-live="polite">
            {visible.length === transactions.length
              ? `${visible.length} transaction${visible.length === 1 ? '' : 's'}`
              : `${visible.length} of ${transactions.length}`}
          </p>
        )}
      </div>

      {loading ? (
        <div className="space-y-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
      ) : visible.length === 0 ? (
        <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">{empty}</p>
      ) : (
        <>
          {/* Seven columns do not fit a phone. There the whole row is the edit
              button, and Delete lives inside the form. */}
          <div className="space-y-6 md:hidden">
            {groups.map((g) => (
              <section key={g.month ?? 'all'} aria-label={g.month ? fmtMonthLong(g.month) : undefined}>
                {g.month && (
                  <div className="mb-2 flex items-baseline justify-between gap-4 px-1">
                    <h2 className="text-sm font-semibold">{fmtMonthLong(g.month)}</h2>
                    <p className="text-xs text-muted-foreground">{monthNet(g.net)}</p>
                  </div>
                )}
                <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                  {g.rows.map((tx) => {
                    const qty = parseFloat(tx.quantity);
                    return (
                      <li key={tx.id}>
                        <button
                          type="button"
                          disabled={isPending(tx)}
                          aria-label={`Open ${describe(tx)}`}
                          onClick={() => setEditTx(tx)}
                          className="focus-ring flex w-full items-start justify-between gap-4 px-4 py-3.5 text-left transition-colors active:bg-muted/60 focus-visible:ring-inset disabled:opacity-60"
                        >
                          <span className="min-w-0">
                            <span className="flex items-center gap-2.5"><Ticker etf={tx.etf} color={colors[tx.etf]} /><Side sell={qty < 0} /></span>
                            <span className="mt-1 block text-sm text-muted-foreground">{fmtShares(Math.abs(qty))} at {fmt$(parseFloat(tx.price))}</span>
                            {tx.notes && <span className="mt-0.5 block break-words text-sm text-muted-foreground">{tx.notes}</span>}
                          </span>
                          <span className="shrink-0 text-right">
                            <span className="block font-semibold">{fmt$(valueOf(tx))}</span>
                            <span className="mt-1 block text-sm text-muted-foreground">{fmtDate(tx.date)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent [&>*:first-child]:pl-6 [&>*:last-child]:pr-4">
                  <SortHead k="date" sort={sort} onSort={toggleSort}>Date</SortHead>
                  <SortHead k="etf" sort={sort} onSort={toggleSort}>ETF</SortHead>
                  <TableHead>Type</TableHead>
                  <SortHead k="price" sort={sort} onSort={toggleSort} align="right">Price</SortHead>
                  <SortHead k="quantity" sort={sort} onSort={toggleSort} align="right">Shares</SortHead>
                  <SortHead k="value" sort={sort} onSort={toggleSort} align="right">Value</SortHead>
                  <TableHead>Notes</TableHead>
                  <TableHead><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map((g) => (
                  <Fragment key={g.month ?? 'all'}>
                    {g.month && (
                      <TableRow className="bg-muted/50 hover:bg-muted/50">
                        <th scope="rowgroup" colSpan={5} className="py-2 pl-6 pr-3 text-left text-sm font-semibold">{fmtMonthLong(g.month)}</th>
                        <TableCell colSpan={3} className="py-2 pr-6 text-right text-xs text-muted-foreground">{monthNet(g.net)}</TableCell>
                      </TableRow>
                    )}
                    {g.rows.map((tx) => {
                      const qty = parseFloat(tx.quantity);
                      return (
                        <TableRow key={tx.id} className="[&>*:first-child]:pl-6 [&>*:last-child]:pr-4">
                          <TableCell className="whitespace-nowrap py-2">{fmtDate(tx.date)}</TableCell>
                          <TableCell className="py-2"><Ticker etf={tx.etf} color={colors[tx.etf]} /></TableCell>
                          <TableCell className="py-2"><Side sell={qty < 0} /></TableCell>
                          <TableCell className="py-2 text-right">{fmt$(parseFloat(tx.price))}</TableCell>
                          <TableCell className="py-2 text-right">{fmtShares(Math.abs(qty))}</TableCell>
                          <TableCell className="py-2 text-right font-medium">{fmt$(valueOf(tx))}</TableCell>
                          <TableCell className="max-w-[200px] truncate py-2 text-muted-foreground" title={tx.notes || undefined}>{tx.notes}</TableCell>
                          <TableCell className="py-2"><RowActions tx={tx} onEdit={setEditTx} onDelete={setDeleteTx} /></TableCell>
                        </TableRow>
                      );
                    })}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <Dialog open={addOpen || Boolean(editTx)} onOpenChange={(v) => { if (!v) { setAddOpen(false); setEditTx(null); } }}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader><DialogTitle>{editTx ? 'Edit Transaction' : 'Add Transaction'}</DialogTitle></DialogHeader>
          <TxForm
            key={editTx?.id ?? 'new'}
            initial={editTx}
            tickers={formTickers}
            prices={plainPrices}
            sharesHeld={(etf) => portfolio?.positions[etf]?.sharesHeld ?? 0}
            check={(row) => (editTx ? checkNext([...without(editTx.id), { ...editTx, ...row }]) : checkAdding([row]))}
            onSubmit={async (row) => {
              if (editTx) await updateTransaction(editTx.id, row);
              else await addTransaction(row);
              setAddOpen(false);
              setEditTx(null);
            }}
            onCancel={() => { setAddOpen(false); setEditTx(null); }}
            onDelete={editTx ? () => { setDeleteTx(editTx); setEditTx(null); } : undefined}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteTx)} onOpenChange={(v) => { if (!v) { setDeleteTx(null); setDeleteError(null); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Transaction</DialogTitle>
            <DialogDescription>
              {deleteTx && `${describe(deleteTx)}. You can bring it back from Recently deleted.`}
            </DialogDescription>
          </DialogHeader>
          {deleteProblem && (
            <p role="alert" className="text-sm text-loss">
              A later sale depends on these shares: {deleteProblem}. Delete or edit that sale first.
            </p>
          )}
          {deleteError && <p role="alert" className="text-sm text-loss">{deleteError}</p>}
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setDeleteTx(null); setDeleteError(null); }}>Cancel</Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={deleting || Boolean(deleteProblem)}>
              {deleting ? 'Deleting…' : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImportDialog
        plan={plan}
        check={checkAdding}
        onImport={async (rows) => {
          await bulkInsert(rows);
          setPlan(null);
          setToast({ text: `Imported ${rows.length} transaction${rows.length === 1 ? '' : 's'}.` });
        }}
        onClose={() => setPlan(null)}
      />

      <DeletedDialog
        open={trashOpen}
        onClose={() => setTrashOpen(false)}
        transactions={transactions}
        check={checkAdding}
        onRestore={(rows) => bulkInsert(rows.map(toRestore))}
      />

      {toast && (
        <div role="status" className="fixed inset-x-4 bottom-20 z-40 mx-auto mb-[env(safe-area-inset-bottom)] flex max-w-md items-center justify-between gap-3 rounded-xl border bg-popover px-4 py-3 text-sm shadow-xl duration-200 ease-out animate-in fade-in-0 slide-in-from-bottom-2 lg:bottom-6 lg:left-64">
          <span>{toast.text}</span>
          {toast.run && <Button variant="outline" size="sm" onClick={runToast}>{toast.action}</Button>}
        </div>
      )}
    </div>
  );
}
