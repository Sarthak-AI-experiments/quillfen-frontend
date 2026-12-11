"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "error";

interface Options {
  delayMs?: number;
  /** Show "Saved" for this long, then revert to idle. */
  savedFlashMs?: number;
}

/**
 * Debounce a save function. Returns a `schedule(payload)` you call from
 * onValuesChange and a status the UI can render.
 *
 * - Coalesces rapid changes into one PATCH.
 * - Skips no-op saves when payload is shallow-equal to the last successful save.
 * - `flush()` serializes behind any in-flight save, so after `await flush()`
 *   the outcome (success/error state) is trustworthy — two saves for the same
 *   resource never race last-writer-wins.
 * - A failed payload is re-queued, so the next flush()/edit retries it instead
 *   of silently losing it. `discard()` drops it deliberately.
 */
export function useDebouncedSave<P extends Record<string, unknown>>(
  save: (payload: P) => Promise<void>,
  opts: Options = {},
) {
  const { delayMs = 800, savedFlashMs = 1500 } = opts;
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  const timer = useRef<number | null>(null);
  const pending = useRef<P | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const lastSaved = useRef<string>("");
  const flashTimer = useRef<number | null>(null);

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    // Wait for any in-flight save first — callers rely on flush() meaning
    // "everything scheduled so far has actually been attempted".
    if (inFlight.current) {
      try { await inFlight.current; } catch { /* status/error already set */ }
    }
    if (!pending.current) return;
    const payload = pending.current;
    pending.current = null;

    const serialized = JSON.stringify(payload);
    if (serialized === lastSaved.current) {
      setStatus("idle");
      return;
    }
    setStatus("saving");
    setError(null);
    const p = save(payload)
      .then(() => {
        lastSaved.current = serialized;
        setLastSavedAt(Date.now());
        setStatus("saved");
        if (flashTimer.current) window.clearTimeout(flashTimer.current);
        flashTimer.current = window.setTimeout(() => {
          // Only revert if no new edit started saving meanwhile.
          setStatus((s) => (s === "saved" ? "idle" : s));
        }, savedFlashMs);
      })
      .catch((e) => {
        setStatus("error");
        setError(e?.detail?.detail || e?.message || "Save failed");
        // Re-queue so a later flush()/edit retries instead of losing the
        // payload — unless a newer payload was scheduled while this ran.
        if (!pending.current) pending.current = payload;
      })
      .finally(() => { inFlight.current = null; });
    inFlight.current = p;
    return p;
  }, [save, savedFlashMs]);

  const schedule = useCallback((payload: P) => {
    pending.current = payload;
    setStatus("dirty");
    setError(null);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { void flush(); }, delayMs);
  }, [flush, delayMs]);

  /** Drop any unsaved payload — for when the user explicitly discards. */
  const discard = useCallback(() => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    pending.current = null;
    setStatus("idle");
    setError(null);
  }, []);

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
  }, []);

  return { status, error, lastSavedAt, schedule, flush, discard };
}
