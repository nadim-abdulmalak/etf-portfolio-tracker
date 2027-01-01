import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// Runs netlify/functions under plain `vite`, so local development needs neither
// the Netlify CLI nor its several hundred transitive packages.
function localFunctions() {
  return {
    name: 'local-functions',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const name = /^\/api\/(prices|history)(\?|$)/.exec(req.url)?.[1];
        if (!name) return next();
        try {
          const mod = await server.ssrLoadModule(`/netlify/functions/${name}.js`);
          const out = await mod.default(new Request(`http://localhost${req.url}`));
          res.statusCode = out.status;
          out.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(await out.text());
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

// Differs per run, so two test runs at once don't fight over the mock server's port.
const testPort = 20000 + (process.pid % 20000);

export default defineConfig({
  plugins: [react(), localFunctions()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  build: {
    rollupOptions: {
      output: {
        // recharts is deliberately not listed. Naming it pulled small helpers
        // the whole app uses (clsx) into its chunk, so even the login screen
        // had to download the charting library to get them.
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
  test: {
    // Most tests are plain arithmetic. Ones that need a DOM say so with a
    // `@vitest-environment jsdom` comment; starting it everywhere was 24s of work.
    environment: 'node',
    // Never the real project: tests must pass without a .env (as in CI), and
    // must not be able to reach production when there is one.
    env: { VITE_SUPABASE_URL: `http://127.0.0.1:${testPort}`, VITE_SUPABASE_ANON_KEY: 'test' },
    setupFiles: ['./src/test-setup.js'],
    globals: true,
  },
});
