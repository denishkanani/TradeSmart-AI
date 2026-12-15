import WebSocket from 'ws';
import { getAngelOneRuntimeSession } from './smartapi-session.service';

export interface AngelOneFeedSubscription {
  exchangeType: number;
  tokens: string[];
}

export interface AngelOneLiveTick {
  subscriptionMode: number;
  exchangeType: number;
  token: string;
  sequenceNumber: string;
  exchangeTimestamp: number;
  lastTradedPrice: number;
  receivedAt: string;
}

interface ActiveFeed {
  socket: WebSocket;
  heartbeat: ReturnType<typeof setInterval>;
  sessionExpiryTimer: ReturnType<typeof setTimeout>;
  clientCode: string;
  lastPongAt: number;
  onTick: (tick: AngelOneLiveTick) => void;
  onStatus?: (status: string) => void;
}

const activeFeeds = new Map<string, ActiveFeed>();
const MAX_SUBSCRIPTIONS = 1000;
const MAX_CONNECTIONS_PER_CLIENT = 3;
const HEARTBEAT_INTERVAL_MS = 10_000;
const HEARTBEAT_TIMEOUT_MS = 35_000;

const ALLOWED_EXCHANGES = new Set([1, 3]);

export function decodeAngelOneLtpPacket(
  packet: Buffer,
): AngelOneLiveTick | null {
  if (packet.length !== 51) return null;

  const subscriptionMode = packet.readUInt8(0);
  const exchangeType = packet.readUInt8(1);

  if (subscriptionMode !== 1) return null;
  if (!ALLOWED_EXCHANGES.has(exchangeType)) return null;

  const token = packet
    .subarray(2, 27)
    .toString('utf8')
    .replace(/\0.*$/, '')
    .trim();

  if (!token) return null;

  const sequenceNumber = packet.readBigInt64LE(27).toString();
  const exchangeTimestamp = Number(packet.readBigInt64LE(35));
  const rawPrice = Number(packet.readBigInt64LE(43));

  if (
    !Number.isSafeInteger(exchangeTimestamp) ||
    !Number.isSafeInteger(rawPrice) ||
    rawPrice < 0
  ) {
    return null;
  }

  return {
    subscriptionMode,
    exchangeType,
    token,
    sequenceNumber,
    exchangeTimestamp,
    lastTradedPrice: rawPrice / 100,
    receivedAt: new Date().toISOString(),
  };
}

function normalizeSubscriptions(
  subscriptions: AngelOneFeedSubscription[],
): AngelOneFeedSubscription[] {
  if (!Array.isArray(subscriptions) || subscriptions.length === 0) {
    throw new Error('At least one Angel One subscription is required.');
  }

  const normalized = subscriptions.map((item) => {
    if (
      !ALLOWED_EXCHANGES.has(item.exchangeType) ||
      !Array.isArray(item.tokens) ||
      item.tokens.length === 0
    ) {
      throw new Error('Invalid Angel One exchange or token subscription.');
    }

    const tokens = [...new Set(item.tokens)];

    if (
      tokens.some(
        (token) =>
          typeof token !== 'string' ||
          !/^[0-9]{1,25}$/.test(token),
      )
    ) {
      throw new Error('Invalid Angel One instrument token.');
    }

    return {
      exchangeType: item.exchangeType,
      tokens,
    };
  });

  const total = normalized.reduce(
    (sum, item) => sum + item.tokens.length,
    0,
  );

  if (total > MAX_SUBSCRIPTIONS) {
    throw new Error('Angel One subscription limit is 1000 tokens.');
  }

  return normalized;
}

