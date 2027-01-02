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

export const createUserBodySchema = z
  .object({
    loginId: z
      .string()
      .trim()
      .toLowerCase()
      .min(3, 'Login ID must be at least 3 characters')
      .max(64, 'Login ID must not exceed 64 characters')
      .refine((value) => !/\s/.test(value), 'Login ID must not contain spaces'),
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(150, 'Full name must not exceed 150 characters'),
    email: z.string().trim().toLowerCase().email('Invalid email address').optional(),
    mobile: z
      .string()
      .trim()
      .min(7, 'Mobile number must be at least 7 characters')
      .max(20, 'Mobile number must not exceed 20 characters')
      .optional(),
    roleCode: z.enum(OFFICIAL_ROLES),
    scope: userScopeInputSchema,
    password: z
      .string()
      .min(10, 'Password must be at least 10 characters')
      .max(128, 'Password must not exceed 128 characters'),
    confirmPassword: z.string().min(1, 'Password confirmation is required'),
    mustChangePassword: z.boolean().optional().default(true),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'Passwords do not match',
      });
    }
    if (!isRoleScopeAllowed(data.roleCode, data.scope.type)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scope', 'type'],
        message: `Scope type "${data.scope.type}" is not allowed for role "${data.roleCode}"`,
      });
    }
    if (data.scope.type === 'DISTRICT' && !data.scope.districtId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scope', 'districtId'],
        message: 'A valid districtId ObjectId is required for DISTRICT scope',
      });
    }
    if (data.scope.type === 'SOCIETY' && !data.scope.societyId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scope', 'societyId'],
        message: 'A valid societyId ObjectId is required for SOCIETY scope',
      });
    }
    if (data.scope.type === 'PACS' && !data.scope.pacsId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scope', 'pacsId'],
        message: 'A valid pacsId ObjectId is required for PACS scope',
      });
    }
    if (data.scope.type === 'DEPARTMENT' && !data.scope.departmentId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scope', 'departmentId'],
        message: 'A valid departmentId ObjectId is required for DEPARTMENT scope',
      });
    }
    if (data.scope.type === 'COURSE_ONLY' && data.scope.assignedCourseIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scope', 'assignedCourseIds'],
        message: 'At least one assignedCourseId is required for COURSE_ONLY scope',
      });
    }
    if (
      data.scope.type === 'CUSTOM' &&
      data.scope.districtIds.length === 0 &&
      data.scope.societyIds.length === 0 &&
      data.scope.pacsIds.length === 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scope'],
        message: 'CUSTOM scope requires at least one districtId, societyId, or pacsId',
      });
    }
  });

export const updateUserStatusBodySchema = z
  .object({
    status: z.enum(USER_STATUSES),
    reason: z
      .string()
      .trim()
      .max(300, 'Reason must not exceed 300 characters')
      .optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const updateUserRbacBodySchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(150, 'Full name must not exceed 150 characters')
      .optional(),
    email: z.string().trim().toLowerCase().email('Invalid email address').nullable().optional(),
    mobile: z
      .string()
      .trim()
      .min(7, 'Mobile number must be at least 7 characters')
      .max(20, 'Mobile number must not exceed 20 characters')
      .nullable()
      .optional(),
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
      data.fullName !== undefined ||
      data.email !== undefined ||
      data.mobile !== undefined ||
      data.roleCode !== undefined ||
      data.allowPermissions !== undefined ||
      data.denyPermissions !== undefined ||
      data.scope !== undefined;

    if (!hasUpdatableField) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one updatable user field is required',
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
export type CreateUserBodyInput = z.infer<typeof createUserBodySchema>;
export type UpdateUserStatusBodyInput = z.infer<typeof updateUserStatusBodySchema>;
export type UpdateUserRbacBodyInput = z.infer<typeof updateUserRbacBodySchema>;
