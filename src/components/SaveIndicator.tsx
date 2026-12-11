"use client";

import { CheckCircleFilled, LoadingOutlined, ExclamationCircleFilled, CloudUploadOutlined } from "@ant-design/icons";
import { Tooltip } from "antd";
import type { SaveStatus } from "@/hooks/useDebouncedSave";

interface Props {
  status: SaveStatus;
  error?: string | null;
  lastSavedAt?: number | null;
  /** `pill` (default) is the prominent, always-legible chip used next to the
   *  editor. `subtle` keeps the older muted text for dense toolbars. */
  variant?: "pill" | "subtle";
  className?: string;
}

function relTime(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return `${h}h ago`;
}

/** Autosave state, readable at a glance.
 *
 *  Users kept asking "did that save?", so every state is now an explicit,
 *  colour-coded chip — including the resting state, which used to render a
 *  grey "Saved" or (before any save) nothing at all. Silence reads as
 *  "nothing happened", which is exactly the confusion we're removing. */
export function SaveIndicator({ status, error, lastSavedAt, variant = "pill", className = "" }: Props) {
  const pill = variant === "pill";
  const base = pill
    ? `inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${className}`
    : `inline-flex items-center gap-1 text-xs ${className}`;

  if (status === "saving") {
    return (
      <span className={pill ? `${base} border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-900/25 text-indigo-700 dark:text-indigo-400` : `${base} text-indigo-600 dark:text-indigo-400`}>
        <LoadingOutlined spin /> Saving…
      </span>
    );
  }

  if (status === "error") {
    return (
      <Tooltip title={error || "Save failed — your text is kept and will retry."}>
        <span
          role="alert"
          className={pill ? `${base} border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/25 text-red-700 dark:text-red-400` : `${base} text-red-600 dark:text-red-400`}
        >
          <ExclamationCircleFilled /> Not saved — retrying
        </span>
      </Tooltip>
    );
  }

  if (status === "dirty") {
    return (
      <span className={pill ? `${base} border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400` : `${base} text-amber-600 dark:text-amber-400`}>
        <CloudUploadOutlined /> Unsaved changes…
      </span>
    );
  }

  // "saved" (flash) and "idle" after a successful save both say saved — the
  // difference is only how recent, so the wording stays stable and calm.
  if (status === "saved" || lastSavedAt) {
    return (
      <Tooltip title={lastSavedAt ? `Last saved ${relTime(lastSavedAt)}` : undefined}>
        <span className={pill ? `${base} border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/25 text-emerald-700 dark:text-emerald-400` : `${base} text-emerald-600 dark:text-emerald-400`}>
          <CheckCircleFilled /> Saved
        </span>
      </Tooltip>
    );
  }

  // Nothing typed yet this session: say the rule up front rather than
  // rendering an empty space.
  return (
    <span className={pill ? `${base} border-line bg-surface-2 text-ink-2` : `${base} text-ink-3`}>
      <CloudUploadOutlined /> Saves automatically
    </span>
  );
}
