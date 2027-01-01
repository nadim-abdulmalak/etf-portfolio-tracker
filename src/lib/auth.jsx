import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { clearSnapshot } from './snapshot';

// Single-user auth. The app is a personal portfolio, so there is no signup,
// no password reset, and no roles — just "is this the owner". The real access
// control is row-level security in the database; this context only decides
// what the UI renders. A bypass here would still hit RLS and get nothing.
//
// Note: supabase-js authenticates the Realtime socket itself whenever the
// token changes (SupabaseClient._handleTokenChanged), so there is no
// realtime.setAuth() call to make here.

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session ?? null);
      setLoading(false);
    }).catch(() => {
      // Unreadable stored session. The login form beats an endless spinner.
      if (active) setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next ?? null);
      // A token refresh arriving before getSession() resolves would otherwise
      // leave the app stuck on the loading spinner.
      setLoading(false);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signIn = async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  };

  const signOut = async () => {
    const { error } = await supabase.auth.signOut();
    // Offline, the server can't be told — but this device can still forget.
    if (error) await supabase.auth.signOut({ scope: 'local' });
    // Last, once the app has unmounted and nothing is left to write it again.
    clearSnapshot();
  };

  // Signing in again with the current password first does two jobs: it proves
  // whoever is at the keyboard knows it, and it makes the session recent, which
  // Supabase's "Secure password change" setting insists on.
  const changePassword = async (current, next) => {
    const { error: wrong } = await supabase.auth.signInWithPassword({
      email: session.user.email,
      password: current,
    });
    if (wrong) {
      throw new Error(
        wrong.code === 'invalid_credentials' ? 'Current password is incorrect.' : wrong.message
      );
    }
    const { error } = await supabase.auth.updateUser({ password: next, current_password: current });
    if (error) throw error;
  };

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, loading, signIn, signOut, changePassword }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside an AuthProvider');
  return ctx;
}
