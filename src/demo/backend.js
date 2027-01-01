// In-memory stand-in for the parts of Supabase this app uses: password sign-in,
// the two tables, and the archive-on-delete trigger. The same code serves the
// public demo (inside the visitor's browser), `npm run demo` and the tests.
import SAMPLE from './transactions.json' with { type: 'json' };

const USER = { id: '00000000-0000-4000-8000-000000000001', email: 'demo@example.com', aud: 'authenticated', role: 'authenticated' };
const randomUUID = () => globalThis.crypto.randomUUID();
const b64 = (o) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Returns handle({ method, url, headers, body }) -> { status, body }. Header names are lowercase. */
export function createBackend({ rows, onEmail } = {}) {
  const tables = {
    transactions: rows ?? structuredClone(SAMPLE),
    transactions_archive: [],
  };
  const state = { password: 'demo', down: false };

  const session = () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    return {
      access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, exp, role: 'authenticated' })}.demo`,
      token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: randomUUID(), user: USER,
    };
  };

  // Only the filters the app sends: eq and neq.
  const matcher = (params) => (row) =>
    [...params].every(([k, v]) => {
      const [, op, want] = /^(eq|neq)\.(.*)$/.exec(v) || [];
      if (!op) return true;
      return (String(row[k]) === want) === (op === 'eq');
    });

  return function handle(req) {
    const { url, body } = req;
    const send = (status, payload) => ({ status, body: payload });
    // Test hook: {"down": true} simulates an outage, {"rows": [...]} starts over.
    if (url.pathname === '/__state') {
      const { rows: fresh, ...rest } = body;
      if (fresh) {
        tables.transactions = fresh;
        tables.transactions_archive = [];
        state.password = 'demo';
      }
      return send(200, Object.assign(state, rest));
    }
    // 500, not 503: supabase-js retries a 503 for several seconds first.
    if (state.down) return send(500, { message: 'simulated outage' });

    if (url.pathname === '/auth/v1/token') {
      const ok = url.searchParams.get('grant_type') !== 'password' || body.password === state.password;
      return ok ? send(200, session()) : send(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    }
    if (url.pathname === '/auth/v1/user') {
      if (body?.password) state.password = body.password;
      return send(200, USER);
    }
    if (url.pathname === '/auth/v1/logout') return send(204);

    const table = url.pathname.replace('/rest/v1/', '');
    if (!tables[table]) return send(404, { message: `no route ${url.pathname}` });
    const match = matcher(url.searchParams);
    const one = req.headers.accept?.includes('vnd.pgrst.object');
    const reply = (list, status = 200) => send(status, one ? list[0] : list);

    if (req.method === 'GET') {
      const order = (url.searchParams.get('order') || '').split(',').filter(Boolean).map((o) => o.split('.'));
      return reply(tables[table].filter(match).sort((a, b) => {
        for (const [k, dir] of order) {
          const d = String(a[k]).localeCompare(String(b[k]));
          if (d) return dir === 'desc' ? -d : d;
        }
        return 0;
      }));
    }
    if (table !== 'transactions') return send(403, { message: 'read only' });
    if (req.method === 'POST') {
      const list = [body].flat();
      if (list.some((r) => r.id && tables.transactions.some((t) => t.id === r.id))) {
        return send(409, { message: 'duplicate key value violates unique constraint' });
      }
      const added = list.map((r) => ({ ...r, id: r.id ?? randomUUID(), created_at: r.created_at ?? new Date().toISOString(), user_id: USER.id }));
      tables.transactions.push(...added);
      return reply(added, 201);
    }
    if (req.method === 'PATCH') {
      const hit = tables.transactions.filter(match);
      hit.forEach((r) => Object.assign(r, body));
      return reply(hit);
    }
    if (req.method === 'DELETE') {
      const gone = tables.transactions.filter(match);
      tables.transactions = tables.transactions.filter((r) => !gone.includes(r));
      const deleted_at = new Date().toISOString();
      tables.transactions_archive.push(...gone.map((r) => ({ ...r, archive_id: randomUUID(), deleted_at })));
      return send(204);
    }
    return send(405, { message: 'unsupported' });
  };
}
