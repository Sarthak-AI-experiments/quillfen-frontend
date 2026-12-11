"use client";

/**
 * Light | Dark | Auto. Auto follows the team's clock, not the OS: dark from
 * 19:00 to 07:00 IST (Asia/Kolkata), evaluated on load, every minute, and on
 * tab focus so the switch happens live at the boundary. The preference is a
 * person's, stored server-side and mirrored in localStorage — the inline
 * script in app/layout.tsx reads the mirror before hydration, so there is no
 * white flash.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";

export type ThemePref = "light" | "dark" | "auto";
const KEY = "app.theme";
export const DARK_FROM_IST = 19;   // 7 pm
export const DARK_UNTIL_IST = 7;   // 7 am

export function istHour(d = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(d));
}
export function isDarkNowIST(d = new Date()): boolean {
  const h = istHour(d);
  return h >= DARK_FROM_IST || h < DARK_UNTIL_IST;
}
export function resolve(pref: ThemePref): "light" | "dark" {
  return pref === "auto" ? (isDarkNowIST() ? "dark" : "light") : pref;
}

const Ctx = createContext<{ pref: ThemePref; effective: "light" | "dark"; setPref: (p: ThemePref) => void }>({
  pref: "auto", effective: "light", setPref: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(() => {
    if (typeof window === "undefined") return "auto";
    try {
      const v = window.localStorage.getItem(KEY);
      // No stored choice → Auto (the default since the sweep completed).
      return v === "dark" || v === "auto" || v === "light" ? v : "auto";
    } catch { return "auto"; }
  });
  const [tick, setTick] = useState(0);
  const effective = useMemo(() => resolve(pref), [pref, tick]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Apply to <html>; the pre-hydration script did the first paint already.
  useEffect(() => {
    document.documentElement.classList.toggle("dark", effective === "dark");
  }, [effective]);

  // Auto re-evaluates on a minute clock and when the tab comes back.
  useEffect(() => {
    if (pref !== "auto") return;
    const id = window.setInterval(() => setTick((t) => t + 1), 60_000);
    const onFocus = () => setTick((t) => t + 1);
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(id); window.removeEventListener("focus", onFocus); };
  }, [pref]);

  // Server is the source of truth once we know it; localStorage is the mirror.
  useEffect(() => {
    api.get<{ theme_pref?: ThemePref }>("/auth/me")
      .then((me) => {
        const v = me.theme_pref;
        if (v === "dark" || v === "auto" || v === "light") {
          setPrefState(v);
          try { window.localStorage.setItem(KEY, v); } catch { /* private mode */ }
        }
      })
      .catch(() => { /* not signed in — keep the mirror */ });
  }, []);

  const setPref = useCallback((p: ThemePref) => {
    setPrefState(p);
    try { window.localStorage.setItem(KEY, p); } catch { /* private mode */ }
    api.patch("/auth/me/theme", { theme_pref: p }).catch(() => { /* mirror still applied */ });
  }, []);

  return <Ctx.Provider value={{ pref, effective, setPref }}>{children}</Ctx.Provider>;
}

export const useTheme = () => useContext(Ctx);
