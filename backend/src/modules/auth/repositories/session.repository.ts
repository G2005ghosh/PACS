import { Types, type ClientSession } from 'mongoose';
import type { AuthSessionDto, SessionRevokeReason } from '../../../types/auth.js';
import { SESSION_REVOKE_REASONS } from '../constants.js';
import {
  requireAuthModels,
  toAuthSessionDto,
  type AuthConnectionProvider,
  type SessionDocument,
} from '../models/index.js';

export interface CreateSessionInput {
  userId: string;
  refreshTokenHash: string;
  tokenFamilyId: string;
  ipAddress: string;
  userAgent: string;
  expiresAt: Date;
  now?: Date;
}

export interface RotateSessionAtomicInput {
  parentRefreshTokenHash: string;
  newRefreshTokenHash: string;
  ipAddress: string;
  userAgent: string;
  now: Date;
}

export type RotateSessionResult =
  | {
      status: 'ROTATED';
      parentSession: SessionDocument;
      newSession: SessionDocument;
    }
  | {
      status: 'NOT_FOUND';
    }
  | {
      status: 'EXPIRED';
      session: SessionDocument;
    }
  | {
      status: 'REUSE_DETECTED';
      reason: 'ALREADY_REVOKED' | 'CONCURRENT_RACE';
      session: SessionDocument;
      tokenFamilyId: string;
      userId: string;
    };

export interface SessionRepository {
  createSession(input: CreateSessionInput): Promise<SessionDocument>;
  findByRefreshTokenHash(refreshTokenHash: string): Promise<SessionDocument | null>;
  findById(sessionId: string): Promise<SessionDocument | null>;
  findActiveById(sessionId: string, now?: Date): Promise<SessionDocument | null>;
  listActiveByUserId(
    userId: string,
    now: Date,
    currentSessionId?: string,
  ): Promise<AuthSessionDto[]>;
  rotateSessionAtomic(input: RotateSessionAtomicInput): Promise<RotateSessionResult>;
  revokeById(sessionId: string, reason: SessionRevokeReason, now: Date): Promise<boolean>;
  revokeOwnedById(
    sessionId: string,
    userId: string,
    reason: SessionRevokeReason,
    now: Date,
  ): Promise<boolean>;
  revokeFamily(tokenFamilyId: string, reason: SessionRevokeReason, now: Date): Promise<number>;
  revokeAllByUserId(
    userId: string,
    reason: SessionRevokeReason,
    now: Date,
    session?: ClientSession,
  ): Promise<number>;
  touchLastActivity(sessionId: string, at: Date): Promise<void>;
}

