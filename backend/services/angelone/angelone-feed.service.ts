/**
 * Angel One SmartAPI WebSocket V2 manager.
 *
 * Backend-only broker connection.
 * Credentials and tokens are never sent to the browser.
 * Subscriptions survive reconnects and token refreshes.
 */

import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import type { AngelOneSession } from './angelone-session.service';

export type AngelOneFeedMode = 1 | 2 | 3;

export interface AngelOneTokenGroup {
  exchangeType: 1 | 2 | 3 | 4 | 5;
  tokens: string[];
}

export interface AngelOneDepthEntry {
  flag: number;
  quantity: string;
  price: number;
  orders: number;
}

export interface AngelOneFeedTick {
  mode: number;
  exchangeType: number;
  token: string;
  sequenceNumber: string;
  exchangeTimestamp: number;
  lastTradedPrice: number;
  lastTradedQuantity?: string;
  averageTradedPrice?: number;
  volumeTradedToday?: string;
  totalBuyQuantity?: number;
  totalSellQuantity?: number;
  openPrice?: number;
  highPrice?: number;
  lowPrice?: number;
  closePrice?: number;
  lastTradedTimestamp?: number;
  openInterest?: string;
  openInterestChangePercentage?: number;
  upperCircuitLimit?: number;
  lowerCircuitLimit?: number;
  week52High?: number;
  week52Low?: number;
  best5Buy?: AngelOneDepthEntry[];
  best5Sell?: AngelOneDepthEntry[];
  receivedAt: string;
}
interface ManagedConnection {
  socket: WebSocket;
  heartbeat: ReturnType<typeof setInterval>;
  groups: Map<string, AngelOneTokenGroup>;
  subscriptionsReady: boolean;
  pendingWrites: number;
  lastPongAt: number;
  onWritesDrained?: () => void;
  intentionalClose: boolean;
}

interface SavedModeSubscription {
  mode: AngelOneFeedMode;
  groups: AngelOneTokenGroup[];
}

interface SavedSubscription {
  subscriptions: SavedModeSubscription[];
}

const SMARTAPI_STREAM_URL = 'wss://smartapisocket.angelone.in/smart-stream';
const MAX_SUBSCRIPTIONS = 1000;
const HEARTBEAT_INTERVAL_MS = 30_000;
const HEARTBEAT_TIMEOUT_MS = 75_000;
const MAX_RECONNECT_DELAY_MS = 30_000;
const MAX_RECONNECT_ATTEMPTS = 8;

/**
 * SmartAPI WebSocket V2 requires the raw JWT in Authorization.
 * Unlike REST calls, the WebSocket handshake must not add a Bearer prefix.
 */
export function buildSmartApiWebSocketHeaders(
  session: Pick<AngelOneSession, 'jwtToken' | 'apiKey' | 'clientCode' | 'feedToken'>,
): Record<string, string> {
  return {
    Authorization: session.jwtToken,
    'x-api-key': session.apiKey,
    'x-client-code': session.clientCode,
    'x-feed-token': session.feedToken,
  };
}

/** Detect broker rejection messages without forwarding raw broker payloads. */
export function isSmartApiFeedRejectionMessage(message: string): boolean {
  if (message.trim().toLowerCase() === 'pong') return false;

  try {
    const payload: unknown = JSON.parse(message);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return false;
    }

    const record = payload as Record<string, unknown>;
    const errorCode = record.errorcode ?? record.errorCode ?? record.error_code;
    const hasErrorCode =
      typeof errorCode === 'string' ? errorCode.trim().length > 0 :
      typeof errorCode === 'number' ? errorCode !== 0 : false;

    return record.status === false || hasErrorCode ||
      (typeof record.error === 'string' && record.error.trim().length > 0);
  } catch {
    return false;
  }
}

function subscriptionKey(
  mode: AngelOneFeedMode,
  group: AngelOneTokenGroup,
): string {
  return `${mode}:${group.exchangeType}`;
}

