/**
 * @fileoverview Price alert & notification engine contracts.
 */

import type { AlertRuleEntity } from '../../models/entities';

export interface NotificationMessage {
  id: string;
  userId: string;
  title: string;
  body: string;
  severity: 'INFO' | 'WARNING' | 'ALERT';
  createdAt: string;
  readAt: string | null;
}

export interface NotificationServiceContract {
  evaluateAlertRule(rule: AlertRuleEntity, latestPriceInr: number, pctChange: number): boolean;
  dispatchInApp(message: Omit<NotificationMessage, 'id' | 'createdAt' | 'readAt'>): Promise<NotificationMessage>;
}
