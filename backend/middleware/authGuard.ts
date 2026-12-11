/**
 * @fileoverview Role-based access control guard middleware contract for protected routes.
 */

import type { NextFunction, Response } from 'express';
import type { AuthServiceContract, AuthSessionClaims } from '../auth/auth.types';
import type { UserRole } from '../models/entities';
import { createErrorResponse } from '../schemas/common.schema';
import { HttpApiError } from './errorHandler';
import type { RequestWithId } from './requestLogger';

export interface AuthenticatedRequest extends RequestWithId {
  auth?: AuthSessionClaims;
}

export function createAuthGuard(authService: AuthServiceContract, allowedRoles?: UserRole[]) {
  return async function authGuard(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json(createErrorResponse('UNAUTHORIZED', 'Bearer access token is required.', req.requestId));
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json(createErrorResponse('UNAUTHORIZED', 'Empty bearer token.', req.requestId));
      return;
    }

    try {
      const claims = await authService.verifyAccessToken(token);
      if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(claims.role)) {
        res
          .status(403)
          .json(createErrorResponse('FORBIDDEN', 'Insufficient role permissions for this resource.', req.requestId));
        return;
      }
      req.auth = claims;
      next();
    } catch (error) {
      if (error instanceof HttpApiError) {
        res.status(error.statusCode).json(createErrorResponse(error.code, error.message, req.requestId));
        return;
      }
      const message = error instanceof Error ? error.message : 'Authentication failed.';
      const status = message.startsWith('AUTH_NOT_IMPLEMENTED') ? 501 : 401;
      const code = status === 501 ? 'AUTH_NOT_IMPLEMENTED' : 'UNAUTHORIZED';
      res.status(status).json(createErrorResponse(code, message, req.requestId));
    }
  };
}
