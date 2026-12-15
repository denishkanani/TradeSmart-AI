/**
 * @fileoverview Root server entry point running Express API + Vite dev middleware (or static dist in production) on port 3000.
 */

import 'dotenv/config';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createBackendApp } from './backend/app';
import { assertProductionStartupConfig, loadEnvConfig } from './backend/config/env';
import { isOriginAllowed } from './backend/config/security';
import { consumeAngelOneFeedTicket } from './backend/services/angelone/feed-ticket.service';
import {
  startAngelOneLiveFeed,
  stopAngelOneLiveFeed,
  stopAllAngelOneLiveFeeds,
} from './backend/services/angelone/smartapi-feed.service';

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

  const server = app.listen(env.port, '0.0.0.0', () => {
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

  // Private, authenticated Angel One live-feed WebSocket.
  // Browser authentication uses a short-lived, one-time ticket.
  const liveFeedServer = new WebSocketServer({
    noServer: true,
    maxPayload: 1024,
    handleProtocols: (protocols) =>
      protocols.has('tradesmart-live') ? 'tradesmart-live' : false,
  });

  server.on('upgrade', (request, socket, head) => {
    let requestPath: string;

    try {
      requestPath = new URL(request.url ?? '/', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }

    // Leave Vite HMR and other WebSocket paths untouched.
    if (requestPath !== '/api/v1/angelone/live') return;

    const rejectUpgrade = (status: number, message: string) => {
      if (!socket.destroyed) {
        socket.write(
          `HTTP/1.1 ${status} ${message}\r\nConnection: close\r\n\r\n`,
        );
        socket.destroy();
      }
    };

    const origin = request.headers.origin;
    if (!isOriginAllowed(origin, env.corsAllowedOrigins, request.headers.host)) {
      rejectUpgrade(403, 'Forbidden');
      return;
    }

    const rawProtocols = request.headers['sec-websocket-protocol'];
    const protocols = (Array.isArray(rawProtocols) ? rawProtocols.join(',') : rawProtocols ?? '')
      .split(',')
      .map((value) => value.trim());

    const ticketProtocol = protocols.find((value) =>
      /^ticket\.[a-f0-9]{64}$/.test(value),
    );

    if (
      protocols.length !== 2 ||
      protocols.filter((value) => value === 'tradesmart-live').length !== 1 ||
      protocols.filter((value) => /^ticket\.[a-f0-9]{64}$/.test(value)).length !== 1 ||
      !ticketProtocol
    ) {
      rejectUpgrade(401, 'Unauthorized');
      return;
    }

    // The ticket is consumed before completing the WebSocket handshake.
    const ticketData = consumeAngelOneFeedTicket(ticketProtocol.slice(7));

    if (!ticketData) {
      rejectUpgrade(401, 'Unauthorized');
      return;
    }

    liveFeedServer.handleUpgrade(request, socket, head, (client) => {
      liveFeedServer.emit('connection', client, request);

      const send = (payload: unknown) => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify(payload));
        }
      };

      send({
        type: 'connected',
        message: 'Angel One private live-feed connection established.',
      });

      let feedStarted = false;

      const cleanupFeed = () => {
        if (!feedStarted) return;
        feedStarted = false;
        stopAngelOneLiveFeed(ticketData.userId);
      };

      client.once('close', cleanupFeed);
      client.once('error', cleanupFeed);

      try {
        startAngelOneLiveFeed(
          ticketData.userId,
          ticketData.subscriptions,
          (tick) => send({ type: 'tick', data: tick }),
          (status) => {
            send({ type: 'status', data: status });

            if (status === 'SESSION_EXPIRED') {
              send({
                type: 'error',
                message: 'Angel One session expired. Login again.',
              });

              if (client.readyState === WebSocket.OPEN) {
                client.close(4001, 'Angel One session expired');
              }
            }
          },
        );
        feedStarted = true;

        // Handle a disconnect that occurred while the feed was starting.
        if (client.readyState !== WebSocket.OPEN) {
          cleanupFeed();
        }
      } catch (error) {
        send({
          type: 'error',
          message: error instanceof Error
            ? error.message
            : 'Unable to start Angel One live feed.',
        });
        client.close(1011, 'Live feed could not start');
      }
    });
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

    stopAllAngelOneLiveFeeds();
    liveFeedServer.clients.forEach((client) => {
      client.close(1001, 'Server shutting down');
    });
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
