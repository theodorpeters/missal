/**
 * Integrationstests Leihvertrag: Vorlage veröffentlichen, Vertrag beim Zuweisen,
 * Unterschrift selbst, als Elternteil und vor Ort an der Ausgabe.
 */
import type { LoanDetail } from '@missal/domain';
import { Client, createTestApp, type TestApp } from '../testing/test-app';

const A = 'ziehenschule-demo.test';
const B = 'beispielschule-demo.test';
/** Kleines, gültiges PNG (16 × 8 Pixel). */
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAAAAADVHSBLAAAAk0lEQVR4AQGIAHf/AAD/////AP////8A/////wAA/////wD/////AP////8A/wD///8A/////wD/////AP//AP//AP////8A/////wD///8A/wD/////AP////8A/////wAA/////wD/////AP////8AAP////8A/////wD/////AP8A////AP////8A/////wD//+MSZZvJ9RsjAAAAAElFTkSuQmCC';
const TEMPLATE = {
  title: 'Leihvertrag',
  bodyMarkdown:
    '# Leihvertrag\n\n{{school}} leiht {{name}} ({{class}}) ab {{startsOn}} {{dueOn}}:\n\n{{devices}}',
};

let t: TestApp;
let admin: Client;
let issuer: Client;
let student: Client;
let guardian: Client;

beforeAll(async () => {
  t = await createTestApp();
  admin = new Client(t.app);
  await admin.signInToSchool(`admin@${A}`);
  await admin.enableTwoFactor();
  issuer = new Client(t.app);
  await issuer.signInToSchool(`ausgabe@${A}`);
  student = new Client(t.app);
  await student.signInToSchool(`schueler@${A}`);
  guardian = new Client(t.app);
  await guardian.signInToSchool(`eltern@${A}`);
});
afterAll(async () => {
  await t?.close();
});

/** Antrag → genehmigt → Gerät zugewiesen. */
async function assigned(
  by: Client,
  body: Record<string, unknown>,
): Promise<{
  id: string;
  body: LoanDetail & { agreement: NonNullable<LoanDetail['agreement']> };
}> {
  const created = await by.post('/api/school/loans', {
    kind: 'long_term',
    requestedDeviceType: 'tablet',
    ...body,
  });
  expect(created.status).toBe(201);
  const approved = await admin.post(
    `/api/school/loans/${created.body.id}/approve`,
    { version: created.body.version },
  );
  const devices = await issuer.get(
    '/api/school/devices?status=available&pageSize=100',
  );
  const device = devices.body.items.find(
    (d: { model: { type: string } }) => d.model.type === 'tablet',
  );
  const res = await issuer.post(`/api/school/loans/${created.body.id}/assign`, {
    version: approved.body.version,
    deviceIds: [device.id],
  });
  expect(res.status).toBe(200);
  return { id: created.body.id, body: res.body };
}

describe('Vertragsvorlage', () => {
  it('ohne Vorlage geht es wie bisher ohne Vertrag', async () => {
    const { body } = await assigned(student, {});
    expect(body.status).toBe('ready_for_pickup');
    expect(body.agreement).toBeNull();
  });

  it('nur bekannte Platzhalter, nur mit Recht', async () => {
    const bad = await admin.post('/api/school/agreement-templates', {
      title: 'X',
      bodyMarkdown: 'Hallo {{geburtstag}}',
    });
    expect(bad.body.fields).toEqual({
      bodyMarkdown: 'agreements.validation.unknownPlaceholder',
    });
    expect((await issuer.get('/api/school/agreement-templates')).status).toBe(
      403,
    );
  });

  it('Speichern veröffentlicht eine neue Version', async () => {
    await admin.post('/api/school/agreement-templates', {
      ...TEMPLATE,
      title: 'Entwurf',
    });
    const res = await admin.post('/api/school/agreement-templates', TEMPLATE);
    expect(res.body).toMatchObject({ version: 2, title: 'Leihvertrag' });
    const overview = await admin.get('/api/school/agreement-templates');
    expect(overview.body.current.version).toBe(2);
    expect(overview.body.versions[1]).toMatchObject({ version: 1 });
    expect(overview.body.versions[1].retiredAt).not.toBeNull();
  });

  it('andere Schulen sehen die Vorlage nicht', async () => {
    const adminB = new Client(t.app);
    await adminB.signInToSchool(`admin@${B}`);
    await adminB.enableTwoFactor();
    const res = await adminB.get('/api/school/agreement-templates');
    expect(res.body).toEqual({ current: null, versions: [] });
  });
});

