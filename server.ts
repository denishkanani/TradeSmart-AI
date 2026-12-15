/**
 * @fileoverview Root server entry point running Express API + Vite dev middleware (or static dist in production) on port 3000.
 */

import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createBackendApp } from './backend/app';
import { assertProductionStartupConfig, loadEnvConfig } from './backend/config/env';

async function bootstrapServer() {
  const env = loadEnvConfig();
  if (env.nodeEnv === 'production') {
    assertProductionStartupConfig(env);
  }

  const { app, reportService, shutdown } = createBackendApp(env);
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
      app.use(
        '/assets',
        express.static(path.join(distDir, 'assets'), {
          maxAge: '1y',
          immutable: true,
        }),
      );
      app.use(
        express.static(distDir, {
          maxAge: '10m',
        }),
      );
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const listenHost = env.nodeEnv === 'production' ? '0.0.0.0' : '127.0.0.1';
  const server = app.listen(env.port, listenHost, () => {
    reportService.startScheduler();
    console.info(
      JSON.stringify({
        level: 'info',
        event: 'SERVER_LISTENING',
        port: env.port,
        nodeEnv: env.nodeEnv,
        timestamp: new Date().toISOString(),
      }),
    );
  });

  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;

  let shuttingDown = false;
  const handleShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(
      JSON.stringify({
        level: 'info',
        event: 'SERVER_SHUTDOWN_INITIATED',
        signal,
        timestamp: new Date().toISOString(),
      }),
    );

    const forceTimer = setTimeout(() => {
      console.error('Forced shutdown after 10s drain timeout.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    server.close(() => {
      void shutdown()
        .catch((err) => {
          console.error('Error during service shutdown:', err instanceof Error ? err.message : err);
        })
        .finally(() => {
          clearTimeout(forceTimer);
          process.exit(0);
        });
    });
  };

  process.once('SIGINT', () => handleShutdown('SIGINT'));
  process.once('SIGTERM', () => handleShutdown('SIGTERM'));
}

bootstrapServer().catch((err) => {
  console.error('Failed to bootstrap TradeSmart AI server:', err instanceof Error ? err.message : err);
  process.exit(1);
});

