/**
 * Mandanten-Test (Phase 0, Aufgabe B5): Schule A darf nichts von Schule B lesen
 * oder ändern. Läuft gegen ein echtes Postgres mit allen Migrationen und Demo-Daten.
 *
 * Der Test prüft jede Tabelle automatisch. Kommt eine Tabelle ohne Policy oder ohne
 * Grant dazu, schlägt er fehl.
 */
import { Client } from 'pg';
import { createTestDatabase, type TestDatabase } from './testing/test-database';

let db: TestDatabase;
let owner: Client;
let schoolA: string;
let schoolB: string;
let userA: string;

const RUNTIME_ROLES = ['missal_app', 'missal_auth', 'missal_platform'] as const;
/** Tabellen, die bewusst nur das Auth-Modul sieht. */
const AUTH_ONLY = [
  'sessions',
  'accounts',
  'verifications',
  'two_factors',
  'rate_limits',
];

async function connect(url: string): Promise<Client> {
  const c = new Client({ connectionString: url });
  await c.connect();
  return c;
}

/** Führt `fn` als missal_app in einer Transaktion mit Schulkontext aus und rollt danach zurück. */
async function asApp<T>(
  ctx: { school?: string; user?: string },
  fn: (c: Client) => Promise<T>,
): Promise<T> {
  const c = await connect(db.env.DATABASE_APP_URL);
  try {
    await c.query('begin');
    if (ctx.school)
      await c.query(`select set_config('app.school_id', $1, true)`, [
        ctx.school,
      ]);
    if (ctx.user)
      await c.query(`select set_config('app.user_id', $1, true)`, [ctx.user]);
    return await fn(c);
  } finally {
    await c.query('rollback').catch(() => undefined);
    await c.end();
  }
}

async function tables(): Promise<
  { name: string; rls: boolean; tenant: boolean }[]
> {
  const r = await owner.query<{ name: string; rls: boolean; tenant: boolean }>(`
    select c.relname as name, c.relrowsecurity as rls,
           exists (select 1 from information_schema.columns col
                   where col.table_schema = 'public' and col.table_name = c.relname
                     and col.column_name = 'school_id') as tenant
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname not like '\\_\\_%'
    order by 1`);
  return r.rows;
}

beforeAll(async () => {
  db = await createTestDatabase();
  owner = await connect(db.env.DATABASE_OWNER_URL);
  const schools = await owner.query<{ id: string; slug: string }>(
    'select id, slug from schools order by slug desc',
  );
  schoolA = schools.rows.find((r) => r.slug === 'ziehenschule-demo')
    ?.id as string;
  schoolB = schools.rows.find((r) => r.slug === 'beispielschule-demo')
    ?.id as string;
  const admin = await owner.query<{ id: string }>(
    `select id from users where email = 'admin@ziehenschule-demo.test'`,
  );
  userA = admin.rows[0]?.id as string;
}, 120_000);

afterAll(async () => {
  await owner?.end();
  await db?.drop();
});

describe('Row-Level Security', () => {
  it('ist auf jeder Tabelle aktiv', async () => {
    const without = (await tables()).filter((t) => !t.rls).map((t) => t.name);
    expect(without).toEqual([]);
  });

  it('gibt jeder Tabelle mindestens einer Laufzeitrolle Rechte', async () => {
    for (const t of await tables()) {
      const r = await owner.query<{ granted: boolean }>(
        `select bool_or(has_table_privilege(role, $1, 'SELECT')) as granted from unnest($2::text[]) as role`,
        [`public.${t.name}`, RUNTIME_ROLES],
      );
      expect({ table: t.name, granted: r.rows[0]?.granted }).toEqual({
        table: t.name,
        granted: true,
      });
    }
  });
});

