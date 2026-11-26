import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { SCHEMA_SQL } from "./schema";
import { ensureDefaults, seedDemoData } from "./seed";

/**
 * Database access.
 *
 * Locally we run PGlite (real Postgres compiled to WASM, stored in ./.data).
 * Every query is plain Postgres SQL, so moving to Supabase later means
 * swapping this file for a `pg` Pool pointed at DATABASE_URL.
 */

type Db = { query: <T>(sql: string, params?: unknown[]) => Promise<T[]> };

const globalForDb = globalThis as unknown as { __crmDb?: Promise<Db> };

async function init(): Promise<Db> {
  const dir = process.env.PGLITE_DIR ?? "./.data/pglite";
  mkdirSync(path.dirname(path.resolve(/* turbopackIgnore: true */ dir)), { recursive: true });
  const pg = new PGlite(dir);
  await pg.exec(SCHEMA_SQL);
  const db: Db = {
    query: async <T,>(sql: string, params: unknown[] = []) =>
      (await pg.query<T>(sql, params)).rows,
  };
  await ensureDefaults(db);
  const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from contacts");
  if (n === 0 && process.env.SEED_DEMO !== "false") await seedDemoData(db);
  return db;
}

export function getDb(): Promise<Db> {
  // Reuse one instance across hot reloads: PGlite holds a lock on its data dir.
  globalForDb.__crmDb ??= init().catch((e) => {
    globalForDb.__crmDb = undefined; // let the next request retry
    throw e;
  });
  return globalForDb.__crmDb;
}

export type { Db };
