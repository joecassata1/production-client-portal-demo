import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { getPlatformProxy } from "wrangler";
import { prisma } from "@/lib/db";
import type { UserActor } from "@/lib/services/actor";
import { filesApi } from "@/services/files/src/service";
import { notificationsApi } from "@/services/notifications/src/service";
import { paymentsApi, type PaymentsEnv } from "@/services/payments/src/service";
import { clockNow, deferredWork, fakeWebhookFetch, resetWebhookFakes } from "./fake-webhooks";

/**
 * A real, in-memory D1 database (and KV namespace) per test file, built
 * from the same migration files production uses. Call setupTestDb() at the
 * top of any test file that touches the database; every test then starts
 * from an empty database.
 */

/**
 * The separate Workers (services/*) run in-process in tests:
 * the app's PAYMENTS, FILES, and NOTIFICATIONS bindings are the services'
 * real code, over this file's D1 and KV. Only the outside world is faked:
 * Stripe's API client (test/fake-stripe.ts) and webhook receivers
 * (test/fake-webhooks.ts).
 *
 * The payments service has its own env (the app never holds Stripe keys).
 * These are fake test-mode values; tests may change them and must put them back.
 */
export const TEST_STRIPE = {
  // security-gate: ignore fake test-mode fixture keys, not real
  STRIPE_SECRET_KEY: "sk_test_portal_suite_not_a_real_key",
  STRIPE_WEBHOOK_SECRET: "whsec_portal_suite_not_a_real_secret", // security-gate: ignore fake test-mode fixture secret, not real
} as const;
export const paymentsServiceEnv: PaymentsEnv = { ...TEST_STRIPE };

/** The app's env for this test file, bindings included (tests may swap a binding to simulate an outage). */
export const testEnv = () => (globalThis as { __TEST_ENV__?: Record<string, unknown> }).__TEST_ENV__!;

const HERE = fileURLToPath(new URL(".", import.meta.url));
const MIGRATIONS_DIR = join(HERE, "..", "prisma", "migrations");

type KVLike = {
  list(): Promise<{ keys: { name: string }[] }>;
  get(key: string, type: "arrayBuffer"): Promise<ArrayBuffer | null>;
  put(key: string, value: ArrayBuffer): Promise<void>;
};
type TestEnv = { DB: D1Like; PORTAL_FILES: KVLike };
/** The slice of the D1 binding these helpers use. */
type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  raw(options: { columnNames: true }): Promise<unknown[][]>;
};
type D1Like = {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<unknown>;
};

/**
 * Split a migration file into single statements. D1 runs one statement per
 * prepare(); trigger bodies (BEGIN ... END;) contain semicolons of their
 * own, so they end at their END; line instead.
 */
export function splitSql(sql: string): string[] {
  const statements: string[] = [];
  let current: string[] = [];
  let inTrigger = false;
  for (const line of sql.split("\n")) {
    const text = line.trim();
    if (!text || text.startsWith("--")) continue;
    if (current.length === 0 && /^CREATE\s+TRIGGER/i.test(text)) inTrigger = true;
    current.push(line);
    const ends = inTrigger ? /^END;$/i.test(text) : text.endsWith(";");
    if (ends) {
      statements.push(current.join("\n"));
      current = [];
      inTrigger = false;
    }
  }
  return statements;
}

async function applyMigrations(db: D1Like) {
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    const statements = splitSql(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
    await db.batch(statements.map((s) => db.prepare(s)));
  }
}

let tables: string[] = [];
/** FTS5 tables: emptied like any table, but never snapshotted, because the
 *  triggers rebuild them when the source rows are restored. */
let virtualTables = new Set<string>();

/** Empty every table (FTS shadow tables included) without dropping the schema. */
export async function resetDb() {
  const env = (globalThis as { __TEST_ENV__?: TestEnv }).__TEST_ENV__!;
  // Temporarily stamp `demo` so Payment's BEFORE DELETE trigger allows test teardown,
  // then clear Meta last so every test starts unstamped.
  const nonMeta = tables.filter((t) => t !== "Meta");
  await env.DB.batch([
    env.DB.prepare("PRAGMA defer_foreign_keys = ON"),
    env.DB.prepare(`INSERT OR REPLACE INTO "Meta" ("key", "value") VALUES ('environment', 'demo')`),
    // security-gate: ignore constant SQL; table names come from sqlite_master in a throwaway test database
    ...nonMeta.map((t) => env.DB.prepare(`DELETE FROM "${t}"`)),
    env.DB.prepare(`DELETE FROM "Meta"`),
  ]);
}

type Snapshot = { tables: { table: string; columns: string[]; rows: unknown[][] }[]; files: [string, ArrayBuffer][] };

/**
 * Capture every row (and every stored file in KV), so a test file can build
 * an expensive fixture once and put it back before each test with
 * restoreDb(): one D1 round trip instead of dozens.
 */
