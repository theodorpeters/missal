import { Pipe, type PipeTransform } from '@angular/core';
import { formatDate, type DateStyle } from '@missal/i18n';

/**
 * `{{ value | missalDate }}` → `05.03.2026`, `{{ value | missalDate: 'dateTime' }}`
 * → `05.03.2026, 14:30`. Immer Europe/Berlin, egal wo das Gerät steht.
 */
@Pipe({ name: 'missalDate' })
export class MissalDatePipe implements PipeTransform {
  transform(
    value: Date | string | number | null | undefined,
    style: DateStyle = 'date',
  ): string {
    return value == null ? '' : formatDate(value, style);
  }
}
