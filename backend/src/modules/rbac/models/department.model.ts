import { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import type { DepartmentDto, DepartmentLevel, DepartmentStatus } from '../../../types/rbac.js';
import { DEPARTMENT_LEVELS, DEPARTMENT_STATUSES } from '../constants.js';

export interface DepartmentRecord {
  _id: Types.ObjectId;
  code: string;
  name: string;
  description: string;
  level: DepartmentLevel;
  districtId: Types.ObjectId | null;
  societyId: Types.ObjectId | null;
  pacsId: Types.ObjectId | null;
  parentDepartmentId: Types.ObjectId | null;
  status: DepartmentStatus;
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

export type DepartmentDocument = HydratedDocument<DepartmentRecord>;
export type DepartmentModel = Model<DepartmentRecord>;

function sanitizeDepartmentObject(
  _doc: unknown,
  ret: Record<string, unknown>,
): Record<string, unknown> {
  delete ret['__v'];
  return ret;
}

export const DepartmentSchema = new Schema<DepartmentRecord>(
  {
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      minlength: 2,
      maxlength: 32,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 150,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    level: {
      type: String,
      enum: DEPARTMENT_LEVELS,
      required: true,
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
    parentDepartmentId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    status: {
      type: String,
      enum: DEPARTMENT_STATUSES,
      required: true,
      default: 'ACTIVE',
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
    collection: 'departments',
    timestamps: true,
    toJSON: {
      transform: sanitizeDepartmentObject,
    },
    toObject: {
      transform: sanitizeDepartmentObject,
    },
  },
);

DepartmentSchema.pre('validate', function () {
  if (this.level === 'DISTRICT' && (this.districtId === null || this.districtId === undefined)) {
    this.invalidate('districtId', 'districtId is required when department level is DISTRICT');
  }
  if (this.level === 'SOCIETY' && (this.societyId === null || this.societyId === undefined)) {
    this.invalidate('societyId', 'societyId is required when department level is SOCIETY');
  }
  if (this.level === 'PACS' && (this.pacsId === null || this.pacsId === undefined)) {
    this.invalidate('pacsId', 'pacsId is required when department level is PACS');
  }
});

DepartmentSchema.index(
  { code: 1 },
  {
    unique: true,
    partialFilterExpression: { isDeleted: false },
  },
);
DepartmentSchema.index({ level: 1, districtId: 1, status: 1 });
DepartmentSchema.index({ societyId: 1, status: 1 });

function toNullableIdString(value: Types.ObjectId | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return typeof value === 'string' ? value : value.toString();
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

export interface DepartmentDtoInput {
  _id: Types.ObjectId | string;
  code: string;
  name: string;
  description?: string;
  level: DepartmentLevel;
  districtId?: Types.ObjectId | string | null;
  societyId?: Types.ObjectId | string | null;
  pacsId?: Types.ObjectId | string | null;
  parentDepartmentId?: Types.ObjectId | string | null;
  status: DepartmentStatus;
  version: number;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export function toDepartmentDto(department: DepartmentDtoInput): DepartmentDto {
  return {
    id: typeof department._id === 'string' ? department._id : department._id.toString(),
    code: department.code,
    name: department.name,
    description: department.description ?? '',
    level: department.level,
    districtId: toNullableIdString(department.districtId),
    societyId: toNullableIdString(department.societyId),
    pacsId: toNullableIdString(department.pacsId),
    parentDepartmentId: toNullableIdString(department.parentDepartmentId),
    status: department.status,
    version: department.version,
    createdAt: toIsoString(department.createdAt),
    updatedAt: toIsoString(department.updatedAt),
  };
}