export function createSessionRepository(getConnection: AuthConnectionProvider): SessionRepository {
  function getSessionModel() {
    return requireAuthModels(getConnection).Session;
  }

  return {
    async createSession(input: CreateSessionInput): Promise<SessionDocument> {
      const Session = getSessionModel();
      const now = input.now ?? new Date();
      return Session.create({
        userId: new Types.ObjectId(input.userId),
        refreshTokenHash: input.refreshTokenHash,
        tokenFamilyId: input.tokenFamilyId,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        createdAt: now,
        lastActivityAt: now,
        expiresAt: input.expiresAt,
      });
    },

    async findByRefreshTokenHash(refreshTokenHash: string): Promise<SessionDocument | null> {
      const Session = getSessionModel();
      if (refreshTokenHash.length === 0) {
        return null;
      }
      return Session.findOne({ refreshTokenHash }).select('+refreshTokenHash').exec();
    },

    async findById(sessionId: string): Promise<SessionDocument | null> {
      const Session = getSessionModel();
      if (!Types.ObjectId.isValid(sessionId)) {
        return null;
      }
      return Session.findById(sessionId).exec();
    },

    async findActiveById(sessionId: string, now = new Date()): Promise<SessionDocument | null> {
      const Session = getSessionModel();
      if (!Types.ObjectId.isValid(sessionId)) {
        return null;
      }
      return Session.findOne({
        _id: sessionId,
        revokedAt: null,
        expiresAt: { $gt: now },
      }).exec();
    },

    async listActiveByUserId(
      userId: string,
      now: Date,
      currentSessionId?: string,
    ): Promise<AuthSessionDto[]> {
      const Session = getSessionModel();
      if (!Types.ObjectId.isValid(userId)) {
        return [];
      }

      const sessions = await Session.find({
        userId,
        revokedAt: null,
        expiresAt: { $gt: now },
      })
        .sort({ lastActivityAt: -1, createdAt: -1 })
        .exec();

      return sessions.map((session) => toAuthSessionDto(session, currentSessionId));
    },

    async rotateSessionAtomic(input: RotateSessionAtomicInput): Promise<RotateSessionResult> {
      const Session = getSessionModel();
      const parent = await Session.findOne({
        refreshTokenHash: input.parentRefreshTokenHash,
      })
        .select('+refreshTokenHash')
        .exec();

      if (parent === null) {
        return { status: 'NOT_FOUND' };
      }

      if (parent.revokedAt !== null) {
        await Session.updateMany(
          { tokenFamilyId: parent.tokenFamilyId, revokedAt: null },
          {
            $set: {
              revokedAt: input.now,
              revokedReason: SESSION_REVOKE_REASONS.TOKEN_REUSE_DETECTED,
            },
          },
        ).exec();

        return {
          status: 'REUSE_DETECTED',
          reason: 'ALREADY_REVOKED',
          session: parent,
          tokenFamilyId: parent.tokenFamilyId,
          userId: parent.userId.toString(),
        };
      }

      if (parent.expiresAt.getTime() <= input.now.getTime()) {
        await Session.updateOne(
          { _id: parent._id, revokedAt: null },
          {
            $set: {
              revokedAt: input.now,
              revokedReason: SESSION_REVOKE_REASONS.SESSION_EXPIRED,
            },
          },
        ).exec();

        return {
          status: 'EXPIRED',
          session: parent,
        };
      }

      const child = await Session.create({
        userId: parent.userId,
        refreshTokenHash: input.newRefreshTokenHash,
        tokenFamilyId: parent.tokenFamilyId,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        createdAt: input.now,
        lastActivityAt: input.now,
        expiresAt: parent.expiresAt,
      });

      let claimedParent: SessionDocument | null = null;
      try {
        claimedParent = await Session.findOneAndUpdate(
          {
            _id: parent._id,
            refreshTokenHash: input.parentRefreshTokenHash,
            revokedAt: null,
          },
          {
            $set: {
              revokedAt: input.now,
              revokedReason: SESSION_REVOKE_REASONS.ROTATED,
              replacedBySessionId: child._id,
            },
          },
          { returnDocument: 'after' },
        ).exec();
      } catch (err) {
        await Session.deleteOne({ _id: child._id })
          .exec()
          .catch(() => undefined);
        throw err;
      }

      if (claimedParent === null) {
        await Session.deleteOne({ _id: child._id })
          .exec()
          .catch(() => undefined);
        await Session.updateMany(
          { tokenFamilyId: parent.tokenFamilyId, revokedAt: null },
          {
            $set: {
              revokedAt: input.now,
              revokedReason: SESSION_REVOKE_REASONS.TOKEN_REUSE_DETECTED,
            },
          },
        ).exec();

        return {
          status: 'REUSE_DETECTED',
          reason: 'CONCURRENT_RACE',
          session: parent,
          tokenFamilyId: parent.tokenFamilyId,
          userId: parent.userId.toString(),
        };
      }

      return {
        status: 'ROTATED',
        parentSession: claimedParent,
        newSession: child,
      };
    },

    async revokeById(sessionId: string, reason: SessionRevokeReason, now: Date): Promise<boolean> {
      const Session = getSessionModel();
      if (!Types.ObjectId.isValid(sessionId)) {
        return false;
      }

      const result = await Session.updateOne(
        { _id: sessionId, revokedAt: null },
        { $set: { revokedAt: now, revokedReason: reason } },
      ).exec();

      return result.modifiedCount > 0;
    },

    async revokeOwnedById(
      sessionId: string,
      userId: string,
      reason: SessionRevokeReason,
      now: Date,
    ): Promise<boolean> {
      const Session = getSessionModel();
      if (!Types.ObjectId.isValid(sessionId) || !Types.ObjectId.isValid(userId)) {
        return false;
      }

      const result = await Session.updateOne(
        { _id: sessionId, userId, revokedAt: null },
        { $set: { revokedAt: now, revokedReason: reason } },
      ).exec();

      return result.modifiedCount > 0;
    },

    async revokeFamily(
      tokenFamilyId: string,
      reason: SessionRevokeReason,
      now: Date,
    ): Promise<number> {
      const Session = getSessionModel();
      if (tokenFamilyId.length === 0) {
        return 0;
      }

      const result = await Session.updateMany(
        { tokenFamilyId, revokedAt: null },
        { $set: { revokedAt: now, revokedReason: reason } },
      ).exec();

      return result.modifiedCount;
    },

    async revokeAllByUserId(
      userId: string,
      reason: SessionRevokeReason,
      now: Date,
      session?: ClientSession,
    ): Promise<number> {
      const Session = getSessionModel();
      if (!Types.ObjectId.isValid(userId)) {
        return 0;
      }

      const result =
        session !== undefined
          ? await Session.updateMany(
              { userId, revokedAt: null },
              { $set: { revokedAt: now, revokedReason: reason } },
              { session },
            ).exec()
          : await Session.updateMany(
              { userId, revokedAt: null },
              { $set: { revokedAt: now, revokedReason: reason } },
            ).exec();

      return result.modifiedCount;
    },

    async touchLastActivity(sessionId: string, at: Date): Promise<void> {
      const Session = getSessionModel();
      if (!Types.ObjectId.isValid(sessionId)) {
        return;
      }

      await Session.updateOne(
        { _id: sessionId, revokedAt: null },
        { $set: { lastActivityAt: at } },
      ).exec();
    },
  };
}
