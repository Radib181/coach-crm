import "server-only";
import { cache } from "react";
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, type Db } from "./db";

/**
 * Data Access Layer for authentication.
 * - Passwords: scrypt with a per-user random salt.
 * - Sessions: 32 random bytes in an httpOnly cookie; only its SHA-256 is stored.
 * - Every protected read and server action calls requireUser() itself; the
 *   proxy redirect is only a convenience.
 */

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number }) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1 };
export const SESSION_COOKIE = "crm_session";
const SESSION_DAYS = 30;
export const MIN_PASSWORD = 10;

export type User = { id: number; email: string; name: string; role: "owner" | "member" };

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize("NFKC"), salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [kind, n, saltB64, hashB64] = stored.split("$");
  if (kind !== "scrypt") return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(password.normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length, { ...SCRYPT, N: Number(n) });
  return timingSafeEqual(actual, expected);
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function createSession(db: Db, userId: number) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await db.query("insert into sessions (token_hash, user_id, expires_at) values ($1,$2,$3)", [sha256(token), userId, expires.toISOString()]);
  await db.query("update users set last_login_at = now() where id = $1", [userId]);
  await db.query("delete from sessions where expires_at < now()");
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.query("delete from sessions where token_hash = $1", [sha256(token)]);
  }
  jar.delete(SESSION_COOKIE);
}

/** Signs out every other device for this user (after a password change). */
export async function destroyOtherSessions(db: Db, userId: number) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  await db.query("delete from sessions where user_id = $1 and token_hash <> $2", [userId, sha256(token)]);
}

/** The signed-in user, or null. Memoised per request. */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const [u] = await db.query<User>(
    `select u.id, u.email, u.name, u.role from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(token)],
  );
  return u ?? null;
});

export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireOwner(): Promise<User> {
  const user = await requireUser();
  if (user.role !== "owner") throw new Error("Only the account owner can do that");
  return user;
}

export async function hasAnyUser(db: Db) {
  const [r] = await db.query<{ n: number }>("select count(*)::int as n from users");
  return r.n > 0;
}

// ---------- brute-force protection ----------

const WINDOW_MIN = 15;
const MAX_PER_EMAIL = 8;
const MAX_PER_IP = 30;

async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
}

/** Returns an error message when this email or IP has failed too often recently. */
export async function checkLoginRateLimit(db: Db, email: string) {
  const ip = await clientIp();
  const rows = await db.query<{ key: string; n: number }>(
    `select key, count(*)::int as n from login_attempts
      where key in ($1, $2) and attempted_at > now() - make_interval(mins => $3) group by key`,
    [`email:${email}`, `ip:${ip}`, WINDOW_MIN],
  );
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r.n]));
  if ((byKey[`email:${email}`] ?? 0) >= MAX_PER_EMAIL || (byKey[`ip:${ip}`] ?? 0) >= MAX_PER_IP) {
    return `Too many failed attempts. Try again in ${WINDOW_MIN} minutes.`;
  }
  return null;
}

export async function recordFailedLogin(db: Db, email: string) {
  const ip = await clientIp();
  await db.query("insert into login_attempts (key) values ($1), ($2)", [`email:${email}`, `ip:${ip}`]);
  await db.query("delete from login_attempts where attempted_at < now() - interval '1 day'");
}

export async function clearFailedLogins(db: Db, email: string) {
  await db.query("delete from login_attempts where key = $1", [`email:${email}`]);
}

/** Only allow redirects back into this app (no //evil.com or absolute URLs). */
export function safeNext(next: string | null | undefined) {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}
