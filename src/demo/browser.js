import { createBackend } from './backend';

// The public demo has no server. Requests the app would send to Supabase are
// answered here, inside the visitor's own tab, and forgotten on reload.
let handle;

export async function demoFetch(input, init) {
  handle ??= createBackend();
  const req = new Request(input, init);
  const raw = await req.text();
  const { status, body } = handle({
    method: req.method,
    url: new URL(req.url),
    headers: Object.fromEntries(req.headers),
    body: raw ? JSON.parse(raw) : null,
  });
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
