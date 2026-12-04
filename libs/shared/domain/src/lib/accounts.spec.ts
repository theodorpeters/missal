import { randomBytes } from 'node:crypto';
import {
  generateStartPassword,
  isPlaceholderEmail,
  isValidInternalUsername,
  parseInternalUsername,
  placeholderEmail,
  toInternalUsername,
} from './accounts';
import { acceptInvitationSchema, createSchoolSchema } from './schemas';

describe('Benutzernamen pro Schule', () => {
  it('setzt Schulkürzel und Namen zusammen und wieder auseinander', () => {
    const internal = toInternalUsername(' Ziehenschule ', 'Max.M');
    expect(internal).toBe('ziehenschule~max.m');
    expect(parseInternalUsername(internal)).toEqual({
      schoolSlug: 'ziehenschule',
      localUsername: 'max.m',
    });
    expect(isValidInternalUsername(internal)).toBe(true);
  });

  it('lehnt Namen ohne Schulkürzel ab', () => {
    expect(isValidInternalUsername('max.m')).toBe(false);
    expect(isValidInternalUsername('~max.m')).toBe(false);
  });
});

describe('Platzhalter-Adressen', () => {
  it('liegen unter .invalid und werden erkannt', () => {
    const email = placeholderEmail('7c9e6679-7425-40de-944b-e07fc1f90ae7');
    expect(email.endsWith('.invalid')).toBe(true);
    expect(isPlaceholderEmail(email)).toBe(true);
    expect(isPlaceholderEmail('lehrer@ziehenschule.de')).toBe(false);
  });
});

describe('Startpasswörter', () => {
  it('haben die gewünschte Länge und keine verwechselbaren Zeichen', () => {
    for (let i = 0; i < 200; i++) {
      const pw = generateStartPassword((n) => randomBytes(n));
      expect(pw).toHaveLength(12);
      expect(pw).not.toMatch(/[0O1lI]/);
    }
  });
});

describe('Eingaberegeln', () => {
  it('normalisiert Schulkürzel und E-Mail', () => {
    const parsed = createSchoolSchema.parse({
      name: 'Ziehenschule',
      slug: 'Ziehenschule',
      firstAdminEmail: ' IT@Ziehenschule.de ',
    });
    expect(parsed.slug).toBe('ziehenschule');
    expect(parsed.firstAdminEmail).toBe('it@ziehenschule.de');
  });

  it('meldet zu kurze Passwörter mit i18n-Schlüssel', () => {
    const result = acceptInvitationSchema.safeParse({
      givenName: 'A',
      familyName: 'B',
      password: 'kurz',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      'validation.passwordTooShort',
    );
  });
});
