"use client";

/** Keeps long-lived tabs on the current build without anyone hard-refreshing.
 *
 * The bundle knows its own build id (NEXT_PUBLIC_BUILD_ID = commit SHA, set by
 * the deploy workflow). We poll /version.json — written by the same deploy and
 * served no-cache — every few minutes and whenever the tab regains focus.
 *
 * When a newer build is live:
 *  - the user's NEXT navigation becomes a full page load of the page they were
 *    heading to anyway, so the swap is invisible and nothing they typed on the
 *    current page is lost;
 *  - if they stay on one page, a small pill offers a one-click refresh.
 * In local dev (no build id) this renders nothing. */
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ReloadOutlined } from "@ant-design/icons";

const CURRENT = process.env.NEXT_PUBLIC_BUILD_ID || "";
const POLL_MS = 3 * 60_000;

export function VersionWatcher() {
  const pathname = usePathname();
  const [stale, setStale] = useState(false);
  const lastPath = useRef(pathname);

  useEffect(() => {
    if (!CURRENT) return;
    let cancelled = false;
    async function check() {
      try {
        const r = await fetch(`/version.json?_=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) return;
        const j = (await r.json()) as { build?: string };
        if (!cancelled && j.build && j.build !== CURRENT) setStale(true);
      } catch { /* offline / blocked — try again next tick */ }
    }
    const id = setInterval(check, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const first = setTimeout(check, 15_000); // not on the very first paint
    return () => {
      cancelled = true; clearInterval(id); clearTimeout(first);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  // Swap builds on the next route change: a full load of the destination.
  useEffect(() => {
    if (stale && pathname !== lastPath.current) {
      window.location.href = `${pathname}${window.location.search}`;
      return;
    }
    lastPath.current = pathname;
  }, [pathname, stale]);

  if (!stale) return null;
  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[1100] flex items-center gap-3 rounded-full border border-indigo-200 dark:border-indigo-800 bg-surface px-4 py-2 shadow-lg text-sm text-ink"
    >
      <span className="inline-block h-2 w-2 rounded-full bg-indigo-500" aria-hidden />
      A new version of Acme One is ready
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-3 py-1 text-white text-xs font-medium hover:bg-indigo-700 transition-colors"
      >
        <ReloadOutlined /> Refresh
      </button>
    </div>
  );
}
