import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { TransitionError, type ApiError, type ErrorCode } from '@missal/domain';
import type { Response } from 'express';
import { ZodError } from 'zod';
import type { RequestWithContext } from '../context/request-context';

/** Postgres-Fehlercodes, die wir in verständliche Fehler übersetzen. */
const PG_UNIQUE_VIOLATION = '23505';
const PG_FOREIGN_KEY_VIOLATION = '23503';
const PG_INSUFFICIENT_PRIVILEGE = '42501';

function pgCode(error: unknown): string | undefined {
  const e = error as { code?: unknown; cause?: { code?: unknown } };
  const code = e?.code ?? e?.cause?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Wandelt jeden Fehler in eine Antwort mit festem Code um. Technische Details
 * landen nur im Server-Log, ohne personenbezogene Daten (Masterprompt, Abschnitt 7).
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<RequestWithContext>();
    const requestId = req.id;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: ApiError = { code: 'INTERNAL' };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'object' && response && 'code' in response) {
        body = response as ApiError;
      } else {
        body = { code: this.codeForStatus(status) };
      }
    } else if (exception instanceof ZodError) {
      status = HttpStatus.BAD_REQUEST;
      body = { code: 'VALIDATION_FAILED', fields: this.zodFields(exception) };
    } else if (exception instanceof TransitionError) {
      status =
        exception.code === 'FORBIDDEN_TRANSITION'
          ? HttpStatus.FORBIDDEN
          : HttpStatus.CONFLICT;
      body = {
        code:
          exception.code === 'FORBIDDEN_TRANSITION' ? 'FORBIDDEN' : 'CONFLICT',
      };
    } else {
      const code = pgCode(exception);
      if (code === PG_UNIQUE_VIOLATION || code === PG_FOREIGN_KEY_VIOLATION) {
        status = HttpStatus.CONFLICT;
        body = { code: 'CONFLICT' };
      } else if (code === PG_INSUFFICIENT_PRIVILEGE) {
        status = HttpStatus.FORBIDDEN;
        body = { code: 'FORBIDDEN' };
      }
    }

    if (status >= 500) {
      const message =
        exception instanceof Error
          ? `${exception.name}: ${exception.message}`
          : String(exception);
      this.logger.error(
        `${requestId ?? '-'} ${message}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }
    res.status(status).json(requestId ? { ...body, requestId } : body);
  }

  private codeForStatus(status: number): ErrorCode {
    if (status === 401) return 'UNAUTHENTICATED';
    if (status === 403) return 'FORBIDDEN';
    if (status === 404) return 'NOT_FOUND';
    if (status === 409) return 'CONFLICT';
    if (status === 400 || status === 413 || status === 415)
      return 'VALIDATION_FAILED';
    return 'INTERNAL';
  }

  private zodFields(error: ZodError): Record<string, string> {
    const fields: Record<string, string> = {};
    for (const issue of error.issues) {
      const key = issue.path.join('.') || '_';
      // Eigene Texte sind i18n-Schlüssel wie „validation.required“ oder
      // „loans.validation.dueBeforeStart“; alles andere wird allgemein.
      fields[key] ??= /^([a-z]+\.)?validation\.[A-Za-z.]+$/.test(issue.message)
        ? issue.message
        : 'validation.invalid';
    }
    return fields;
  }
}
