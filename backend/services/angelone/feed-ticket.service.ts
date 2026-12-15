import { randomBytes } from 'node:crypto';
import type { AngelOneFeedSubscription } from './smartapi-feed.service';

interface FeedTicket {
  userId: string;
  subscriptions: AngelOneFeedSubscription[];
  expiresAt: number;
}

const tickets = new Map<string, FeedTicket>();

const TICKET_TTL_MS = 30_000;
const MAX_PENDING_TICKETS_PER_USER = 5;

function removeExpiredTickets(now = Date.now()): void {
  for (const [ticket, value] of tickets.entries()) {
    if (now >= value.expiresAt) {
      tickets.delete(ticket);
    }
  }
}

export function createAngelOneFeedTicket(
  userId: string,
  subscriptions: AngelOneFeedSubscription[],
): string {
  const now = Date.now();
  removeExpiredTickets(now);

  let userTickets = [...tickets.entries()]
    .filter(([, value]) => value.userId === userId);

  // Remove the oldest pending ticket if the user reached the limit.
  while (userTickets.length >= MAX_PENDING_TICKETS_PER_USER) {
    const [oldestTicket] = userTickets.shift()!;
    tickets.delete(oldestTicket);
  }

  const ticket = randomBytes(32).toString('hex');

  tickets.set(ticket, {
    userId,
    subscriptions: subscriptions.map((item) => ({ ...item })),
    expiresAt: now + TICKET_TTL_MS,
  });

  return ticket;
}

export function consumeAngelOneFeedTicket(
  ticket: string,
): FeedTicket | null {
  if (!/^[a-f0-9]{64}$/i.test(ticket)) return null;

  const value = tickets.get(ticket);

  if (!value) return null;

  // Consume before returning so the ticket can never be reused.
  tickets.delete(ticket);

  if (Date.now() >= value.expiresAt) return null;

  return {
    ...value,
    subscriptions: value.subscriptions.map((item) => ({ ...item })),
  };
}

export function clearAngelOneFeedTicketsForUser(userId: string): void {
  for (const [ticket, value] of tickets.entries()) {
    if (value.userId === userId) {
      tickets.delete(ticket);
    }
  }
}