function validateFeedRequest(
  mode: unknown,
  groups: unknown,
): asserts mode is AngelOneFeedMode {
  if (![1, 2, 3].includes(mode as number)) {
    throw new Error('Invalid Angel One feed mode.');
  }

  if (!Array.isArray(groups) || groups.length < 1 || groups.length > 5) {
    throw new Error('Provide between 1 and 5 exchange groups.');
  }

  const uniqueInstruments = new Set<string>();

  for (const group of groups) {
    if (!group || typeof group !== 'object' || Array.isArray(group)) {
      throw new Error('Invalid Angel One subscription group.');
    }

    const item = group as Record<string, unknown>;

    if (
      !Number.isInteger(item.exchangeType) ||
      ![1, 2, 3, 4, 5].includes(item.exchangeType as number)
    ) {
      throw new Error('Invalid Angel One exchange type.');
    }

    if (
      !Array.isArray(item.tokens) ||
      item.tokens.length < 1 ||
      item.tokens.length > MAX_SUBSCRIPTIONS
    ) {
      throw new Error('Invalid Angel One instrument token list.');
    }

    for (const token of item.tokens) {
      if (
        typeof token !== 'string' ||
        !/^\d{1,25}$/.test(token)
      ) {
        throw new Error('Invalid Angel One instrument token.');
      }

      uniqueInstruments.add(`${item.exchangeType}:${token}`);

      if (uniqueInstruments.size > MAX_SUBSCRIPTIONS) {
        throw new Error('Angel One WebSocket subscription limit exceeded.');
      }
    }
  }
}
function normalizeGroups(groups: AngelOneTokenGroup[]): AngelOneTokenGroup[] {
  const merged = new Map<number, Set<string>>();

  for (const group of groups) {
    const tokens = merged.get(group.exchangeType) ?? new Set<string>();

    for (const token of group.tokens) {
      tokens.add(token);
    }

    merged.set(group.exchangeType, tokens);
  }

  return [...merged.entries()].map(([exchangeType, tokens]) => ({
    exchangeType: exchangeType as AngelOneTokenGroup['exchangeType'],
    tokens: [...tokens],
  }));
}

function parsePacket(buffer: Buffer): AngelOneFeedTick | null {
  // SmartAPI minimum packet sizes: LTP 51, Quote 123, Snap Quote 379.
  if (!Buffer.isBuffer(buffer) || buffer.length < 51) return null;

  const mode = buffer.readUInt8(0);
  const exchangeType = buffer.readUInt8(1);

  if (![1, 2, 3].includes(mode)) return null;
  if (![1, 2, 3, 4, 5].includes(exchangeType)) return null;

  const requiredLength = mode === 1 ? 51 : mode === 2 ? 123 : 379;
  if (buffer.length < requiredLength) return null;

  const tokenBytes = buffer.subarray(2, 27);
  const nullIndex = tokenBytes.indexOf(0);
  const token = tokenBytes
    .subarray(0, nullIndex >= 0 ? nullIndex : tokenBytes.length)
    .toString('utf8')
    .trim();

  if (!/^\d{1,25}$/.test(token)) return null;

  const readInt64 = (offset: number): bigint =>
    buffer.readBigInt64LE(offset);

  const readPrice = (offset: number): number => {
    const value = Number(readInt64(offset)) / 100;

    if (!Number.isFinite(value) || value < 0) {
      throw new Error('Invalid price field');
    }

    return value;
  };

  const sequenceNumber = readInt64(27).toString();
  const exchangeTimestamp = Number(readInt64(35));

  if (
    !Number.isSafeInteger(exchangeTimestamp) ||
    exchangeTimestamp <= 0
  ) {
    return null;
  }

  const tick: AngelOneFeedTick = {
    mode,
    exchangeType,
    token,
    sequenceNumber,
    exchangeTimestamp,
    lastTradedPrice: readPrice(43),
    receivedAt: new Date().toISOString(),
  };

  if (mode === 1) {
    return tick;
  }

  tick.lastTradedQuantity = readInt64(51).toString();
  tick.averageTradedPrice = readPrice(59);
  tick.volumeTradedToday = readInt64(67).toString();

  const totalBuyQuantity = buffer.readDoubleLE(75);
  const totalSellQuantity = buffer.readDoubleLE(83);

  if (
    !Number.isFinite(totalBuyQuantity) ||
    !Number.isFinite(totalSellQuantity) ||
    totalBuyQuantity < 0 ||
    totalSellQuantity < 0
  ) {
    throw new Error('Invalid market depth quantity');
  }

  tick.totalBuyQuantity = totalBuyQuantity;
  tick.totalSellQuantity = totalSellQuantity;
  tick.openPrice = readPrice(91);
  tick.highPrice = readPrice(99);
  tick.lowPrice = readPrice(107);
  tick.closePrice = readPrice(115);

  if (mode === 2) {
    return tick;
  }

  tick.lastTradedTimestamp = Number(readInt64(123));
  tick.openInterest = readInt64(131).toString();

  // SmartAPI documents the OI change percentage field as dummy data.
  // Deliberately do not expose it as a valid percentage.

  const best5Buy: AngelOneDepthEntry[] = [];
  const best5Sell: AngelOneDepthEntry[] = [];

  for (let index = 0; index < 10; index += 1) {
    const offset = 147 + (index * 20);
    const flag = buffer.readUInt16LE(offset);

    const entry: AngelOneDepthEntry = {
      flag,
      quantity: readInt64(offset + 2).toString(),
      price: readPrice(offset + 10),
      orders: buffer.readUInt16LE(offset + 18),
    };

    if (flag === 1) {
      best5Buy.push(entry);
    } else if (flag === 0) {
      best5Sell.push(entry);
    }
  }

  tick.best5Buy = best5Buy;
  tick.best5Sell = best5Sell;
  tick.upperCircuitLimit = readPrice(347);
  tick.lowerCircuitLimit = readPrice(355);
  tick.week52High = readPrice(363);
  tick.week52Low = readPrice(371);

  return tick;
}
export class AngelOneFeedService extends EventEmitter {
  private readonly connections = new Map<string, ManagedConnection>();
  private readonly sessions = new Map<string, AngelOneSession>();
  private readonly savedSubscriptions = new Map<string, SavedSubscription>();
  private readonly reconnectAttempts = new Map<string, number>();
  private readonly reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly connectionStabilityTimers = new Map<string, ReturnType<typeof setTimeout>>();

