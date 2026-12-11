/**
 * @fileoverview Root server entry point running Express API + Vite dev middleware (or static dist in production) on port 3000.
 */

import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createBackendApp } from './backend/app';

async function bootstrapServer() {
  const { app, env } = createBackendApp();
  const rootDir = process.cwd();

  if (env.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(rootDir, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(env.port, '0.0.0.0', () => {
    console.info(`TradeSmart AI (Phase 1 Foundation) listening on http://0.0.0.0:${env.port}`);
  });
}

bootstrapServer().catch((err) => {
  console.error('Failed to bootstrap TradeSmart AI server:', err);
  process.exit(1);
});
