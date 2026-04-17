import * as oidc from "openid-client";
import { Router, type Request, type Response } from "express";
import { db, usersTable } from "@workspace/db";
import type { AuthUser } from "../types/auth";
import {
  SESSION_COOKIE,
  SESSION_TTL,
  clearSession,
  createSession,
  deleteSession,
  getOidcConfig,
  getSessionId,
  signOAuthState,
  verifyOAuthState,
} from "../lib/auth";

export const authRouter = Router();

authRouter.get("/login", async (req: Request, res: Response) => {
  try {
    const rawReturnTo = typeof req.query.returnTo === "string" ? req.query.returnTo : "/";
    const returnTo = rawReturnTo.startsWith("/") && !rawReturnTo.startsWith("//") ? rawReturnTo : "/";
    const config = await getOidcConfig();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);
    const nonce = oidc.randomNonce();
    // Sign the verifier+nonce+returnTo into the state parameter so the
    // callback works even when it lands on a different autoscale instance.
    const state = signOAuthState({ v: codeVerifier, n: nonce, r: returnTo });

    const protocol = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers.host;
    const redirectUri = `${protocol}://${host}/api/auth/callback`;

    const params = new URLSearchParams({
      response_type: "code",
      client_id: process.env.REPL_ID!,
      redirect_uri: redirectUri,
      scope: "openid profile email",
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      nonce,
      state,
    });

    const authUrl = `${config.serverMetadata().authorization_endpoint}?${params}`;
    res.redirect(authUrl);
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Auth init failed" });
  }
});

authRouter.get("/callback", async (req: Request, res: Response) => {
  try {
    const state = req.query.state as string;
    const pending = state ? verifyOAuthState(state) : null;
    if (!pending) {
      res.status(400).json({ error: "Invalid state" });
      return;
    }
    const verifier = pending.v;
    const nonce = pending.n;
    const returnTo = pending.r;

    const config = await getOidcConfig();
    const protocol = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers.host;
    const redirectUri = `${protocol}://${host}/api/auth/callback`;
    const currentUrl = new URL(req.originalUrl, `${protocol}://${host}`);

    // In openid-client v6: pkceCodeVerifier & expectedNonce in checks (3rd param);
    // redirect_uri goes in tokenEndpointParameters (4th param)
    const tokens = await oidc.authorizationCodeGrant(
      config,
      currentUrl,
      {
        pkceCodeVerifier: verifier,
        expectedNonce: nonce,
        expectedState: state,
      },
      { redirect_uri: redirectUri },
    );

    const claims = tokens.claims();
    if (!claims?.sub) {
      res.status(400).json({ error: "No subject in token" });
      return;
    }

    const user: AuthUser = {
      id: claims.sub,
      email: typeof claims.email === "string" ? claims.email : null,
      firstName: typeof claims.given_name === "string" ? claims.given_name : null,
      lastName: typeof claims.family_name === "string" ? claims.family_name : null,
      profileImageUrl: typeof claims.picture === "string" ? claims.picture : null,
    };

    await db
      .insert(usersTable)
      .values({
        id: user.id,
        email: user.email ?? undefined,
        firstName: user.firstName ?? undefined,
        lastName: user.lastName ?? undefined,
        profileImageUrl: user.profileImageUrl ?? undefined,
      })
      .onConflictDoUpdate({
        target: usersTable.id,
        set: {
          email: user.email ?? undefined,
          firstName: user.firstName ?? undefined,
          lastName: user.lastName ?? undefined,
          profileImageUrl: user.profileImageUrl ?? undefined,
          updatedAt: new Date(),
        },
      });

    const expiresIn = tokens.expiresIn();
    const sid = await createSession({
      user,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: expiresIn != null ? Math.floor(Date.now() / 1000) + expiresIn : undefined,
    });

    res.cookie(SESSION_COOKIE, sid, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: SESSION_TTL,
      path: "/",
    });

    res.redirect(returnTo || "/");
  } catch (err) {
    console.error("Callback error:", err);
    res.status(500).json({ error: "Auth callback failed" });
  }
});

authRouter.get("/logout", async (req: Request, res: Response) => {
  const sid = getSessionId(req);
  if (sid) await deleteSession(sid);
  await clearSession(res, undefined);
  res.redirect("/");
});

authRouter.get("/user", (req: Request, res: Response) => {
  res.json({ user: req.user ?? null });
});

// Mobile: exchange authorization code for session token
authRouter.post(
  "/mobile-auth/token-exchange",
  async (req: Request, res: Response) => {
    try {
      const { code, code_verifier, redirect_uri, state, nonce } = req.body as {
        code: string;
        code_verifier: string;
        redirect_uri: string;
        state: string;
        nonce?: string;
      };

      const config = await getOidcConfig();
      const currentUrl = new URL(
        `?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
        "https://placeholder.invalid",
      );

      const tokens = await oidc.authorizationCodeGrant(
        config,
        currentUrl,
        {
          pkceCodeVerifier: code_verifier,
          expectedNonce: nonce,
          expectedState: state,
        },
        { redirect_uri },
      );

      const claims = tokens.claims();
      if (!claims?.sub) {
        res.status(400).json({ error: "No subject in token" });
        return;
      }

      const user: AuthUser = {
        id: claims.sub,
        email: typeof claims.email === "string" ? claims.email : null,
        firstName: typeof claims.given_name === "string" ? claims.given_name : null,
        lastName: typeof claims.family_name === "string" ? claims.family_name : null,
        profileImageUrl: typeof claims.picture === "string" ? claims.picture : null,
      };

      await db
        .insert(usersTable)
        .values({
          id: user.id,
          email: user.email ?? undefined,
          firstName: user.firstName ?? undefined,
        })
        .onConflictDoUpdate({
          target: usersTable.id,
          set: {
            email: user.email ?? undefined,
            firstName: user.firstName ?? undefined,
            updatedAt: new Date(),
          },
        });

      const expiresIn = tokens.expiresIn();
      const sid = await createSession({
        user,
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_at: expiresIn != null ? Math.floor(Date.now() / 1000) + expiresIn : undefined,
      });

      res.json({ token: sid });
    } catch (err) {
      console.error("Mobile auth error:", err);
      res.status(400).json({ error: "Token exchange failed" });
    }
  },
);

authRouter.post("/mobile-auth/logout", async (req: Request, res: Response) => {
  const sid = getSessionId(req);
  if (sid) await deleteSession(sid);
  res.json({ success: true });
});