  connect(userId: string, session: AngelOneSession): void {
    if (Date.now() >= session.expiresAt) {
      this.emit('expired', { userId });
      return;
    }

    const previousSession = this.sessions.get(userId);
    const current = this.connections.get(userId);

    if (
      current &&
      (current.socket.readyState === WebSocket.OPEN ||
        current.socket.readyState === WebSocket.CONNECTING)
    ) {
      const sameSession =
        previousSession !== undefined &&
        previousSession.jwtToken === session.jwtToken &&
        previousSession.refreshToken === session.refreshToken &&
        previousSession.feedToken === session.feedToken &&
        previousSession.apiKey === session.apiKey &&
        previousSession.clientCode === session.clientCode;

      if (sameSession) return;

      // A new login must replace the old socket credentials.
      this.reconnectWithSession(userId, session);
      return;
    }

    this.sessions.set(userId, session);
    this.clearReconnectTimer(userId);
    this.clearConnectionStabilityTimer(userId);
    this.reconnectAttempts.delete(userId);
    this.openConnection(userId, session);
  }

  /**
   * Replace rotated broker tokens while preserving saved subscriptions.
   */
  reconnectWithSession(userId: string, session: AngelOneSession): void {
    const current = this.connections.get(userId);

    this.sessions.set(userId, session);
    this.clearReconnectTimer(userId);
    this.clearConnectionStabilityTimer(userId);
    this.reconnectAttempts.delete(userId);

    if (current) {
      current.intentionalClose = true;
      clearInterval(current.heartbeat);
      this.connections.delete(userId);

      if (
        current.socket.readyState === WebSocket.OPEN ||
        current.socket.readyState === WebSocket.CONNECTING
      ) {
        current.socket.close(1000, 'Angel One session refreshed');
      }
    }

    this.openConnection(userId, session);
  }

