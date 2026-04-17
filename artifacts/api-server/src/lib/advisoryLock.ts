import crypto from "crypto";
import { pool } from "@workspace/db";

function lockKeyFromString(name: string): bigint {
  const hash = crypto.createHash("sha256").update(name).digest();
  // Use 8 bytes as a signed 64-bit integer
  const v = hash.readBigInt64BE(0);
  return v;
}

export async function runWithAdvisoryLock(
  name: string,
  fn: () => Promise<void>,
): Promise<boolean> {
  const key = lockKeyFromString(name);
  const client = await pool.connect();
  try {
    const r = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock($1::bigint) AS locked",
      [key.toString()],
    );
    if (!r.rows[0]?.locked) return false;
    try {
      await fn();
    } finally {
      await client.query("SELECT pg_advisory_unlock($1::bigint)", [key.toString()]);
    }
    return true;
  } finally {
    client.release();
  }
}
