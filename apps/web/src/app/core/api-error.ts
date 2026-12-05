import { HttpErrorResponse } from '@angular/common/http';
import type { ApiError, ErrorCode } from '@missal/domain';

export interface UiError {
  /** i18n-Schlüssel für die Meldung über dem Formular */
  messageKey: string;
  code: ErrorCode | 'NETWORK';
  /** Feld → i18n-Schlüssel */
  fields: Record<string, string>;
}

export function toUiError(error: unknown): UiError {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0)
      return { messageKey: 'errors.NETWORK', code: 'NETWORK', fields: {} };
    const body = error.error as Partial<ApiError> | null;
    const code = (body?.code ?? 'INTERNAL') as ErrorCode;
    return { messageKey: `errors.${code}`, code, fields: body?.fields ?? {} };
  }
  return { messageKey: 'errors.INTERNAL', code: 'INTERNAL', fields: {} };
}