  private openConnection(
    userId: string,
    session: AngelOneSession,
  ): void {
    if (Date.now() >= session.expiresAt) {
      this.emit('expired', { userId });
      return;
    }

    const existing = this.connections.get(userId);

    if (
      existing &&
      (existing.socket.readyState === WebSocket.OPEN ||
        existing.socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.clearReconnectTimer(userId);

    const saved = this.savedSubscriptions.get(userId);
    const savedSubscriptions = saved?.subscriptions ?? [];

    let socket: WebSocket;

    try {
      socket = new WebSocket(SMARTAPI_STREAM_URL, {
        headers: buildSmartApiWebSocketHeaders(session),
        handshakeTimeout: 12_000,
        perMessageDeflate: false,
      });
    } catch {
      const staleConnection = this.connections.get(userId);

      if (
        staleConnection &&
        staleConnection.socket.readyState !== WebSocket.OPEN &&
        staleConnection.socket.readyState !== WebSocket.CONNECTING
      ) {
        clearInterval(staleConnection.heartbeat);
        this.connections.delete(userId);
      }

      this.emit('feedError', {
        userId,
        code: 'ANGELONE_FEED_SOCKET_CREATE_FAILED',
      });

      this.scheduleReconnect(userId);
      return;
    }

    const heartbeat = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;

      // A socket can remain OPEN after the upstream feed has stopped
      // responding. Force the normal close/reconnect lifecycle instead
      // of leaving the UI with an apparently connected but stale feed.
      if (Date.now() - managed.lastPongAt > HEARTBEAT_TIMEOUT_MS) {
        this.emit('feedError', {
          userId,
          code: 'ANGELONE_FEED_HEARTBEAT_TIMEOUT',
        });
        socket.terminate();
        return;
      }

      try {
        socket.send('ping', (error?: Error) => {
          if (!error || this.connections.get(userId) !== managed) return;

          this.emit('feedError', {
            userId,
            code: 'ANGELONE_FEED_HEARTBEAT_ERROR',
          });

          socket.terminate();
        });
      } catch {
        if (this.connections.get(userId) !== managed) return;

        this.emit('feedError', {
          userId,
          code: 'ANGELONE_FEED_HEARTBEAT_ERROR',
        });

        socket.terminate();
      }
    }, HEARTBEAT_INTERVAL_MS);

    heartbeat.unref?.();

    const managed: ManagedConnection = {
      socket,
      heartbeat,
      groups: new Map(
        savedSubscriptions.flatMap((subscription) =>
          subscription.groups.map((group) => [
            subscriptionKey(subscription.mode, group),
            {
              exchangeType: group.exchangeType,
              tokens: [...group.tokens],
            },
          ] as const),
        ),
      ),
      subscriptionsReady: false,
      pendingWrites: 0,
      lastPongAt: Date.now(),
      intentionalClose: false,
    };

    this.connections.set(userId, managed);

    socket.on('open', () => {
      if (this.connections.get(userId) !== managed) {
        socket.close();
        return;
      }

      managed.lastPongAt = Date.now();

      // Read the latest desired state at OPEN time. Subscriptions may
      // have changed while this socket was still CONNECTING.
      const latestSavedSubscriptions =
        this.savedSubscriptions.get(userId)?.subscriptions ?? [];

      managed.groups = new Map(
        latestSavedSubscriptions.flatMap((subscription) =>
          subscription.groups.map((group) => [
            subscriptionKey(subscription.mode, group),
            {
              exchangeType: group.exchangeType,
              tokens: [...group.tokens],
            },
          ] as const),
        ),
      );

      const restoreQueue = latestSavedSubscriptions.filter(
        (subscription) => subscription.groups.length > 0,
      );
      let pendingRestores = restoreQueue.length;
      let restoreFailed = false;

      const finishRestore = () => {
        if (
          managed.subscriptionsReady ||
          restoreFailed ||
          pendingRestores !== 0 ||
          managed.pendingWrites !== 0 ||
          this.connections.get(userId) !== managed ||
          socket.readyState !== WebSocket.OPEN
        ) {
          return;
        }

        managed.subscriptionsReady = true;


        // Start the stability window only after subscription writes finish.
        this.clearConnectionStabilityTimer(userId);

        const stabilityTimer = setTimeout(() => {
          // Ignore stale stability callbacks from replaced connections.
          if (this.connectionStabilityTimers.get(userId) !== stabilityTimer) {
            return;
          }

          if (
            this.connections.get(userId) === managed &&
            socket.readyState === WebSocket.OPEN &&
            managed.subscriptionsReady
          ) {
            this.reconnectAttempts.delete(userId);
            this.connectionStabilityTimers.delete(userId);
          }
        }, 30_000);

        stabilityTimer.unref?.();
        this.connectionStabilityTimers.set(userId, stabilityTimer);

        this.emit('connected', { userId });
      };

      // Re-evaluate readiness when any concurrent socket write completes.
      managed.onWritesDrained = finishRestore;

      if (pendingRestores === 0) {
        finishRestore();
        return;
      }

      for (const subscription of restoreQueue) {
        try {
          managed.pendingWrites += 1;
          socket.send(
            JSON.stringify({
              correlationID: `TR${Date.now().toString(36)}`.slice(0, 10),
              action: 1,
              params: {
                mode: subscription.mode,
                tokenList: subscription.groups,
              },
            }),
            (error?: Error) => {
              if (this.connections.get(userId) !== managed) return;

              managed.pendingWrites = Math.max(0, managed.pendingWrites - 1);

              if (error) {
                if (!restoreFailed) {
                  restoreFailed = true;

                  this.emit('feedError', {
                    userId,
                    code: 'ANGELONE_FEED_RESTORE_SUBSCRIPTION_FAILED',
                  });

                  socket.terminate();
                }

                return;
              }

              pendingRestores -= 1;
              finishRestore();
            },
          );
        } catch {
          // socket.send threw synchronously, so no callback will drain this write.
          managed.pendingWrites = Math.max(0, managed.pendingWrites - 1);

          if (!restoreFailed) {
            restoreFailed = true;

            this.emit('feedError', {
              userId,
              code: 'ANGELONE_FEED_RESTORE_SUBSCRIPTION_FAILED',
            });

            socket.terminate();
          }

          return;
        }
      }
    });

    socket.on('pong', () => {
      if (this.connections.get(userId) === managed) {
        managed.lastPongAt = Date.now();
        this.emit('heartbeat', { userId, receivedAt: managed.lastPongAt });
      }
    });

    socket.on('message', (data, isBinary) => {
      if (this.connections.get(userId) !== managed) return;

      if (!isBinary) {
        const message = data.toString();

        if (message.trim().toLowerCase() === 'pong') {
          managed.lastPongAt = Date.now();
          this.emit('heartbeat', { userId, receivedAt: managed.lastPongAt });
        } else if (isSmartApiFeedRejectionMessage(message)) {
          // Never forward raw broker text; it may contain account/request details.
          this.emit('feedError', {
            userId,
            code: 'ANGELONE_FEED_SUBSCRIPTION_REJECTED',
          });
        } else {
          this.emit('message', { userId, message });
        }

        return;
      }

      try {
        const packet = Buffer.isBuffer(data)
          ? data
          : Buffer.from(data as ArrayBuffer);

        const tick = parsePacket(packet);

        if (tick) {
          this.emit('tick', { userId, tick });
        }
      } catch {
        this.emit('feedError', {
          userId,
          code: 'ANGELONE_FEED_INVALID_BINARY_PACKET',
        });
      }
    });

    socket.on('unexpected-response', (_request, response) => {
      if (this.connections.get(userId) !== managed) return;

      // Log only HTTP status metadata. Never log response headers or body.
      console.error('[angelone-feed] WebSocket handshake rejected', {
        statusCode: response.statusCode ?? null,
        statusMessage: response.statusMessage ?? null,
      });

      this.emit('feedError', {
        userId,
        code: 'ANGELONE_FEED_HANDSHAKE_REJECTED',
      });

      response.resume();
    });

    socket.on('error', (error: Error) => {
      if (this.connections.get(userId) !== managed) return;

      // Error messages can contain sensitive request details; log only name.
      console.error('[angelone-feed] WebSocket socket error', {
        errorName: error.name,
      });

      this.emit('feedError', {
        userId,
        code: 'ANGELONE_FEED_SOCKET_ERROR',
      });

      clearInterval(managed.heartbeat);
      this.clearConnectionStabilityTimer(userId);

      managed.subscriptionsReady = false;
      managed.onWritesDrained = undefined;

      if (socket.readyState !== WebSocket.CLOSED) {
        socket.terminate();
      }
    });

    socket.on('close', (code) => {
      clearInterval(heartbeat);

      const isCurrent = this.connections.get(userId) === managed;

      if (!isCurrent) return;

      this.clearConnectionStabilityTimer(userId);

      // Invalidate pending subscription callbacks for this closed socket.
      managed.subscriptionsReady = false;
      managed.pendingWrites = 0;
      managed.onWritesDrained = undefined;

      this.connections.delete(userId);

      this.emit('disconnected', { userId, code });

      if (
        !managed.intentionalClose &&
        this.sessions.has(userId)
      ) {
        this.scheduleReconnect(userId);
      }
    });
  }

