import { createClient } from '@supabase/supabase-js';
import { demoFetch } from '@/demo/browser';

// VITE_DEMO=1 builds the public demo: sample data, no database, no account.
export const DEMO = import.meta.env.VITE_DEMO === '1';

export const supabase = DEMO
  ? createClient('https://demo.invalid', 'demo', { global: { fetch: demoFetch } })
  : createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
