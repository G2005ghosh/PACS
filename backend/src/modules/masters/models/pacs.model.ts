import { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';
import { MASTER_STATUSES, type MasterStatus } from './district.model.js';

export interface PacsRecord {
  _id: Types.ObjectId;
  code: string;
  name: string;
  registrationNumber: string | null;
  districtId: Types.ObjectId;
  societyId: Types.ObjectId;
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

export type PacsDocument = HydratedDocument<PacsRecord>;
export type PacsModel = Model<PacsRecord>;

export const PacsSchema = new Schema<PacsRecord>(
  {
    code: { type: String, required: true, uppercase: true, trim: true, minlength: 2, maxlength: 32 },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 150 },
    registrationNumber: { type: String, default: null, trim: true, maxlength: 64 },
    districtId: { type: Schema.Types.ObjectId, ref: 'District', required: true },
    societyId: { type: Schema.Types.ObjectId, ref: 'Society', required: true },
    status: { type: String, enum: MASTER_STATUSES, required: true, default: 'ACTIVE' },
    isDeleted: { type: Boolean, required: true, default: false },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, default: null },
    version: { type: Number, required: true, default: 1, min: 1 },
    createdBy: { type: Schema.Types.ObjectId, default: null },
    updatedBy: { type: Schema.Types.ObjectId, default: null },
  },
  {
    collection: 'pacs',
    timestamps: true,
    versionKey: false,
  },
);

PacsSchema.index(
  { code: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } },
);
PacsSchema.index({ societyId: 1, status: 1, isDeleted: 1 });
PacsSchema.index({ districtId: 1, societyId: 1, isDeleted: 1 });
