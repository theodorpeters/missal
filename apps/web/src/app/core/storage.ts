/**
 * Kleine Hilfe für localStorage: Er kann fehlen oder Fehler werfen (privates
 * Surfen, eingebettete Ansichten). Dann merkt sich die App die Werte nur im Speicher.
 */
const memory = new Map<string, string>();

export function readSetting(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

export function writeSetting(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    if (value === null) memory.delete(key);
    else memory.set(key, value);
  }
}
