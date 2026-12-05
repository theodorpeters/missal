import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { de } from '@missal/i18n';

/**
 * Transloco meldet fehlende Schlüssel erst zur Laufzeit. Dieser Test findet
 * jeden festen Schlüssel in `t('…')` und `translate('…')` und prüft, dass es
 * dazu einen deutschen Text gibt. (Englisch prüft der Typ `Translations`.)
 */
// Im jsdom-Umfeld ist import.meta.url keine Datei-URL; daher vom Arbeitsverzeichnis
// ausgehen (Nx startet Vitest im Workspace- oder im Projektordner).
const appDir = [
  resolve(process.cwd(), 'apps/web/src/app'),
  resolve(process.cwd(), 'src/app'),
].find((dir) => existsSync(dir)) as string;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|html)$/.test(name) && !name.endsWith('.spec.ts')
      ? [path]
      : [];
  });
}

function flatten(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null
      ? flatten(value, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  );
}

describe('Übersetzungsschlüssel', () => {
  const known = new Set(flatten(de));
  const usage =
    /\b(?:t|translate|selectTranslate)\(\s*['"`]([a-zA-Z]\w*(?:\.\w+)+)['"`]/g;

  it('gibt es für jeden festen Schlüssel in der Web-App', () => {
    const missing: string[] = [];
    let found = 0;
    for (const file of sourceFiles(appDir)) {
      for (const match of readFileSync(file, 'utf8').matchAll(usage)) {
        found++;
        const key = match[1] as string;
        if (!known.has(key))
          missing.push(`${key} (${file.slice(appDir.length)})`);
      }
    }
    expect(found).toBeGreaterThan(50);
    expect(missing).toEqual([]);
  });
});
