import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { SCHEMA_SQL } from "./schema";
import { ensureDefaults, seedDemoData, seedDemoEmails, seedDemoFlow } from "./seed";

/**
 * Database access.
 *
 * - With DATABASE_URL set (production, e.g. Supabase): a Postgres connection pool.
 * - Without it (local development): PGlite, real Postgres stored in ./.data.
 *
 * Both run the same plain SQL, so the rest of the app doesn't change.
 */

type Db = { query: <T>(sql: string, params?: unknown[]) => Promise<T[]> };

const globalForDb = globalThis as unknown as { __crmDb?: Promise<Db> };

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    // DATABASE_PORT switches port without editing the secret URL, e.g. 6543 for
    // Supabase's transaction pooler, which suits serverless hosting.
    const port = process.env.DATABASE_PORT;
    const connectionString = port ? Object.assign(new URL(url), { port }).toString() : url;
    const pool = new Pool({
      connectionString,
      // Serverless runs many small instances: keep each one's pool small and let
      // idle connections go, so they don't pile up at Supabase's pooler.
      max: 3,
      idleTimeoutMillis: 10_000,
      // Supabase requires TLS. Its certificate chain isn't in Node's default
      // store, so verification is relaxed; the connection is still encrypted.
      ssl: process.env.DATABASE_SSL === "false" ? undefined : { rejectUnauthorized: false },
    });
    await pool.query(SCHEMA_SQL);
    return {
      query: async <T,>(sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as T[],
    };
  }

  const dir = process.env.PGLITE_DIR ?? "./.data/pglite";
  mkdirSync(path.dirname(path.resolve(/* turbopackIgnore: true */ dir)), { recursive: true });
  const pg = new PGlite(dir);
  await pg.exec(SCHEMA_SQL);
  return {
    query: async <T,>(sql: string, params: unknown[] = []) => (await pg.query<T>(sql, params)).rows,
  };
}

async function init(): Promise<Db> {
  const db = await connect();
  await ensureDefaults(db);
  const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from contacts");
  if (n === 0 && process.env.SEED_DEMO !== "false") await seedDemoData(db);
  if (process.env.SEED_DEMO !== "false") {
    await seedDemoEmails(db);
    await seedDemoFlow(db);
  }
  return db;
}

export function getDb(): Promise<Db> {
  // Reuse one connection across hot reloads (PGlite holds a lock on its data dir).
  globalForDb.__crmDb ??= init().catch((e) => {
    globalForDb.__crmDb = undefined; // let the next request retry
    throw e;
  });
  return globalForDb.__crmDb;
}

export type { Db };
