import { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import type { PasswordResetChannel } from '../../../types/auth.js';
import { PASSWORD_RESET_CHANNELS } from '../constants.js';

export interface PasswordResetTokenRecord {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenHash: string;
  ipAddress: string;
  requestedBy: string;
  channel: PasswordResetChannel;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export type PasswordResetTokenDocument = HydratedDocument<PasswordResetTokenRecord>;
export type PasswordResetTokenModel = Model<PasswordResetTokenRecord>;

function sanitizeResetTokenObject(
  _doc: unknown,
  ret: Record<string, unknown>,
): Record<string, unknown> {
  delete ret['tokenHash'];
  delete ret['__v'];
  return ret;
}

export const PasswordResetTokenSchema = new Schema<PasswordResetTokenRecord>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      select: false,
    },
    ipAddress: {
      type: String,
      required: true,
      maxlength: 128,
    },
    requestedBy: {
      type: String,
      required: true,
      default: 'SELF',
    },
    channel: {
      type: String,
      enum: PASSWORD_RESET_CHANNELS,
      required: true,
      default: 'EMAIL',
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    collection: 'password_reset_tokens',
    toJSON: {
      transform: sanitizeResetTokenObject,
    },
    toObject: {
      transform: sanitizeResetTokenObject,
    },
  },
);

PasswordResetTokenSchema.index({ tokenHash: 1 }, { unique: true });
PasswordResetTokenSchema.index({ userId: 1, createdAt: -1 });
PasswordResetTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
