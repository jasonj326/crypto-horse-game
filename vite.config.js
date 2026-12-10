import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// In dev, run api/game.js inside Vite so `npm run dev` is all you need.
// On Vercel the same file runs as a serverless function.
const devApi = {
  name: 'dev-api',
  configureServer(server) {
    server.middlewares.use('/api/game', async (req, res) => {
      try {
        const mod = await server.ssrLoadModule('/api/game.js');
        let body = '';
        for await (const chunk of req) body += chunk;
        const request = new Request('http://localhost' + req.originalUrl, {
          method: req.method,
          headers: { 'content-type': 'application/json' },
          body: req.method === 'POST' ? body : undefined,
        });
        const out = await (req.method === 'POST' ? mod.POST : mod.GET)(request);
        res.statusCode = out.status;
        res.setHeader('content-type', 'application/json');
        res.end(await out.text());
      } catch (e) {
        console.error(e);
        res.statusCode = 500;
        res.end(JSON.stringify({ error: String(e) }));
      }
    });
  },
};

export default defineConfig({
  // Pin root and cache to this folder so the dev server works from any cwd.
  root: import.meta.dirname,
  cacheDir: resolve(import.meta.dirname, 'node_modules/.vite'),
  plugins: [devApi],
  server: { host: true },
  build: {
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, 'index.html'), board: resolve(import.meta.dirname, 'board.html'), lab: resolve(import.meta.dirname, 'lab.html'), admin: resolve(import.meta.dirname, 'admin.html') },
    },
  },
});
