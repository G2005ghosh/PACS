import { Types, type ClientSession } from 'mongoose';
import type { AuditAction, AuditOutcome, AuditSeverity } from '../../../types/auth.js';
import { redactSecretsInText } from '../../../utils/redact.js';
import {
  requireAuthModels,
  type AuthAuditEventDocument,
  type AuthConnectionProvider,
} from '../models/index.js';

const SENSITIVE_AUDIT_KEYS = new Set([
  'password',
  'passwd',
  'pwd',
  'newpassword',
  'currentpassword',
  'passwordhash',
  'passwordhistory',
  'pepper',
  'pepperversion',
  'secret',
  'token',
  'accesstoken',
  'refreshtoken',
  'refreshtokenhash',
  'resettoken',
  'tokenhash',
  'csrftoken',
  'xcsrftoken',
  'privatekey',
  'salt',
  'hash',
  'apikey',
  'auth',
  'authorization',
  'cookie',
  'setcookie',
  'credential',
  'signature',
  'clientsecret',
]);

function normalizeKeyForAuditRedaction(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSensitiveAuditKey(key: string): boolean {
  const normalized = normalizeKeyForAuditRedaction(key);
  if (SENSITIVE_AUDIT_KEYS.has(normalized)) {
    return true;
  }
  for (const segment of key.toLowerCase().split(/[[\]._-]+/)) {
    if (segment.length > 0 && SENSITIVE_AUDIT_KEYS.has(segment)) {
      return true;
    }
  }
  return false;
}

function redactAuditString(input: string): string {
  return redactSecretsInText(input)
    .replace(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
      '[REDACTED_PRIVATE_KEY]',
    )
    .replace(/\$argon2(?:id|i|d)\$[^\s,;'"`]+/gi, '[REDACTED_HASH]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]');
}

function isPlainOrNullProtoObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function deepRedactAuditValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return redactAuditString(value);
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof Types.ObjectId) {
    return value.toString();
  }
  if (seen.has(value)) {
    return '[Circular]';
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => deepRedactAuditValue(item, seen));
    }

    if (!isPlainOrNullProtoObject(value)) {
      return redactAuditString(String(value));
    }

    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      sanitized[key] = isSensitiveAuditKey(key) ? '[REDACTED]' : deepRedactAuditValue(entry, seen);
    }
    return sanitized;
  } finally {
    seen.delete(value);
  }
}

function sanitizeOptionalObjectId(
  id: string | Types.ObjectId | null | undefined,
): Types.ObjectId | null {
  if (id === null || id === undefined) {
    return null;
  }
  if (id instanceof Types.ObjectId) {
    return id;
  }
  return Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;
}

function sanitizeReason(reason: string | null | undefined): string | null {
  if (typeof reason !== 'string' || reason.trim().length === 0) {
    return null;
  }
  return redactAuditString(reason.trim()).slice(0, 500);
}

export interface AppendAuthAuditInput {
  actorUserId?: string | Types.ObjectId | null;
  actorLoginId?: string | null;
  actorRole?: string;
  action: AuditAction | string;
  module?: string;
  recordRef?: string | null;
  recordId?: string | Types.ObjectId | null;
  districtId?: string | Types.ObjectId | null;
  societyId?: string | Types.ObjectId | null;
  pacsId?: string | Types.ObjectId | null;
  previousValue?: unknown;
  updatedValue?: unknown;
  outcome: AuditOutcome;
  severity?: AuditSeverity;
  reason?: string | null;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
  createdAt?: Date;
}

export interface AuthAuditQueryFilter {
  actorUserId?: string;
  action?: string;
  outcome?: AuditOutcome;
  limit?: number;
}

export interface AuthAuditRepository {
  append(input: AppendAuthAuditInput, session?: ClientSession): Promise<AuthAuditEventDocument>;
  findByActorUserId(actorUserId: string, limit?: number): Promise<AuthAuditEventDocument[]>;
  findRecent(filter?: AuthAuditQueryFilter): Promise<AuthAuditEventDocument[]>;
}

export function createAuthAuditRepository(
  getConnection: AuthConnectionProvider,
): AuthAuditRepository {
  function getAuditModel() {
    return requireAuthModels(getConnection).AuthAuditEvent;
  }

  return {
    async append(
      input: AppendAuthAuditInput,
      session?: ClientSession,
    ): Promise<AuthAuditEventDocument> {
      const AuthAuditEvent = getAuditModel();
      const doc = {
        actorUserId: sanitizeOptionalObjectId(input.actorUserId),
        actorLoginId: input.actorLoginId ?? null,
        actorRole: input.actorRole ?? 'ANONYMOUS',
        action: input.action,
        module: input.module ?? 'auth',
        recordRef: input.recordRef ?? null,
        recordId: sanitizeOptionalObjectId(input.recordId),
        districtId: sanitizeOptionalObjectId(input.districtId),
        societyId: sanitizeOptionalObjectId(input.societyId),
        pacsId: sanitizeOptionalObjectId(input.pacsId),
        previousValue:
          input.previousValue === undefined ? null : deepRedactAuditValue(input.previousValue),
        updatedValue:
          input.updatedValue === undefined ? null : deepRedactAuditValue(input.updatedValue),
        outcome: input.outcome,
        severity: input.severity ?? 'LOW',
        reason: sanitizeReason(input.reason),
        ipAddress: (input.ipAddress ?? 'unknown').slice(0, 128),
        userAgent: (input.userAgent ?? 'unknown').slice(0, 512),
        requestId: input.requestId ?? 'unknown',
        createdAt: input.createdAt ?? new Date(),
      };

      if (session !== undefined) {
        const [created] = await AuthAuditEvent.create([doc], { session });
        if (created === undefined) {
          throw new Error('Failed to append audit event');
        }
        return created;
      }

      return AuthAuditEvent.create(doc);
    },

    async findByActorUserId(actorUserId: string, limit = 50): Promise<AuthAuditEventDocument[]> {
      const AuthAuditEvent = getAuditModel();
      if (!Types.ObjectId.isValid(actorUserId)) {
        return [];
      }

      const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
      return AuthAuditEvent.find({ actorUserId }).sort({ createdAt: -1 }).limit(safeLimit).exec();
    },

    async findRecent(filter: AuthAuditQueryFilter = {}): Promise<AuthAuditEventDocument[]> {
      const AuthAuditEvent = getAuditModel();
      const query: Record<string, unknown> = {};

      if (filter.actorUserId !== undefined) {
        if (!Types.ObjectId.isValid(filter.actorUserId)) {
          return [];
        }
        query['actorUserId'] = filter.actorUserId;
      }

      if (filter.action !== undefined) {
        query['action'] = filter.action;
      }

      if (filter.outcome !== undefined) {
        query['outcome'] = filter.outcome;
      }

      const safeLimit = Math.min(Math.max(Math.trunc(filter.limit ?? 50), 1), 200);
      return AuthAuditEvent.find(query).sort({ createdAt: -1 }).limit(safeLimit).exec();
    },
  };
}
