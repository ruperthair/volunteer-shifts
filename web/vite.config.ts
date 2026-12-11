import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { legalPages } from './legal.ts';

/** Builds /privacy.html and /terms.html from the installer's config/deploy.json, outside the SPA. */
const legal = (): Plugin => ({
  name: 'legal-pages',
  generateBundle() {
    for (const [fileName, source] of Object.entries(legalPages())) this.emitFile({ type: 'asset', fileName, source });
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const page = legalPages()[req.url?.slice(1) as 'privacy.html'];
      if (!page) return next();
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(page);
    });
  },
});

export default defineConfig({ plugins: [react(), legal()] });
