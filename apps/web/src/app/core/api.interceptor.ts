import {
  HttpErrorResponse,
  type HttpInterceptorFn,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { SCHOOL_HEADER, type ApiError } from '@missal/domain';
import { catchError, throwError } from 'rxjs';
import { readSetting } from './storage';

/**
 * Schickt die gewählte Schule mit und reagiert auf offene Pflichten:
 * fehlende Anmeldung, Passwortwechsel, Einrichtung der Zwei-Faktor-Anmeldung.
 */
export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  let request = req.clone({ withCredentials: true });
  const schoolId = readSetting('missal.school');
  if (
    schoolId &&
    req.url.startsWith('/api/') &&
    !req.headers.has(SCHOOL_HEADER)
  ) {
    request = request.clone({ setHeaders: { [SCHOOL_HEADER]: schoolId } });
  }
  return next(request).pipe(
    catchError((error: unknown) => {
      if (
        error instanceof HttpErrorResponse &&
        !req.url.startsWith('/api/me')
      ) {
        const code = (error.error as Partial<ApiError> | null)?.code;
        if (code === 'UNAUTHENTICATED') void router.navigate(['/login']);
        if (code === 'PASSWORD_CHANGE_REQUIRED')
          void router.navigate(['/password']);
        if (code === 'TWO_FACTOR_REQUIRED')
          void router.navigate(['/setup/two-factor']);
        if (code === 'NO_SCHOOL_SELECTED' || code === 'NOT_A_MEMBER')
          void router.navigate(['/select-school']);
      }
      return throwError(() => error);
    }),
  );
};
