"use client";

/**
 * Screener status vocabulary — shared by the list page, the drawer and the
 * report page so a status never reads differently in two places.
 */
import type { ReactNode } from "react";

export type Tone = "success" | "warning" | "danger" | "info" | "neutral" | "primary";
export const TONE_CLASS: Record<Tone, string> = {
  success: "bg-green-50 dark:bg-green-900/25 text-green-700 dark:text-green-400 ring-green-600/20",
  warning: "bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400 ring-amber-600/20",
  danger:  "bg-red-50 dark:bg-red-900/25 text-red-700 dark:text-red-400 ring-red-600/20",
  info:    "bg-sky-50 dark:bg-sky-900/25 text-sky-700 dark:text-sky-400 ring-sky-600/20",
  primary: "bg-indigo-50 dark:bg-indigo-900/25 text-indigo-700 dark:text-indigo-400 ring-indigo-600/20",
  neutral: "bg-surface-2 text-ink-2 ring-gray-500/20",
};
export const STATUS_PILL: Record<string, { label: string; tone: Tone }> = {
  draft:        { label: "Draft",        tone: "neutral" },
  invited:      { label: "Invited",      tone: "info" },
  in_progress:  { label: "Live now",     tone: "primary" },
  // in_progress whose socket went quiet (>10 min): candidate dropped, may resume
  parked:       { label: "Parked",       tone: "warning" },
  completed:    { label: "Completed",    tone: "success" },
  inconclusive: { label: "Inconclusive", tone: "warning" },
  expired:      { label: "Expired",      tone: "neutral" },
  abandoned:    { label: "Abandoned",    tone: "neutral" },
  cancelled:    { label: "Cancelled",    tone: "danger" },
};
export const REC_TONE: Record<string, Tone> = {
  proceed: "success", hold: "warning", reject: "danger", inconclusive: "neutral",
};

export function Pill({ tone, icon, children }: { tone: Tone; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-medium uppercase tracking-wide ring-1 ring-inset whitespace-nowrap text-[11px] px-2 py-0.5 ${TONE_CLASS[tone]}`}>
      {icon}
      {children}
    </span>
  );
}

/** Same math the server uses to derive the time cap from the question count. */
export const derivedMinutes = (questions: number) => Math.min(50, 10 + 3 * questions);