describe('Schule A gegen Schule B', () => {
  it('sieht ohne Schulkontext keine Schuldaten', async () => {
    const tenantTables = (await tables())
      .filter((t) => t.tenant)
      .map((t) => t.name);
    await asApp({}, async (c) => {
      for (const name of tenantTables) {
        const r = await c.query<{ n: string }>(
          `select count(*) as n from "${name}"`,
        );
        expect({ table: name, rows: Number(r.rows[0]?.n) }).toEqual({
          table: name,
          rows: 0,
        });
      }
    });
  });

  it('sieht in keiner Tabelle Zeilen von Schule B', async () => {
    const tenantTables = (await tables())
      .filter((t) => t.tenant)
      .map((t) => t.name);
    await asApp({ school: schoolA, user: userA }, async (c) => {
      for (const name of tenantTables) {
        const r = await c.query<{ n: string }>(
          `select count(*) as n from "${name}" where school_id <> $1`,
          [schoolA],
        );
        expect({ table: name, foreign: Number(r.rows[0]?.n) }).toEqual({
          table: name,
          foreign: 0,
        });
      }
    });
  });

  it('sieht die eigenen Daten', async () => {
    await asApp({ school: schoolA, user: userA }, async (c) => {
      const devices = await c.query<{ n: string }>(
        'select count(*) as n from devices',
      );
      const members = await c.query<{ n: string }>(
        'select count(*) as n from memberships',
      );
      expect(Number(devices.rows[0]?.n)).toBeGreaterThan(0);
      expect(Number(members.rows[0]?.n)).toBeGreaterThan(0);
    });
  });

  it('kann Daten von B weder ändern noch löschen', async () => {
    const foreign = await owner.query<{ id: string }>(
      'select id from devices where school_id = $1 limit 1',
      [schoolB],
    );
    const id = foreign.rows[0]?.id;
    await asApp({ school: schoolA, user: userA }, async (c) => {
      const upd = await c.query(
        `update devices set notes = 'x' where id = $1`,
        [id],
      );
      const del = await c.query('delete from devices where id = $1', [id]);
      expect(upd.rowCount).toBe(0);
      expect(del.rowCount).toBe(0);
    });
  });

  it('kann keine Daten für B anlegen', async () => {
    const model = await owner.query<{ id: string }>(
      'select id from device_models where school_id = $1 limit 1',
      [schoolB],
    );
    await asApp({ school: schoolA, user: userA }, async (c) => {
      await expect(
        c.query(
          `insert into devices (school_id, inventory_number, serial_number, qr_token, model_id)
           values ($1, 'X-1', 'X-1', 'x-token', $2)`,
          [schoolB, model.rows[0]?.id],
        ),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it('kann keinen Datensatz in Schule B verschieben', async () => {
    await asApp({ school: schoolA, user: userA }, async (c) => {
      await expect(
        c.query('update devices set school_id = $1', [schoolB]),
      ).rejects.toThrow(/row-level security|foreign key/);
    });
  });

  it('sieht nur Personen, die Mitglied in A sind', async () => {
    await asApp({ school: schoolA, user: userA }, async (c) => {
      const r = await c.query<{ email: string }>('select email from users');
      const emails = r.rows.map((row) => row.email);
      expect(emails).toContain('admin@ziehenschule-demo.test');
      expect(emails).not.toContain('admin@beispielschule-demo.test');
      expect(emails).not.toContain('plattform@missal.test');
    });
  });

  it('verhindert Verweise über Schulgrenzen, auch für den Owner', async () => {
    const memberB = await owner.query<{ id: string }>(
      'select id from memberships where school_id = $1 limit 1',
      [schoolB],
    );
    await expect(
      owner.query(
        `insert into loans (school_id, kind, borrower_membership_id, requested_by_membership_id)
         values ($1, 'long_term', $2, $2)`,
        [schoolA, memberB.rows[0]?.id],
      ),
    ).rejects.toThrow(/foreign key/);
  });
});

describe('Rechte der Rollen', () => {
  it('lässt die App das Audit-Log nur lesen und ergänzen', async () => {
    await asApp({ school: schoolA, user: userA }, async (c) => {
      await c.query(
        `insert into audit_logs (school_id, actor_kind, action, entity_type) values ($1, 'system', 'test', 'test')`,
        [schoolA],
      );
      await expect(
        c.query(`update audit_logs set action = 'changed'`),
      ).rejects.toThrow(/permission denied/);
    });
  });

  it('gibt der App keinen Zugriff auf Anmeldedaten', async () => {
    for (const name of AUTH_ONLY) {
      await asApp({ school: schoolA, user: userA }, async (c) => {
        await expect(
          c.query(`select * from "${name}" limit 1`),
        ).rejects.toThrow(/permission denied/);
      });
    }
  });

  it('lässt nur das Auth-Modul Personen anlegen', async () => {
    await asApp({ school: schoolA, user: userA }, async (c) => {
      await expect(
        c.query(
          `insert into users (name, email, given_name, family_name) values ('x', 'x@x.test', 'x', 'x')`,
        ),
      ).rejects.toThrow(/permission denied/);
    });
  });

  it('zeigt der Plattform Schulen, aber keine Personen', async () => {
    const c = await connect(db.env.DATABASE_PLATFORM_URL);
    try {
      const schools = await c.query('select id from schools');
      expect(schools.rowCount).toBe(2);
      await expect(c.query('select * from users limit 1')).rejects.toThrow(
        /permission denied/,
      );
      await expect(c.query('select * from devices limit 1')).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await c.end();
    }
  });

  it('lässt die Plattform nur Schul-Admins einladen', async () => {
    const c = await connect(db.env.DATABASE_PLATFORM_URL);
    try {
      await c.query(
        `insert into invitations (school_id, roles, token_hash, expires_at)
         values ($1, '{school_admin}', 'hash-1', now() + interval '7 days')`,
        [schoolB],
      );
      await expect(
        c.query(
          `insert into invitations (school_id, roles, token_hash, expires_at)
           values ($1, '{student}', 'hash-2', now() + interval '7 days')`,
          [schoolB],
        ),
      ).rejects.toThrow(/row-level security/);
    } finally {
      await c.end();
    }
  });

  it('löst QR-Codes ohne Schulkontext nur zum Schulnamen auf', async () => {
    const token = await owner.query<{ qr_token: string }>(
      'select qr_token from devices where school_id = $1 limit 1',
      [schoolB],
    );
    await asApp({}, async (c) => {
      const r = await c.query('select * from resolve_qr_token($1)', [
        token.rows[0]?.qr_token,
      ]);
      expect(r.rows).toEqual([
        { school_id: schoolB, school_name: 'Beispielschule (Demo)' },
      ]);
    });
  });
});
