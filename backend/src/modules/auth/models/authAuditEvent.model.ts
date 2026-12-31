import { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import type { AuditOutcome, AuditSeverity } from '../../../types/auth.js';
import { AUDIT_OUTCOMES, AUDIT_SEVERITIES } from '../constants.js';

export interface AuthAuditEventRecord {
  _id: Types.ObjectId;
  actorUserId: Types.ObjectId | null;
  actorLoginId: string | null;
  actorRole: string;
  action: string;
  module: string;
  recordRef: string | null;
  recordId: Types.ObjectId | null;
  districtId: Types.ObjectId | null;
  societyId: Types.ObjectId | null;
  pacsId: Types.ObjectId | null;
  previousValue: unknown;
  updatedValue: unknown;
  outcome: AuditOutcome;
  severity: AuditSeverity;
  reason: string | null;
  ipAddress: string;
  userAgent: string;
  requestId: string;
  createdAt: Date;
}

export type AuthAuditEventDocument = HydratedDocument<AuthAuditEventRecord>;
export type AuthAuditEventModel = Model<AuthAuditEventRecord>;

const IMMUTABLE_AUDIT_ERROR_MESSAGE = 'audit_logs is append-only and immutable';

function throwImmutableAuditError(): never {
  throw new Error(IMMUTABLE_AUDIT_ERROR_MESSAGE);
}

export const AuthAuditEventSchema = new Schema<AuthAuditEventRecord>(
  {
    actorUserId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    actorLoginId: {
      type: String,
      default: null,
    },
    actorRole: {
      type: String,
      required: true,
      default: 'ANONYMOUS',
    },
    action: {
      type: String,
      required: true,
    },
    module: {
      type: String,
      required: true,
      default: 'auth',
    },
    recordRef: {
      type: String,
      default: null,
    },
    recordId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    districtId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    societyId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    pacsId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    previousValue: {
      type: Schema.Types.Mixed,
      default: null,
    },
    updatedValue: {
      type: Schema.Types.Mixed,
      default: null,
    },
    outcome: {
      type: String,
      enum: AUDIT_OUTCOMES,
      required: true,
    },
    severity: {
      type: String,
      enum: AUDIT_SEVERITIES,
      required: true,
      default: 'LOW',
    },
    reason: {
      type: String,
      default: null,
      maxlength: 500,
    },
    ipAddress: {
      type: String,
      required: true,
      default: 'unknown',
    },
    userAgent: {
      type: String,
      required: true,
      default: 'unknown',
      maxlength: 512,
    },
    requestId: {
      type: String,
      required: true,
      default: 'unknown',
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
  },
  {
    collection: 'audit_logs',
    versionKey: false,
  },
);

const IMMUTABLE_QUERY_HOOKS = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
] as const;

for (const hook of IMMUTABLE_QUERY_HOOKS) {
  AuthAuditEventSchema.pre(hook, { document: false, query: true }, () => {
    throwImmutableAuditError();
  });
}

AuthAuditEventSchema.pre('updateOne', { document: true, query: false }, () => {
  throwImmutableAuditError();
});

AuthAuditEventSchema.pre('deleteOne', { document: true, query: false }, () => {
  throwImmutableAuditError();
});

AuthAuditEventSchema.pre('save', function () {
  if (!this.isNew) {
    throwImmutableAuditError();
  }
});

AuthAuditEventSchema.index({ createdAt: -1 });
AuthAuditEventSchema.index({ module: 1, recordRef: 1, createdAt: -1 });
AuthAuditEventSchema.index({ actorUserId: 1, createdAt: -1 });
AuthAuditEventSchema.index({ outcome: 1, createdAt: -1 });
