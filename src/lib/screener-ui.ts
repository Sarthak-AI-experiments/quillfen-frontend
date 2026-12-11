/**
 * Design tokens + shared helpers for the AI screener's CUSTOM-STYLED public
 * surfaces (/screen, /report). Admin surfaces use antd + the app kit instead.
 *
 * Single source of truth — no component may invent a color, radius or shadow.
 * Brand accent is the product's indigo (Providers.tsx colorPrimary), so the
 * candidate and the client see the same product the recruiter uses.
 */

export const FONT =
  `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", Arial, sans-serif`;

export const T = {
  // brand
  accent: "#4f46e5",          // indigo-600 — the product's actual primary
  accentSoft: "#eef2ff",      // indigo-50
  accentHover: "#4338ca",     // indigo-700

  // light surfaces (/report, light phases of /screen)
  bg: "#f9fafb",
  surface: "#ffffff",
  border: "#e5e7eb",
  text: "#111827",
  textMuted: "#6b7280",
  textFaint: "#9ca3af",       // decorative only — never for meaningful copy

  // dark surfaces (call + coding shell)
  dark: {
    bg0: "#09090b",
    bg1: "#18181b",
    surface: "rgba(24,24,27,.78)",
    border: "rgba(255,255,255,.08)",
    text: "#fafafa",
    textMuted: "#a1a1aa",
    textFaint: "#71717a",     // decorative only on dark
    accent: "#818cf8",        // indigo-400 — the dark-mode read of the brand
  },

  // semantics (match globals.css)
  success: "#16a34a", successSoft: "#dcfce7",
  warning: "#d97706", warningSoft: "#fef3c7",
  danger: "#dc2626",  dangerSoft: "#fee2e2",

  radius: { md: 12, lg: 18, pill: 999 },
  shadow: {
    sm: "0 1px 2px rgba(15,23,42,.06)",
    md: "0 8px 24px rgba(15,23,42,.10)",
    lg: "0 20px 48px rgba(15,23,42,.16)",
  },
  focusRing: "0 0 0 3px rgba(79,70,229,.25)",
} as const;

/** One severity triple for the whole product (mirrors admin scoreTone). */
export function severityColor(score: number | null | undefined, max = 10): string {
  if (score == null) return T.textFaint;
  const v = (score / max) * 10;
  return v >= 7 ? "#10b981" : v >= 4 ? "#f59e0b" : "#ef4444";
}

export const REC_LABELS: Record<string, string> = {
  proceed: "Proceed", hold: "Hold", reject: "Reject", inconclusive: "Inconclusive",
};

export const COMPETENCY_LABELS: Record<string, string> = {
  technical_depth: "Technical depth",
  problem_solving: "Problem solving",
  system_design: "System design",
  code_quality: "Code quality",
  communication: "Communication",
  ownership: "Ownership",
};

/** "Top N%" from a percentile; guards the percentile-0 → "Top 100%" artifact. */
export function topPercentLabel(percentile: number | null | undefined): string | null {
  if (percentile == null) return null;
  return `Top ${Math.max(1, 100 - percentile)}%`;
}
