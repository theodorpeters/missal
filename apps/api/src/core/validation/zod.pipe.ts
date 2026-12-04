import { Injectable, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/**
 * Prüft Eingaben mit denselben Zod-Schemas wie das Frontend (libs/shared/domain).
 * Fehler gehen als ZodError an den ApiExceptionFilter.
 *
 *   @Body(new ZodPipe(createInvitationSchema)) input: CreateInvitationInput
 */
@Injectable()
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    return this.schema.parse(value);
  }
}
