/**
 * Konten ohne E-Mail (jüngere Schülerinnen und Schüler).
 *
 * Benutzernamen sind pro Schule eindeutig. Angemeldet wird mit Schulkürzel und
 * Benutzername, z. B. „ziehenschule“ + „max.m“. Intern speichert Better Auth einen
 * global eindeutigen Namen: `<schulkürzel>~<benutzername>`.
 *
 * Better Auth verlangt für jede Person eine E-Mail-Adresse. Konten ohne E-Mail
 * bekommen deshalb eine Platzhalter-Adresse unter `.invalid` (RFC 2606), an die
 * nie etwas verschickt wird.
 */

export const SCHOOL_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
export const LOCAL_USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/;
const SEPARATOR = '~';
export const PLACEHOLDER_EMAIL_DOMAIN = 'no-email.missal.invalid';

export function toInternalUsername(
  schoolSlug: string,
  localUsername: string,
): string {
  return `${schoolSlug.trim().toLowerCase()}${SEPARATOR}${localUsername.trim().toLowerCase()}`;
}

export function parseInternalUsername(
  internal: string,
): { schoolSlug: string; localUsername: string } | null {
  const index = internal.indexOf(SEPARATOR);
  if (index <= 0) return null;
  return {
    schoolSlug: internal.slice(0, index),
    localUsername: internal.slice(index + 1),
  };
}

/** Prüft den internen Namen, den Better Auth speichert. */
export function isValidInternalUsername(internal: string): boolean {
  const parsed = parseInternalUsername(internal);
  return (
    parsed !== null &&
    SCHOOL_SLUG_PATTERN.test(parsed.schoolSlug) &&
    LOCAL_USERNAME_PATTERN.test(parsed.localUsername)
  );
}

export function placeholderEmail(userId: string): string {
  return `${userId}@${PLACEHOLDER_EMAIL_DOMAIN}`;
}

export function isPlaceholderEmail(email: string): boolean {
  return email.toLowerCase().endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`);
}

/** Mindestlänge für selbst gewählte Passwörter. */
export const MIN_PASSWORD_LENGTH = 10;

/** Startpasswörter: ohne leicht verwechselbare Zeichen (0/O, 1/l/I). */
const START_PASSWORD_ALPHABET =
  'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Erzeugt ein Startpasswort aus Zufallsbytes. `randomBytes` wird übergeben,
 * damit die Funktion im Browser und in Node gleich funktioniert und testbar ist.
 */
export function generateStartPassword(
  randomBytes: (n: number) => Uint8Array,
  length = 12,
): string {
  const bytes = randomBytes(length * 2);
  let out = '';
  for (let i = 0; i < bytes.length && out.length < length; i++) {
    const byte = bytes[i] ?? 0;
    // Gleichverteilung: Werte oberhalb des größten Vielfachen verwerfen.
    const limit = 256 - (256 % START_PASSWORD_ALPHABET.length);
    if (byte < limit)
      out += START_PASSWORD_ALPHABET[byte % START_PASSWORD_ALPHABET.length];
  }
  if (out.length < length) return generateStartPassword(randomBytes, length);
  return out;
}
