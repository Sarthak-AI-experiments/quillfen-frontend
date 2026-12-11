import { getAccessToken, getRefreshToken, setTokens, clearTokens, isAccessTokenExpired } from "./auth";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

class ApiError extends Error {
  status: number;
  detail: unknown;
  constructor(status: number, detail: unknown) {
    super(extractMessage(detail));
    this.status = status;
    this.detail = detail;
  }
}

function extractMessage(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object") {
    const d = (detail as Record<string, unknown>).detail;
    if (typeof d === "string") return d;
    // FastAPI 422: detail is an array of {loc, msg, type}
    if (Array.isArray(d) && d.length > 0) {
      const first = d[0] as Record<string, unknown>;
      if (typeof first.msg === "string") return first.msg;
    }
  }
  return "API error";
}

// ── refresh-token concurrency guard ───────────────────────────────────────
// Multiple parallel 401s should share a single refresh attempt rather than
// each rotating the refresh token.
let inFlightRefresh: Promise<boolean> | null = null;

async function refreshAccessOnce(): Promise<boolean> {
  if (inFlightRefresh) return inFlightRefresh;
  inFlightRefresh = (async () => {
    const refresh = getRefreshToken();
    if (!refresh) return false;
    const r = await fetch(`${BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refresh }),
    });
    if (!r.ok) return false;
    const data = await r.json();
    setTokens(data.access_token, data.refresh_token);
    return true;
  })().finally(() => { inFlightRefresh = null; });
  return inFlightRefresh;
}

function redirectToLogin() {
  if (typeof window === "undefined") return;
  // Preserve where we were so post-login can return.
  const redirect = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.href = `/login?redirect=${redirect}`;
}

async function request<T = unknown>(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<T> {
  const headers = new Headers(options.headers);
  // FormData sets its own multipart boundary — forcing JSON breaks uploads.
  const isForm = options.body instanceof FormData;
  if (!isForm) {
    headers.set("Content-Type", "application/json");
  }

  // A FormData body is single-use: fetch consumes the file stream on send, so
  // replaying the same object after a 401 re-sends the text fields with EMPTY
  // file parts. Refresh up front instead, and never retry a form POST.
  if (isForm && retry && isAccessTokenExpired()) {
    if (!(await refreshAccessOnce())) {
      clearTokens();
      redirectToLogin();
      throw new ApiError(401, "Unauthorized");
    }
  }

  const token = getAccessToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const r = await fetch(`${BASE}${path}`, { ...options, headers });

  if (r.status === 401 && retry && !isForm) {
    const ok = await refreshAccessOnce();
    if (ok) return request<T>(path, options, false);
    clearTokens();
    redirectToLogin();
    throw new ApiError(401, "Unauthorized");
  }
  if (r.status === 401 && isForm) {
    clearTokens();
    redirectToLogin();
    throw new ApiError(401, "Unauthorized");
  }

  if (!r.ok) {
    let detail: unknown = r.statusText;
    try { detail = await r.json(); } catch {}
    throw new ApiError(r.status, detail);
  }

  if (r.status === 204) return undefined as T;
  return r.json();
}

export const api = {
  get: <T = unknown>(path: string) => request<T>(path),
  post: <T = unknown>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  put: <T = unknown>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined }),
  patch: <T = unknown>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined }),
  delete: <T = unknown>(path: string) =>
    request<T>(path, { method: "DELETE" }),
  /** Multipart POST (file uploads). */
  postForm: <T = unknown>(path: string, form: FormData) =>
    request<T>(path, { method: "POST", body: form }),
};

/** Download a file from an authed endpoint as a blob and trigger a browser save. */
export async function downloadAuthed(path: string, filename: string): Promise<void> {
  const fetchWithToken = async () => {
    const token = getAccessToken();
    const headers = new Headers();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(`${BASE}${path}`, { headers });
  };
  let r = await fetchWithToken();
  if (r.status === 401 && (await refreshAccessOnce())) {
    r = await fetchWithToken();
  }
  if (!r.ok) {
    const detail = await r.text().catch(() => r.statusText);
    throw new ApiError(r.status, detail);
  }
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** GET that returns a Blob (e.g. a PDF preview to open in a new tab). Same
 *  401-refresh handling as `request`. */
export async function fetchBlob(path: string): Promise<Blob> {
  const withToken = async () => {
    const token = getAccessToken();
    const headers = new Headers();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(`${BASE}${path}`, { headers });
  };
  let r = await withToken();
  if (r.status === 401 && (await refreshAccessOnce())) r = await withToken();
  if (!r.ok) {
    const detail = await r.text().catch(() => r.statusText);
    throw new ApiError(r.status, detail);
  }
  return r.blob();
}

/** POST that expects a binary response (e.g. a generated PDF). Handles 401
 *  refresh the same way `request` does, but returns the raw Blob so the caller
 *  can decide between download, open-in-new-tab, or further processing. */
export async function postBlob(path: string, body?: unknown): Promise<Blob> {
  const sendWithToken = async () => {
    const token = getAccessToken();
    const headers = new Headers();
    headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(`${BASE}${path}`, {
      method: "POST",
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  };
  let r = await sendWithToken();
  if (r.status === 401 && (await refreshAccessOnce())) {
    r = await sendWithToken();
  }
  if (!r.ok) {
    const detail = await r.text().catch(() => r.statusText);
    throw new ApiError(r.status, detail);
  }
  return r.blob();
}

export { ApiError };
