import { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import type { AuthSessionDto, SessionRevokeReason } from '../../../types/auth.js';

export interface SessionRecord {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  refreshTokenHash: string;
  tokenFamilyId: string;
  ipAddress: string;
  userAgent: string;
  createdAt: Date;
  lastActivityAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: SessionRevokeReason | string | null;
  replacedBySessionId: Types.ObjectId | null;
}

export type SessionDocument = HydratedDocument<SessionRecord>;
export type SessionModel = Model<SessionRecord>;

function sanitizeSessionObject(
  _doc: unknown,
  ret: Record<string, unknown>,
): Record<string, unknown> {
  delete ret['refreshTokenHash'];
  delete ret['__v'];
  return ret;
}

export const SessionSchema = new Schema<SessionRecord>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    refreshTokenHash: {
      type: String,
      required: true,
      select: false,
    },
    tokenFamilyId: {
      type: String,
      required: true,
    },
    ipAddress: {
      type: String,
      required: true,
      maxlength: 128,
    },
    userAgent: {
      type: String,
      required: true,
      default: 'unknown',
      maxlength: 512,
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    lastActivityAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedReason: {
      type: String,
      default: null,
    },
    replacedBySessionId: {
      type: Schema.Types.ObjectId,
      ref: 'Session',
      default: null,
    },
  },
  {
    collection: 'sessions',
    toJSON: {
      transform: sanitizeSessionObject,
    },
    toObject: {
      transform: sanitizeSessionObject,
    },
  },
);

SessionSchema.index({ refreshTokenHash: 1 }, { unique: true });
SessionSchema.index({ userId: 1, revokedAt: 1 });
SessionSchema.index({ tokenFamilyId: 1, revokedAt: 1 });
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface AuthSessionInput {
  _id: Types.ObjectId | string;
  ipAddress: string;
  userAgent: string;
  createdAt: Date | string;
  lastActivityAt: Date | string;
  expiresAt: Date | string;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

export function toAuthSessionDto(
  session: AuthSessionInput,
  currentSessionId?: string,
): AuthSessionDto {
  const id = typeof session._id === 'string' ? session._id : session._id.toString();
  return {
    id,
    ipAddress: session.ipAddress,
    userAgent: session.userAgent,
    createdAt: toIsoString(session.createdAt),
    lastActivityAt: toIsoString(session.lastActivityAt),
    expiresAt: toIsoString(session.expiresAt),
    isCurrent: currentSessionId !== undefined && id === currentSessionId,
  };
}
