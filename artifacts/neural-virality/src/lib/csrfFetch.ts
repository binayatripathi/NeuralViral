// Installs a global `fetch` wrapper that transparently attaches the
// double-submit CSRF token (`x-csrf-token` header) to same-origin
// state-changing requests. The token is fetched lazily from
// `/api/csrf-token` on first need and cached for the page's lifetime.
// On a 403 with code `EBADCSRFTOKEN` the token is refreshed and the
// request is retried once.
//
// All call sites continue to use the standard `fetch` API — they don't
// need to know CSRF exists. This keeps the security layer invisible to
// app code while still satisfying the double-submit cookie pattern.

const BASE = (import.meta.env.BASE_URL as string)?.replace(/\/$/, "") ?? "";
const TOKEN_URL = `${BASE}/api/csrf-token`;

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

let cachedToken: string | null = null;
let inflight: Promise<string | null> | null = null;

async function fetchToken(originalFetch: typeof fetch): Promise<string | null> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await originalFetch(TOKEN_URL, { credentials: "include" });
      if (!res.ok) return null;
      const body = (await res.json()) as { token?: string };
      cachedToken = body.token ?? null;
      return cachedToken;
    } catch {
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function isSameOrigin(input: RequestInfo | URL): boolean {
  try {
    const urlStr =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    // Relative URLs are always same-origin.
    if (!/^https?:\/\//i.test(urlStr)) return true;
    const u = new URL(urlStr, window.location.href);
    return u.origin === window.location.origin;
  } catch {
    return false;
  }
}

function methodOf(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (input instanceof Request) return input.method.toUpperCase();
  return "GET";
}

// Convenience re-export. After `installCsrfFetch()` runs (in main.tsx),
// `window.fetch` is already wrapped to attach the CSRF token, so call sites
// can use this name to make the intent explicit at the call site without
// any behavior change.
export const csrfFetch: typeof fetch = (input, init) => fetch(input, init);

export function installCsrfFetch(): void {
  // Guard against double-install (HMR, repeated imports).
  if ((window as unknown as { __csrfFetchInstalled?: boolean }).__csrfFetchInstalled) {
    return;
  }
  (window as unknown as { __csrfFetchInstalled?: boolean }).__csrfFetchInstalled = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = methodOf(input, init);
    if (!STATE_CHANGING.has(method) || !isSameOrigin(input)) {
      return originalFetch(input, init);
    }

    const doFetch = async (token: string | null): Promise<Response> => {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (token) headers.set("x-csrf-token", token);
      // Always send credentials so the signed cookie travels with the request.
      const nextInit: RequestInit = {
        ...init,
        headers,
        credentials: init?.credentials ?? "include",
      };
      return originalFetch(input, nextInit);
    };

    let token = cachedToken ?? (await fetchToken(originalFetch));
    let res = await doFetch(token);

    // One-shot retry on stale token.
    if (res.status === 403) {
      try {
        const cloned = res.clone();
        const body = (await cloned.json()) as { code?: string };
        if (body?.code === "EBADCSRFTOKEN") {
          cachedToken = null;
          token = await fetchToken(originalFetch);
          res = await doFetch(token);
        }
      } catch {
        // not JSON / no code → leave the original 403 alone
      }
    }
    return res;
  };
}
