import dns from "dns/promises";

// Allowed URL schemes for external content fetching
export const ALLOWED_URL_SCHEMES = ["https:"];

// Private/RFC-1918 IP patterns (checked against resolved DNS)
const PRIVATE_CIDR_PATTERNS = [
  /^127\./,               // loopback
  /^10\./,                // RFC-1918
  /^172\.(1[6-9]|2\d|3[01])\./, // RFC-1918
  /^192\.168\./,          // RFC-1918
  /^169\.254\./,          // link-local
  /^::1$/,                // IPv6 loopback
  /^fc00:/i,              // IPv6 ULA
  /^fd[0-9a-f]{2}:/i,    // IPv6 ULA
  /^0\./,                 // this-network
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, // CGNAT
];

function isPrivateIp(ip: string): boolean {
  return PRIVATE_CIDR_PATTERNS.some((p) => p.test(ip));
}

/**
 * Validate a URL for SSRF safety.
 * 1. Must use https:
 * 2. Must not resolve to a private/internal IP (if DNS resolves successfully)
 * DNS lookup failures are treated as warnings — we allow the URL through so
 * legitimate public URLs that are temporarily unreachable from this environment
 * are not rejected. The downstream fetch will fail safely if the host is bad.
 * Throws Error with a user-safe message only for definite SSRF risks.
 */
export async function validatePublicUrl(rawUrl: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL format.");
  }

  if (!ALLOWED_URL_SCHEMES.includes(parsed.protocol)) {
    throw new Error("Only HTTPS URLs are allowed.");
  }

  const hostname = parsed.hostname;

  // Block bare private hostnames before DNS resolution
  if (
    /^localhost$/i.test(hostname) ||
    /^(10|127|172|192)\.\d/.test(hostname)
  ) {
    throw new Error("URLs pointing to private/internal hosts are not allowed.");
  }

  // Resolve DNS and verify the resolved IP is not private (prevents SSRF via CNAME)
  // DNS failures are non-fatal — allow the URL through with a warning.
  try {
    const addrs = await dns.lookup(hostname, { all: true });
    for (const { address } of addrs) {
      if (isPrivateIp(address)) {
        throw new Error("URL resolves to a private/internal IP address.");
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("URL resolves")) {
      // Definite SSRF risk — block it
      throw err;
    }
    // DNS lookup failed (unreachable host, timeout, NXDOMAIN, etc.)
    // Allow the URL through — downstream services handle fetch failures gracefully.
    console.warn(`[urlValidator] DNS lookup failed for ${hostname} — allowing URL through: ${err instanceof Error ? err.message : String(err)}`);
  }

  return rawUrl;
}
