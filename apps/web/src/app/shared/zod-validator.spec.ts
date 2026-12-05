import { FormControl } from '@angular/forms';
import { localUsernameSchema } from '@missal/domain';
import { z } from 'zod';
import { applyServerErrors, errorKey, zodValidator } from './zod-validator';

describe('zodValidator', () => {
  it('liefert den i18n-Schlüssel aus dem Schema', () => {
    const control = new FormControl('Max M', {
      validators: zodValidator(localUsernameSchema),
    });
    expect(control.errors).toEqual({ zod: 'validation.username' });
    control.setValue('max.m');
    expect(control.errors).toBeNull();
  });

  it('ersetzt fremde Meldungen durch einen allgemeinen Schlüssel', () => {
    const control = new FormControl(5, {
      validators: zodValidator(z.string()),
    });
    expect(control.errors).toEqual({ zod: 'validation.invalid' });
  });
});

describe('errorKey', () => {
  it('zeigt Fehler erst nach Berührung', () => {
    const control = new FormControl('', {
      validators: zodValidator(z.string().min(1, 'validation.required')),
    });
    expect(errorKey(control)).toBeNull();
    control.markAsTouched();
    expect(errorKey(control)).toBe('validation.required');
  });

  it('bevorzugt Fehler vom Server', () => {
    const form = { get: (name: string) => (name === 'email' ? control : null) };
    const control = new FormControl('a@b.de');
    applyServerErrors(form, { email: 'validation.email' });
    expect(errorKey(control)).toBe('validation.email');
  });
});
