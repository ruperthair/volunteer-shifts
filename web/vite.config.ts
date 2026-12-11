import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { legalPages } from './legal.ts';
import { defaultTheme, themeScript } from './theme.ts';

const config = () => JSON.parse(readFileSync(new URL('../config/deploy.json', import.meta.url), 'utf8'));
const files = (): Record<string, string> => ({ ...legalPages(), 'theme.js': themeScript(defaultTheme(config())) });

/** Builds /privacy.html, /terms.html and /theme.js from the installer's config/deploy.json, outside the SPA. */
const legal = (): Plugin => ({
  name: 'legal-pages',
  generateBundle() {
    for (const [fileName, source] of Object.entries(files())) this.emitFile({ type: 'asset', fileName, source });
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const name = req.url?.slice(1) ?? '';
      const page = files()[name];
      if (!page) return next();
      res.setHeader('content-type', name.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8');
      res.end(page);
    });
  },
});

export default defineConfig({ plugins: [react(), legal()] });