export async function snapshotDb(): Promise<Snapshot> {
  const env = (globalThis as { __TEST_ENV__?: TestEnv }).__TEST_ENV__!;
  const snap: Snapshot = { tables: [], files: [] };
  for (const table of tables.filter((t) => !virtualTables.has(t))) {
    // security-gate: ignore table name from sqlite_master in a throwaway test database
    const [columns, ...rows] = await env.DB.prepare(`SELECT * FROM "${table}"`).raw({ columnNames: true });
    if (rows.length) snap.tables.push({ table, columns: columns as string[], rows });
  }
  for (const { name } of (await env.PORTAL_FILES.list()).keys) {
    snap.files.push([name, (await env.PORTAL_FILES.get(name, "arrayBuffer"))!]);
  }
  return snap;
}

export async function restoreDb(snap: Snapshot) {
  const env = (globalThis as { __TEST_ENV__?: TestEnv }).__TEST_ENV__!;
  const db = env.DB;
  const nonMeta = tables.filter((t) => t !== "Meta");
  const statements: D1Statement[] = [
    db.prepare("PRAGMA defer_foreign_keys = ON"),
    db.prepare(`INSERT OR REPLACE INTO "Meta" ("key", "value") VALUES ('environment', 'demo')`),
    // security-gate: ignore constant SQL; table names come from sqlite_master in a throwaway test database
    ...nonMeta.map((t) => db.prepare(`DELETE FROM "${t}"`)),
    db.prepare(`DELETE FROM "Meta"`),
  ];
  for (const { table, columns, rows } of snap.tables) {
    // security-gate: ignore table and column names from sqlite_master; values are bound with ?
    const sql = `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`;
    for (const row of rows) statements.push(db.prepare(sql).bind(...row));
  }
  await db.batch(statements);
  await Promise.all(snap.files.map(([key, value]) => env.PORTAL_FILES.put(key, value)));
}

export function setupTestDb() {
  let dispose: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    const proxy = await getPlatformProxy<TestEnv>({
      configPath: join(HERE, "wrangler.test.jsonc"),
      persist: false,
    });
    dispose = proxy.dispose;
    (globalThis as { __TEST_ENV__?: TestEnv }).__TEST_ENV__ = Object.assign(proxy.env, {
      PAYMENTS: paymentsApi(paymentsServiceEnv),
      FILES: filesApi(proxy.env as unknown as Parameters<typeof filesApi>[0]),
      NOTIFICATIONS: notificationsApi(proxy.env as unknown as Parameters<typeof notificationsApi>[0], {
        fetch: fakeWebhookFetch,
        waitUntil: (work) => deferredWork.push(work),
        now: clockNow,
      }),
    });
    await applyMigrations(proxy.env.DB);
    const rows = await prisma.$queryRawUnsafe<{ name: string; sql: string }[]>(
      // Real tables only: skip SQLite internals, D1's own tables, and FTS
      // shadow tables (cleared through their virtual table).
      `SELECT name, sql FROM sqlite_master WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'
         AND name NOT GLOB '*_data' AND name NOT GLOB '*_idx' AND name NOT GLOB '*_content'
         AND name NOT GLOB '*_docsize' AND name NOT GLOB '*_config'`,
    );
    tables = rows.map((r) => r.name);
    virtualTables = new Set(rows.filter((r) => /^CREATE VIRTUAL TABLE/i.test(r.sql)).map((r) => r.name));
  });

  beforeEach(async () => {
    resetWebhookFakes();
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await dispose?.();
    delete (globalThis as { __TEST_ENV__?: TestEnv }).__TEST_ENV__;
  });
}

/**
 * Stamp what this database is (Meta.environment). Only tests that
 * run the demo reset need it; resetDb() clears it with everything else, so an
 * unstamped database is every other test's starting point.
 */
export async function stampEnvironment(value: "demo" | "production") {
  await prisma.meta.upsert({ where: { key: "environment" }, create: { key: "environment", value }, update: { value } });
}

/* ───── fixtures ───── */

let counter = 0;
const uid = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

export async function makeUser(role: "ADMIN" | "COUPLE" = "COUPLE", firstName = "Test") {
  const user = await prisma.user.create({
    data: { email: `${role.toLowerCase()}-${uid()}@example.com`, role, firstName, lastName: "User" },
  });
  const actor: UserActor = { kind: "user", userId: user.id, role };
  return { user, actor };
}

export async function makeProject(title = "Test & Couple", memberIds: string[] = [], extra: { archivedAt?: Date } = {}) {
  return prisma.project.create({
    data: {
      title,
      status: "PLANNING",
      ...extra,
      members: { create: memberIds.map((userId) => ({ userId, role: "OWNER" })) },
    },
  });
}

/**
 * The standard cast: an admin, and two couples who each own one project.
 * Tests use `other` as the "wrong user" and a made-up id as the missing
 * record.
 */
export async function seedWorld() {
  const admin = await makeUser("ADMIN", "Admin");
  const couple = await makeUser("COUPLE", "Riley");
  const other = await makeUser("COUPLE", "Jamie");
  const project = await makeProject("Riley & Sam", [couple.user.id]);
  const otherProject = await makeProject("Jamie & Priya", [other.user.id]);
  return { admin, couple, other, project, otherProject };
}

export const MISSING_ID = "cmissingmissingmissing000";
