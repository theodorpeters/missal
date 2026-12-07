import { z } from 'zod';
import {
  LOCAL_USERNAME_PATTERN,
  MIN_PASSWORD_LENGTH,
  SCHOOL_SLUG_PATTERN,
} from './accounts';
import { TEACHER_SCOPES } from './permissions';
import {
  RETENTION_MAXIMUM_MONTHS,
  RETENTION_MINIMUMS,
  type RetentionKey,
} from './retention';
import { SCHOOL_ROLES } from './roles';

/**
 * Eingaberegeln, die API und Frontend teilen. Fehlermeldungen sind i18n-Schlüssel,
 * das Frontend übersetzt sie.
 */

const name = z
  .string()
  .trim()
  .min(1, 'validation.required')
  .max(100, 'validation.tooLong');
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'validation.tooLong')
  .pipe(z.email('validation.email'));
const password = z
  .string()
  .min(MIN_PASSWORD_LENGTH, 'validation.passwordTooShort')
  .max(128, 'validation.tooLong');

export const schoolSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(SCHOOL_SLUG_PATTERN, 'validation.schoolSlug');

export const localUsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(LOCAL_USERNAME_PATTERN, 'validation.username');

export const schoolRoleSchema = z.enum(SCHOOL_ROLES);

/** Löschfrist in Monaten, mindestens so lange, wie es die Rechtslage verlangt. */
const months = (key: RetentionKey) =>
  z
    .number()
    .int()
    .min(RETENTION_MINIMUMS[key], 'retention.validation.min')
    .max(RETENTION_MAXIMUM_MONTHS, 'retention.validation.max');

export const schoolSettingsSchema = z
  .object({
    loans: z
      .object({
        maxActiveDevicesPerPerson: z.number().int().min(1).max(10).optional(),
        defaultLongTermDays: z.number().int().min(1).max(730).optional(),
        defaultShortTermHours: z.number().int().min(1).max(168).optional(),
        approverRoles: z
          .array(z.enum(['school_admin', 'device_issuer', 'teacher']))
          .optional(),
        depositNote: z.string().max(500).optional(),
        shortTermRequiresAgreement: z.boolean().optional(),
      })
      .optional(),
    people: z
      .object({
        teacherScope: z.enum(TEACHER_SCOPES).optional(),
      })
      .optional(),
    appointments: z
      .object({
        selfServiceCutoffHours: z.number().int().min(0).max(168).optional(),
      })
      .optional(),
    reminders: z
      .object({
        daysBeforeDue: z.array(z.number().int().min(0).max(60)).optional(),
        overdueRepeatDays: z.number().int().min(1).max(60).optional(),
        notifyHomeroomAfterDays: z.number().int().min(0).max(120).optional(),
      })
      .optional(),
    retention: z
      .object({
        loansMonths: months('loansMonths').optional(),
        ticketsMonths: months('ticketsMonths').optional(),
        appointmentsMonths: months('appointmentsMonths').optional(),
        auditLogMonths: months('auditLogMonths').optional(),
        inactiveAccountsMonths: months('inactiveAccountsMonths').optional(),
        formDraftsDays: z.number().int().min(1).max(365).optional(),
      })
      .optional(),
    privacy: z
      .object({
        privacyPolicyUrl: z.url().optional(),
        imprintUrl: z.url().optional(),
        contactName: z.string().max(200).optional(),
        contactEmail: z.email().optional(),
      })
      .optional(),
  })
  .strict();
export type SchoolSettings = z.infer<typeof schoolSettingsSchema>;

/** Plattform-Admin legt eine Schule an und lädt den ersten Schul-Admin ein. */
export const createSchoolSchema = z.object({
  name: name.max(200),
  slug: schoolSlugSchema,
  city: z.string().trim().max(100).optional(),
  firstAdminEmail: email,
});
export type CreateSchoolInput = z.infer<typeof createSchoolSchema>;

export const createInvitationSchema = z.object({
  email: email.optional(),
  roles: z.array(schoolRoleSchema).min(1, 'validation.rolesRequired'),
  classId: z.uuid().optional(),
});
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

/** Annahme einer Einladung ohne bestehendes Konto. */
export const acceptInvitationSchema = z.object({
  givenName: name,
  familyName: name,
  email: email.optional(),
  password,
});
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const createAccountWithoutEmailSchema = z.object({
  givenName: name,
  familyName: name,
  username: localUsernameSchema,
  roles: z.array(z.enum(['student'])).default(['student']),
  classId: z.uuid().optional(),
  requiresGuardianConsent: z.boolean().default(true),
});
export type CreateAccountWithoutEmailInput = z.input<
  typeof createAccountWithoutEmailSchema
>;

export const selectSchoolSchema = z.object({ schoolId: z.uuid() });

export const updateProfileSchema = z.object({
  locale: z.enum(['de', 'en']).optional(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
