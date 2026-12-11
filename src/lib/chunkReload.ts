/** Stale-tab recovery after a deploy.
 *
 * A tab opened before a deploy holds the old route manifest; its next
 * navigation asks for a chunk hash that no longer exists and React throws a
 * ChunkLoadError. The fix is a reload — do it once, automatically, and guard
 * with sessionStorage so a genuinely broken build can't reload-loop. */
const KEY = "app:chunk-reload-at";

export function isChunkLoadError(err: unknown): boolean {
  const e = err as { name?: string; message?: string } | null;
  if (!e) return false;
  if (e.name === "ChunkLoadError") return true;
  const m = e.message || "";
  return /Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|Importing a module script failed/i.test(m);
}

/** Returns true if a reload was triggered (caller should render a quiet "reloading…" state). */
export function reloadOnceForChunkError(err: unknown): boolean {
  if (typeof window === "undefined" || !isChunkLoadError(err)) return false;
  try {
    const last = Number(sessionStorage.getItem(KEY) || 0);
    if (Date.now() - last < 30_000) return false; // already tried within 30s — show the error instead
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch { /* storage blocked — still reload once per page life */ }
  window.location.reload();
  return true;
}
