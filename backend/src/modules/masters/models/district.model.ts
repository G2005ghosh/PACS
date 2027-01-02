import { Schema, type HydratedDocument, type Model, type Types } from 'mongoose';

export const MASTER_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type MasterStatus = (typeof MASTER_STATUSES)[number];

export interface DistrictRecord {
  _id: Types.ObjectId;
  code: string;
  name: string;
  stateCode: string | null;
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

export type DistrictDocument = HydratedDocument<DistrictRecord>;
export type DistrictModel = Model<DistrictRecord>;

export const DistrictSchema = new Schema<DistrictRecord>(
  {
    code: { type: String, required: true, uppercase: true, trim: true, minlength: 2, maxlength: 32 },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 150 },
    stateCode: { type: String, default: null, uppercase: true, trim: true, maxlength: 16 },
    status: { type: String, enum: MASTER_STATUSES, required: true, default: 'ACTIVE' },
    isDeleted: { type: Boolean, required: true, default: false },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, default: null },
    version: { type: Number, required: true, default: 1, min: 1 },
    createdBy: { type: Schema.Types.ObjectId, default: null },
    updatedBy: { type: Schema.Types.ObjectId, default: null },
  },
  {
    collection: 'districts',
    timestamps: true,
    versionKey: false,
  },
);

DistrictSchema.index(
  { code: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } },
);
DistrictSchema.index({ status: 1, isDeleted: 1, name: 1 });
