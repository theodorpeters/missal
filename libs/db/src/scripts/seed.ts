/**
 * Demo-Daten für Entwicklung, Tests und Präsentation. Nur Fake-Daten, nie echte.
 * Läuft als Owner-Rolle (umgeht RLS) und erwartet eine leere, migrierte Datenbank.
 *
 *   pnpm db:seed
 *
 * Alle Demo-Konten haben das Passwort aus DEMO_PASSWORD (Standard siehe unten).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { fakerDE as faker } from '@faker-js/faker';
import { toInternalUsername } from '@missal/domain';
import type { SchoolRole } from '@missal/domain';
import { createDatabase, createPool, type Database } from '../client';
import { readDatabaseEnv } from '../env';
import * as s from '../schema';

export const DEMO_PASSWORD =
  process.env['DEMO_PASSWORD'] ?? 'Missal-Demo-2026!';
export const DEMO_SCHOOL_SLUG = 'ziehenschule-demo';
export const OTHER_SCHOOL_SLUG = 'beispielschule-demo';
const SCHOOL_YEAR = '2026/27';

interface PersonInput {
  givenName: string;
  familyName: string;
  email?: string;
  username?: { schoolId: string; schoolSlug: string; local: string };
  isPlatformAdmin?: boolean;
  mustChangePassword?: boolean;
}

async function createPerson(
  db: Database,
  passwordHash: string,
  p: PersonInput,
): Promise<string> {
  const id = randomUUID();
  const email = p.email ?? `${id}@no-email.missal.invalid`;
  await db.insert(s.users).values({
    id,
    name: `${p.givenName} ${p.familyName}`,
    givenName: p.givenName,
    familyName: p.familyName,
    email,
    emailVerified: Boolean(p.email),
    username: p.username
      ? toInternalUsername(p.username.schoolSlug, p.username.local)
      : null,
    displayUsername: p.username?.local ?? null,
    usernameSchoolId: p.username?.schoolId ?? null,
    isPlatformAdmin: p.isPlatformAdmin ?? false,
    mustChangePassword: p.mustChangePassword ?? false,
  });
  await db.insert(s.accounts).values({
    accountId: id,
    providerId: 'credential',
    userId: id,
    password: passwordHash,
  });
  return id;
}

async function addMember(
  db: Database,
  schoolId: string,
  userId: string,
  roles: SchoolRole[],
  extra: { requiresGuardianConsent?: boolean } = {},
): Promise<string> {
  const [m] = await db
    .insert(s.memberships)
    .values({
      schoolId,
      userId,
      requiresGuardianConsent: extra.requiresGuardianConsent ?? false,
    })
    .returning({ id: s.memberships.id });
  if (!m) throw new Error('membership insert failed');
  await db
    .insert(s.membershipRoles)
    .values(roles.map((role) => ({ membershipId: m.id, schoolId, role })));
  return m.id;
}

function qrToken(): string {
  return randomBytes(16).toString('base64url');
}

interface SchoolSpec {
  name: string;
  slug: string;
  city: string;
  domain: string;
  studentsPerClass: number;
  devices: number;
}

async function seedSchool(
  db: Database,
  passwordHash: string,
  spec: SchoolSpec,
) {
  const [school] = await db
    .insert(s.schools)
    .values({
      name: spec.name,
      slug: spec.slug,
      city: spec.city,
      settings: { loans: { approverRoles: ['school_admin'] } },
    })
    .returning();
  if (!school) throw new Error('school insert failed');
  const schoolId = school.id;

  const admin = await createPerson(db, passwordHash, {
    givenName: 'Alex',
    familyName: 'Admin',
    email: `admin@${spec.domain}`,
  });
  const adminM = await addMember(db, schoolId, admin, ['school_admin']);
  const issuer = await createPerson(db, passwordHash, {
    givenName: 'Gina',
    familyName: 'Ausgabe',
    email: `ausgabe@${spec.domain}`,
  });
  await addMember(db, schoolId, issuer, ['device_issuer', 'teacher']);
  const teacher = await createPerson(db, passwordHash, {
    givenName: 'Lena',
    familyName: 'Lehrkraft',
    email: `lehrkraft@${spec.domain}`,
  });
  const teacherM = await addMember(db, schoolId, teacher, ['teacher']);
  const student = await createPerson(db, passwordHash, {
    givenName: 'Sam',
    familyName: 'Schüler',
    email: `schueler@${spec.domain}`,
  });
  const studentM = await addMember(db, schoolId, student, ['student']);
  const young = await createPerson(db, passwordHash, {
    givenName: 'Max',
    familyName: 'Muster',
    username: { schoolId, schoolSlug: spec.slug, local: 'max.m' },
  });
  const youngM = await addMember(db, schoolId, young, ['student'], {
    requiresGuardianConsent: true,
  });
  const guardian = await createPerson(db, passwordHash, {
    givenName: 'Eva',
    familyName: 'Muster',
    email: `eltern@${spec.domain}`,
  });
  const guardianM = await addMember(db, schoolId, guardian, ['guardian']);
  await db.insert(s.guardianLinks).values({
    schoolId,
    studentMembershipId: youngM,
    guardianMembershipId: guardianM,
    confirmedAt: new Date(),
    createdByMembershipId: adminM,
  });

  const classNames = ['5a', '7b', '10a'];
  const classIds: string[] = [];
  for (const name of classNames) {
    const [c] = await db
      .insert(s.classes)
      .values({ schoolId, name, schoolYear: SCHOOL_YEAR })
      .returning({ id: s.classes.id });
    if (c) classIds.push(c.id);
  }
  const [c5a, c7b, c10a] = classIds as [string, string, string];
  await db.insert(s.classStaff).values({
    schoolId,
    classId: c7b,
    membershipId: teacherM,
    kind: 'homeroom',
  });
  await db.insert(s.classEnrollments).values([
    { schoolId, classId: c5a, membershipId: youngM },
    { schoolId, classId: c10a, membershipId: studentM },
  ]);

  for (const classId of classIds) {
    for (let i = 0; i < spec.studentsPerClass; i++) {
      const givenName = faker.person.firstName();
      const familyName = faker.person.lastName();
      const id = await createPerson(db, passwordHash, {
        givenName,
        familyName,
        email: faker.internet
          .email({
            firstName: givenName,
            lastName: familyName,
            provider: spec.domain,
          })
          .toLowerCase(),
      });
      const m = await addMember(db, schoolId, id, ['student'], {
        requiresGuardianConsent: classId !== c10a,
      });
      await db
        .insert(s.classEnrollments)
        .values({ schoolId, classId, membershipId: m });
    }
  }

  const [media, office] = await db
    .insert(s.locations)
    .values([
      { schoolId, name: 'Medienraum 1.14' },
      { schoolId, name: 'Sekretariat' },
    ])
    .returning({ id: s.locations.id });
  const [ipad, laptop] = await db
    .insert(s.deviceModels)
    .values([
      {
        schoolId,
        manufacturer: 'Apple',
        name: 'iPad (10. Generation)',
        type: 'tablet',
        summary: '10,9 Zoll, 64 GB, USB-C',
      },
      {
        schoolId,
        manufacturer: 'Lenovo',
        name: 'ThinkPad L13',
        type: 'laptop',
        summary: '13,3 Zoll, 16 GB RAM',
      },
    ])
    .returning({ id: s.deviceModels.id });
  const [set] = await db
    .insert(s.deviceSets)
    .values({
      schoolId,
      name: 'iPad-Koffer 1',
      kind: 'case',
      locationId: media?.id,
    })
    .returning({ id: s.deviceSets.id });

  const prefix = spec.slug.slice(0, 3).toUpperCase();
  const deviceRows = Array.from({ length: spec.devices }, (_, i) => {
    const isTablet = i % 3 !== 0;
    const status =
      i % 11 === 0 ? 'in_repair' : i % 13 === 0 ? 'defective' : 'available';
    return {
      schoolId,
      inventoryNumber: `${prefix}-${String(i + 1).padStart(4, '0')}`,
      serialNumber: `${isTablet ? 'DMP' : 'PF'}${faker.string.alphanumeric({ length: 9, casing: 'upper' })}`,
      qrToken: qrToken(),
      modelId: (isTablet ? ipad?.id : laptop?.id) as string,
      status: status as 'available' | 'in_repair' | 'defective',
      condition:
        status === 'defective' ? ('damaged' as const) : ('good' as const),
      locationId: isTablet ? media?.id : office?.id,
      deviceSetId: isTablet && i < 16 ? set?.id : null,
      purchasedOn: '2024-08-15',
      warrantyUntil: i % 4 === 0 ? '2027-02-28' : '2027-08-15',
    };
  });
  await db.insert(s.devices).values(deviceRows);

  return { schoolId, adminMembershipId: adminM };
}

export async function seed(
  ownerUrl = readDatabaseEnv().DATABASE_OWNER_URL,
): Promise<void> {
  faker.seed(20261204);
  const pool = createPool(ownerUrl, { max: 2 });
  const db = createDatabase(pool);
  try {
    const existing = await db
      .select({ id: s.schools.id })
      .from(s.schools)
      .limit(1);
    if (existing.length > 0) {
      console.log(
        'Database already contains data, skipping seed. Use `pnpm db:reset` for a fresh start.',
      );
      return;
    }
    // Ein Hash für alle Demo-Konten spart beim Seed mehrere Sekunden.
    const passwordHash = await hashPassword(DEMO_PASSWORD);

    await createPerson(db, passwordHash, {
      givenName: 'Paula',
      familyName: 'Plattform',
      email: 'plattform@missal.test',
      isPlatformAdmin: true,
    });
    const ziehen = await seedSchool(db, passwordHash, {
      name: 'Ziehenschule (Demo)',
      slug: DEMO_SCHOOL_SLUG,
      city: 'Frankfurt am Main',
      domain: 'ziehenschule-demo.test',
      studentsPerClass: 6,
      devices: 36,
    });
    const beispiel = await seedSchool(db, passwordHash, {
      name: 'Beispielschule (Demo)',
      slug: OTHER_SCHOOL_SLUG,
      city: 'Offenbach am Main',
      domain: 'beispielschule-demo.test',
      studentsPerClass: 2,
      devices: 8,
    });

    // Eine Person an zwei Schulen mit unterschiedlichen Rollen: zum Ausprobieren
    // von „Schule wechseln“ und für den E2E-Test dazu.
    const commuter = await createPerson(db, passwordHash, {
      givenName: 'Sam',
      familyName: 'Springer',
      email: 'springer@missal.test',
    });
    await addMember(db, ziehen.schoolId, commuter, ['teacher']);
    await addMember(db, beispiel.schoolId, commuter, ['device_issuer']);
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seed()
    .then(() => console.log(`Seed done. Demo password: ${DEMO_PASSWORD}`))
    .catch((e: unknown) => {
      console.error(e);
      process.exit(1);
    });
}
