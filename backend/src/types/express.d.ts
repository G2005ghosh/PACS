import 'express';
import 'cookie-parser';
import type { AuthenticatedPrincipal } from './auth.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      validatedQuery?: unknown;
      auth?: AuthenticatedPrincipal;
    }
  }
}
