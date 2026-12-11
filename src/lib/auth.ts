// Token storage. localStorage for simplicity (matches Jansankhya's bearer-header approach).
// Short access TTL + httpOnly refresh would be a Phase 1.5 hardening.

const ACCESS = "crm_access_token";
const REFRESH = "crm_refresh_token";

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACCESS);
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REFRESH);
}

export function setTokens(access: string, refresh: string): void {
  localStorage.setItem(ACCESS, access);
  localStorage.setItem(REFRESH, refresh);
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS);
  localStorage.removeItem(REFRESH);
}

export function isAuthenticated(): boolean {
  return !!getAccessToken();
}

/** True when the access token is missing, unreadable, or within `skewSec` of
 *  expiry. Callers that send a single-use body (FormData) refresh BEFORE the
 *  send, because such a body cannot be replayed after a 401. */
export function isAccessTokenExpired(skewSec = 30): boolean {
  const t = getAccessToken();
  if (!t) return true;
  try {
    const [, payload] = t.split(".");
    if (!payload) return true;
    const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
    if (typeof exp !== "number") return false;
    return exp * 1000 <= Date.now() + skewSec * 1000;
  } catch {
    return true;
  }
}