export function startAngelOneLiveFeed(
  userId: string,
  subscriptions: AngelOneFeedSubscription[],
  onTick: (tick: AngelOneLiveTick) => void,
  onStatus?: (status: string) => void,
): void {
  if (activeFeeds.has(userId)) {
    throw new Error('Angel One live feed is already active for this user.');
  }

  const session = getAngelOneRuntimeSession(userId);

  if (!session) {
    throw new Error('Angel One session missing or expired. Login again.');
  }

  const tokenList = normalizeSubscriptions(subscriptions);

  const clientConnections = [...activeFeeds.values()].filter(
    (feed) => feed.clientCode === session.clientCode,
  ).length;

  if (clientConnections >= MAX_CONNECTIONS_PER_CLIENT) {
    throw new Error(
      'Angel One allows a maximum of 3 concurrent live feed connections per client code.',
    );
  }

  const socket = new WebSocket(
    'wss://smartapisocket.angelone.in/smart-stream',
    {
      handshakeTimeout: 15_000,
      perMessageDeflate: false,
      headers: {
        Authorization: session.jwtToken,
        'x-api-key': session.apiKey,
        'x-client-code': session.clientCode,
        'x-feed-token': session.feedToken,
      },
    },
  );

  const active: ActiveFeed = {
    socket,
    clientCode: session.clientCode,
    lastPongAt: Date.now(),
    heartbeat: setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;

      if (Date.now() - active.lastPongAt > HEARTBEAT_TIMEOUT_MS) {
        onStatus?.('HEARTBEAT_TIMEOUT');
        socket.terminate();
        return;
      }

      try {
        // SmartAPI application-level heartbeat.
        socket.send('ping');
      } catch {
        onStatus?.('HEARTBEAT_ERROR');
        socket.terminate();
      }
    }, HEARTBEAT_INTERVAL_MS),
    sessionExpiryTimer: setTimeout(() => {
      if (activeFeeds.get(userId) !== active) return;

      onStatus?.('SESSION_EXPIRED');
      socket.close(1000, 'Angel One session expired');
    }, Math.max(0, session.expiresAt - Date.now())),
    onTick,
    onStatus,
  };

  active.heartbeat.unref();
  active.sessionExpiryTimer.unref();
  activeFeeds.set(userId, active);

  socket.on('open', () => {
    if (activeFeeds.get(userId) !== active) return;

    active.lastPongAt = Date.now();

    try {
      socket.send(
        JSON.stringify({
          correlationID: 'TSLIVE0001',
          action: 1,
          params: {
            mode: 1,
            tokenList,
          },
        }),
      );

      onStatus?.('CONNECTED');
    } catch {
      onStatus?.('SUBSCRIPTION_ERROR');
      socket.terminate();
    }
  });

  socket.on('message', (data, isBinary) => {
    if (activeFeeds.get(userId) !== active) return;

    if (!isBinary) {
      const message = data.toString().trim().toLowerCase();

      if (message === 'pong') {
        active.lastPongAt = Date.now();
      }

      return;
    }

    try {
      const packet = Buffer.isBuffer(data)
        ? data
        : Buffer.from(data as ArrayBuffer);

      const tick = decodeAngelOneLtpPacket(packet);

      if (tick) {
        onTick(tick);
      }
    } catch {
      onStatus?.('PACKET_ERROR');
    }
  });

  socket.on('error', () => {
    onStatus?.('ERROR');
  });

  socket.on('close', () => {
    clearInterval(active.heartbeat);
    clearTimeout(active.sessionExpiryTimer);

    if (activeFeeds.get(userId) === active) {
      activeFeeds.delete(userId);
      onStatus?.('DISCONNECTED');
    }
  });
}

export function stopAngelOneLiveFeed(userId: string): void {
  const active = activeFeeds.get(userId);

  if (!active) return;

  activeFeeds.delete(userId);
  clearInterval(active.heartbeat);
  clearTimeout(active.sessionExpiryTimer);

  if (
    active.socket.readyState === WebSocket.OPEN ||
    active.socket.readyState === WebSocket.CONNECTING
  ) {
    active.socket.close(1000, 'User disconnected');
  }
}

export function stopAllAngelOneLiveFeeds(): void {
  for (const userId of [...activeFeeds.keys()]) {
    stopAngelOneLiveFeed(userId);
  }
}

export function getAngelOneLiveFeedStatus(userId: string): string {
  const active = activeFeeds.get(userId);

  if (!active) return 'DISCONNECTED';

  switch (active.socket.readyState) {
    case WebSocket.CONNECTING:
      return 'CONNECTING';
    case WebSocket.OPEN:
      return 'CONNECTED';
    default:
      return 'DISCONNECTED';
  }
}
