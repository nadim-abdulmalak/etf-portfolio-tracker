import { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Navbar, LINKS } from '@/components/Navbar';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Notice } from '@/components/common';
import { Skeleton } from '@/components/ui/skeleton';
import Login from '@/pages/Login';
import { PortfolioProvider, usePortfolio } from '@/lib/portfolio';
import { fmtWhen } from '@/lib/format';
import { AuthProvider, useAuth } from '@/lib/auth';
import { DEMO } from '@/lib/supabase';

// Loaded per page: the charting library is the largest thing in the app, and
// neither the login screen nor Transactions draws a chart.
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Positions = lazy(() => import('@/pages/Positions'));
const Transactions = lazy(() => import('@/pages/Transactions'));
const Analytics = lazy(() => import('@/pages/Analytics'));
const Settings = lazy(() => import('@/pages/Settings'));

const DEFAULT_SETTINGS = { tickers: DEMO ? ['VTI', 'VXUS', 'SCHD'] : ['VOO', 'QQQ', 'VIG'], refreshInterval: 60000 };

function loadSettings() {
  try {
    const s = localStorage.getItem('portfolio-settings');
    return s ? { ...DEFAULT_SETTINGS, ...JSON.parse(s) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function Banner({ title, children }) {
  return (
    <Notice role="alert" tone="loss" className="mb-6">
      <p className="font-semibold text-loss">{title}</p>
      {children}
    </Notice>
  );
}

function Shell() {
  const { pathname } = useLocation();
  const { error, unavailable, savedAt, syncedAt, refetch, ledgerError } = usePortfolio();
  const asOf = syncedAt ?? (savedAt ? new Date(savedAt) : null);

  useEffect(() => {
    const page = LINKS.find((l) => l.to === pathname)?.label;
    document.title = page ? `${page} · Nido Portfolio` : 'Nido Portfolio';
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <>
      <Navbar />
      {/* The large bottom padding on phones clears the tab bar. */}
      <main className="pt-6 safe-x safe-bottom [--safe-x-extra:1rem] [--safe-bottom-extra:6rem] md:pt-8 md:[--safe-x-extra:2rem] lg:pl-[17rem] lg:[--safe-bottom-extra:3rem]">
        <div className="mx-auto max-w-6xl">
        {/* A database outage must never render as an empty $0.00 portfolio —
            say so loudly instead. */}
        {error && (
          <Banner title="Can't reach the database — your data is not lost.">
            <p className="mt-1">
              {unavailable || !asOf
                ? 'Figures below are unavailable.'
                : `Showing the copy saved on this device, from ${fmtWhen(asOf)}.`}{' '}
              You may be offline, or the Supabase project may be paused. ({error.message || 'connection failed'})
            </p>
            <button onClick={() => refetch()} className="mt-2 focus-ring rounded-sm font-medium underline underline-offset-4">
              Retry
            </button>
          </Banner>
        )}
        {ledgerError && (
          <Banner title="Your totals can't be calculated until one transaction is fixed.">
            <p className="mt-1">{ledgerError}.</p>
            {pathname !== '/transactions' && (
              <Link to="/transactions" className="mt-2 inline-block focus-ring rounded-sm font-medium underline underline-offset-4">
                Go to Transactions
              </Link>
            )}
          </Banner>
        )}
        {/* Keyed by page, so a crash on one doesn't follow you to the next. */}
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<div className="space-y-6"><Skeleton className="h-8 w-40" /><Skeleton className="h-64 w-full" /></div>}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/positions" element={<Positions />} />
              <Route path="/transactions" element={<Transactions />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
        </div>
      </main>
    </>
  );
}

// Everything below the auth gate. Split out of App so that the data hooks only
// mount once a session exists — called any earlier they fire unauthenticated,
// get an empty result under RLS, and trip the "can't reach the database" banner
// on every page load.
function AppShell() {
  const [settings, setSettings] = useState(loadSettings);

  const handleSettingsChange = (next) => {
    setSettings(next);
    localStorage.setItem('portfolio-settings', JSON.stringify(next));
  };

  return (
    <PortfolioProvider settings={settings} onSettingsChange={handleSettingsChange}>
      <BrowserRouter>
        <Shell />
      </BrowserRouter>
    </PortfolioProvider>
  );
}

function AuthGate() {
  const { session, user, loading } = useAuth();

  // Render nothing decisive until the stored session has been read, otherwise a
  // returning user sees the login form flash before being let straight back in.
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div
          className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent"
          role="status"
          aria-label="Loading"
        />
      </div>
    );
  }

  return session ? <AppShell key={user.id} /> : <Login />;
}

export default function App() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}
