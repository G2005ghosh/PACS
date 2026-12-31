import type { Connection, Model, Schema } from 'mongoose';
import type { DatabaseConnectionLike } from '../../../database/mongoose.js';
import { ErrorCode, ServiceUnavailableError } from '../../../shared/errors.js';
import {
  AuthAuditEventSchema,
  type AuthAuditEventModel,
  type AuthAuditEventRecord,
} from './authAuditEvent.model.js';
import {
  PasswordResetTokenSchema,
  type PasswordResetTokenModel,
  type PasswordResetTokenRecord,
} from './passwordResetToken.model.js';
import { SessionSchema, type SessionModel, type SessionRecord } from './session.model.js';
import { UserSchema, type UserModel, type UserRecord } from './user.model.js';

export const AUTH_MODEL_NAMES = {
  User: 'User',
  Session: 'Session',
  PasswordResetToken: 'PasswordResetToken',
  AuthAuditEvent: 'AuthAuditEvent',
} as const;

export interface AuthModels {
  User: UserModel;
  Session: SessionModel;
  PasswordResetToken: PasswordResetTokenModel;
  AuthAuditEvent: AuthAuditEventModel;
}

export type AuthConnectionProvider = () => Connection | DatabaseConnectionLike | null;

function getOrRegisterModel<T>(connection: Connection, name: string, schema: Schema<T>): Model<T> {
  const existing = connection.models[name] as Model<T> | undefined;
  if (existing !== undefined) {
    return existing;
  }
  return connection.model<T>(name, schema);
}

export function getAuthModels(connection: Connection): AuthModels {
  return {
    User: getOrRegisterModel<UserRecord>(connection, AUTH_MODEL_NAMES.User, UserSchema),
    Session: getOrRegisterModel<SessionRecord>(connection, AUTH_MODEL_NAMES.Session, SessionSchema),
    PasswordResetToken: getOrRegisterModel<PasswordResetTokenRecord>(
      connection,
      AUTH_MODEL_NAMES.PasswordResetToken,
      PasswordResetTokenSchema,
    ),
    AuthAuditEvent: getOrRegisterModel<AuthAuditEventRecord>(
      connection,
      AUTH_MODEL_NAMES.AuthAuditEvent,
      AuthAuditEventSchema,
    ),
  };
}

export function requireAuthModels(getConnection: AuthConnectionProvider): AuthModels {
  const connection = getConnection();
  if (connection === null || connection.readyState !== 1) {
    throw new ServiceUnavailableError(
      'Database service is unavailable',
      ErrorCode.SERVICE_UNAVAILABLE,
    );
  }

  const candidate = connection as Partial<Connection>;
  if (
    typeof candidate.model !== 'function' ||
    typeof candidate.models !== 'object' ||
    candidate.models === null
  ) {
    throw new ServiceUnavailableError(
      'Database service is unavailable',
      ErrorCode.SERVICE_UNAVAILABLE,
    );
  }

  return getAuthModels(connection as Connection);
}

export {
  AuthAuditEventSchema,
  type AuthAuditEventDocument,
  type AuthAuditEventModel,
  type AuthAuditEventRecord,
} from './authAuditEvent.model.js';
export {
  PasswordResetTokenSchema,
  type PasswordResetTokenDocument,
  type PasswordResetTokenModel,
  type PasswordResetTokenRecord,
} from './passwordResetToken.model.js';
export {
  SessionSchema,
  toAuthSessionDto,
  type AuthSessionInput,
  type SessionDocument,
  type SessionModel,
  type SessionRecord,
} from './session.model.js';
export {
  UserSchema,
  toSafeUserDto,
  toUserScope,
  type SafeUserInput,
  type UserDocument,
  type UserModel,
  type UserRecord,
  type UserScopeDocument,
  type UserScopeLike,
} from './user.model.js';