  private scheduleReconnect(userId: string): void {
    if (this.reconnectTimers.has(userId)) return;

    const session = this.sessions.get(userId);

    if (!session || Date.now() >= session.expiresAt) {
      this.emit('expired', { userId });
      return;
    }

    const previous = this.reconnectAttempts.get(userId) ?? 0;

    if (previous >= MAX_RECONNECT_ATTEMPTS) {
      this.emit('feedError', {
        userId,
        code: 'ANGELONE_FEED_RECONNECT_LIMIT_REACHED',
      });
      return;
    }

    const attempt = previous + 1;
    this.reconnectAttempts.set(userId, attempt);

    const delay = Math.min(
      1000 * (2 ** (attempt - 1)),
      MAX_RECONNECT_DELAY_MS,
    );

    this.emit('reconnecting', {
      userId,
      attempt,
      maxAttempts: MAX_RECONNECT_ATTEMPTS,
      delayMs: delay,
    });

    const timer = setTimeout(() => {
      // Ignore stale callbacks that no longer own the reconnect slot.
      if (this.reconnectTimers.get(userId) !== timer) {
        return;
      }

      this.reconnectTimers.delete(userId);

      const latestSession = this.sessions.get(userId);

      if (this.connections.has(userId) || !latestSession) {
        return;
      }

      if (Date.now() >= latestSession.expiresAt) {
        this.emit('expired', { userId });
        return;
      }

      // openConnection restores the user's saved subscriptions.
      this.openConnection(userId, latestSession);
    }, delay);

    timer.unref?.();
    this.reconnectTimers.set(userId, timer);
  }

