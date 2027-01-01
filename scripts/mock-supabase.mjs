// Serves src/demo/backend.js over HTTP, for `npm run demo` and the tests.
import { createServer } from 'node:http';
import { createBackend } from '../src/demo/backend.js';

export function startMock({ port = 54399, ...options } = {}) {
  const handle = createBackend(options);
  const server = createServer(async (req, res) => {
    const send = ({ status, body }) => {
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*, authorization, apikey, content-type, prefer, x-client-info, accept-profile, content-profile, x-supabase-api-version',
        'Access-Control-Allow-Methods': '*, GET, POST, PUT, PATCH, DELETE',
      });
      res.end(body === undefined ? '' : JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') return send({ status: 200 });
    let raw = '';
    for await (const chunk of req) raw += chunk;
    send(handle({
      method: req.method,
      url: new URL(req.url, 'http://localhost'),
      headers: req.headers,
      body: raw ? JSON.parse(raw) : null,
    }));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
