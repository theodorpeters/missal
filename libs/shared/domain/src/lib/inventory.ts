import { z } from 'zod';
import { DEVICE_STATES, type DeviceEvent } from './machines';

/**
 * Inventar: feste Werte, Eingaberegeln, QR-Token und CSV-Import/-Export.
 * Die Werte müssen zu den Postgres-Enums in libs/db/src/schema/inventory.ts
 * passen; ein Test in libs/db prüft das.
 */

export const DEVICE_TYPES = [
  'laptop',
  'tablet',
  'convertible',
  'other',
] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

export const DEVICE_CONDITIONS = [
  'as_new',
  'good',
  'signs_of_use',
  'damaged',
] as const;
export type DeviceCondition = (typeof DEVICE_CONDITIONS)[number];

export const ACCESSORY_TYPES = [
  'charger',
  'case',
  'pen',
  'keyboard',
  'other',
] as const;
export type AccessoryType = (typeof ACCESSORY_TYPES)[number];

export const ACCESSORY_STATUSES = ['ok', 'missing', 'defective'] as const;
export type AccessoryStatus = (typeof ACCESSORY_STATUSES)[number];

/**
 * Statuswechsel, die Menschen von Hand auslösen. Ausgabe, Rückgabe und
 * Reparatur laufen später über Ausleihen und Tickets ("system").
 */
export const MANUAL_DEVICE_EVENTS = [
  'mark_defective',
  'mark_lost',
  'found',
  'retire',
] as const satisfies readonly DeviceEvent[];
export type ManualDeviceEvent = (typeof MANUAL_DEVICE_EVENTS)[number];

// ---------------------------------------------------------------------------
// Normalisierung und QR-Token

/** Seriennummern ohne Leerzeichen und in Großbuchstaben, damit Dubletten auffallen. */
export function normalizeSerial(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

/** Inventarnummern ohne Rand-Leerzeichen; Groß-/Kleinschreibung bleibt. */
export function normalizeInventoryNumber(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const QR_TOKEN_LENGTH = 22;
export const QR_TOKEN_PATTERN = /^[0-9A-Za-z_-]{20,64}$/;

/**
 * Zufälliges, nicht erratbares Token für den QR-Code: 22 Zeichen Base62
 * (gut 130 Bit). Gleichverteilt durch Verwerfen von Bytes ≥ 248.
 */
export function generateQrToken(): string {
  let out = '';
  while (out.length < QR_TOKEN_LENGTH) {
    const bytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < 248 && out.length < QR_TOKEN_LENGTH) out += BASE62[b % 62];
    }
  }
  return out;
}

