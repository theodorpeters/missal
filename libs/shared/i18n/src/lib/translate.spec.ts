import { de } from './de';
import { en } from './en';
import { translate } from './translate';

function keys(node: unknown, prefix = ''): string[] {
  if (typeof node === 'string') return [prefix];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) =>
    keys(v, prefix ? `${prefix}.${k}` : k),
  );
}

describe('Sprachdateien', () => {
  it('haben dieselben Schlüssel', () => {
    expect(keys(en).sort()).toEqual(keys(de).sort());
  });

  it('haben keine leeren Texte', () => {
    for (const lang of [de, en]) {
      for (const key of keys(lang)) {
        expect({
          key,
          value: translate(lang === de ? 'de' : 'en', key).trim().length > 0,
        }).toEqual({ key, value: true });
      }
    }
  });

  it('nutzen in beiden Sprachen dieselben Platzhalter', () => {
    const placeholders = (s: string) =>
      [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();
    for (const key of keys(de)) {
      expect({ key, p: placeholders(translate('en', key)) }).toEqual({
        key,
        p: placeholders(translate('de', key)),
      });
    }
  });
});

describe('translate', () => {
  it('setzt Platzhalter ein', () => {
    expect(translate('de', 'dashboard.greeting', { name: 'Lena' })).toBe(
      'Hallo Lena!',
    );
  });
  it('gibt bei unbekannten Schlüsseln den Schlüssel zurück', () => {
    expect(translate('en', 'does.not.exist')).toBe('does.not.exist');
  });
});
