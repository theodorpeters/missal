import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiError, ErrorCode } from '@missal/domain';

const STATUS: Record<ErrorCode, HttpStatus> = {
  UNAUTHENTICATED: HttpStatus.UNAUTHORIZED,
  FORBIDDEN: HttpStatus.FORBIDDEN,
  NOT_FOUND: HttpStatus.NOT_FOUND,
  VALIDATION_FAILED: HttpStatus.BAD_REQUEST,
  CONFLICT: HttpStatus.CONFLICT,
  NO_SCHOOL_SELECTED: HttpStatus.BAD_REQUEST,
  NOT_A_MEMBER: HttpStatus.FORBIDDEN,
  TWO_FACTOR_REQUIRED: HttpStatus.FORBIDDEN,
  PASSWORD_CHANGE_REQUIRED: HttpStatus.FORBIDDEN,
  ACCOUNT_LOCKED: HttpStatus.FORBIDDEN,
  INVITATION_INVALID: HttpStatus.GONE,
  INVITATION_EMAIL_MISMATCH: HttpStatus.FORBIDDEN,
  USERNAME_TAKEN: HttpStatus.CONFLICT,
  EMAIL_TAKEN: HttpStatus.CONFLICT,
  SLUG_TAKEN: HttpStatus.CONFLICT,
  INVENTORY_NUMBER_TAKEN: HttpStatus.CONFLICT,
  SERIAL_NUMBER_TAKEN: HttpStatus.CONFLICT,
  IN_USE: HttpStatus.CONFLICT,
  STALE: HttpStatus.CONFLICT,
  DEVICE_UNAVAILABLE: HttpStatus.CONFLICT,
  DEVICE_ON_LOAN: HttpStatus.CONFLICT,
  SLOT_FULL: HttpStatus.CONFLICT,
  TOO_LATE: HttpStatus.CONFLICT,
  OPEN_LOANS: HttpStatus.CONFLICT,
  INTERNAL: HttpStatus.INTERNAL_SERVER_ERROR,
};

/** Fehler mit festem Code; das Frontend übersetzt den Code. Keine technischen Details. */
export class ApiException extends HttpException {
  constructor(code: ErrorCode, fields?: Record<string, string>) {
    const body: ApiError = fields ? { code, fields } : { code };
    super(body, STATUS[code]);
  }
}
