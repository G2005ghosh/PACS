import { z } from 'zod';
import { OFFICIAL_ROLES } from '../constants.js';

const OBJECT_ID_HEX_REGEX = /^[0-9a-fA-F]{24}$/;

export const loginBodySchema = z
  .object({
    loginId: z
      .string()
      .trim()
      .min(1, 'loginId is required')
      .max(64, 'loginId must not exceed 64 characters'),
    password: z
      .string()
      .min(1, 'password is required')
      .max(128, 'password must not exceed 128 characters'),
    roleCode: z.enum(OFFICIAL_ROLES, {
      message: 'Role selection is required and must be one of the seven official roles',
    }),
  })
  .strict();

export const logoutBodySchema = z
  .object({
    allSessions: z.boolean().optional(),
  })
  .strict()
  .optional()
  .default({});

export const sessionParamsSchema = z
  .object({
    sid: z.string().regex(OBJECT_ID_HEX_REGEX, 'Invalid session ID format'),
  })
  .strict();

export const changePasswordBodySchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, 'currentPassword is required')
      .max(128, 'currentPassword must not exceed 128 characters'),
    newPassword: z
      .string()
      .min(1, 'newPassword is required')
      .max(128, 'newPassword must not exceed 128 characters'),
  })
  .strict();

export const forgotPasswordBodySchema = z
  .object({
    loginId: z
      .string()
      .trim()
      .min(1, 'loginId is required')
      .max(64, 'loginId must not exceed 64 characters'),
  })
  .strict();

export const resetPasswordBodySchema = z
  .object({
    token: z
      .string()
      .trim()
      .min(16, 'Invalid password reset token')
      .max(256, 'Invalid password reset token'),
    newPassword: z
      .string()
      .min(1, 'newPassword is required')
      .max(128, 'newPassword must not exceed 128 characters'),
  })
  .strict();

export type LoginBodyInput = z.infer<typeof loginBodySchema>;
export type LogoutBodyInput = z.infer<typeof logoutBodySchema>;
export type SessionParamsInput = z.infer<typeof sessionParamsSchema>;
export type ChangePasswordBodyInput = z.infer<typeof changePasswordBodySchema>;
export type ForgotPasswordBodyInput = z.infer<typeof forgotPasswordBodySchema>;
export type ResetPasswordBodyInput = z.infer<typeof resetPasswordBodySchema>;
