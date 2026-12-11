"use client";

import type { ReactNode } from "react";

type Domain =
  | "leave"
  | "timesheet"
  | "onboarding"
  | "jd"
  | "cadence"
  | "task"
  | "project"
  | "lms"
  | "generic";

type Tone = "success" | "warning" | "danger" | "info" | "neutral" | "primary";

const TONE_CLASS: Record<Tone, string> = {
  success: "bg-green-50 dark:bg-green-900/25 text-green-700 dark:text-green-400 ring-green-600/20",
  warning: "bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400 ring-amber-600/20",
  danger:  "bg-red-50 dark:bg-red-900/25 text-red-700 dark:text-red-400 ring-red-600/20",
  info:    "bg-sky-50 dark:bg-sky-900/25 text-sky-700 dark:text-sky-400 ring-sky-600/20",
  primary: "bg-indigo-50 dark:bg-indigo-900/25 text-indigo-700 dark:text-indigo-400 ring-indigo-600/20",
  neutral: "bg-surface-2 text-ink-2 ring-gray-500/20",
};

const MAP: Record<Domain, Record<string, Tone>> = {
  leave: {
    pending: "warning", approved: "success", rejected: "danger",
    cancelled: "neutral", auto_approved: "success",
  },
  timesheet: {
    draft: "neutral", submitted: "info", returned: "warning",
    approved: "success", rejected: "danger", reopened: "warning",
    locked: "neutral", short: "warning", over: "danger",
  },
  onboarding: {
    invited: "info", started: "info", in_progress: "info",
    docs_submitted: "primary", bgv: "warning", joined: "success",
    cancelled: "danger", expired: "neutral",
  },
  jd: {
    open: "success", on_hold: "warning", closed: "neutral",
    draft: "neutral", sourced: "info", screened: "info",
    interview: "primary", offered: "warning", joined: "success", rejected: "danger",
  },
  cadence: {
    active: "success", paused: "warning", completed: "neutral",
    cancelled: "danger", archived: "neutral",
  },
  task: {
    todo: "neutral", in_progress: "info", blocked: "danger",
    done: "success", cancelled: "neutral",
  },
  project: {
    active: "success", on_hold: "warning", archived: "neutral", completed: "info",
  },
  lms: {
    not_started: "neutral", in_progress: "info",
    completed: "success", failed: "danger",
  },
  generic: {},
};

export interface StatusChipProps {
  status: string | null | undefined;
  domain?: Domain;
  tone?: Tone;
  icon?: ReactNode;
  size?: "sm" | "md";
  className?: string;
}

export function StatusChip({
  status, domain = "generic", tone, icon, size = "sm", className,
}: StatusChipProps) {
  if (!status) return null;
  const key = String(status).toLowerCase().replace(/\s+/g, "_");
  const resolvedTone: Tone = tone ?? MAP[domain]?.[key] ?? "neutral";
  // Display overrides — the stored value stays, only the word changes, so
  // the chip matches the action verb (a requirement you "Close" reads
  // "closed", not "cancelled").
  const DISPLAY: Record<string, Record<string, string>> = {
    jd: { cancelled: "closed" },
  };
  const label = DISPLAY[domain]?.[key] ?? String(status).replace(/_/g, " ");
  const sizeClass = size === "md"
    ? "text-xs px-2.5 py-1"
    : "text-[11px] px-2 py-0.5";
  return (
    <span
      className={[
        "inline-flex items-center gap-1 rounded-full font-medium uppercase tracking-wide ring-1 ring-inset whitespace-nowrap",
        TONE_CLASS[resolvedTone],
        sizeClass,
        className ?? "",
      ].join(" ")}
    >
      {icon}
      {label}
    </span>
  );
}
