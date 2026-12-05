import type {
  AbstractControl,
  ValidationErrors,
  ValidatorFn,
} from '@angular/forms';
import type { ZodType } from 'zod';

/**
 * Nutzt die Zod-Regeln aus libs/shared/domain auch im Formular. Der Fehler ist ein
 * i18n-Schlüssel, z. B. { zod: 'validation.email' }.
 */
export function zodValidator(schema: ZodType): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const empty =
      control.value === '' ||
      control.value === null ||
      control.value === undefined;
    const result = schema.safeParse(empty ? undefined : control.value);
    if (result.success) return null;
    // Leeres Pflichtfeld: klare Meldung statt „ungültig“.
    if (empty) return { zod: 'validation.required' };
    const message = result.error.issues[0]?.message ?? 'validation.invalid';
    return {
      zod: message.startsWith('validation.') ? message : 'validation.invalid',
    };
  };
}

/** i18n-Schlüssel für den ersten Fehler eines Feldes, sonst null. */
export function errorKey(control: AbstractControl | null): string | null {
  if (!control || !control.errors || !(control.touched || control.dirty))
    return null;
  if (control.errors['server']) return control.errors['server'] as string;
  if (control.errors['zod']) return control.errors['zod'] as string;
  if (control.errors['required']) return 'validation.required';
  if (control.errors['email']) return 'validation.email';
  if (control.errors['pattern']) return 'validation.code';
  return 'validation.invalid';
}

/** Fehler vom Server an die passenden Felder hängen. */
export function applyServerErrors(
  form: { get(path: string): AbstractControl | null },
  fields: Record<string, string>,
): void {
  for (const [field, key] of Object.entries(fields)) {
    const control = form.get(field);
    if (control) {
      control.setErrors({ server: key });
      control.markAsTouched();
    }
  }
}
