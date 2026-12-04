import type { de } from './de';

type Translate<T> = {
  [K in keyof T]: T[K] extends string ? string : Translate<T[K]>;
};

/** Form aller Sprachdateien: dieselben Schlüssel wie Deutsch, beliebige Texte. */
export type Translations = Translate<typeof de>;
