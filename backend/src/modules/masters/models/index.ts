import type { Connection, Model, Schema } from 'mongoose';
import { ErrorCode, ServiceUnavailableError } from '../../../shared/errors.js';
import type { AuthConnectionProvider } from '../../auth/models/index.js';
import { DepartmentSchema, type DepartmentRecord } from '../../rbac/models/department.model.js';
import { UserSchema, type UserRecord } from '../../auth/models/user.model.js';
import { DistrictSchema, type DistrictModel, type DistrictRecord } from './district.model.js';
import { SocietySchema, type SocietyModel, type SocietyRecord } from './society.model.js';
import { PacsSchema, type PacsModel, type PacsRecord } from './pacs.model.js';

export interface MastersModels {
  District: DistrictModel;
  Society: SocietyModel;
  Pacs: PacsModel;
  Department: Model<DepartmentRecord>;
  User: Model<UserRecord>;
}

function getOrRegisterModel<T>(
  connection: Connection,
  name: string,
  schema: Schema,
): Model<T> {
  const existing = connection.models[name] as Model<T> | undefined;
  if (existing !== undefined) {
    return existing;
  }
  return connection.model(name, schema) as unknown as Model<T>;
}

export function requireMastersModels(getConnection: AuthConnectionProvider): MastersModels {
  const connection = getConnection();
  if (connection === null || connection.readyState !== 1) {
    throw new ServiceUnavailableError(
      'Database service is unavailable',
      ErrorCode.SERVICE_UNAVAILABLE,
    );
  }
  const conn = connection as Connection;
  return {
    District: getOrRegisterModel<DistrictRecord>(conn, 'District', DistrictSchema),
    Society: getOrRegisterModel<SocietyRecord>(conn, 'Society', SocietySchema),
    Pacs: getOrRegisterModel<PacsRecord>(conn, 'Pacs', PacsSchema),
    Department: getOrRegisterModel<DepartmentRecord>(conn, 'Department', DepartmentSchema),
    User: getOrRegisterModel<UserRecord>(conn, 'User', UserSchema),
  };
}
