import { type Request, type Response, type NextFunction } from "express";
import { db, rateLimitEventsTable, usersTable } from "@workspace/db";
import { eq, and, gte, sql } from "drizzle-orm";
import { isUnlimitedEmail } from "../lib/devUsers";

export interface RateLimitConfig {
  action: string;
  perMinute: number;
  perDay: number;
  proPerMinute?: number;
  proPerDay?: number;
}

interface Tier {
  perMinute: number;
  perDay: number;
}

function tierLimits(cfg: RateLimitConfig, tier: string | null | undefined): Tier {
  if (tier === "pro" && cfg.proPerMinute && cfg.proPerDay) {
    return { perMinute: cfg.proPerMinute, perDay: cfg.proPerDay };
  }
  return { perMinute: cfg.perMinute, perDay: cfg.perDay };
}

async function getUserTier(userId: string): Promise<string | null> {
  const [u] = await db
    .select({ tier: usersTable.tier })
    .from(usersTable)
    .where(eq(usersTable.id, userId));
  return u?.tier ?? null;
}

export function rateLimit(cfg: RateLimitConfig) {
  return async function rateLimitMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    if (!req.isAuthenticated()) {
      next();
      return;
    }
    if (isUnlimitedEmail(req.user.email)) {
      next();
      return;
    }
    const userId = req.user.id;
    try {
      const tier = await getUserTier(userId);
      const limits = tierLimits(cfg, tier);

      const now = Date.now();
      const minuteAgo = new Date(now - 60_000);
      const dayAgo = new Date(now - 24 * 60 * 60_000);

      const [{ minute, day }] = await db
        .select({
          minute: sql<number>`COUNT(*) FILTER (WHERE ${rateLimitEventsTable.createdAt} >= ${minuteAgo})::int`,
          day: sql<number>`COUNT(*) FILTER (WHERE ${rateLimitEventsTable.createdAt} >= ${dayAgo})::int`,
        })
        .from(rateLimitEventsTable)
        .where(
          and(
            eq(rateLimitEventsTable.userId, userId),
            eq(rateLimitEventsTable.action, cfg.action),
            gte(rateLimitEventsTable.createdAt, dayAgo),
          ),
        );

      if (minute >= limits.perMinute) {
        res.setHeader("Retry-After", "60");
        res.status(429).json({
          error: `Rate limit exceeded — at most ${limits.perMinute} ${cfg.action} requests per minute. Try again shortly.`,
          limit: limits.perMinute,
          window: "minute",
        });
        return;
      }
      if (day >= limits.perDay) {
        res.setHeader("Retry-After", String(24 * 60 * 60));
        res.status(429).json({
          error: `Daily limit exceeded — at most ${limits.perDay} ${cfg.action} requests per day. Try again tomorrow.`,
          limit: limits.perDay,
          window: "day",
        });
        return;
      }

      await db
        .insert(rateLimitEventsTable)
        .values({ userId, action: cfg.action });

      // Opportunistic prune ~1% of requests
      if (Math.random() < 0.01) {
        const cutoff = new Date(now - 7 * 24 * 60 * 60_000);
        db
          .delete(rateLimitEventsTable)
          .where(
            and(
              eq(rateLimitEventsTable.action, cfg.action),
              sql`${rateLimitEventsTable.createdAt} < ${cutoff}`,
            ),
          )
          .catch(() => {});
      }

      next();
    } catch (err) {
      // Fail-open on limiter errors so a DB hiccup doesn't block users.
      console.error("[RateLimit] error:", err);
      next();
    }
  };
}
