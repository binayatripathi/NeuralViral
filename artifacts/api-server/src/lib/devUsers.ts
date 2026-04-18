import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const DEFAULT_UNLIMITED_EMAILS = ["binayatripathi@gmail.com"];

function getUnlimitedEmails(): Set<string> {
  const fromEnv = (process.env.UNLIMITED_USERS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_UNLIMITED_EMAILS.map((e) => e.toLowerCase()), ...fromEnv]);
}

export function isUnlimitedEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return getUnlimitedEmails().has(email.toLowerCase());
}

const userIdCache = new Map<string, { unlimited: boolean; ts: number }>();
const TTL_MS = 60_000;

export async function isUnlimitedUserId(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const cached = userIdCache.get(userId);
  if (cached && Date.now() - cached.ts < TTL_MS) return cached.unlimited;
  const [u] = await db
    .select({ email: usersTable.email })
    .from(usersTable)
    .where(eq(usersTable.id, userId));
  const unlimited = isUnlimitedEmail(u?.email ?? null);
  userIdCache.set(userId, { unlimited, ts: Date.now() });
  return unlimited;
}

export const UNLIMITED_BALANCE_SENTINEL = 999_999;
