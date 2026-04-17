import * as client from "openid-client";
import crypto from "crypto";
import { type Request, type Response } from "express";
import { db, sessionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { AuthUser } from "../types/auth";

export { type AuthUser };

export const ISSUER_URL = process.env.ISSUER_URL ?? "https://replit.com/oidc";
export const SESSION_COOKIE = "sid";
export const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;

export interface SessionData {
  user: AuthUser;
  access_token: string;
  refresh_token?: string;
  expires_at?: number;
}

let oidcConfig: client.Configuration | null = null;

export async function getOidcConfig(): Promise<client.Configuration> {
  if (!oidcConfig) {
    oidcConfig = await client.discovery(
      new URL(ISSUER_URL),
      process.env.REPL_ID!,
    );
  }
  return oidcConfig;
}

export async function createSession(data: SessionData): Promise<string> {
  const sid = crypto.randomBytes(32).toString("hex");
  await db.insert(sessionsTable).values({
    sid,
    sess: data as unknown as Record<string, unknown>,
    expire: new Date(Date.now() + SESSION_TTL),
  });
  return sid;
}

export async function getSession(sid: string): Promise<SessionData | null> {
  const [row] = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.sid, sid));

  if (!row || row.expire < new Date()) {
    if (row) await deleteSession(sid);
    return null;
  }

  return row.sess as unknown as SessionData;
}

export async function updateSession(
  sid: string,
  data: SessionData,
): Promise<void> {
  await db
    .update(sessionsTable)
    .set({
      sess: data as unknown as Record<string, unknown>,
      expire: new Date(Date.now() + SESSION_TTL),
    })
    .where(eq(sessionsTable.sid, sid));
}

export async function deleteSession(sid: string): Promise<void> {
  await db.delete(sessionsTable).where(eq(sessionsTable.sid, sid));
}

export async function clearSession(
  res: Response,
  sid?: string,
): Promise<void> {
  if (sid) await deleteSession(sid);
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

export function getSessionId(req: Request): string | undefined {
  const authHeader = req.headers["authorization"];
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7);
  }
  return req.cookies?.[SESSION_COOKIE];
}

// ─── Stateless OAuth state via HMAC signing ──────────────────────────────────
// The OAuth `state` parameter must round-trip the PKCE verifier and nonce
// across instances under autoscale. Instead of storing them in a per-process
// Map (which dies on cold start), we sign the payload with HMAC and put the
// signed blob *into* the state itself. The callback verifies the signature
// and reads the verifier/nonce back without any storage lookup.
export interface OAuthStatePayload {
  v: string; // PKCE verifier
  n?: string; // nonce
  r: string; // returnTo
  e: number; // expiry (epoch seconds)
}

const STATE_TTL_SECONDS = 10 * 60;

function getStateSecret(): string {
  const secret = process.env.STATE_SIGNING_SECRET || process.env.SESSION_SECRET || "";
  if (!secret || secret.length < 16) {
    throw new Error(
      "STATE_SIGNING_SECRET (or SESSION_SECRET) is required and must be at least 16 chars. " +
      "Set a random high-entropy value before deploying — REPL_ID is NOT a secret.",
    );
  }
  return secret;
}

function b64urlEncode(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

export function signOAuthState(payload: Omit<OAuthStatePayload, "e">): string {
  const secret = getStateSecret();
  if (!secret) throw new Error("Cannot sign OAuth state: no signing secret available");
  const full: OAuthStatePayload = {
    ...payload,
    e: Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS,
  };
  const body = b64urlEncode(Buffer.from(JSON.stringify(full)));
  const sig = b64urlEncode(
    crypto.createHmac("sha256", secret).update(body).digest(),
  );
  return `${body}.${sig}`;
}

export function verifyOAuthState(state: string): OAuthStatePayload | null {
  const secret = getStateSecret();
  if (!secret) return null;
  const idx = state.lastIndexOf(".");
  if (idx <= 0) return null;
  const body = state.slice(0, idx);
  const sig = state.slice(idx + 1);
  const expected = b64urlEncode(
    crypto.createHmac("sha256", secret).update(body).digest(),
  );
  // Constant-time compare
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  let parsed: OAuthStatePayload;
  try {
    parsed = JSON.parse(b64urlDecode(body).toString("utf8")) as OAuthStatePayload;
  } catch {
    return null;
  }
  if (typeof parsed.e !== "number" || parsed.e < Math.floor(Date.now() / 1000)) {
    return null;
  }
  return parsed;
}
