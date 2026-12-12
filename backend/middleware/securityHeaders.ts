/**
 * @fileoverview Express security headers middleware.
 */

import type { NextFunction, Request, Response } from 'express';
import { SECURITY_CONSTANTS } from '../config/security';

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', SECURITY_CONSTANTS.CONTENT_TYPE_OPTIONS);
  if (req.path.startsWith('/api/')) {
    res.setHeader('X-Frame-Options', SECURITY_CONSTANTS.FRAME_OPTIONS);
  }
  res.setHeader('Referrer-Policy', SECURITY_CONSTANTS.REFERRER_POLICY);
  res.setHeader('Permissions-Policy', SECURITY_CONSTANTS.PERMISSIONS_POLICY);
  res.removeHeader('X-Powered-By');
  next();
}
