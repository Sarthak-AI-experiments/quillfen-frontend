"use client";

/** The kit progress bar (2026-08-31). One colour vocabulary everywhere:
 *  emerald = complete/healthy · indigo = in progress · amber = attention ·
 *  red = critical/over. The MEANING each bar measures stays the caller's;
 *  only the rendering and the grammar are shared. Always a real progressbar
 *  role — the hand-rolled divs this replaces were invisible to screen
 *  readers. */

export type ProgressTone = "complete" | "progress" | "attention" | "critical";

const TONE_BG: Record<ProgressTone, string> = {
  complete: "bg-emerald-500",
  progress: "bg-indigo-500",
  attention: "bg-amber-500",
  critical: "bg-red-500",
};

export interface ProgressBarProps {
  /** 0–100; values outside are clamped. */
  pct: number;
  tone?: ProgressTone;
  /** sm = 4px (table cells) · md = 6px (standalone). */
  size?: "sm" | "md";
  /** Fixed width; omit for flex-fluid (fills the parent). */
  width?: number;
  /** Optional text after the bar, e.g. "4.5 / 5d" — tabular, quiet. */
  label?: string;
  /** A caller-owned colour (pipeline stage, leave type) instead of a tone. */
  color?: string;
  /** Track override, e.g. "bg-white/20" on a coloured hero. */
  trackClassName?: string;
  ariaLabel?: string;
  className?: string;
}

export function ProgressBar({
  pct, tone = "progress", size = "md", width, label, ariaLabel, className = "", color, trackClassName = "bg-ink/10",
}: ProgressBarProps) {
  // NaN/undefined from an unfinished fetch must not paint 'NaN%'; a small non-zero value still shows a sliver.
  const safe = Number.isFinite(pct) ? pct : 0;
  const clamped = Math.max(0, Math.min(100, safe));
  const fill = clamped > 0 && clamped < 2 ? 2 : clamped;
  return (
    <span className={`inline-flex items-center gap-2 ${width ? "" : "w-full"} ${className}`}>
      <span
        role="progressbar"
        aria-valuenow={Math.round(clamped)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={ariaLabel || label}
        className={`${size === "sm" ? "h-1" : "h-1.5"} rounded-full ${trackClassName} overflow-hidden inline-block ${width ? "" : "flex-1"}`}
        style={width ? { width } : undefined}
      >
        <span
          className={`block h-full rounded-full transition-all duration-300 ease-out ${color ? "" : TONE_BG[tone]}`}
          style={{ width: `${fill}%`, ...(color ? { background: color } : {}) }}
        />
      </span>
      {label && <span className="text-xs text-ink-2 tabular-nums shrink-0">{label}</span>}
    </span>
  );
}

/** The shared severity read for "amount vs expected" bars. */
export function fractionTone(amount: number, expected: number): ProgressTone {
  if (expected <= 0) return "progress";
  if (amount > expected + 0.01) return "critical";
  if (amount >= expected - 0.01) return "complete";
  if (amount < expected * 0.5) return "critical";
  return "attention";
}