  private clearConnectionStabilityTimer(userId: string): void {
    const timer = this.connectionStabilityTimers.get(userId);

    if (timer) {
      clearTimeout(timer);
      this.connectionStabilityTimers.delete(userId);
    }
  }
  private clearReconnectTimer(userId: string): void {
    const timer = this.reconnectTimers.get(userId);

    if (timer) {
      clearTimeout(timer);
      this.reconnectTimers.delete(userId);
    }
  }

  subscribe(
    userId: string,
    mode: AngelOneFeedMode,
    groups: AngelOneTokenGroup[],
  ): void {
    validateFeedRequest(mode, groups);

    const normalized = normalizeGroups(groups);

    for (const group of normalized) {
      if (
        !Number.isInteger(group.exchangeType) ||
        group.exchangeType < 1 ||
        group.exchangeType > 5 ||
        group.tokens.length === 0 ||
        group.tokens.some((token) => !/^\d{1,25}$/.test(token))
      ) {
        throw new Error('Invalid Angel One exchange or instrument token.');
      }
    }

    const managed = this.connections.get(userId);
    const socketOpen =
      !!managed && managed.socket.readyState === WebSocket.OPEN;

    const canQueue =
      (!!managed && managed.socket.readyState === WebSocket.CONNECTING) ||
      this.reconnectTimers.has(userId);

    if (!socketOpen && !canQueue) {
      throw new Error('Angel One feed is not connected.');
    }

    const currentSaved = this.savedSubscriptions.get(userId);

    const subscriptions = (currentSaved?.subscriptions ?? []).map(
      (subscription) => ({
        mode: subscription.mode,
        groups: subscription.groups.map((group) => ({
          exchangeType: group.exchangeType,
          tokens: [...group.tokens],
        })),
      }),
    );

    const existingIndex = subscriptions.findIndex(
      (subscription) => subscription.mode === mode,
    );

    const existingGroups =
      existingIndex >= 0 ? subscriptions[existingIndex].groups : [];

    // normalizeGroups merges duplicate exchange groups and tokens.
    const combined = normalizeGroups([
      ...existingGroups,
      ...normalized,
    ]);

    // Send only tokens that are not already in the desired state.
    const existingTokensByExchange = new Map<number, Set<string>>(
      existingGroups.map((group) => [
        group.exchangeType,
        new Set(group.tokens),
      ]),
    );

    const deltaGroups = normalizeGroups(
      normalized.map((group) => {
        const existingTokens =
          existingTokensByExchange.get(group.exchangeType);

        return {
          exchangeType: group.exchangeType,
          tokens: group.tokens.filter(
            (token) => !existingTokens?.has(token),
          ),
        };
      }).filter((group) => group.tokens.length > 0),
    );

    const nextSubscriptions = [...subscriptions];

    if (existingIndex >= 0) {
      nextSubscriptions[existingIndex] = {
        mode,
        groups: combined,
      };
    } else {
      nextSubscriptions.push({
        mode,
        groups: combined,
      });
    }

    const uniqueInstrumentCount = new Set(
      nextSubscriptions.flatMap((subscription) =>
        subscription.groups.flatMap((group) =>
          group.tokens.map(
            (token) => `${subscription.mode}:${group.exchangeType}:${token}`,
          ),
        ),
      ),
    ).size;

    if (uniqueInstrumentCount > MAX_SUBSCRIPTIONS) {
      throw new Error('Angel One WebSocket subscription limit exceeded.');
    }

    // Send immediately when OPEN. During CONNECTING/reconnect,
    // the latest saved state will be restored by the open handler.
    if (socketOpen && managed && deltaGroups.length > 0) {
      try {
        managed.pendingWrites += 1;
        managed.socket.send(
          JSON.stringify({
            correlationID: `TS${Date.now().toString(36)}`.slice(0, 10),
            action: 1,
            params: {
              mode,
              tokenList: deltaGroups,
            },
          }),
          (error?: Error) => {
            if (this.connections.get(userId) !== managed) return;

            managed.pendingWrites = Math.max(0, managed.pendingWrites - 1);

            if (error) {
              this.emit('feedError', {
                userId,
                code: 'ANGELONE_FEED_SUBSCRIBE_WRITE_FAILED',
              });

              managed.socket.terminate();
              return;
            }

            managed.onWritesDrained?.();
          },
        );
      } catch {
        managed.pendingWrites = Math.max(0, managed.pendingWrites - 1);
        this.emit('feedError', {
          userId,
          code: 'ANGELONE_FEED_SUBSCRIBE_WRITE_FAILED',
        });

        managed.socket.terminate();
        throw new Error('Angel One subscription could not be sent.');
      }
    }

    this.savedSubscriptions.set(userId, {
      subscriptions: nextSubscriptions,
    });

    if (managed) {
      managed.groups = new Map(
        nextSubscriptions.flatMap((subscription) =>
          subscription.groups.map((group) => [
            subscriptionKey(subscription.mode, group),
            {
              exchangeType: group.exchangeType,
              tokens: [...group.tokens],
            },
          ] as const),
        ),
      );
    }
  }

