/**
 * Admin · Users and roles (task T1). API contract shared by the API and the web app.
 *
 * Endpoints (prefix /api/v1):
 *   GET    /users?search=&status=active|inactive|all&page=&pageSize=  → Paginated<AdminUserListItem>   admin.users.manage
 *   GET    /users/role-options                                       → AdminRoleOption[] (roles to assign)
 *   GET    /users/:id                                                → AdminUserDetail
 *   POST   /users                    AdminCreateUserRequest          → AdminCreateUserResponse (201, e-mails the login)
 *   PATCH  /users/:id                AdminUpdateUserRequest          → AdminUserDetail
 *   POST   /users/:id/deactivate                                     → AdminUserDetail (revokes refresh tokens)
 *   POST   /users/:id/activate                                       → AdminUserDetail
 *   POST   /users/:id/reset-password AdminResetPasswordRequest       → 204 (revokes refresh tokens)
 *
 *   GET    /roles/permissions                                        → AdminPermissionGroup[]           admin.roles.manage
 *   GET    /roles                                                    → AdminRoleListItem[]
 *   GET    /roles/:id                                                → AdminRoleDetail
 *   POST   /roles                    AdminCreateRoleRequest          → AdminRoleDetail (201)
 *   PATCH  /roles/:id                AdminUpdateRoleRequest          → AdminRoleDetail
 *   DELETE /roles/:id                                                → 204
 *
 * Business errors carry a stable `code` (AdminErrorCode) next to the English `message`,
 * so the web app can show a translated text.
 */
import type { ErpModuleKey, PermissionCode } from './permissions';

/** Name of the role that always holds every permission. */
export const ADMIN_ROLE_NAME = 'Admin';
export const ADMIN_PASSWORD_MIN_LENGTH = 8;

export const ADMIN_USER_STATUS_FILTERS = ['active', 'inactive', 'all'] as const;
export type AdminUserStatusFilter = (typeof ADMIN_USER_STATUS_FILTERS)[number];

export interface AdminRoleRef {
  id: string;
  name: string;
  isSystem: boolean;
}

/** A role that can be assigned in the user form (needs only admin.users.manage). */
export interface AdminRoleOption extends AdminRoleRef {
  description: string | null;
}

export interface AdminUserListItem {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  /** ISO date-time or null if the user never logged in */
  lastLoginAt: string | null;
  createdAt: string;
  roles: AdminRoleRef[];
}

export interface AdminUserDetail extends AdminUserListItem {
  updatedAt: string;
}

export interface AdminUserListQuery {
  /** Matches full name or email (case-insensitive) */
  search?: string;
  /** Default 'all' */
  status?: AdminUserStatusFilter;
  page?: number;
  /** 1–100, default 25 */
  pageSize?: number;
}

export interface AdminCreateUserRequest {
  email: string;
  fullName: string;
  /** At least ADMIN_PASSWORD_MIN_LENGTH characters */
  password: string;
  /** At least one role */
  roleIds: string[];
  /** E-mail the login and password to the new user. Default true. */
  sendWelcomeEmail?: boolean;
}

/**
 * What happened to the welcome e-mail of a new user:
 *  - sent: the SMTP server accepted it
 *  - failed: SMTP is configured but sending failed (the user is still created)
 *  - not_configured: SMTP_HOST is not set on the API
 *  - skipped: the admin unticked "send login details by e-mail"
 */
export type WelcomeEmailStatus = 'sent' | 'failed' | 'not_configured' | 'skipped';

export interface AdminCreateUserResponse extends AdminUserDetail {
  welcomeEmail: WelcomeEmailStatus;
}

export interface AdminUpdateUserRequest {
  email?: string;
  fullName?: string;
  /** Replaces the user's roles (at least one) */
  roleIds?: string[];
}

export interface AdminResetPasswordRequest {
  password: string;
}

export interface AdminRoleListItem {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  /** True for the Admin role: its permissions cannot be changed */
  isFullAccess: boolean;
  userCount: number;
  permissionCount: number;
}

export interface AdminRoleDetail extends AdminRoleListItem {
  permissions: PermissionCode[];
}

export interface AdminCreateRoleRequest {
  name: string;
  description?: string | null;
  permissions: PermissionCode[];
}

export interface AdminUpdateRoleRequest {
  /** System roles cannot be renamed */
  name?: string;
  description?: string | null;
  /** Replaces the role's permissions. Refused for the Admin role. */
  permissions?: PermissionCode[];
}

export interface AdminPermissionItem {
  code: PermissionCode;
  /** English description (the web app translates by code) */
  description: string;
}

export interface AdminPermissionGroup {
  module: ErpModuleKey;
  permissions: AdminPermissionItem[];
}

export const ADMIN_ERROR_CODES = [
  'EMAIL_TAKEN',
  'ROLE_NOT_FOUND',
  'SELF_DEACTIVATE',
  'SELF_REMOVE_ADMIN',
  'LAST_ADMIN',
  'ROLE_NAME_TAKEN',
  'ROLE_SYSTEM',
  'ROLE_IN_USE',
  'ROLE_ADMIN_LOCKED',
] as const;
export type AdminErrorCode = (typeof ADMIN_ERROR_CODES)[number];

/** Body of a business error from the admin endpoints. */
export interface AdminApiError {
  statusCode: number;
  message: string;
  error: string;
  code: AdminErrorCode;
}
