import { de } from './de';
import { en } from './en';
import type { Translations } from './types';

export const LANGUAGES = ['de', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'de';

export const translations: Record<Language, Translations> = { de, en };

export function isLanguage(value: unknown): value is Language {
  return (
    typeof value === 'string' &&
    (LANGUAGES as readonly string[]).includes(value)
  );
}

/**
 * Einfache Übersetzung für die API (z. B. E-Mails). Das Frontend nutzt Transloco
 * mit denselben Texten.
 */
export function translate(
  language: Language,
  key: string,
  params: Record<string, string> = {},
): string {
  const value = key.split('.').reduce<unknown>((node, part) => {
    if (node && typeof node === 'object')
      return (node as Record<string, unknown>)[part];
    return undefined;
  }, translations[language]);
  if (typeof value !== 'string') return key;
  return value.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (_, name: string) => params[name] ?? '',
  );
}
