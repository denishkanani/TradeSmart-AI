/**
 * Ephemeral Angel One SmartAPI session vault.
 * Tokens are never persisted to disk or returned to the frontend.
 * Sessions are cleared on server restart or explicit deletion.
 */

export interface AngelOneRuntimeSession {
  apiKey: string;
  clientCode: string;
  jwtToken: string;
  feedToken: string;
  expiresAt: number;
}

const sessions = new Map<string, AngelOneRuntimeSession>();

export function saveAngelOneRuntimeSession(
  userId: string,
  session: AngelOneRuntimeSession,
): void {
  sessions.set(userId, session);
}

export function getAngelOneRuntimeSession(
  userId: string,
): AngelOneRuntimeSession | null {
  const session = sessions.get(userId);

  if (!session) return null;

  if (Date.now() >= session.expiresAt) {
    sessions.delete(userId);
    return null;
  }

  return session;
}

export function clearAngelOneRuntimeSession(userId: string): void {
  sessions.delete(userId);
}
