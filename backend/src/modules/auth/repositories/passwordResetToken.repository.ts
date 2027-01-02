import { Types } from 'mongoose';
import type { PasswordResetChannel } from '../../../types/auth.js';
import {
  requireAuthModels,
  type AuthConnectionProvider,
  type PasswordResetTokenDocument,
} from '../models/index.js';

export interface CreatePasswordResetTokenInput {
  userId: string;
  tokenHash: string;
  ipAddress: string;
  requestedBy?: string;
  channel?: PasswordResetChannel;
  expiresAt: Date;
  createdAt?: Date;
}

export interface PasswordResetTokenRepository {
  invalidateUnusedForUser(userId: string, now: Date): Promise<number>;
  createToken(input: CreatePasswordResetTokenInput): Promise<PasswordResetTokenDocument>;
  findActiveByTokenHash(tokenHash: string, now: Date): Promise<PasswordResetTokenDocument | null>;
  consumeSingleUseAtomic(tokenId: string, now: Date): Promise<PasswordResetTokenDocument | null>;
}

export function createPasswordResetTokenRepository(
  getConnection: AuthConnectionProvider,
): PasswordResetTokenRepository {
  function getResetTokenModel() {
    return requireAuthModels(getConnection).PasswordResetToken;
  }

  return {
    async invalidateUnusedForUser(userId: string, now: Date): Promise<number> {
      const PasswordResetToken = getResetTokenModel();
      if (!Types.ObjectId.isValid(userId)) {
        return 0;
      }

      const result = await PasswordResetToken.updateMany(
        {
          userId,
          usedAt: null,
          expiresAt: { $gt: now },
        },
        {
          $set: {
            expiresAt: now,
          },
        },
      ).exec();

      return result.modifiedCount;
    },

    async createToken(input: CreatePasswordResetTokenInput): Promise<PasswordResetTokenDocument> {
      const PasswordResetToken = getResetTokenModel();
      const createdAt = input.createdAt ?? new Date();

      return PasswordResetToken.create({
        userId: new Types.ObjectId(input.userId),
        tokenHash: input.tokenHash,
        ipAddress: input.ipAddress,
        requestedBy: input.requestedBy ?? 'SELF',
        channel: input.channel ?? 'EMAIL',
        expiresAt: input.expiresAt,
        createdAt,
      });
    },

    async findActiveByTokenHash(
      tokenHash: string,
      now: Date,
    ): Promise<PasswordResetTokenDocument | null> {
      const PasswordResetToken = getResetTokenModel();
      if (tokenHash.length === 0) {
        return null;
      }

      return PasswordResetToken.findOne({
        tokenHash,
        usedAt: null,
        expiresAt: { $gt: now },
      })
        .select('+tokenHash')
        .exec();
    },

    async consumeSingleUseAtomic(
      tokenId: string,
      now: Date,
    ): Promise<PasswordResetTokenDocument | null> {
      const PasswordResetToken = getResetTokenModel();
      if (!Types.ObjectId.isValid(tokenId)) {
        return null;
      }

      return PasswordResetToken.findOneAndUpdate(
        {
          _id: tokenId,
          usedAt: null,
          expiresAt: { $gt: now },
        },
        {
          $set: {
            usedAt: now,
          },
        },
        { returnDocument: 'after' },
      ).exec();
    },
  };
}