/** Inhalt des QR-Codes: nur ein Link, keine Personendaten. */
export function qrUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/q/${token}`;
}

// ---------------------------------------------------------------------------
// Datum

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const GERMAN_DATE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;

function validDate(y: number, m: number, d: number): boolean {
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

/** Nimmt `JJJJ-MM-TT` oder `TT.MM.JJJJ` an und liefert `JJJJ-MM-TT` oder null. */
export function parseDateInput(value: string): string | null {
  const v = value.trim();
  let y: number, m: number, d: number;
  const iso = ISO_DATE.exec(v);
  const de = GERMAN_DATE.exec(v);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (de) [d, m, y] = [Number(de[1]), Number(de[2]), Number(de[3])];
  else return null;
  if (!validDate(y, m, d)) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Eingaberegeln

const required = (max: number) =>
  z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(max, 'validation.tooLong');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'validation.tooLong')
    .nullish()
    .transform((v) => (v ? v : null));
const optionalDate = z
  .string()
  .nullish()
  .transform((v, ctx) => {
    if (v == null || v.trim() === '') return null;
    const parsed = parseDateInput(v);
    if (!parsed) {
      ctx.addIssue({ code: 'custom', message: 'validation.date' });
      return z.NEVER;
    }
    return parsed;
  });
const optionalId = z
  .uuid('validation.invalid')
  .nullish()
  .transform((v) => v ?? null);

export const locationInputSchema = z.object({
  name: required(100),
  description: optionalText(500),
});
export type LocationInput = z.output<typeof locationInputSchema>;

/** Klassensatz, Gerätekoffer oder Ladewagen: Geräte, die oft zusammen ausgeliehen werden. */
export const DEVICE_SET_KINDS = ['class_set', 'case', 'cart'] as const;
export type DeviceSetKind = (typeof DEVICE_SET_KINDS)[number];

export const deviceSetInputSchema = z.object({
  name: required(100),
  kind: z.enum(DEVICE_SET_KINDS, 'validation.invalid'),
  locationId: z
    .uuid('validation.invalid')
    .nullish()
    .transform((v) => v ?? null),
});
export type DeviceSetInput = z.output<typeof deviceSetInputSchema>;

/** Geräte zu einem Satz hinzufügen (höchstens 100 auf einmal). */
export const deviceSetDevicesSchema = z.object({
  deviceIds: z.array(z.uuid('validation.invalid')).min(1).max(100),
});
export type DeviceSetDevicesInput = z.output<typeof deviceSetDevicesSchema>;

export const deviceModelInputSchema = z.object({
  manufacturer: required(100),
  name: required(100),
  type: z.enum(DEVICE_TYPES, 'validation.invalid'),
  summary: optionalText(200),
});
export type DeviceModelInput = z.output<typeof deviceModelInputSchema>;

const deviceFields = {
  inventoryNumber: required(50).transform(normalizeInventoryNumber),
  serialNumber: required(100)
    .transform(normalizeSerial)
    .pipe(z.string().min(1, 'validation.required')),
  modelId: z.uuid('validation.required'),
  condition: z.enum(DEVICE_CONDITIONS, 'validation.invalid'),
  locationId: optionalId,
  purchasedOn: optionalDate,
  warrantyUntil: optionalDate,
  mdmId: optionalText(100),
  notes: optionalText(1000),
};

const warrantyAfterPurchase = (v: {
  purchasedOn?: string | null;
  warrantyUntil?: string | null;
}) => !v.purchasedOn || !v.warrantyUntil || v.warrantyUntil >= v.purchasedOn;

export const deviceInputSchema = z
  .object(deviceFields)
  .refine(warrantyAfterPurchase, {
    message: 'validation.warrantyBeforePurchase',
    path: ['warrantyUntil'],
  });
export type DeviceInput = z.output<typeof deviceInputSchema>;

export const deviceTransitionSchema = z.object({
  event: z.enum(MANUAL_DEVICE_EVENTS, 'validation.invalid'),
});

export const accessoryInputSchema = z.object({
  type: z.enum(ACCESSORY_TYPES, 'validation.invalid'),
  label: optionalText(100),
  serialNumber: optionalText(100),
  status: z.enum(ACCESSORY_STATUSES, 'validation.invalid').default('ok'),
});
export type AccessoryInput = z.output<typeof accessoryInputSchema>;

export const DEVICE_PAGE_SIZES = [25, 50, 100] as const;

export const deviceListQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => v || undefined),
  status: z.enum(DEVICE_STATES).optional(),
  modelId: z.uuid().optional(),
  locationId: z.uuid().optional(),
  setId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((n) => (DEVICE_PAGE_SIZES as readonly number[]).includes(n))
    .default(25),
});
export type DeviceListQuery = z.output<typeof deviceListQuerySchema>;

export const deviceImportRequestSchema = z.object({
  csv: z
    .string()
    .min(1, 'validation.required')
    .max(900_000, 'validation.tooLong'),
});

export const labelRequestSchema = z.object({
  ids: z.array(z.uuid()).min(1, 'validation.required').max(500),
});

// ---------------------------------------------------------------------------
// CSV

/**
 * Liest CSV, wie Excel und LibreOffice es schreiben: Trennzeichen `;` oder `,`
 * (automatisch erkannt), Anführungszeichen mit `""` als Escape, BOM, CRLF.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0)
      ? ';'
      : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/** Schreibt CSV für Excel: `;`, BOM, CRLF, Anführungszeichen wo nötig. */
export function toCsv(
  rows: readonly (readonly (string | null | undefined)[])[],
): string {
  const cell = (v: string | null | undefined) => {
    const s = v ?? '';
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return (
    '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n'
  );
}

/** Spalten für Import und Export, mit den Überschriften, die wir erkennen. */
export const DEVICE_CSV_COLUMNS = {
  inventoryNumber: [
    'inventarnummer',
    'inventory number',
    'inventorynumber',
    'inventar-nr',
    'inventar nr',
  ],
  serialNumber: [
    'seriennummer',
    'serial number',
    'serialnumber',
    'serien-nr',
    'serien nr',
  ],
  manufacturer: ['hersteller', 'manufacturer'],
  model: ['modell', 'model'],
  type: ['typ', 'type', 'geräteart', 'art'],
  location: ['standort', 'location', 'ort'],
  condition: ['zustand', 'condition'],
  purchasedOn: ['kaufdatum', 'gekauft am', 'purchased on', 'purchasedon'],
  warrantyUntil: [
    'garantie bis',
    'garantie',
    'warranty until',
    'warrantyuntil',
  ],
  notes: ['notizen', 'bemerkungen', 'notes'],
} as const;
export type DeviceCsvColumn = keyof typeof DEVICE_CSV_COLUMNS;

/** Überschriften der Exportdatei und der Vorlage (deutsch, wie in der Schule üblich). */
export const DEVICE_CSV_HEADER: Record<DeviceCsvColumn, string> = {
  inventoryNumber: 'Inventarnummer',
  serialNumber: 'Seriennummer',
  manufacturer: 'Hersteller',
  model: 'Modell',
  type: 'Typ',
  location: 'Standort',
  condition: 'Zustand',
  purchasedOn: 'Kaufdatum',
  warrantyUntil: 'Garantie bis',
  notes: 'Notizen',
};

const TYPE_WORDS: Record<string, DeviceType> = {
  laptop: 'laptop',
  notebook: 'laptop',
  tablet: 'tablet',
  ipad: 'tablet',
  convertible: 'convertible',
  '2-in-1': 'convertible',
  other: 'other',
  sonstiges: 'other',
  andere: 'other',
};
const CONDITION_WORDS: Record<string, DeviceCondition> = {
  as_new: 'as_new',
  'as new': 'as_new',
  neu: 'as_new',
  neuwertig: 'as_new',
  good: 'good',
  gut: 'good',
  signs_of_use: 'signs_of_use',
  'signs of use': 'signs_of_use',
  gebrauchsspuren: 'signs_of_use',
  gebraucht: 'signs_of_use',
  damaged: 'damaged',
  beschädigt: 'damaged',
  beschaedigt: 'damaged',
};

export interface DeviceImportRow {
  inventoryNumber: string;
  serialNumber: string;
  manufacturer: string;
  model: string;
  type: DeviceType;
  location: string | null;
  condition: DeviceCondition;
  purchasedOn: string | null;
  warrantyUntil: string | null;
  notes: string | null;
}

export interface DeviceImportLine {
  /** Zeile in der Datei, gezählt ab 1 inklusive Überschrift. */
  line: number;
  data: DeviceImportRow | null;
  /** Feld → i18n-Schlüssel */
  errors: Partial<Record<DeviceCsvColumn | 'row', string>>;
}

export interface ParsedDeviceImport {
  /** Pflichtspalten, die in der Überschrift fehlen. */
  missingColumns: DeviceCsvColumn[];
  lines: DeviceImportLine[];
}

const REQUIRED_COLUMNS: DeviceCsvColumn[] = [
  'inventoryNumber',
  'serialNumber',
  'manufacturer',
  'model',
];

/**
 * Prüft eine Geräte-CSV Zeile für Zeile, ohne Datenbank. Dubletten innerhalb
 * der Datei fallen hier auf, Dubletten zum Bestand prüft die API.
 */
export function parseDeviceImport(text: string): ParsedDeviceImport {
  const [header = [], ...body] = parseCsv(text);
  const index: Partial<Record<DeviceCsvColumn, number>> = {};
  header.forEach((h, i) => {
    const key = h.trim().toLowerCase();
    for (const [col, aliases] of Object.entries(DEVICE_CSV_COLUMNS)) {
      if (
        (aliases as readonly string[]).includes(key) &&
        index[col as DeviceCsvColumn] === undefined
      ) {
        index[col as DeviceCsvColumn] = i;
      }
    }
  });
  const missingColumns = REQUIRED_COLUMNS.filter((c) => index[c] === undefined);
  if (missingColumns.length) return { missingColumns, lines: [] };

  const seenInventory = new Map<string, number>();
  const seenSerial = new Map<string, number>();
  const lines = body.map((cells, i): DeviceImportLine => {
    const line = i + 2;
    const get = (c: DeviceCsvColumn) => {
      const at = index[c];
      return at === undefined ? '' : (cells[at] ?? '').trim();
    };
    const errors: DeviceImportLine['errors'] = {};

    const inventoryNumber = normalizeInventoryNumber(get('inventoryNumber'));
    const serialNumber = normalizeSerial(get('serialNumber'));
    const manufacturer = get('manufacturer');
    const model = get('model');
    for (const [col, v, max] of [
      ['inventoryNumber', inventoryNumber, 50],
      ['serialNumber', serialNumber, 100],
      ['manufacturer', manufacturer, 100],
      ['model', model, 100],
    ] as const) {
      if (!v) errors[col] = 'validation.required';
      else if (v.length > max) errors[col] = 'validation.tooLong';
    }

    const typeRaw = get('type').toLowerCase();
    const type = typeRaw ? TYPE_WORDS[typeRaw] : 'other';
    if (!type) errors.type = 'validation.invalid';

    const conditionRaw = get('condition').toLowerCase();
    const condition = conditionRaw ? CONDITION_WORDS[conditionRaw] : 'good';
    if (!condition) errors.condition = 'validation.invalid';

    const dates: Record<'purchasedOn' | 'warrantyUntil', string | null> = {
      purchasedOn: null,
      warrantyUntil: null,
    };
    for (const col of ['purchasedOn', 'warrantyUntil'] as const) {
      const raw = get(col);
      if (raw) {
        dates[col] = parseDateInput(raw);
        if (!dates[col]) errors[col] = 'validation.date';
      }
    }
    if (
      dates.purchasedOn &&
      dates.warrantyUntil &&
      dates.warrantyUntil < dates.purchasedOn
    ) {
      errors.warrantyUntil = 'validation.warrantyBeforePurchase';
    }

    const location = get('location') || null;
    if (location && location.length > 100)
      errors.location = 'validation.tooLong';
    const notes = get('notes') || null;
    if (notes && notes.length > 1000) errors.notes = 'validation.tooLong';

    if (inventoryNumber) {
      const key = inventoryNumber.toLowerCase();
      if (seenInventory.has(key))
        errors.inventoryNumber = 'devices.import.duplicateInFile';
      else seenInventory.set(key, line);
    }
    if (serialNumber) {
      if (seenSerial.has(serialNumber))
        errors.serialNumber = 'devices.import.duplicateInFile';
      else seenSerial.set(serialNumber, line);
    }

    const ok = Object.keys(errors).length === 0;
    return {
      line,
      errors,
      data: ok
        ? {
            inventoryNumber,
            serialNumber,
            manufacturer,
            model,
            type: type as DeviceType,
            location,
            condition: condition as DeviceCondition,
            purchasedOn: dates.purchasedOn,
            warrantyUntil: dates.warrantyUntil,
            notes,
          }
        : null,
    };
  });
  return { missingColumns, lines };
}

/** Vorlage für den Import mit einer Beispielzeile. */
export function deviceImportTemplate(): string {
  const cols = Object.keys(DEVICE_CSV_HEADER) as DeviceCsvColumn[];
  return toCsv([
    cols.map((c) => DEVICE_CSV_HEADER[c]),
    [
      'ZS-0101',
      'DMPX1234567',
      'Apple',
      'iPad (10. Generation)',
      'Tablet',
      'Medienraum 1.14',
      'gut',
      '15.08.2024',
      '15.08.2027',
      '',
    ],
  ]);
}
