/**
 * Integrationstests der API gegen ein echtes Postgres: Anmeldung, Pflichten,
 * Schulkontext, Berechtigungen, Einladungen, Konten ohne E-Mail, Plattform.
 */
import { URI } from 'otpauth';
import {
  Client,
  createTestApp,
  DEMO_PASSWORD,
  ORIGIN,
  type TestApp,
} from '../testing/test-app';

const A = 'ziehenschule-demo.test';
const B = 'beispielschule-demo.test';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t?.close();
});

const client = () => new Client(t.app);

describe('Anmeldung', () => {
  it('lehnt Anfragen ohne Sitzung ab', async () => {
    const res = await client().get('/api/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('meldet mit E-Mail und Passwort an und liefert „Mein Konto“', async () => {
    const c = client();
    const me = await c.signInToSchool(`lehrkraft@${A}`);
    expect(me.user.givenName).toBe('Lena');
    expect(me.memberships).toHaveLength(1);
    expect(me.memberships[0].roles).toEqual(['teacher']);
    expect(me.twoFactorSetupRequired).toBe(false);
  });

  it('meldet mit Schulkürzel und Benutzername an', async () => {
    const c = client();
    const res = await c.post('/api/auth/sign-in/username', {
      username: 'ziehenschule-demo~max.m',
      password: DEMO_PASSWORD,
    });
    expect(res.status).toBe(200);
    const me = await c.get('/api/me');
    expect(me.body.user.username).toBe('max.m');
    expect(me.body.user.email).toBeNull();
  });

  it('erlaubt keine öffentliche Registrierung', async () => {
    const res = await client().post('/api/auth/sign-up/email', {
      email: 'neu@example.test',
      password: 'irgendwas-langes',
      name: 'Neu',
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it('sperrt das Konto nach zu vielen Fehlversuchen', async () => {
    const c = client();
    for (let i = 0; i < 3; i++) {
      const res = await c.signIn(`schueler@${B}`, 'falsches-passwort');
      expect(res.status).toBe(401);
    }
    const locked = await c.signIn(`schueler@${B}`);
    expect(locked.status).toBe(403);
    expect(locked.body.code).toBe('ACCOUNT_LOCKED');
  });
});

describe('Anmeldung per Link (Magic Link)', () => {
  const linkFor = (email: string) => {
    const mail = t.mail.outbox.findLast((m) => m.to === email);
    const match = mail?.text.match(/https?:\/\/\S+/);
    return match ? new URL(match[0]) : null;
  };

  it('schickt einen Link, der anmeldet und nur einmal gilt', async () => {
    const email = `eltern@${A}`;
    const c = client();
    const sent = await c.post('/api/auth/sign-in/magic-link', {
      email,
      callbackURL: '/',
    });
    expect(sent.status).toBe(200);

    const url = linkFor(email);
    expect(url?.origin).toBe(ORIGIN);
    const path = `${url?.pathname}${url?.search}`;

    const first = await c.get(path);
    expect(first.status).toBe(302);
    expect((await c.get('/api/me')).status).toBe(200);

    const again = client();
    const second = await again.get(path);
    expect(second.headers['location']).toMatch(/error=/);
    expect((await again.get('/api/me')).status).toBe(401);
  });

  it('verrät nicht, ob es ein Konto gibt', async () => {
    const email = `niemand-${Date.now()}@${A}`;
    const res = await client().post('/api/auth/sign-in/magic-link', {
      email,
      callbackURL: '/',
    });
    expect(res.status).toBe(200);
    expect(linkFor(email)).toBeNull();
  });
});

describe('Schulkontext und Berechtigungen', () => {
  it('verlangt eine gewählte Schule', async () => {
    const c = client();
    await c.signInToSchool(`lehrkraft@${A}`);
    c.schoolId = null;
    const res = await c.get('/api/school/dashboard');
    expect(res.body.code).toBe('NO_SCHOOL_SELECTED');
  });

  it('lässt niemanden in eine fremde Schule', async () => {
    const other = client();
    await other.signInToSchool(`lehrkraft@${B}`);
    const c = client();
    await c.signInToSchool(`lehrkraft@${A}`);
    c.schoolId = other.schoolId;
    const res = await c.get('/api/school/dashboard');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_A_MEMBER');
  });

  it('zeigt Lehrkräften nur Personen ihrer Klassen', async () => {
    const c = client();
    await c.signInToSchool(`lehrkraft@${A}`);
    const res = await c.get('/api/school/members');
    expect(res.status).toBe(200);
    const students = res.body.filter((m: { roles: string[] }) =>
      m.roles.includes('student'),
    );
    expect(students.length).toBeGreaterThan(0);
    expect(
      students.every((m: { classes: string[] }) => m.classes.includes('7b')),
    ).toBe(true);
  });

  it('verbietet Schülern die Personenliste der Schule', async () => {
    const c = client();
    await c.signInToSchool(`schueler@${A}`);
    const res = await c.get('/api/school/members');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    const invite = await c.post('/api/school/invitations', {
      roles: ['student'],
    });
    expect(invite.status).toBe(403);
  });
});

describe('Pflicht zur Zwei-Faktor-Anmeldung', () => {
  it('sperrt Schul-Admins bis zur Einrichtung von 2FA', async () => {
    const c = client();
    const me = await c.signInToSchool(`admin@${A}`);
    expect(me.twoFactorSetupRequired).toBe(true);
    expect((await c.get('/api/school/dashboard')).body.code).toBe(
      'TWO_FACTOR_REQUIRED',
    );
    expect((await c.get('/api/school/context')).status).toBe(200);

    const uri = await c.enableTwoFactor();
    const dashboard = await c.get('/api/school/dashboard');
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.cards.map((x: { key: string }) => x.key)).toContain(
      'devicesTotal',
    );

    // Neue Anmeldung verlangt jetzt den Code.
    const again = client();
    const signIn = await again.post('/api/auth/sign-in/email', {
      email: `admin@${A}`,
      password: DEMO_PASSWORD,
    });
    expect(signIn.body.twoFactorRedirect).toBe(true);
    expect((await again.get('/api/me')).status).toBe(401);
    const verify = await again.post('/api/auth/two-factor/verify-totp', {
      code: URI.parse(uri).generate(),
    });
    expect(verify.status).toBe(200);
    expect((await again.get('/api/me')).status).toBe(200);
  });
});

describe('Einladungen', () => {
  let admin: Client;
  beforeAll(async () => {
    admin = client();
    await admin.signInToSchool(`admin@${B}`);
    await admin.enableTwoFactor();
  });

  it('lädt per E-Mail ein; die Annahme legt Konto, Mitgliedschaft und Rolle an', async () => {
    const created = await admin.post('/api/school/invitations', {
      email: 'neue.lehrkraft@example.test',
      roles: ['teacher'],
    });
    expect(created.status).toBe(201);
    expect(t.mail.outbox.at(-1)?.to).toBe('neue.lehrkraft@example.test');
    expect(t.mail.outbox.at(-1)?.subject).toBe('Einladung zu Missal');
    const token = String(created.body.url).split('/invite/')[1] as string;

    const preview = await client().get(`/api/invitations/${token}`);
    expect(preview.body).toMatchObject({
      schoolName: 'Beispielschule (Demo)',
      roles: ['teacher'],
    });

    const visitor = client();
    const accepted = await visitor.post(`/api/invitations/${token}/accept`, {
      givenName: 'Nora',
      familyName: 'Neu',
      password: 'ein-gutes-passwort',
    });
    expect(accepted.status).toBe(201);

    const me = await visitor.signInToSchool(
      'neue.lehrkraft@example.test',
      'ein-gutes-passwort',
    );
    expect(me.memberships[0].roles).toEqual(['teacher']);

    const reuse = await client().post(`/api/invitations/${token}/accept`, {
      givenName: 'X',
      familyName: 'Y',
      password: 'noch-ein-passwort',
    });
    expect(reuse.body.code).toBe('INVITATION_INVALID');
  });

  it('nimmt eine Einladung mit bestehendem Konto an (zweite Schule)', async () => {
    const created = await admin.post('/api/school/invitations', {
      email: `lehrkraft@${A}`,
      roles: ['teacher'],
    });
    const token = String(created.body.url).split('/invite/')[1] as string;
    const lena = client();
    await lena.signIn(`lehrkraft@${A}`);
    expect((await lena.post(`/api/invitations/${token}/accept`)).status).toBe(
      201,
    );
    const me = await lena.get('/api/me');
    expect(
      me.body.memberships
        .map((m: { schoolName: string }) => m.schoolName)
        .sort(),
    ).toEqual(['Beispielschule (Demo)', 'Ziehenschule (Demo)']);

    // Wechsel zwischen den Schulen: Der Header entscheidet, Rollen gelten je Schule.
    for (const m of me.body.memberships as {
      schoolId: string;
      schoolName: string;
    }[]) {
      lena.schoolId = m.schoolId;
      const ctx = await lena.get('/api/school/context');
      expect(ctx.status).toBe(200);
      expect(ctx.body.school.name).toBe(m.schoolName);
      expect(ctx.body.roles).toEqual(['teacher']);
    }
  });

  it('lässt zurückgezogene Einladungen nicht mehr zu', async () => {
    const created = await admin.post('/api/school/invitations', {
      roles: ['student'],
    });
    const token = String(created.body.url).split('/invite/')[1] as string;
    expect(
      (await admin.delete(`/api/school/invitations/${created.body.id}`)).status,
    ).toBe(204);
    expect((await client().get(`/api/invitations/${token}`)).body.code).toBe(
      'INVITATION_INVALID',
    );
  });

  it('lässt Lehrkräfte nur Schüler in eigene Klassen einladen', async () => {
    const c = client();
    await c.signInToSchool(`lehrkraft@${A}`);
    const asTeacher = await c.post('/api/school/invitations', {
      roles: ['teacher'],
    });
    expect(asTeacher.status).toBe(403);
    const noClass = await c.post('/api/school/invitations', {
      roles: ['student'],
    });
    expect(noClass.status).toBe(403);
  });

  it('meldet ungültige Eingaben mit Feld und i18n-Schlüssel', async () => {
    const res = await admin.post('/api/school/invitations', {
      email: 'kein-email',
      roles: [],
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.fields).toMatchObject({
      email: 'validation.email',
      roles: 'validation.rolesRequired',
    });
  });
});

describe('Konten ohne E-Mail', () => {
  it('legt ein Konto mit Startpasswort an, das beim ersten Login geändert werden muss', async () => {
    const admin = client();
    await admin.signInToSchool(`admin@${B}`);
    const res = await admin.post('/api/school/accounts/without-email', {
      givenName: 'Mia',
      familyName: 'Klein',
      username: 'mia.k',
    });
    expect(res.status).toBe(201);
    expect(res.body.startPassword).toHaveLength(12);
    expect(res.body.loginUrl).toContain('school=beispielschule-demo');

    const mia = client();
    const signIn = await mia.post('/api/auth/sign-in/username', {
      username: 'beispielschule-demo~mia.k',
      password: res.body.startPassword,
    });
    expect(signIn.status).toBe(200);
    const me = await mia.get('/api/me');
    expect(me.body.user.mustChangePassword).toBe(true);
    mia.schoolId = me.body.memberships[0].schoolId;
    expect((await mia.get('/api/school/dashboard')).body.code).toBe(
      'PASSWORD_CHANGE_REQUIRED',
    );

    const changed = await mia.post('/api/auth/change-password', {
      currentPassword: res.body.startPassword,
      newPassword: 'mein-eigenes-passwort',
    });
    expect(changed.status).toBe(200);
    expect((await mia.get('/api/school/dashboard')).status).toBe(200);

    const dup = await admin.post('/api/school/accounts/without-email', {
      givenName: 'X',
      familyName: 'Y',
      username: 'mia.k',
    });
    expect(dup.body.code).toBe('USERNAME_TAKEN');
  });
});

describe('Plattform', () => {
  it('ist nur für Plattform-Admins mit 2FA', async () => {
    const teacher = client();
    await teacher.signIn(`lehrkraft@${A}`);
    expect((await teacher.get('/api/platform/schools')).status).toBe(403);

    const platform = client();
    await platform.signIn('plattform@missal.test');
    expect((await platform.get('/api/platform/schools')).body.code).toBe(
      'TWO_FACTOR_REQUIRED',
    );
    await platform.enableTwoFactor();
    const list = await platform.get('/api/platform/schools');
    expect(list.body.map((s: { slug: string }) => s.slug).sort()).toEqual([
      'beispielschule-demo',
      'ziehenschule-demo',
    ]);

    const created = await platform.post('/api/platform/schools', {
      name: 'Neue Schule',
      slug: 'neue-schule',
      firstAdminEmail: 'it@neue-schule.test',
    });
    expect(created.status).toBe(201);
    expect(t.mail.outbox.at(-1)?.to).toBe('it@neue-schule.test');
    const dup = await platform.post('/api/platform/schools', {
      name: 'X',
      slug: 'neue-schule',
      firstAdminEmail: 'x@x.test',
    });
    expect(dup.body.code).toBe('SLUG_TAKEN');
  });

  it('sieht ohne Support-Freigabe nichts in einer Schule', async () => {
    const platform = client();
    await platform.signIn('plattform@missal.test');
    const lena = client();
    await lena.signInToSchool(`lehrkraft@${A}`);
    platform.schoolId = lena.schoolId;
    expect((await platform.get('/api/school/members')).body.code).toBe(
      'NOT_A_MEMBER',
    );
  });
});

describe('Sicherheits-Header', () => {
  it('setzt CSP, HSTS und keine Caches', async () => {
    const res = await client().get('/api/health');
    expect(res.headers['content-security-policy']).toContain(
      "default-src 'none'",
    );
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
