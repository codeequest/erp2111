import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ADMIN_ROLE_NAME, type AdminApiError, type AdminErrorCode } from '@erp/shared';

const STATUS: Record<AdminErrorCode, HttpStatus> = {
  EMAIL_TAKEN: HttpStatus.CONFLICT,
  ROLE_NOT_FOUND: HttpStatus.BAD_REQUEST,
  SELF_DEACTIVATE: HttpStatus.FORBIDDEN,
  SELF_REMOVE_ADMIN: HttpStatus.FORBIDDEN,
  LAST_ADMIN: HttpStatus.CONFLICT,
  ROLE_NAME_TAKEN: HttpStatus.CONFLICT,
  ROLE_SYSTEM: HttpStatus.CONFLICT,
  ROLE_IN_USE: HttpStatus.CONFLICT,
  ROLE_ADMIN_LOCKED: HttpStatus.CONFLICT,
};

const ERROR_NAME: Partial<Record<HttpStatus, string>> = {
  [HttpStatus.BAD_REQUEST]: 'Bad Request',
  [HttpStatus.FORBIDDEN]: 'Forbidden',
  [HttpStatus.CONFLICT]: 'Conflict',
};

/** Business error with a stable code the web app translates (see AdminErrorCode). */
export function adminError(code: AdminErrorCode, message: string): HttpException {
  const statusCode = STATUS[code];
  const body: AdminApiError = { statusCode, message, error: ERROR_NAME[statusCode]!, code };
  switch (statusCode) {
    case HttpStatus.BAD_REQUEST:
      return new BadRequestException(body);
    case HttpStatus.FORBIDDEN:
      return new ForbiddenException(body);
    default:
      return new ConflictException(body);
  }
}

/** The Admin role (system role holding every permission). */
export function isFullAccessRole(role: { name: string; isSystem: boolean }): boolean {
  return role.isSystem && role.name === ADMIN_ROLE_NAME;
}
