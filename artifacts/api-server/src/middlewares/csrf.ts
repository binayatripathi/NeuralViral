import { type Request, type Response, type NextFunction } from "express";
import { doubleCsrf } from "csrf-csrf";
import { logger } from "../lib/logger";

// Routes that are intentionally exempt from CSRF checks.
// - Stripe webhook is verified via signature on the raw body.
// - Auth callback / mobile-auth-token are entry/exit OAuth endpoints
//   that legitimately receive cross-origin redirects from the IDP.
// - Bearer-token routes (mobile / share links) authenticate without
//   relying on the session cookie, so CSRF is not applicable.
// - The csrf-token issuance endpoint itself must be reachable so the
//   SPA can bootstrap a token.
const EXEMPT_PATH_PREFIXES: string[] = [
  "/api/stripe/webhook",
  "/api/auth/callback",
  "/api/mobile-auth/",
  "/api/csrf-token",
];

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const ALLOWED_ORIGIN_PATTERNS: Array<RegExp | string> = [
  /^https?:\/\/.*\.replit\.dev(:\d+)?$/,
  /^https?:\/\/.*\.repl\.co(:\d+)?$/,
  /^https:\/\/.*\.replit\.app$/,
];

function isAllowedOrigin(origin: string): boolean {
  if (process.env.PRODUCTION_ORIGIN && origin === process.env.PRODUCTION_ORIGIN) {
    return true;
  }
  return ALLOWED_ORIGIN_PATTERNS.some((p) =>
    typeof p === "string" ? p === origin : p.test(origin),
  );
}

function isExemptPath(url: string): boolean {
  // url here may include query string; compare against the path portion only.
  const pathOnly = url.split("?")[0];
  return EXEMPT_PATH_PREFIXES.some((prefix) => pathOnly.startsWith(prefix));
}

function hasSessionCookie(req: Request): boolean {
  return (
    typeof req.headers.cookie === "string" && req.headers.cookie.includes("sid=")
  );
}

function isBearerAuth(req: Request): boolean {
  const h = req.headers["authorization"];
  return typeof h === "string" && h.startsWith("Bearer ");
}

// --- Double-submit cookie machinery (csrf-csrf) -----------------------------
// The token is HMAC-signed with CSRF_SECRET (or SESSION_SECRET as a fallback
// in development). The SPA fetches a token via GET /api/csrf-token, then
// echoes it back in the `x-csrf-token` header on every state-changing request.
// The middleware compares the header against the signed cookie — an attacker
// site cannot read the cookie nor forge a valid signature, so cross-origin
// posts fail closed.
const csrfSecret =
  process.env.CSRF_SECRET ?? process.env.SESSION_SECRET ?? "";

const { generateCsrfToken, doubleCsrfProtection } = doubleCsrf({
  getSecret: () => csrfSecret,
  // Session identifier scopes the token to a specific browser session. We
  // use the session cookie value when present; otherwise fall back to a
  // constant so unauthenticated state-changing requests (rare) still validate.
  getSessionIdentifier: (req) => {
    const cookie = req.headers.cookie ?? "";
    const m = cookie.match(/sid=([^;]+)/);
    return m ? m[1] : "anon";
  },
  cookieName:
    process.env.NODE_ENV === "production"
      ? "__Host-nv.x-csrf-token"
      : "nv.x-csrf-token",
  cookieOptions: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  },
  // GET/HEAD/OPTIONS are read-only and never validated.
  ignoredMethods: ["GET", "HEAD", "OPTIONS"],
  getCsrfTokenFromRequest: (req) => req.headers["x-csrf-token"] as string,
});

/**
 * Cookie-session CSRF guard.
 *
 * Layered defense:
 *  1) Verify Origin/Referer matches an allowed frontend origin. This alone
 *     is the OWASP-recommended baseline check and handles the common case
 *     of a malicious site posting via the user's session cookie.
 *  2) Validate a double-submit CSRF token (HMAC-signed cookie + matching
 *     `x-csrf-token` header) issued by GET /api/csrf-token. This is the
 *     belt-and-suspenders defense in case the Origin header is missing
 *     or spoofed by an old browser / non-browser client.
 *
 * Bearer-token requests (mobile, public share links) skip both checks
 * because they don't depend on cookie credentials.
 */
export function csrfGuard(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    next();
    return;
  }
  if (isExemptPath(req.url)) {
    next();
    return;
  }
  if (isBearerAuth(req)) {
    next();
    return;
  }
  // Server-to-server / curl with no session cookie can't be a CSRF target.
  if (!hasSessionCookie(req)) {
    next();
    return;
  }

  // Layer 1: Origin/Referer same-origin check.
  const origin = (req.headers.origin as string | undefined) ?? null;
  const referer = (req.headers.referer as string | undefined) ?? null;
  let candidate: string | null = origin;
  if (!candidate && referer) {
    try {
      candidate = new URL(referer).origin;
    } catch {
      candidate = null;
    }
  }
  if (!candidate) {
    logger.warn(
      { url: req.url, method: req.method },
      "CSRF: state-changing request with session cookie but no Origin/Referer — rejected",
    );
    res.status(403).json({ error: "Missing Origin/Referer header" });
    return;
  }
  if (!isAllowedOrigin(candidate)) {
    logger.warn(
      { url: req.url, method: req.method, origin: candidate },
      "CSRF: rejected state-changing request from disallowed origin",
    );
    res.status(403).json({ error: "Cross-origin request not allowed" });
    return;
  }

  // Layer 2: double-submit cookie. csrf-csrf throws (next-style) if invalid;
  // we translate any error into a 403 with a stable code so the SPA can
  // refresh its token and retry.
  doubleCsrfProtection(req, res, (err) => {
    if (err) {
      logger.warn(
        { url: req.url, method: req.method, err: (err as Error).message },
        "CSRF: double-submit token validation failed",
      );
      if (res.headersSent) return;
      res.status(403).json({ error: "Invalid CSRF token", code: "EBADCSRFTOKEN" });
      return;
    }
    next();
  });
}

/**
 * GET /api/csrf-token — the SPA calls this once at startup (and again after
 * a 403/EBADCSRFTOKEN) to obtain a fresh token. Sets the signed cookie as
 * a side effect and returns the token in the JSON body. Safe to call
 * unauthenticated; the token is bound to the session identifier so it
 * remains valid across login.
 */
export function csrfTokenHandler(req: Request, res: Response): void {
  const token = generateCsrfToken(req, res);
  res.json({ token });
}