describe('Unterschrift: volljährig, selbst', () => {
  let loan: {
    id: string;
    body: LoanDetail & { agreement: NonNullable<LoanDetail['agreement']> };
  };

  it('nach dem Zuweisen wartet die Ausleihe auf Unterschrift', async () => {
    loan = await assigned(student, {});
    const a = loan.body.agreement;
    expect(loan.body.status).toBe('awaiting_signature');
    expect(a.title).toBe('Leihvertrag');
    expect(a.text).toContain('Sam Schüler (10a)');
    expect(a.text).toContain('bis auf Weiteres');
    expect(a.text).toMatch(/- \S+: .+, Seriennummer \S+/);
    expect(a.signers).toEqual([
      {
        role: 'borrower',
        name: null,
        signedAt: null,
        method: null,
        viaLink: false,
      },
    ]);
    expect(a.canSign).toBe(false);
    // Volljährig: kein Elternteil, also auch kein Link.
    expect(a.canCreateLink).toBe(false);
    expect(a.inPerson).toEqual([
      expect.objectContaining({ role: 'borrower', name: 'Sam Schüler' }),
    ]);
    const own = await student.get(`/api/school/loans/${loan.id}`);
    expect(own.body.agreement.canSign).toBe(true);
    expect(own.body.agreement.inPerson).toEqual([]);
  });

  it('als Entwurf zum Ausdrucken herunterladbar', async () => {
    const res = await student.getFile(`/api/school/loans/${loan.id}/agreement`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain('.pdf');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('prüft Text und Bild', async () => {
    const sha = loan.body.agreement.contentSha256;
    const stale = await student.post(`/api/school/loans/${loan.id}/sign`, {
      contentSha256: 'f'.repeat(64),
      image: PNG,
    });
    expect(stale.body.code).toBe('STALE');
    const broken = await student.post(`/api/school/loans/${loan.id}/sign`, {
      contentSha256: sha,
      image: 'data:image/png;base64,' + 'A'.repeat(400),
    });
    expect(broken.body.fields).toEqual({
      image: 'agreements.validation.image',
    });
  });

  it('nach der Unterschrift ist die Ausleihe abholbereit', async () => {
    const res = await student.post(`/api/school/loans/${loan.id}/sign`, {
      contentSha256: loan.body.agreement.contentSha256,
      image: PNG,
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready_for_pickup');
    expect(res.body.agreement).toMatchObject({
      status: 'completed',
      signers: [{ role: 'borrower', name: 'Sam Schüler', method: 'drawn' }],
      canSign: false,
    });
    const actions = res.body.history.map((h: { action: string }) => h.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'loan.assign_device',
        'agreement.sign',
        'loan.signatures_complete',
      ]),
    );
    const pdf = await student.getFile(`/api/school/loans/${loan.id}/agreement`);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    // Mit Unterschrift ist die Datei größer als der Entwurf ohne Bild.
    expect((pdf.body as Buffer).length).toBeGreaterThan(1500);
    const again = await student.post(`/api/school/loans/${loan.id}/sign`, {
      contentSha256: loan.body.agreement.contentSha256,
      image: PNG,
    });
    expect(again.body.code).toBe('CONFLICT');
  });
});

describe('Unterschrift: minderjährig, mit Elternteil', () => {
  let loan: {
    id: string;
    body: LoanDetail & { agreement: NonNullable<LoanDetail['agreement']> };
  };
  let childId: string;

  beforeAll(async () => {
    const members = (await admin.get('/api/school/members')).body as {
      membershipId: string;
      givenName: string;
      familyName: string;
    }[];
    const child = members.find(
      (m) => m.givenName === 'Max' && m.familyName === 'Muster',
    );
    if (!child) throw new Error('Max Muster fehlt');
    childId = child.membershipId;
    loan = await assigned(admin, { borrowerMembershipId: childId });
  });

  it('braucht Kind und Elternteil', () => {
    expect(
      loan.body.agreement.signers.map((s: { role: string }) => s.role),
    ).toEqual(['borrower', 'guardian']);
  });

  it('Fremde sehen die Ausleihe nicht', async () => {
    const res = await student.post(`/api/school/loans/${loan.id}/sign`, {
      contentSha256: loan.body.agreement.contentSha256,
      image: PNG,
    });
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('das Elternteil unterschreibt in der eigenen App', async () => {
    const view = await guardian.get(`/api/school/loans/${loan.id}`);
    expect(view.body.agreement.canSign).toBe(true);
    const res = await guardian.post(`/api/school/loans/${loan.id}/sign`, {
      contentSha256: view.body.agreement.contentSha256,
      image: PNG,
    });
    expect(res.body.status).toBe('awaiting_signature');
    expect(res.body.agreement.signers[1]).toMatchObject({
      role: 'guardian',
      name: 'Eva Muster',
    });
  });

  it('das Kind unterschreibt vor Ort am Gerät der Ausgabe', async () => {
    const view = await issuer.get(`/api/school/loans/${loan.id}`);
    expect(view.body.agreement.inPerson).toEqual([
      { membershipId: childId, name: 'Max Muster', role: 'borrower' },
    ]);
    const res = await issuer.post(`/api/school/loans/${loan.id}/sign`, {
      contentSha256: view.body.agreement.contentSha256,
      image: PNG,
      signerMembershipId: childId,
    });
    expect(res.body.status).toBe('ready_for_pickup');
    expect(res.body.agreement.status).toBe('completed');
  });
});

describe('Link für Eltern ohne Konto', () => {
  let loan: {
    id: string;
    body: LoanDetail & { agreement: NonNullable<LoanDetail['agreement']> };
  };
  let childId: string;
  let token: string;
  const guest = () => new Client(t.app);

  beforeAll(async () => {
    const members = (await admin.get('/api/school/members')).body as {
      membershipId: string;
      givenName: string;
      roles: string[];
      classes: string[];
    }[];
    // Alle außer der 10a sind in den Demo-Daten minderjährig.
    const child = members.find(
      (m) =>
        m.roles.includes('student') &&
        m.givenName !== 'Max' &&
        m.classes.length > 0 &&
        !m.classes.includes('10a'),
    );
    if (!child) throw new Error('Kein minderjähriges Kind in den Demo-Daten');
    childId = child.membershipId;
    loan = await assigned(admin, { borrowerMembershipId: childId });
    expect(loan.body.agreement.canCreateLink).toBe(true);
  });

  it('nur die Geräteausgabe erstellt Links', async () => {
    const res = await student.post(
      `/api/school/loans/${loan.id}/agreement/links`,
      { name: 'Jemand' },
    );
    expect(res.status).toBe(403);
    const invalid = await issuer.post(
      `/api/school/loans/${loan.id}/agreement/links`,
      { name: ' ', email: 'kein-mail' },
    );
    expect(invalid.status).toBe(400);
    expect(invalid.body.fields).toMatchObject({
      name: 'validation.required',
      email: 'validation.email',
    });
  });

  it('erstellt einen Link und schickt ihn per E-Mail', async () => {
    const res = await issuer.post(
      `/api/school/loans/${loan.id}/agreement/links`,
      { name: 'Erika Beispiel', email: 'Erika@Example.test' },
    );
    expect(res.status).toBe(201);
    expect(res.body.mailed).toBe(true);
    expect(res.body.url).toMatch(/\/sign\/[A-Za-z0-9_-]{43}$/);
    token = res.body.url.split('/sign/')[1];
    const mail = t.mail.outbox.find((m) => m.to === 'erika@example.test');
    expect(mail?.subject).toBe('Leihvertrag zum Unterschreiben');
    expect(mail?.text).toContain(res.body.url);

    const detail = await issuer.get(`/api/school/loans/${loan.id}`);
    expect(detail.body.agreement.links).toEqual([
      expect.objectContaining({
        name: 'Erika Beispiel',
        email: 'erika@example.test',
        usedAt: null,
        revokedAt: null,
      }),
    ]);
    // Wer unterschreibt, sieht die Links nicht.
    const own = await guardian.get(`/api/school/loans/${loan.id}`);
    expect(own.status).toBe(404);
  });

  it('zurückgezogene Links gelten nicht mehr', async () => {
    const res = await issuer.post(
      `/api/school/loans/${loan.id}/agreement/links`,
      { name: 'Zweiter Versuch' },
    );
    expect(res.body.mailed).toBe(false);
    const second = res.body.url.split('/sign/')[1];
    expect((await guest().get(`/api/sign/${second}`)).status).toBe(200);
    const revoked = await issuer.delete(
      `/api/school/loans/${loan.id}/agreement/links/${res.body.link.id}`,
    );
    expect(revoked.status).toBe(200);
    expect((await guest().get(`/api/sign/${second}`)).status).toBe(404);
    expect(
      (
        await issuer.delete(
          `/api/school/loans/${loan.id}/agreement/links/${res.body.link.id}`,
        )
      ).status,
    ).toBe(404);
  });

  it('zeigt den Vertrag ohne Anmeldung, falsche Tokens nicht', async () => {
    const res = await guest().get(`/api/sign/${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      school: expect.any(String),
      recipientName: 'Erika Beispiel',
      contentSha256: loan.body.agreement.contentSha256,
    });
    expect(res.body.text).toContain(res.body.borrowerName);
    expect((await guest().get('/api/sign/kurz')).status).toBe(404);
    expect((await guest().get(`/api/sign/${'x'.repeat(43)}`)).status).toBe(404);
  });

  it('verlangt Bestätigung und Namen', async () => {
    const res = await guest().post(`/api/sign/${token}`, {
      contentSha256: loan.body.agreement.contentSha256,
      image: PNG,
      signerName: '',
      confirmed: false,
    });
    expect(res.status).toBe(400);
    expect(res.body.fields).toMatchObject({
      signerName: 'validation.required',
      confirmed: 'agreements.validation.confirm',
    });
  });

  it('die Unterschrift über den Link zählt als Elternteil, einmal', async () => {
    const body = {
      contentSha256: loan.body.agreement.contentSha256,
      image: PNG,
      signerName: 'Erika Beispiel',
      confirmed: true,
    };
    expect((await guest().post(`/api/sign/${token}`, body)).status).toBe(204);
    expect((await guest().post(`/api/sign/${token}`, body)).status).toBe(404);
    expect((await guest().get(`/api/sign/${token}`)).status).toBe(404);

    const detail = await issuer.get(`/api/school/loans/${loan.id}`);
    expect(detail.body.status).toBe('awaiting_signature');
    expect(detail.body.agreement.canCreateLink).toBe(false);
    expect(detail.body.agreement.signers[1]).toMatchObject({
      role: 'guardian',
      name: 'Erika Beispiel',
      method: 'drawn',
      viaLink: true,
    });
    const again = await issuer.post(
      `/api/school/loans/${loan.id}/agreement/links`,
      { name: 'Noch einer' },
    );
    expect(again.status).toBe(409);
  });

  it('mit dem Kind vor Ort ist der Vertrag komplett', async () => {
    const view = await issuer.get(`/api/school/loans/${loan.id}`);
    const res = await issuer.post(`/api/school/loans/${loan.id}/sign`, {
      contentSha256: view.body.agreement.contentSha256,
      image: PNG,
      signerMembershipId: childId,
    });
    expect(res.body.status).toBe('ready_for_pickup');
    expect(res.body.agreement.status).toBe('completed');
    const pdf = await issuer.get(`/api/school/loans/${loan.id}/agreement`);
    expect(pdf.status).toBe(200);
  });
});

describe('Papiervertrag', () => {
  let loan: {
    id: string;
    body: LoanDetail & { agreement: NonNullable<LoanDetail['agreement']> };
  };
  const scan = Buffer.concat([
    Buffer.from('%PDF-1.4\n'),
    Buffer.alloc(200, 0x20),
    Buffer.from('\n%%EOF\n'),
  ]);

  beforeAll(async () => {
    loan = await assigned(student, {});
  });

  it('nur die Geräteausgabe darf hochladen, und nur echte Dateien', async () => {
    expect(loan.body.agreement.canUploadScan).toBe(true);
    const own = await student.get(`/api/school/loans/${loan.id}`);
    expect(own.body.agreement.canUploadScan).toBe(false);
    const byStudent = await student.upload(
      `/api/school/loans/${loan.id}/agreement/scan`,
      'file',
      scan,
      'vertrag.pdf',
    );
    expect(byStudent.status).toBe(403);
    const fake = await issuer.upload(
      `/api/school/loans/${loan.id}/agreement/scan`,
      'file',
      Buffer.from('<html>kein Vertrag</html>'),
      'vertrag.pdf',
    );
    expect(fake.body.fields).toEqual({ file: 'agreements.validation.scan' });
  });

  it('der Scan ersetzt die Unterschriften', async () => {
    const res = await issuer.upload(
      `/api/school/loans/${loan.id}/agreement/scan`,
      'file',
      scan,
      'vertrag.pdf',
    );
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready_for_pickup');
    expect(res.body.agreement).toMatchObject({
      status: 'completed',
      paper: { checkedBy: 'Gina Ausgabe' },
      signers: [{ role: 'borrower', method: 'paper_scan' }],
    });
    const file = await student.getFile(
      `/api/school/loans/${loan.id}/agreement`,
    );
    expect(file.headers['content-type']).toBe('application/pdf');
    expect((file.body as Buffer).equals(scan)).toBe(true);
  });
});

describe('Stornieren', () => {
  it('macht den offenen Vertrag ungültig und gibt das Gerät frei', async () => {
    const loan = await assigned(student, {});
    const res = await admin.post(`/api/school/loans/${loan.id}/cancel`, {
      version: loan.body.version,
      reason: 'Doch nicht nötig',
    });
    expect(res.body.status).toBe('cancelled');
    expect(res.body.agreement).toBeNull();
    const device = await issuer.get(
      `/api/school/devices/${loan.body.devices[0].id}`,
    );
    expect(device.body.status).toBe('available');
  });
});
