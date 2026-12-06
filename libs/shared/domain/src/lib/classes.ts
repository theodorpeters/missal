import { z } from 'zod';

/** Klassen, Klassenlisten per CSV und Verknüpfung mit Eltern. */
export const CLASS_STAFF_KINDS = ['homeroom', 'teacher'] as const;
export type ClassStaffKind = (typeof CLASS_STAFF_KINDS)[number];

/** Schuljahr wie „2026/27“; es wechselt am 1. August. */
export function currentSchoolYear(today: string): string {
  const [y, m] = today.split('-').map(Number);
  const start = (m ?? 1) >= 8 ? (y ?? 0) : (y ?? 0) - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, '0')}`;
}

const schoolYear = z
  .string('validation.required')
  .trim()
  .regex(/^\d{4}\/\d{2}$/, 'classes.validation.schoolYear');

export const classInputSchema = z.object({
  name: z
    .string('validation.required')
    .trim()
    .min(1, 'validation.required')
    .max(20, 'validation.tooLong'),
  schoolYear,
});
export type ClassInput = z.output<typeof classInputSchema>;

export const classMembersSchema = z.object({
  membershipIds: z.array(z.uuid()).min(1).max(100),
});
export const classStaffSchema = z.object({
  membershipId: z.uuid(),
  kind: z.enum(CLASS_STAFF_KINDS),
});
export const guardianLinkSchema = z.object({
  studentMembershipId: z.uuid(),
  guardianMembershipId: z.uuid(),
});

// ---------------------------------------------------------------------------
// Klassenliste als CSV

export interface ClassListRow {
  line: number;
  givenName: string;
  familyName: string;
  className: string;
  email: string | null;
  /** Braucht die Zustimmung der Eltern (minderjährig). */
  minor: boolean;
}

export interface ClassListParse {
  rows: ClassListRow[];
  errors: { line: number; key: string }[];
}

const HEADERS: Record<keyof Omit<ClassListRow, 'line'>, string[]> = {
  givenName: ['vorname', 'given name', 'givenname', 'first name', 'firstname'],
  familyName: [
    'nachname',
    'family name',
    'familyname',
    'last name',
    'lastname',
    'name',
  ],
  className: ['klasse', 'class'],
  email: ['e-mail', 'email', 'mail'],
  minor: ['minderjährig', 'minderjaehrig', 'minor', 'unter 18'],
};

export const CLASS_IMPORT_MAX_ROWS = 500;

function splitLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === sep && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

function yes(value: string, fallback: boolean): boolean {
  const v = value.trim().toLowerCase();
  if (!v) return fallback;
  return ['ja', 'j', 'yes', 'y', '1', 'x', 'true', 'wahr'].includes(v);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Klassenliste lesen: Spalten Vorname, Nachname, Klasse, optional E-Mail und
 * minderjährig (ja/nein, leer = ja). Trennzeichen „;“ oder „,“, erste Zeile mit
 * Spaltennamen. Fehler je Zeile als i18n-Schlüssel.
 */
export function parseClassList(text: string): ClassListParse {
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const headerLine = lines[0] ?? '';
  const sep =
    headerLine.split(';').length >= headerLine.split(',').length ? ';' : ',';
  const header = splitLine(headerLine, sep).map((h) => h.toLowerCase());
  const index = Object.fromEntries(
    Object.entries(HEADERS).map(([key, names]) => [
      key,
      header.findIndex((h) => names.includes(h)),
    ]),
  ) as Record<keyof typeof HEADERS, number>;
  const errors: ClassListParse['errors'] = [];
  if (index.givenName < 0 || index.familyName < 0 || index.className < 0) {
    return {
      rows: [],
      errors: [{ line: 1, key: 'classes.import.missingColumns' }],
    };
  }
  const rows: ClassListRow[] = [];
  lines.slice(1).forEach((raw, i) => {
    const line = i + 2;
    if (!raw.trim()) return;
    if (rows.length >= CLASS_IMPORT_MAX_ROWS) {
      if (errors.at(-1)?.key !== 'classes.import.tooMany')
        errors.push({ line, key: 'classes.import.tooMany' });
      return;
    }
    const cells = splitLine(raw, sep);
    const cell = (k: keyof typeof HEADERS) =>
      index[k] >= 0 ? (cells[index[k]] ?? '') : '';
    const row: ClassListRow = {
      line,
      givenName: cell('givenName'),
      familyName: cell('familyName'),
      className: cell('className'),
      email: cell('email').toLowerCase() || null,
      minor: yes(cell('minor'), true),
    };
    if (!row.givenName || !row.familyName || !row.className) {
      errors.push({ line, key: 'classes.import.missingValue' });
    } else if (row.email && !EMAIL.test(row.email)) {
      errors.push({ line, key: 'validation.email' });
    } else if (
      row.className.length > 20 ||
      row.givenName.length > 100 ||
      row.familyName.length > 100
    ) {
      errors.push({ line, key: 'validation.tooLong' });
    } else {
      rows.push(row);
    }
  });
  return { rows, errors };
}

/** Vorschlag für einen Benutzernamen: „vorname.nachname“, nur a–z, 0–9 und Punkt. */
export function usernameFor(givenName: string, familyName: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  const name = [clean(givenName), clean(familyName)].filter(Boolean).join('.');
  return (name.length >= 3 ? name : `${name}.sus`).slice(0, 28);
}

export const classImportSchema = z.object({
  csv: z
    .string()
    .min(1, 'validation.required')
    .max(300_000, 'validation.tooLong'),
  schoolYear,
});
export type ClassImportInput = z.output<typeof classImportSchema>;
