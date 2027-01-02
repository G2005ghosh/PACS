import { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import { MASTER_STATUSES, type MasterStatus } from './district.model.js';

export interface SocietyRecord {
  _id: Types.ObjectId;
  code: string;
  name: string;
  registrationNumber: string | null;
  districtId: Types.ObjectId;
  status: MasterStatus;
  isDeleted: boolean;
  deletedAt: Date | null;
  deletedBy: Types.ObjectId | null;
  version: number;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type SocietyDocument = HydratedDocument<SocietyRecord>;
export type SocietyModel = Model<SocietyRecord>;

export const SocietySchema = new Schema<SocietyRecord>(
  {
    code: { type: String, required: true, uppercase: true, trim: true, minlength: 2, maxlength: 32 },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 150 },
    registrationNumber: { type: String, default: null, trim: true, maxlength: 64 },
    districtId: { type: Schema.Types.ObjectId, ref: 'District', required: true },
    status: { type: String, enum: MASTER_STATUSES, required: true, default: 'ACTIVE' },
    isDeleted: { type: Boolean, required: true, default: false },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, default: null },
    version: { type: Number, required: true, default: 1, min: 1 },
    createdBy: { type: Schema.Types.ObjectId, default: null },
    updatedBy: { type: Schema.Types.ObjectId, default: null },
  },
  {
    collection: 'societies',
    timestamps: true,
    versionKey: false,
  },
);

SocietySchema.index(
  { code: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } },
);
SocietySchema.index({ districtId: 1, status: 1, isDeleted: 1 });
