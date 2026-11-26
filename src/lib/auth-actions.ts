"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "./db";
import {
  MIN_PASSWORD,
  checkLoginRateLimit,
  clearFailedLogins,
  createSession,
  destroyOtherSessions,
  destroySession,
  hasAnyUser,
  hashPassword,
  recordFailedLogin,
  requireOwner,
  requireUser,
  safeNext,
  verifyPassword,
} from "./auth";
import type { FormState } from "./actions";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const email = z.string().trim().toLowerCase().email("Enter a valid email");
const password = z.string().min(MIN_PASSWORD, `Password must be at least ${MIN_PASSWORD} characters`).max(200);

// A real scrypt hash of a random string: unknown emails still pay the cost of a
// password check, so response time doesn't reveal which emails have accounts.
let dummyHash: Promise<string> | null = null;

/** First run only: creates the owner account. Refuses once any user exists. */
export async function setupOwnerAction(_: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({ name: z.string().trim().min(1, "Enter your name").max(100), email, password })
    .safeParse({ name: str(fd, "name"), email: str(fd, "email"), password: String(fd.get("password") ?? "") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (String(fd.get("password")) !== String(fd.get("confirm"))) return { error: "Passwords don't match" };
  const db = await getDb();
  if (await hasAnyUser(db)) return { error: "This CRM already has an owner. Sign in instead." };
  // Single statement: only inserts while the users table is still empty.
  const [u] = await db.query<{ id: number }>(
    `insert into users (email, name, password_hash, role)
     select $1, $2, $3, 'owner' where not exists (select 1 from users) returning id`,
    [parsed.data.email, parsed.data.name, await hashPassword(parsed.data.password)],
  );
  if (!u) return { error: "This CRM already has an owner. Sign in instead." };
  await createSession(db, u.id);
  redirect("/");
}

export async function loginAction(_: FormState, fd: FormData): Promise<FormState> {
  const addr = str(fd, "email").toLowerCase();
  const pw = String(fd.get("password") ?? "");
  if (!addr || !pw) return { error: "Enter your email and password" };
  const db = await getDb();
  const limited = await checkLoginRateLimit(db, addr);
  if (limited) return { error: limited };

  const [u] = await db.query<{ id: number; password_hash: string }>("select id, password_hash from users where email = $1", [addr]);
  dummyHash ??= hashPassword(crypto.randomUUID());
  const ok = await verifyPassword(pw, u?.password_hash ?? (await dummyHash));
  if (!u || !ok) {
    await recordFailedLogin(db, addr);
    return { error: "Email or password is incorrect" };
  }
  await clearFailedLogins(db, addr);
  await createSession(db, u.id);
  redirect(safeNext(str(fd, "next")));
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

export async function updateProfileAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const name = str(fd, "name").slice(0, 100);
  if (!name) return { error: "Enter your name" };
  const db = await getDb();
  await db.query("update users set name = $2 where id = $1", [user.id, name]);
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved" };
}

export async function changePasswordAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const current = String(fd.get("current") ?? "");
  const next = password.safeParse(String(fd.get("password") ?? ""));
  if (!next.success) return { error: next.error.issues[0].message };
  if (next.data !== String(fd.get("confirm") ?? "")) return { error: "New passwords don't match" };
  const db = await getDb();
  const [u] = await db.query<{ password_hash: string }>("select password_hash from users where id = $1", [user.id]);
  if (!u || !(await verifyPassword(current, u.password_hash))) return { error: "Current password is incorrect" };
  await db.query("update users set password_hash = $2 where id = $1", [user.id, await hashPassword(next.data)]);
  await destroyOtherSessions(db, user.id);
  return { ok: true, message: "Password changed. Other devices were signed out." };
}

export async function addTeamMemberAction(_: FormState, fd: FormData): Promise<FormState> {
  await requireOwner();
  const parsed = z
    .object({ name: z.string().trim().min(1, "Enter their name").max(100), email, password })
    .safeParse({ name: str(fd, "name"), email: str(fd, "email"), password: String(fd.get("password") ?? "") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const db = await getDb();
  const rows = await db.query(
    "insert into users (email, name, password_hash, role) values ($1,$2,$3,'member') on conflict (email) do nothing returning id",
    [parsed.data.email, parsed.data.name, await hashPassword(parsed.data.password)],
  );
  if (!rows.length) return { error: "Someone with that email already has an account" };
  revalidatePath("/account");
  return { ok: true, message: `Added ${parsed.data.name}. Share the temporary password privately and ask them to change it.` };
}

export async function removeTeamMemberAction(userId: number) {
  const owner = await requireOwner();
  if (userId === owner.id) return;
  const db = await getDb();
  await db.query("delete from users where id = $1 and role <> 'owner'", [userId]);
  revalidatePath("/account");
}
