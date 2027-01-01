// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { startMock } from '../scripts/mock-supabase.mjs';

// The whole app, driven the way a person would, against the demo server. Aimed
// at what used to fail silently: a rejected save, an impossible sale, a repeated
// import, an outage. Prices are fixed so the arithmetic can be checked by hand.

const PORT = Number(new URL(import.meta.env.VITE_SUPABASE_URL).port);

// Pages load on demand, and the first one can take over the default second on a
// busy machine or in CI.
configure({ asyncUtilTimeout: 5000 });
const BASE = `http://127.0.0.1:${PORT}`;
const buy = { id: 'buy-1', etf: 'VOO', date: '2026-01-05', price: '100.0000', quantity: '2.0000', notes: 'first', created_at: '2026-01-05T10:00:00Z' };
const sell = { id: 'sell-1', etf: 'VOO', date: '2026-02-05', price: '120.0000', quantity: '-1.0000', notes: null, created_at: '2026-02-05T10:00:00Z' };

let server;
let App;
let pricesDown;
let historyBody;
const realFetch = globalThis.fetch;
const control = (body) => realFetch(`${BASE}/__state`, { method: 'POST', body: JSON.stringify(body) });

beforeAll(async () => {
  vi.stubEnv('VITE_SUPABASE_URL', BASE);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'demo');
  window.scrollTo = () => {};
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  // React's act() notices are about test timing, which waiting for results
  // already covers. Everything else still prints.
  const error = console.error;
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    if (!String(args[0]).includes('not wrapped in act')) error(...args);
  });
  vi.stubGlobal('fetch', (input, init) => {
    const url = String(input?.url ?? input);
    const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (url.startsWith('/api/prices')) {
      return pricesDown
        ? json({ prices: {}, errors: ['VOO'] }, 502)
        : json({ prices: { VOO: { price: 150, previousClose: 140, changePercent: 7.14, marketDate: '2026-03-02' } }, errors: [] });
    }
    if (url.startsWith('/api/history')) return json(historyBody);
    return realFetch(input, init);
  });
  server = await startMock({ port: PORT, rows: [] });
  App = (await import('./App')).default;
});

beforeEach(async () => {
  pricesDown = false;
  historyBody = { history: [{ date: '2026-01-05', close: 100 }, { date: '2026-02-05', close: 120 }, { date: '2026-03-02', close: 150 }], dividends: [], splits: [] };
  await control({ down: false, rows: [buy, sell] });
});

