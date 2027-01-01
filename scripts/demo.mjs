// `npm run demo` — the real app against throwaway data. See mock-supabase.mjs.
import { createServer } from 'vite';
import { startMock } from './mock-supabase.mjs';

const PORT = 54399;
// Set before Vite starts: real environment variables win over .env, so this can
// never fall through to the production project.
process.env.VITE_SUPABASE_URL = `http://127.0.0.1:${PORT}`;
process.env.VITE_SUPABASE_ANON_KEY = 'demo';

await startMock({ port: PORT });
const vite = await createServer({ server: { port: 5199 } });
await vite.listen();
vite.printUrls();
console.log('\n  Demo data, nothing is saved.  Email: demo@example.com   Password: demo\n');
