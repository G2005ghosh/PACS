import 'express';
import 'cookie-parser';
import type { AuthenticatedPrincipal } from './auth.js';
import type { RbacContext, ResolvedUserScope } from './rbac.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      validatedQuery?: unknown;
      auth?: AuthenticatedPrincipal;
      rbac?: RbacContext;
      scopeContext?: ResolvedUserScope;
      scopeFilter?: Record<string, unknown>;
    }
  }
}
