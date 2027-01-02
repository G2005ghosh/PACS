import { z } from 'zod';
import {
  DEFAULT_PAGE_SIZE,
  DEPARTMENT_LEVELS,
  MAX_PAGE_SIZE,
  OBJECT_ID_HEX_REGEX,
} from '../../rbac/constants.js';
import { MASTER_STATUSES } from '../models/district.model.js';

const objectIdSchema = z
  .string()
  .trim()
  .regex(OBJECT_ID_HEX_REGEX, 'Must be a valid 24-character hex ObjectId');

export const masterIdParamsSchema = z.object({ id: objectIdSchema }).strict();

export const listMastersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    search: z.string().trim().min(1).max(100).optional(),
    status: z.enum(MASTER_STATUSES).optional(),
    districtId: objectIdSchema.optional(),
    societyId: objectIdSchema.optional(),
    level: z.enum(DEPARTMENT_LEVELS).optional(),
  })
  .strict();

export const createDistrictBodySchema = z
  .object({
    code: z.string().trim().toUpperCase().min(2).max(32),
    name: z.string().trim().min(2).max(150),
    stateCode: z.string().trim().toUpperCase().max(16).optional(),
  })
  .strict();

export const updateDistrictBodySchema = z
  .object({
    code: z.string().trim().toUpperCase().min(2).max(32).optional(),
    name: z.string().trim().min(2).max(150).optional(),
    stateCode: z.string().trim().toUpperCase().max(16).nullable().optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict()
  .refine((d) => d.code !== undefined || d.name !== undefined || d.stateCode !== undefined, {
    message: 'At least one updatable field is required',
  });

export const createSocietyBodySchema = z
  .object({
    code: z.string().trim().toUpperCase().min(2).max(32),
    name: z.string().trim().min(2).max(150),
    registrationNumber: z.string().trim().max(64).optional(),
    districtId: objectIdSchema,
  })
  .strict();

export const updateSocietyBodySchema = z
  .object({
    code: z.string().trim().toUpperCase().min(2).max(32).optional(),
    name: z.string().trim().min(2).max(150).optional(),
    registrationNumber: z.string().trim().max(64).nullable().optional(),
    districtId: objectIdSchema.optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict()
  .refine(
    (d) =>
      d.code !== undefined ||
      d.name !== undefined ||
      d.registrationNumber !== undefined ||
      d.districtId !== undefined,
    { message: 'At least one updatable field is required' },
  );

export const createPacsBodySchema = z
  .object({
    code: z.string().trim().toUpperCase().min(2).max(32),
    name: z.string().trim().min(2).max(150),
    registrationNumber: z.string().trim().max(64).optional(),
    districtId: objectIdSchema,
    societyId: objectIdSchema,
  })
  .strict();

/**
 * Explicitly excludes `status` so PACS profile updates (pacs:update_profile)
 * can never silently change operational status (pacs:change_status).
 */
export const updatePacsProfileBodySchema = z
  .object({
    code: z.string().trim().toUpperCase().min(2).max(32).optional(),
    name: z.string().trim().min(2).max(150).optional(),
    registrationNumber: z.string().trim().max(64).nullable().optional(),
    districtId: objectIdSchema.optional(),
    societyId: objectIdSchema.optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict()
  .refine(
    (d) =>
      d.code !== undefined ||
      d.name !== undefined ||
      d.registrationNumber !== undefined ||
      d.districtId !== undefined ||
      d.societyId !== undefined,
    { message: 'At least one updatable profile field is required' },
  );

export const createDepartmentBodySchema = z
  .object({
    code: z.string().trim().toUpperCase().min(2).max(32),
    name: z.string().trim().min(2).max(150),
    description: z.string().trim().max(500).optional().default(''),
    level: z.enum(DEPARTMENT_LEVELS),
    districtId: objectIdSchema.nullable().optional().default(null),
    societyId: objectIdSchema.nullable().optional().default(null),
    pacsId: objectIdSchema.nullable().optional().default(null),
  })
  .strict();

export const updateDepartmentBodySchema = z
  .object({
    code: z.string().trim().toUpperCase().min(2).max(32).optional(),
    name: z.string().trim().min(2).max(150).optional(),
    description: z.string().trim().max(500).optional(),
    level: z.enum(DEPARTMENT_LEVELS).optional(),
    districtId: objectIdSchema.nullable().optional(),
    societyId: objectIdSchema.nullable().optional(),
    pacsId: objectIdSchema.nullable().optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict()
  .refine(
    (d) =>
      d.code !== undefined ||
      d.name !== undefined ||
      d.description !== undefined ||
      d.level !== undefined ||
      d.districtId !== undefined ||
      d.societyId !== undefined ||
      d.pacsId !== undefined,
    { message: 'At least one updatable field is required' },
  );

export const updateMasterStatusBodySchema = z
  .object({
    status: z.enum(MASTER_STATUSES),
    reason: z.string().trim().max(300).optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export type ListMastersQuery = z.infer<typeof listMastersQuerySchema>;
export type CreateDistrictBody = z.infer<typeof createDistrictBodySchema>;
export type UpdateDistrictBody = z.infer<typeof updateDistrictBodySchema>;
export type CreateSocietyBody = z.infer<typeof createSocietyBodySchema>;
export type UpdateSocietyBody = z.infer<typeof updateSocietyBodySchema>;
export type CreatePacsBody = z.infer<typeof createPacsBodySchema>;
export type UpdatePacsProfileBody = z.infer<typeof updatePacsProfileBodySchema>;
export type CreateDepartmentBody = z.infer<typeof createDepartmentBodySchema>;
export type UpdateDepartmentBody = z.infer<typeof updateDepartmentBodySchema>;
export type UpdateMasterStatusBody = z.infer<typeof updateMasterStatusBodySchema>;