  unsubscribe(
    userId: string,
    mode: AngelOneFeedMode,
    groups: AngelOneTokenGroup[],
  ): void {
    validateFeedRequest(mode, groups);

    const normalized = normalizeGroups(groups);

    for (const group of normalized) {
      if (
        !Number.isInteger(group.exchangeType) ||
        group.exchangeType < 1 ||
        group.exchangeType > 5 ||
        group.tokens.length === 0 ||
        group.tokens.some((token) => !/^\d{1,25}$/.test(token))
      ) {
        throw new Error('Invalid Angel One exchange or instrument token.');
      }
    }

    const currentSaved = this.savedSubscriptions.get(userId);

    if (!currentSaved) {
      return;
    }

    const requestedByExchange = new Map<number, Set<string>>(
      normalized.map((group) => [
        group.exchangeType,
        new Set(group.tokens),
      ]),
    );

    // Calculate the exact intersection with saved subscriptions.
    // This prevents unrelated tokens or modes from being removed.
    const effectiveRemoval: AngelOneTokenGroup[] = [];

    const subscriptions = currentSaved.subscriptions
      .map((subscription) => {
        if (subscription.mode !== mode) {
          return {
            mode: subscription.mode,
            groups: subscription.groups.map((group) => ({
              exchangeType: group.exchangeType,
              tokens: [...group.tokens],
            })),
          };
        }

        const remainingGroups: AngelOneTokenGroup[] = [];

        for (const savedGroup of subscription.groups) {
          const requestedTokens =
            requestedByExchange.get(savedGroup.exchangeType);

          const removedTokens = requestedTokens
            ? savedGroup.tokens.filter((token) =>
                requestedTokens.has(token),
              )
            : [];

          if (removedTokens.length > 0) {
            effectiveRemoval.push({
              exchangeType: savedGroup.exchangeType,
              tokens: removedTokens,
            });
          }

          const remainingTokens = savedGroup.tokens.filter(
            (token) => !requestedTokens?.has(token),
          );

          if (remainingTokens.length > 0) {
            remainingGroups.push({
              exchangeType: savedGroup.exchangeType,
              tokens: remainingTokens,
            });
          }
        }

        return {
          mode: subscription.mode,
          groups: normalizeGroups(remainingGroups),
        };
      })
      .filter((subscription) => subscription.groups.length > 0);

    // Idempotent unsubscribe: nothing to remove means no socket write.
    if (effectiveRemoval.length === 0) {
      return;
    }

    const managed = this.connections.get(userId);
    const socketOpen =
      !!managed && managed.socket.readyState === WebSocket.OPEN;

    const canQueue =
      (!!managed && managed.socket.readyState === WebSocket.CONNECTING) ||
      this.reconnectTimers.has(userId);

    if (!socketOpen && !canQueue) {
      throw new Error('Angel One feed is not connected.');
    }

    if (socketOpen && managed) {
      try {
        managed.pendingWrites += 1;
        managed.socket.send(
          JSON.stringify({
            correlationID: `TU${Date.now().toString(36)}`.slice(0, 10),
            action: 0,
            params: {
              mode,
              tokenList: normalizeGroups(effectiveRemoval),
            },
          }),
          (error?: Error) => {
            if (this.connections.get(userId) !== managed) return;

            managed.pendingWrites = Math.max(0, managed.pendingWrites - 1);

            if (error) {
              this.emit('feedError', {
                userId,
                code: 'ANGELONE_FEED_UNSUBSCRIBE_WRITE_FAILED',
              });

              managed.socket.terminate();
              return;
            }

            managed.onWritesDrained?.();
          },
        );
      } catch {
        managed.pendingWrites = Math.max(0, managed.pendingWrites - 1);
        this.emit('feedError', {
          userId,
          code: 'ANGELONE_FEED_UNSUBSCRIBE_WRITE_FAILED',
        });

        managed.socket.terminate();
        throw new Error('Angel One unsubscription could not be sent.');
      }
    }

    // Commit desired state after a successful synchronous send,
    // or immediately when queued for reconnect restoration.
    if (subscriptions.length > 0) {
      this.savedSubscriptions.set(userId, { subscriptions });
    } else {
      this.savedSubscriptions.delete(userId);
    }

    if (managed) {
      managed.groups = new Map(
        subscriptions.flatMap((subscription) =>
          subscription.groups.map((group) => [
            subscriptionKey(subscription.mode, group),
            {
              exchangeType: group.exchangeType,
              tokens: [...group.tokens],
            },
          ] as const),
        ),
      );
    }
  }

