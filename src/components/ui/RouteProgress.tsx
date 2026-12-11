"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Top progress bar that runs on every client-side navigation.
 *
 * Strategy: track pathname+search. When they change we show the bar, animate
 * it to ~70%, then snap to 100% and fade out on the next tick (the new page
 * is already rendered by the time the effect re-runs).
 */
export function RouteProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const key = `${pathname}?${search?.toString() ?? ""}`;
  const firstRender = useRef(true);
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);

  // Intercept link clicks so we can show the bar *before* the new route
  // commits — Next streams in, but the user feels the response immediately.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      const el = (e.target as HTMLElement | null)?.closest("a");
      if (!el) return;
      const href = el.getAttribute("href");
      if (!href || href.startsWith("#") || el.target === "_blank") return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      // Same-origin only
      try {
        const url = new URL(href, window.location.href);
        if (url.origin !== window.location.origin) return;
        if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      } catch { return; }
      setVisible(true);
      setProgress(15);
    }
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true } as any);
  }, []);

  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    let cancelled = false;
    setVisible(true);
    setProgress(20);
    // Trickle up to 70%
    const t1 = setTimeout(() => !cancelled && setProgress(50), 100);
    const t2 = setTimeout(() => !cancelled && setProgress(70), 280);
    // Finish + fade
    const t3 = setTimeout(() => !cancelled && setProgress(100), 420);
    const t4 = setTimeout(() => { if (!cancelled) { setVisible(false); setProgress(0); } }, 700);
    return () => {
      cancelled = true;
      clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4);
    };
  }, [key]);

  return (
    <div
      aria-hidden
      style={{
        position: "fixed",
        top: 0, left: 0, right: 0,
        height: 2,
        zIndex: 9999,
        pointerEvents: "none",
        opacity: visible ? 1 : 0,
        transition: "opacity 250ms ease",
      }}
    >
      <div
        style={{
          height: "100%",
          width: `${progress}%`,
          background: "linear-gradient(90deg, rgb(99 102 241), rgb(139 92 246))",
          boxShadow: "0 0 8px rgb(99 102 241 / 0.6)",
          transition: "width 250ms ease",
        }}
      />
    </div>
  );
}
