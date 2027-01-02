import { Types } from 'mongoose';
import type { PasswordHistoryEntry } from '../../../types/auth.js';
import { PASSWORD_POLICY_LIMITS } from '../constants.js';
import {
  requireAuthModels,
  type AuthConnectionProvider,
  type UserDocument,
} from '../models/index.js';

export interface UpdatePasswordAndBumpTokenVersionInput {
  userId: string;
  passwordHash: string;
  pepperVersion: number;
  passwordHistory: readonly PasswordHistoryEntry[];
  passwordChangedAt: Date;
  mustChangePassword?: boolean;
}

export interface UserRepository {
  findByNormalizedLoginIdForAuth(loginId: string): Promise<UserDocument | null>;
  findActiveById(userId: string): Promise<UserDocument | null>;
  findByIdWithPasswordHistory(userId: string): Promise<UserDocument | null>;
  updatePasswordRehash(userId: string, passwordHash: string, pepperVersion: number): Promise<void>;
  updateLastLogin(userId: string, at: Date): Promise<void>;
  updatePasswordAndBumpTokenVersion(
    input: UpdatePasswordAndBumpTokenVersionInput,
  ): Promise<UserDocument | null>;
  incrementTokenVersion(userId: string): Promise<number | null>;
}

export function createUserRepository(getConnection: AuthConnectionProvider): UserRepository {
  function getUserModel() {
    return requireAuthModels(getConnection).User;
  }

  return {
    async findByNormalizedLoginIdForAuth(loginId: string): Promise<UserDocument | null> {
      const User = getUserModel();
      const normalizedLoginId = loginId.trim().toLowerCase();
      if (normalizedLoginId.length === 0) {
        return null;
      }

      return User.findOne({ loginId: normalizedLoginId, isDeleted: false })
        .select('+passwordHash +pepperVersion +failedLoginAttempts +lockUntil')
        .exec();
    },

    async findActiveById(userId: string): Promise<UserDocument | null> {
      const User = getUserModel();
      if (!Types.ObjectId.isValid(userId)) {
        return null;
      }

      return User.findOne({ _id: userId, isDeleted: false }).exec();
    },

    async findByIdWithPasswordHistory(userId: string): Promise<UserDocument | null> {
      const User = getUserModel();
      if (!Types.ObjectId.isValid(userId)) {
        return null;
      }

      return User.findOne({ _id: userId, isDeleted: false })
        .select('+passwordHash +pepperVersion +passwordHistory')
        .exec();
    },

    async updatePasswordRehash(
      userId: string,
      passwordHash: string,
      pepperVersion: number,
    ): Promise<void> {
      const User = getUserModel();
      if (!Types.ObjectId.isValid(userId)) {
        return;
      }

      await User.updateOne(
        { _id: userId, isDeleted: false },
        {
          $set: {
            passwordHash,
            pepperVersion,
          },
        },
      ).exec();
    },

    async updateLastLogin(userId: string, at: Date): Promise<void> {
      const User = getUserModel();
      if (!Types.ObjectId.isValid(userId)) {
        return;
      }

      await User.updateOne(
        { _id: userId, isDeleted: false },
        {
          $set: {
            lastLoginAt: at,
          },
        },
      ).exec();
    },

    async updatePasswordAndBumpTokenVersion(
      input: UpdatePasswordAndBumpTokenVersionInput,
    ): Promise<UserDocument | null> {
      const User = getUserModel();
      if (!Types.ObjectId.isValid(input.userId)) {
        return null;
      }

      const boundedHistory = input.passwordHistory.slice(-PASSWORD_POLICY_LIMITS.historyCount);

      return User.findOneAndUpdate(
        { _id: input.userId, isDeleted: false },
        {
          $set: {
            passwordHash: input.passwordHash,
            pepperVersion: input.pepperVersion,
            passwordHistory: boundedHistory,
            passwordChangedAt: input.passwordChangedAt,
            mustChangePassword: input.mustChangePassword ?? false,
          },
          $inc: {
            tokenVersion: 1,
            version: 1,
          },
        },
        { returnDocument: 'after' },
      ).exec();
    },

    async incrementTokenVersion(userId: string): Promise<number | null> {
      const User = getUserModel();
      if (!Types.ObjectId.isValid(userId)) {
        return null;
      }

      const updated = await User.findOneAndUpdate(
        { _id: userId, isDeleted: false },
        {
          $inc: {
            tokenVersion: 1,
            version: 1,
          },
        },
        { returnDocument: 'after' },
      ).exec();

      return updated?.tokenVersion ?? null;
    },
  };
}
