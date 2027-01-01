import { useState } from 'react';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';
import { DEMO } from '@/lib/supabase';

export default function Login() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState(DEMO ? 'demo@example.com' : '');
  const [password, setPassword] = useState(DEMO ? 'demo' : '');
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      // No navigation needed — AuthProvider's state change swaps in the app.
    } catch (err) {
      // Deliberately not distinguishing "no such user" from "wrong password".
      setError(err?.message || 'Sign in failed');
      setPending(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center safe-x [--safe-x-extra:1.5rem]">
      <div className="w-full max-w-sm pb-[10vh]">
        <Logo className="mb-10" />
        <h1 className="text-3xl font-semibold tracking-tight">Welcome back</h1>
        <p className="mt-2 text-muted-foreground">
          {DEMO ? 'This is a demo with invented transactions and real market prices. Nothing you change is saved.' : 'Sign in to see your portfolio.'}
        </p>
        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div>
            <label htmlFor="email" className="field-label">Email</label>
            <Input id="email" type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </div>
          <div>
            <label htmlFor="password" className="field-label">Password</label>
            <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          {error && <p className="text-sm text-loss" role="alert">{error}</p>}
          <Button type="submit" className="w-full" disabled={pending || !email || !password}>
            {pending ? 'Signing in…' : DEMO ? 'Open the demo' : 'Sign In'}
          </Button>
        </form>
      </div>
    </main>
  );
}
