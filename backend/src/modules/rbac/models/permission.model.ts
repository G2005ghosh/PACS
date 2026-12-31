import { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import type { PermissionCode, PermissionDto, PermissionModule } from '../../../types/rbac.js';

export interface PermissionRecord {
  _id: Types.ObjectId;
  code: string;
  module: string;
  action: string;
  description: string;
  isActive: boolean;
  isDeleted: boolean;
  deletedAt: Date | null;
  deletedBy: Types.ObjectId | null;
  version: number;
  schemaVersion: number;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PermissionDocument = HydratedDocument<PermissionRecord>;
export type PermissionModel = Model<PermissionRecord>;

function sanitizePermissionObject(
  _doc: unknown,
  ret: Record<string, unknown>,
): Record<string, unknown> {
  delete ret['__v'];
  return ret;
}

export const PermissionSchema = new Schema<PermissionRecord>(
  {
    code: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 120,
    },
    module: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },
    isDeleted: {
      type: Boolean,
      required: true,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    version: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    schemaVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      default: null,
    },
  },
  {
    collection: 'permissions',
    timestamps: true,
    toJSON: {
      transform: sanitizePermissionObject,
    },
    toObject: {
      transform: sanitizePermissionObject,
    },
  },
);

PermissionSchema.index(
  { code: 1 },
  {
    unique: true,
    partialFilterExpression: { isDeleted: false },
  },
);
PermissionSchema.index({ module: 1, isActive: 1 });

export interface PermissionDtoInput {
  _id?: Types.ObjectId | string;
  code: string;
  module: string;
  action: string;
  description?: string;
  isActive: boolean;
}

export function toPermissionDto(permission: PermissionDtoInput): PermissionDto {
  const dto: PermissionDto = {
    code: permission.code as PermissionCode,
    module: permission.module as PermissionModule,
    action: permission.action,
    description: permission.description ?? '',
    isActive: permission.isActive,
  };

  if (permission._id !== undefined) {
    dto.id = typeof permission._id === 'string' ? permission._id : permission._id.toString();
  }

  return dto;
}
