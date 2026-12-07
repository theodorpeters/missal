/**
 * Startet die komplette API gegen eine frische Test-Datenbank.
 * E-Mails landen im Speicher (MailService.outbox), Rate-Limiting ist aus.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createTestDatabase, type TestDatabase } from '@missal/db/testing';
import request from 'supertest';
import { URI } from 'otpauth';
import { AppModule } from '../app/app.module';
import { configureApp } from '../app/configure';
import { MailService } from '../core/mail/mail.service';

export const ORIGIN = 'http://localhost:4200';
export const DEMO_PASSWORD = 'Missal-Demo-2026!';

export interface TestApp {
  app: NestExpressApplication;
  db: TestDatabase;
  mail: MailService;
  close(): Promise<void>;
}

export async function createTestApp(): Promise<TestApp> {
  const db = await createTestDatabase();
  Object.assign(process.env, db.env, {
    NODE_ENV: 'test',
    WEB_ORIGIN: ORIGIN,
    BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret-1234',
    MAIL_TRANSPORT: 'memory',
    RATE_LIMIT_ENABLED: 'false',
    JOBS_ENABLED: 'false',
    STORAGE_DRIVER: 'memory',
    LOGIN_MAX_ATTEMPTS: '3',
    LOGIN_LOCK_MINUTES: '15',
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
  });
  configureApp(app);
  await app.init();
  return {
    app,
    db,
    mail: app.get(MailService),
    async close() {
      await app.close();
      await db.drop();
    },
  };
}

/** Ein Browser-ähnlicher Client: behält Cookies, schickt Origin und Schul-Header. */
/** TOTP-URIs der Personen, die in diesem Testlauf 2FA eingerichtet haben. */
const totpUris = new Map<string, string>();

export class Client {
  private cookies: string[] = [];
  private email: string | null = null;
  schoolId: string | null = null;

  constructor(private readonly app: NestExpressApplication) {}

  private send(req: request.Test): request.Test {
    req.set('Origin', ORIGIN);
    if (this.cookies.length) req.set('Cookie', this.cookies.join('; '));
    if (this.schoolId) req.set('x-missal-school', this.schoolId);
    return req;
  }

  private remember(res: request.Response): request.Response {
    const set = res.headers['set-cookie'] as unknown as string[] | undefined;
    for (const c of set ?? []) {
      const [pair] = c.split(';');
      if (!pair) continue;
      const name = pair.split('=')[0];
      this.cookies = this.cookies.filter((x) => !x.startsWith(`${name}=`));
      if (!/Max-Age=0/i.test(c)) this.cookies.push(pair);
    }
    return res;
  }

  async get(path: string) {
    return this.remember(
      await this.send(request(this.app.getHttpServer()).get(path)),
    );
  }
  async post(path: string, body: object = {}) {
    return this.remember(
      await this.send(request(this.app.getHttpServer()).post(path).send(body)),
    );
  }
  async patch(path: string, body: object = {}) {
    return this.remember(
      await this.send(request(this.app.getHttpServer()).patch(path).send(body)),
    );
  }
  async put(path: string, body: object = {}) {
    return this.remember(
      await this.send(request(this.app.getHttpServer()).put(path).send(body)),
    );
  }

  /** Datei laden; `body` ist dann ein Buffer. */
  async getFile(path: string) {
    return this.remember(
      await this.send(
        request(this.app.getHttpServer())
          .get(path)
          .buffer(true)
          .parse((res, done) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => done(null, Buffer.concat(chunks)));
          }),
      ),
    );
  }

  /** Datei als multipart/form-data hochladen. */
  async upload(path: string, field: string, file: Buffer, filename: string) {
    return this.remember(
      await this.send(
        request(this.app.getHttpServer())
          .post(path)
          .attach(field, file, filename),
      ),
    );
  }

  async delete(path: string) {
    return this.remember(
      await this.send(request(this.app.getHttpServer()).delete(path)),
    );
  }

  /** Meldet an; ist 2FA schon eingerichtet, wird der Code automatisch bestätigt. */
  async signIn(email: string, password = DEMO_PASSWORD) {
    this.email = email;
    const res = await this.post('/api/auth/sign-in/email', { email, password });
    const uri = totpUris.get(email);
    if (res.status === 200 && res.body?.twoFactorRedirect && uri) {
      return this.post('/api/auth/two-factor/verify-totp', {
        code: URI.parse(uri).generate(),
      });
    }
    return res;
  }

  /** Meldet an und wählt die erste Schule. */
  async signInToSchool(email: string, password = DEMO_PASSWORD) {
    const res = await this.signIn(email, password);
    if (res.status !== 200)
      throw new Error(
        `sign-in failed: ${res.status} ${JSON.stringify(res.body)}`,
      );
    const me = await this.get('/api/me');
    this.schoolId = me.body.memberships[0]?.schoolId ?? null;
    return me.body;
  }

  /** Richtet TOTP ein und bestätigt es (für Admins Pflicht). Gibt die TOTP-URI zurück. */
  async enableTwoFactor(password = DEMO_PASSWORD): Promise<string> {
    const enabled = await this.post('/api/auth/two-factor/enable', {
      password,
    });
    const uri = enabled.body.totpURI as string;
    const verified = await this.post('/api/auth/two-factor/verify-totp', {
      code: URI.parse(uri).generate(),
    });
    if (verified.status !== 200)
      throw new Error(`2FA verify failed: ${JSON.stringify(verified.body)}`);
    if (this.email) totpUris.set(this.email, uri);
    return uri;
  }
}
