/**
 * @fileoverview Express security headers middleware.
 */

import type { NextFunction, Request, Response } from 'express';
import { SECURITY_CONSTANTS } from '../config/security';

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', SECURITY_CONSTANTS.CONTENT_TYPE_OPTIONS);
  res.setHeader('Referrer-Policy', SECURITY_CONSTANTS.REFERRER_POLICY);
  res.setHeader('Permissions-Policy', SECURITY_CONSTANTS.PERMISSIONS_POLICY);
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

  const isHttps =
    Boolean(req.secure) ||
    (typeof req.headers['x-forwarded-proto'] === 'string' &&
      req.headers['x-forwarded-proto'].split(',')[0].trim() === 'https');
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (req.path.startsWith('/api/')) {
    res.setHeader('X-Frame-Options', SECURITY_CONSTANTS.FRAME_OPTIONS);
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  } else if (process.env.NODE_ENV === 'production') {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https:",
        "connect-src 'self' https:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; '),
    );
  }

  res.removeHeader('X-Powered-By');
  next();
}
