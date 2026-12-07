import { z } from 'zod';
import type { LoanKind } from './loans';
import type { SchoolSettings } from './schemas';

/**
 * Leihvertrag: Die Schule pflegt eine Vorlage mit Platzhaltern. Beim Zuweisen der
 * Geräte entsteht daraus der Vertragstext der Ausleihe; unterschrieben wird genau
 * dieser Text (Prüfsumme SHA-256).
 */
export const AGREEMENT_PLACEHOLDERS = [
  'name',
  'class',
  'school',
  'devices',
  'startsOn',
  'dueOn',
  'date',
] as const;
export type AgreementPlaceholder = (typeof AGREEMENT_PLACEHOLDERS)[number];
export type AgreementValues = Record<AgreementPlaceholder, string>;

const PLACEHOLDER = /\{\{\s*([A-Za-z]+)\s*\}\}/g;

export function unknownPlaceholders(body: string): string[] {
  const found = [...body.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '');
  return [
    ...new Set(
      found.filter(
        (p) => !(AGREEMENT_PLACEHOLDERS as readonly string[]).includes(p),
      ),
    ),
  ];
}

export function renderAgreement(body: string, values: AgreementValues): string {
  return body.replace(PLACEHOLDER, (match, key: string) =>
    key in values ? values[key as AgreementPlaceholder] : match,
  );
}

export const agreementTemplateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    bodyMarkdown: z.string().trim().min(1).max(20_000),
  })
  .superRefine((v, ctx) => {
    if (unknownPlaceholders(v.bodyMarkdown).length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['bodyMarkdown'],
        message: 'agreements.validation.unknownPlaceholder',
      });
    }
  });
export type AgreementTemplateInput = z.infer<typeof agreementTemplateSchema>;

export const SIGNER_ROLES = ['borrower', 'guardian', 'school'] as const;
export type SignerRole = (typeof SIGNER_ROLES)[number];

/** Größe einer gezeichneten Unterschrift als PNG (passt base64 in die 100-KB-Grenze für JSON). */
export const SIGNATURE_MAX_BYTES = 60_000;
export const SIGNATURE_PREFIX = 'data:image/png;base64,';

/** Scan eines Papiervertrags: PDF oder Foto, höchstens 10 MB. */
export const SCAN_MAX_BYTES = 10 * 1024 * 1024;
export const SCAN_TYPES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const;
export type ScanType = keyof typeof SCAN_TYPES;

export const signAgreementSchema = z.object({
  /** Prüfsumme des Texts, den die Person gesehen hat. */
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/),
  image: z
    .string()
    .startsWith(SIGNATURE_PREFIX)
    .max(SIGNATURE_PREFIX.length + Math.ceil((SIGNATURE_MAX_BYTES * 4) / 3)),
  /**
   * Nur beim Unterschreiben vor Ort am Gerät der Ausgabe: Wer unterschreibt?
   * Ohne Angabe unterschreibt die angemeldete Person selbst.
   */
  signerMembershipId: z.uuid().optional(),
});
export type SignAgreementInput = z.infer<typeof signAgreementSchema>;

/** Link zum Unterschreiben für Eltern ohne Konto: gilt einmal und so viele Tage. */
export const SIGNING_LINK_DAYS = 14;
/** Token im Link: 32 zufällige Bytes, base64url. */
export const SIGNING_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const personName = z
  .string()
  .trim()
  .min(1, 'validation.required')
  .max(100, 'validation.tooLong');

export const createSigningLinkSchema = z.object({
  /** Name des Elternteils, wie er in der Ausleihe angezeigt wird. */
  name: personName,
  /** Optional: Der Link geht dann zusätzlich per E-Mail raus. */
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, 'validation.tooLong')
    .pipe(z.email('validation.email'))
    .optional(),
});
export type CreateSigningLinkInput = z.infer<typeof createSigningLinkSchema>;

/** Unterschrift über den Link: Name, Bestätigung und gezeichnete Unterschrift. */
export const linkSignSchema = signAgreementSchema
  .omit({ signerMembershipId: true })
  .extend({
    signerName: personName,
    confirmed: z.literal(true, { error: 'agreements.validation.confirm' }),
  });
export type LinkSignInput = z.infer<typeof linkSignSchema>;

/** Wer unterschreiben muss: immer die ausleihende Person, bei Minderjährigen dazu ein Elternteil. */
export function requiredSignerRoles(
  requiresGuardianConsent: boolean,
): SignerRole[] {
  return requiresGuardianConsent ? ['borrower', 'guardian'] : ['borrower'];
}

/**
 * Braucht diese Ausleihe einen Vertrag? Dauerausleihen immer, kurze nur, wenn die
 * Schule es einstellt. Ohne veröffentlichte Vorlage geht es ohne Vertrag.
 */
export function needsAgreement(
  kind: LoanKind,
  settings: SchoolSettings | null | undefined,
): boolean {
  return (
    kind === 'long_term' || settings?.loans?.shortTermRequiresAgreement === true
  );
}
