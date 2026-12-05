import { Injectable } from '@angular/core';
import type { Translation, TranslocoLoader } from '@jsverse/transloco';
import { isLanguage, translations } from '@missal/i18n';
import { of } from 'rxjs';

/** Die Texte liegen in libs/shared/i18n und werden mit der App ausgeliefert. */
@Injectable({ providedIn: 'root' })
export class InlineTranslocoLoader implements TranslocoLoader {
  getTranslation(lang: string) {
    return of(
      (isLanguage(lang)
        ? translations[lang]
        : translations.de) as unknown as Translation,
    );
  }
}
