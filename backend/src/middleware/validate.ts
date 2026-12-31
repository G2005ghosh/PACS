import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import type { ZodType } from 'zod';
import { ValidationError, type ErrorDetail } from '../shared/errors.js';

const FORBIDDEN_PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface ValidateRequestSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

function assertNoUnsafeKeys(
  value: unknown,
  currentPath: string,
  seen: WeakSet<object> = new WeakSet<object>(),
): void {
  if (value === null || typeof value !== 'object') {
    return;
  }

  if (value instanceof Date || Buffer.isBuffer(value)) {
    return;
  }

  if (seen.has(value)) {
    return;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      assertNoUnsafeKeys(value[index], `${currentPath}[${index}]`, seen);
    }
    return;
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(record)) {
    const keyPath = currentPath.length > 0 ? `${currentPath}.${key}` : key;

    if (FORBIDDEN_PROTOTYPE_KEYS.has(key)) {
      throw new ValidationError(
        'Invalid request payload: prohibited object key',
        [{ path: keyPath, message: 'Prototype pollution keys are not allowed' }],
        400,
      );
    }

    if (key.startsWith('$') || key.includes('.')) {
      throw new ValidationError(
        'Invalid request payload: prohibited operator or dotted key',
        [{ path: keyPath, message: 'Keys starting with "$" or containing "." are not allowed' }],
        400,
      );
    }

    assertNoUnsafeKeys(record[key], keyPath, seen);
  }
}

function mapZodIssues(
  target: 'body' | 'query' | 'params',
  issues: readonly { path: readonly PropertyKey[]; message: string; code: string }[],
): ErrorDetail[] {
  return issues.map((issue) => ({
    path: issue.path.length > 0 ? `${target}.${issue.path.map(String).join('.')}` : target,
    message: issue.message,
    code: issue.code,
  }));
}

function assignValidatedQuery(req: Request, parsedQuery: unknown): void {
  req.validatedQuery = parsedQuery;

  const ownDescriptor = Object.getOwnPropertyDescriptor(req, 'query');
  const protoDescriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(req), 'query');
  const descriptor = ownDescriptor ?? protoDescriptor;

  if (
    descriptor === undefined ||
    descriptor.writable === true ||
    typeof descriptor.set === 'function'
  ) {
    try {
      (req as unknown as Record<string, unknown>)['query'] = parsedQuery;
    } catch {
      // Preserve req.validatedQuery if req.query is non-writable
    }
  }
}

export function validateRequest(schemas: ValidateRequestSchemas): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.params !== undefined) {
        assertNoUnsafeKeys(req.params, 'params');
        const parsedParams = schemas.params.safeParse(req.params);
        if (!parsedParams.success) {
          next(
            new ValidationError(
              'Request validation failed',
              mapZodIssues('params', parsedParams.error.issues),
              400,
            ),
          );
          return;
        }
        req.params = parsedParams.data as ParamsDictionary;
      }

      if (schemas.query !== undefined) {
        assertNoUnsafeKeys(req.query, 'query');
        const parsedQuery = schemas.query.safeParse(req.query);
        if (!parsedQuery.success) {
          next(
            new ValidationError(
              'Request validation failed',
              mapZodIssues('query', parsedQuery.error.issues),
              400,
            ),
          );
          return;
        }
        assignValidatedQuery(req, parsedQuery.data);
      }

      if (schemas.body !== undefined) {
        assertNoUnsafeKeys(req.body, 'body');
        const parsedBody = schemas.body.safeParse(req.body);
        if (!parsedBody.success) {
          next(
            new ValidationError(
              'Request validation failed',
              mapZodIssues('body', parsedBody.error.issues),
              400,
            ),
          );
          return;
        }
        req.body = parsedBody.data;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