  getStatus(userId: string): 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED' {
    if (this.reconnectTimers.has(userId)) return 'CONNECTING';

    const managed = this.connections.get(userId);

    if (!managed) return 'DISCONNECTED';

    if (
      managed.socket.readyState === WebSocket.OPEN &&
      managed.subscriptionsReady
    ) {
      return 'CONNECTED';
    }

    if (
      managed.socket.readyState === WebSocket.CONNECTING ||
      managed.socket.readyState === WebSocket.OPEN
    ) {
      return 'CONNECTING';
    }

    return 'DISCONNECTED';
  }

  disconnect(userId: string): boolean {
    const managed = this.connections.get(userId);

    this.clearReconnectTimer(userId);
    this.clearConnectionStabilityTimer(userId);
    this.sessions.delete(userId);
    this.savedSubscriptions.delete(userId);
    this.reconnectAttempts.delete(userId);

    if (!managed) return false;

    managed.intentionalClose = true;
    clearInterval(managed.heartbeat);

    this.connections.delete(userId);

    if (
      managed.socket.readyState === WebSocket.OPEN ||
      managed.socket.readyState === WebSocket.CONNECTING
    ) {
      managed.socket.close(1000, 'User disconnected');
    }

    return true;
  }

  shutdown(): void {
    for (const userId of [...this.sessions.keys()]) {
      this.disconnect(userId);
    }

    for (const userId of [...this.reconnectTimers.keys()]) {
      this.clearReconnectTimer(userId);
    }

    for (const timer of this.connectionStabilityTimers.values()) {
      clearTimeout(timer);
    }
    this.connectionStabilityTimers.clear();

    this.connections.clear();
    this.sessions.clear();
    this.savedSubscriptions.clear();
    this.reconnectAttempts.clear();
    this.removeAllListeners();
  }
}





























