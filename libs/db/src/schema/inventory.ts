/**
 * Geräteinventar: Standorte, Modelle, Gerätesätze, Geräte, Zubehör.
 *
 * Die Gerätehistorie wird NICHT gespeichert, sondern aus Ausleihen, Tickets
 * und Audit-Log zusammengesetzt (Masterprompt, Abschnitt 4).
 */
import { sql } from 'drizzle-orm';
import {
  date,
  index,
  pgEnum,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  at,
  pk,
  tenantFk,
  tenantKey,
  tenantPolicy,
  timestamps,
} from './_shared';
import { schoolId } from './schools';

export const deviceType = pgEnum('device_type', [
  'laptop',
  'tablet',
  'convertible',
  'other',
]);
/** Feste Übergänge, siehe Zustandsautomat "Gerät" im Entwurfsdokument. */
export const deviceStatus = pgEnum('device_status', [
  'available',
  'reserved',
  'loaned',
  'in_repair',
  'defective',
  'lost',
  'retired',
]);
/** Optischer/technischer Zustand, unabhängig vom Status. */
export const deviceCondition = pgEnum('device_condition', [
  'as_new',
  'good',
  'signs_of_use',
  'damaged',
]);
export const accessoryType = pgEnum('accessory_type', [
  'charger',
  'case',
  'pen',
  'keyboard',
  'other',
]);
export const accessoryStatus = pgEnum('accessory_status', [
  'ok',
  'missing',
  'defective',
]);
export const deviceSetKind = pgEnum('device_set_kind', [
  'class_set',
  'case',
  'cart',
]);

export const locations = pgTable(
  'locations',
  {
    id: pk(),
    schoolId: schoolId(),
    /** z. B. "Medienraum 1.14", "Sekretariat" */
    name: text().notNull(),
    description: text(),
    archivedAt: at(),
    ...timestamps(),
  },
  (t) => [
    unique('locations_school_name_uq').on(t.schoolId, t.name),
    tenantKey(t),
    tenantPolicy(),
  ],
);

/**
 * Pro Schule, damit Mandanten sauber getrennt bleiben. Ein gemeinsamer Katalog
 * über alle Schulen wäre möglich (keine Personendaten), ist aber erst später sinnvoll.
 */
export const deviceModels = pgTable(
  'device_models',
  {
    id: pk(),
    schoolId: schoolId(),
    manufacturer: text().notNull(),
    name: text().notNull(),
    type: deviceType().notNull(),
    imageKey: text(),
    /** Kurzinfos, z. B. "10,9 Zoll, 64 GB, USB-C" */
    summary: text(),
    ...timestamps(),
  },
  (t) => [
    unique('device_models_school_name_uq').on(
      t.schoolId,
      t.manufacturer,
      t.name,
    ),
    tenantKey(t),
    tenantPolicy(),
  ],
);

/** Klassensatz, Gerätekoffer oder Ladewagen. Ein Gerät gehört zu höchstens einem Satz. */
export const deviceSets = pgTable(
  'device_sets',
  {
    id: pk(),
    schoolId: schoolId(),
    name: text().notNull(),
    kind: deviceSetKind().notNull(),
    locationId: uuid(),
    ...timestamps(),
  },
  (t) => [
    unique('device_sets_school_name_uq').on(t.schoolId, t.name),
    tenantFk('device_sets_location_fk', t.locationId, t.schoolId, locations),
    tenantKey(t),
    tenantPolicy(),
  ],
);

export const devices = pgTable(
  'devices',
  {
    id: pk(),
    schoolId: schoolId(),
    inventoryNumber: text().notNull(),
    /** Wird beim Speichern normalisiert (trim, Großbuchstaben). Dubletten-Erkennung beim Import. */
    serialNumber: text().notNull(),
    /**
     * Zufälliges, nicht erratbares Token für den QR-Code (mind. 128 Bit, base62).
     * Der QR-Code enthält nur https://<host>/q/<token>, keine Personendaten.
     * Global eindeutig, damit ein Scan ohne Schulkontext aufgelöst werden kann.
     */
    qrToken: text().notNull(),
    modelId: uuid().notNull(),
    /** Wird nur über den Zustandsautomaten geändert. */
    status: deviceStatus().notNull().default('available'),
    condition: deviceCondition().notNull().default('good'),
    locationId: uuid(),
    deviceSetId: uuid(),
    purchasedOn: date(),
    warrantyUntil: date(),
    /** Nur Feld, keine MDM-Anbindung im MVP. */
    mdmId: text(),
    /** Hinweis in der UI: keine Personendaten hier eintragen. */
    notes: text(),
    retiredAt: at(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('devices_qr_token_uq').on(t.qrToken),
    unique('devices_school_inventory_no_uq').on(t.schoolId, t.inventoryNumber),
    unique('devices_school_serial_uq').on(t.schoolId, t.serialNumber),
    index('devices_school_status_idx').on(t.schoolId, t.status),
    index('devices_model_idx').on(t.modelId),
    index('devices_warranty_idx')
      .on(t.schoolId, t.warrantyUntil)
      .where(sql`retired_at is null`),
    tenantFk('devices_model_fk', t.modelId, t.schoolId, deviceModels),
    tenantFk('devices_location_fk', t.locationId, t.schoolId, locations),
    tenantFk('devices_set_fk', t.deviceSetId, t.schoolId, deviceSets),
    tenantKey(t),
    tenantPolicy(),
  ],
);

/** Zubehör wird bei Ausgabe und Rückgabe abgehakt. */
export const accessories = pgTable(
  'accessories',
  {
    id: pk(),
    schoolId: schoolId(),
    deviceId: uuid(),
    type: accessoryType().notNull(),
    label: text(),
    serialNumber: text(),
    status: accessoryStatus().notNull().default('ok'),
    ...timestamps(),
  },
  (t) => [
    index('accessories_device_idx').on(t.deviceId),
    tenantFk('accessories_device_fk', t.deviceId, t.schoolId, devices),
    tenantKey(t),
    tenantPolicy(),
  ],
);
