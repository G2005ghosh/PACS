import { z } from 'zod';
import { USER_STATUSES } from '../../auth/constants.js';
import {
  DEFAULT_PAGE_SIZE,
  isKnownPermissionCode,
  isRoleScopeAllowed,
  MAX_PAGE_SIZE,
  OBJECT_ID_HEX_REGEX,
  OFFICIAL_ROLES,
  PERMISSION_MODULES,
  SCOPE_TYPES,
} from '../constants.js';

const objectIdStringSchema = z
  .string()
  .trim()
  .regex(OBJECT_ID_HEX_REGEX, 'Must be a valid 24-character hex ObjectId');

const optionalBooleanQuerySchema = z
  .union([z.boolean(), z.enum(['true', 'false']).transform((value) => value === 'true')])
  .optional();

const knownPermissionCodeSchema = z
  .string()
  .trim()
  .min(3, 'Permission code is required')
  .max(120, 'Permission code must not exceed 120 characters')
  .refine((val) => !val.includes('*') && isKnownPermissionCode(val), {
    message: 'Unknown or wildcard permission code is not allowed',
  });

export const objectIdParamsSchema = z
  .object({
    id: objectIdStringSchema,
  })
  .strict();

export const listPermissionsQuerySchema = z
  .object({
    module: z.enum(PERMISSION_MODULES).optional(),
    isActive: optionalBooleanQuerySchema,
  })
  .strict();

export const listRolesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    isActive: optionalBooleanQuerySchema,
  })
  .strict();

export const listUsersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    roleCode: z.enum(OFFICIAL_ROLES).optional(),
    status: z.enum(USER_STATUSES).optional(),
    search: z.string().trim().min(1).max(100).optional(),
    districtId: objectIdStringSchema.optional(),
    societyId: objectIdStringSchema.optional(),
    pacsId: objectIdStringSchema.optional(),
    departmentId: objectIdStringSchema.optional(),
  })
  .strict();

export const createRoleBodySchema = z
  .object({
    code: z.enum(OFFICIAL_ROLES),
    name: z
      .string()
      .trim()
      .min(2, 'Role name must be at least 2 characters')
      .max(150, 'Role name must not exceed 150 characters'),
    description: z
      .string()
      .trim()
      .max(500, 'Description must not exceed 500 characters')
      .optional()
      .default(''),
    permissionCodes: z
      .array(knownPermissionCodeSchema)
      .max(200, 'permissionCodes must not exceed 200 items')
      .transform((codes) => Array.from(new Set(codes))),
    defaultScopeType: z.enum(SCOPE_TYPES),
    isActive: z.boolean().optional().default(true),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.code === 'CENTRAL_ADMIN' && data.defaultScopeType !== 'ALL') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultScopeType'],
        message: 'CENTRAL_ADMIN defaultScopeType must be ALL',
      });
    }

    if (!isRoleScopeAllowed(data.code, data.defaultScopeType)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultScopeType'],
        message: `defaultScopeType "${data.defaultScopeType}" is not allowed for role "${data.code}"`,
      });
    }

    if (data.code === 'CENTRAL_ADMIN' && !data.permissionCodes.includes('roles:configure')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['permissionCodes'],
        message: 'CENTRAL_ADMIN must retain roles:configure permission',
      });
    }

    if (data.code === 'CENTRAL_ADMIN' && data.isActive === false) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isActive'],
        message: 'CENTRAL_ADMIN role cannot be deactivated',
      });
    }
  });

export const updateRoleBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Role name must be at least 2 characters')
      .max(150, 'Role name must not exceed 150 characters')
      .optional(),
    description: z
      .string()
      .trim()
      .max(500, 'Description must not exceed 500 characters')
      .optional(),
    permissionCodes: z
      .array(knownPermissionCodeSchema)
      .max(200, 'permissionCodes must not exceed 200 items')
      .transform((codes) => Array.from(new Set(codes)))
      .optional(),
    defaultScopeType: z.enum(SCOPE_TYPES).optional(),
    isActive: z.boolean().optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasUpdatableField =
      data.name !== undefined ||
      data.description !== undefined ||
      data.permissionCodes !== undefined ||
      data.defaultScopeType !== undefined ||
      data.isActive !== undefined;

    if (!hasUpdatableField) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one updatable role field is required',
      });
    }
  });

export const userScopeInputSchema = z
  .object({
    type: z.enum(SCOPE_TYPES),
    districtId: objectIdStringSchema.nullable().optional().default(null),
    societyId: objectIdStringSchema.nullable().optional().default(null),
    pacsId: objectIdStringSchema.nullable().optional().default(null),
    departmentId: objectIdStringSchema.nullable().optional().default(null),
    districtIds: z
      .array(objectIdStringSchema)
      .max(500, 'districtIds must not exceed 500 items')
      .optional()
      .default([])
      .transform((ids) => Array.from(new Set(ids))),
    societyIds: z
      .array(objectIdStringSchema)
      .max(500, 'societyIds must not exceed 500 items')
      .optional()
      .default([])
      .transform((ids) => Array.from(new Set(ids))),
    pacsIds: z
      .array(objectIdStringSchema)
      .max(500, 'pacsIds must not exceed 500 items')
      .optional()
      .default([])
      .transform((ids) => Array.from(new Set(ids))),
    assignedCourseIds: z
      .array(objectIdStringSchema)
      .max(500, 'assignedCourseIds must not exceed 500 items')
      .optional()
      .default([])
      .transform((ids) => Array.from(new Set(ids))),
  })
  .strict();

export const updateUserRbacBodySchema = z
  .object({
    roleCode: z.enum(OFFICIAL_ROLES).optional(),
    allowPermissions: z
      .array(knownPermissionCodeSchema)
      .max(200, 'allowPermissions must not exceed 200 items')
      .transform((codes) => Array.from(new Set(codes)))
      .optional(),
    denyPermissions: z
      .array(knownPermissionCodeSchema)
      .max(200, 'denyPermissions must not exceed 200 items')
      .transform((codes) => Array.from(new Set(codes)))
      .optional(),
    scope: userScopeInputSchema.optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasUpdatableField =
      data.roleCode !== undefined ||
      data.allowPermissions !== undefined ||
      data.denyPermissions !== undefined ||
      data.scope !== undefined;

    if (!hasUpdatableField) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one updatable user authorization field is required',
      });
    }
  });

export type ObjectIdParamsInput = z.infer<typeof objectIdParamsSchema>;
export type ListPermissionsQueryInput = z.infer<typeof listPermissionsQuerySchema>;
export type ListRolesQueryInput = z.infer<typeof listRolesQuerySchema>;
export type ListUsersQueryInput = z.infer<typeof listUsersQuerySchema>;
export type CreateRoleBodyInput = z.infer<typeof createRoleBodySchema>;
export type UpdateRoleBodyInput = z.infer<typeof updateRoleBodySchema>;
export type UserScopeInput = z.infer<typeof userScopeInputSchema>;
export type UpdateUserRbacBodyInput = z.infer<typeof updateUserRbacBodySchema>;