afterEach(async () => {
  // Through the app's own client, so no session leaks into the next test.
  const { supabase } = await import('./lib/supabase');
  await control({ down: false });
  await supabase.auth.signOut();
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

afterAll(() => {
  vi.unstubAllGlobals();
  server.closeAllConnections();
  server.close();
});

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name, scope = screen) => fireEvent.click(scope.getByRole('button', { name }));
// The watchlist, holdings and recent trades repeat some of these amounts.
const summary = () => within(screen.getByRole('region', { name: 'Summary' }));
const inPage = async (text) => { await screen.findByRole('region', { name: 'Summary' }); return summary().findByText(text); };
const dialog = async () => within(await screen.findByRole('dialog'));

async function open(page) {
  render(<App />);
  await screen.findByLabelText('Email');
  type('Email', 'demo@example.com');
  type('Password', 'demo');
  click('Sign In');
  if (page) fireEvent.click(await screen.findByRole('link', { name: page }));
  await screen.findByRole('heading', { level: 1, name: page ?? 'Dashboard' });
}

async function openTransactions() {
  await open('Transactions');
  await screen.findByText('2 transactions');
}

describe('the numbers', () => {
  it('shows correct totals', async () => {
    await open();
    expect(await inPage('$150.00')).toBeInTheDocument(); // 1 share left × $150
    expect(summary().getByText('$70.00')).toBeInTheDocument(); // $50 open + $20 realized
    expect(summary().getByText('$20.00')).toBeInTheDocument();
    expect(summary().getByText('$80.00')).toBeInTheDocument(); // $200 in − $120 out
    expect(summary().getByText('+87.50%')).toBeInTheDocument(); // 70 / 80
  });

  it('blanks only price-based figures when prices are down', async () => {
    pricesDown = true;
    await open();
    expect(await screen.findByText(/No live price for VOO/)).toBeInTheDocument();
    expect(summary().getAllByText('—')).toHaveLength(2);
    expect(summary().getByText('$20.00')).toBeInTheDocument();
    expect(summary().getByText('$80.00')).toBeInTheDocument();
  });

  it('restates holdings after a split instead of showing a crash', async () => {
    // 10-for-1 after both trades: Yahoo's past closes are already divided by 10.
    historyBody = { history: [{ date: '2026-01-05', close: 10 }, { date: '2026-02-05', close: 12 }], dividends: [], splits: [{ date: '2026-02-20', ratio: 10 }] };
    await open('Positions');
    expect(await screen.findByText('10.0000')).toBeInTheDocument();
    expect(screen.getByText('$10.00')).toBeInTheDocument();
  });
});

describe('a log that is already broken', () => {
  it('shows no figures rather than zeros, names the row, and still allows the fix', async () => {
    await control({ rows: [sell] });
    await open();
    expect(await screen.findByText(/can't be calculated until one transaction is fixed/)).toBeInTheDocument();
    expect(screen.getByText(/Cannot sell 1 VOO on 2026-02-05/)).toBeInTheDocument();
    expect(summary().getAllByText('—')).toHaveLength(4);
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Go to Transactions' }));
    fireEvent.click((await screen.findAllByRole('button', { name: /Delete VOO sell/ }))[0]);
    click('Delete', await dialog());
    await waitFor(() => expect(screen.queryByText(/can't be calculated/)).not.toBeInTheDocument());
  });
});

describe('changing transactions', () => {
  it('refuses to sell more than is held, and keeps what was typed', async () => {
    await openTransactions();
    click('Add Transaction');
    const d = await dialog();
    fireEvent.click(d.getByRole('radio', { name: 'Sell' }));
    type('Date', '2026-03-01');
    type('Price per share', '150');
    type('Shares', '5');
    click('Save', d);
    expect(await d.findByRole('alert')).toHaveTextContent(/short by 4/);
    expect(d.getByLabelText('Shares')).toHaveValue(5);
  });

  it('says so when a save fails, then succeeds on retry', async () => {
    await openTransactions();
    click('Add Transaction');
    const d = await dialog();
    type('Date', '2026-03-01');
    type('Price per share', '150');
    type('Shares', '1');
    await control({ down: true });
    click('Save', d);
    expect(await d.findByRole('alert')).toHaveTextContent(/Not saved/);
    await control({ down: false });
    click('Save', d);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('3 transactions')).toBeInTheDocument();
  });

  it('will not delete a purchase that a later sale depends on', async () => {
    await openTransactions();
    fireEvent.click(screen.getAllByRole('button', { name: /Delete VOO buy/ })[0]);
    const d = await dialog();
    expect(d.getByRole('alert')).toHaveTextContent(/later sale depends/);
    expect(d.getByRole('button', { name: 'Delete' })).toBeDisabled();
  });

  it('deletes, undoes, and restores the very same row from Recently deleted', async () => {
    await openTransactions();
    const remove = async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /Delete VOO sell/ })[0]);
      click('Delete', await dialog());
      await screen.findByText('1 transaction');
    };
    await remove();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await screen.findByText('2 transactions');

    await remove();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    click('Recently deleted');
    const d = await dialog();
    fireEvent.click(await d.findByRole('button', { name: 'Restore' }));
    expect(await d.findByText('Nothing to restore.')).toBeInTheDocument();
    const rows = await (await realFetch(`${BASE}/rest/v1/transactions?select=*`)).json();
    expect(rows.find((r) => r.id === 'sell-1')).toMatchObject({ created_at: sell.created_at, quantity: sell.quantity });
  });

  it('imports only what is missing', async () => {
    await openTransactions();
    const csv = 'ETF,Date,Price bought,Quantity,Notes\nVOO,2026-01-05,100,2,\nVOO,2026-03-01,150,1,new\nVOO,2026-02-31,1,1,\n';
    const file = new File([csv], 'trades.csv');
    file.text = async () => csv; // jsdom has no File.text
    fireEvent.change(screen.getByLabelText('Import a CSV or JSON file'), { target: { files: [file] } });
    const d = await dialog();
    expect(d.getByText('1 new transaction will be added.')).toBeInTheDocument();
    expect(d.getByText(/1 transaction already recorded/)).toBeInTheDocument();
    expect(d.getByText(/Row 4/)).toBeInTheDocument();
    click('Import 1', d);
    expect(await screen.findByText('3 transactions')).toBeInTheDocument();
  });
});

describe('outages', () => {
  it('falls back to the saved copy, locks destructive actions, and recovers everywhere on Retry', async () => {
    await open();
    await inPage('$150.00');
    await waitFor(() => expect(localStorage.getItem('nido-snapshot-v1')).toContain('buy-1'));
    cleanup();

    await control({ down: true });
    render(<App />);
    expect(await screen.findByText(/Showing the copy saved on this device/, {}, { timeout: 9000 })).toBeInTheDocument();
    expect(await inPage('$150.00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('button', { name: 'Clear All Transactions' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Export Transactions' })).toBeDisabled();

    await control({ down: false });
    click('Retry');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Clear All Transactions' })).toBeEnabled());
    expect(screen.queryByText(/Can't reach the database/)).not.toBeInTheDocument();
  }, 15000);

  it('leaves nothing on the device after signing out', async () => {
    await open('Settings');
    await waitFor(() => expect(localStorage.getItem('nido-snapshot-v1')).toContain('buy-1'));
    click('Sign Out');
    await screen.findByLabelText('Email');
    await waitFor(() => expect(localStorage.getItem('nido-snapshot-v1')).toBeNull());
  });
});

describe('getting around', () => {
  it('opens the form from the dashboard once, without leaving it in the address', async () => {
    await open();
    fireEvent.click(await screen.findByRole('link', { name: 'Add transaction' }));
    expect(await screen.findByRole('dialog', { name: 'Add Transaction' })).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('can delete from inside the edit form, the only way to on a phone', async () => {
    await openTransactions();
    click(/^Open VOO sell/);
    click('Delete…', await dialog());
    const d = await screen.findByRole('dialog', { name: 'Delete Transaction' });
    click('Delete', within(d));
    expect(await screen.findByText('1 transaction')).toBeInTheDocument();
  });

  it('remembers the chosen theme', async () => {
    await open('Settings');
    fireEvent.click(await screen.findByRole('radio', { name: 'Light' }));
    expect(document.documentElement).toHaveClass('light');
    expect(localStorage.getItem('nido-theme')).toBe('light');
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement).not.toHaveClass('light');
  });
});

describe('settings', () => {
  const submit = async (current) => {
    type('Current password', current);
    type('New password', 'a-long-new-password');
    type('Repeat new password', 'a-long-new-password');
    click('Update');
  };

  it('needs the current password to set a new one', async () => {
    await open('Settings');
    await submit('wrong');
    expect(await screen.findByText('Current password is incorrect.')).toBeInTheDocument();
    await submit('demo');
    expect(await screen.findByText('Password updated.')).toBeInTheDocument();
  });

  it('clears everything only after a backup, and it can all be restored', async () => {
    const saved = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function save() { saved.push(this.download); });
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => {};
    await open('Settings');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Clear All Transactions' })).toBeEnabled());
    click('Clear All Transactions');
    const d = await dialog();
    type('Type DELETE to confirm', 'DELETE');
    click('Delete All', d);
    expect(await screen.findByText(/Deleted 2 transactions/)).toBeInTheDocument();
    expect(saved.map((n) => n.split('.').pop())).toEqual(['csv', 'json']);
    HTMLAnchorElement.prototype.click.mockRestore();

    fireEvent.click(screen.getByRole('link', { name: 'Transactions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Recently deleted' }));
    const bin = await dialog();
    fireEvent.click(await bin.findByRole('button', { name: 'Restore all 2' }));
    expect(await bin.findByText('Nothing to restore.')).toBeInTheDocument();
  });
});
