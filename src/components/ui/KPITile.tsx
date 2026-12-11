"use client";

import type { ReactNode } from "react";
import Link from "next/link";

export interface KPITileProps {
  label: string;
  value: ReactNode;
  delta?: { value: number; suffix?: string; positiveIsGood?: boolean };
  hint?: string;
  icon?: ReactNode;
  accent?: "indigo" | "green" | "amber" | "red" | "sky" | "violet" | "neutral";
  loading?: boolean;
  /** Makes the whole tile a link to the list the number came from. */
  href?: string;
  /** Colours the number itself — for a figure that carries its own meaning
   *  (client-selected is green) rather than taking the tile's accent. */
  valueTone?: "default" | "green" | "amber" | "red";
}

const ACCENT: Record<NonNullable<KPITileProps["accent"]>, string> = {
  // Light: a soft tinted gradient onto white. Dark: the same hue as a faint
  // wash over the surface — the tile keeps its family colour on both grounds.
  indigo: "from-indigo-50 to-white text-indigo-600 dark:text-indigo-400 dark:from-indigo-900/30 dark:to-surface dark:text-indigo-300",
  green:  "from-emerald-50 to-white text-emerald-600 dark:text-emerald-400 dark:from-emerald-900/30 dark:to-surface dark:text-emerald-300",
  amber:  "from-amber-50 to-white text-amber-600 dark:text-amber-400 dark:from-amber-900/30 dark:to-surface dark:text-amber-300",
  red:    "from-red-50 to-white text-red-600 dark:text-red-400 dark:from-red-900/30 dark:to-surface dark:text-red-300",
  sky:    "from-sky-50 to-white text-sky-600 dark:text-sky-400 dark:from-sky-900/30 dark:to-surface dark:text-sky-300",
  violet: "from-violet-50 to-white text-violet-600 dark:text-violet-400 dark:from-violet-900/30 dark:to-surface dark:text-violet-300",
  neutral:"from-gray-50 to-white text-ink-2 dark:from-surface-2 dark:to-surface dark:text-ink-2",
};

const VALUE_TONE: Record<NonNullable<KPITileProps["valueTone"]>, string> = {
  default: "text-ink",
  green:   "text-emerald-600 dark:text-emerald-400",
  amber:   "text-amber-600 dark:text-amber-400",
  red:     "text-red-600 dark:text-red-400",
};

export function KPITile({
  label, value, delta, hint, icon, accent = "indigo", loading, href,
  valueTone = "default",
}: KPITileProps) {
  const positiveIsGood = delta?.positiveIsGood ?? true;
  const deltaTone =
    delta == null
      ? ""
      : (delta.value >= 0) === positiveIsGood
        ? "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/25 dark:text-emerald-300 dark:bg-emerald-900/40"
        : "text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/25 dark:text-red-300 dark:bg-red-900/40";
  const body = (
    <div
      className={`relative overflow-hidden rounded-xl border border-line bg-gradient-to-br ${ACCENT[accent]} p-4 ${
        href ? "transition-shadow hover:shadow-md" : ""
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-wide font-medium text-ink-2">{label}</span>
        {icon && <span className="opacity-60">{icon}</span>}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        {loading ? (
          <span className="skeleton h-7 w-20 inline-block" />
        ) : (
          // tabular-nums so a row of tiles keeps its digits in column.
          <span className={`text-2xl font-semibold tabular-nums ${VALUE_TONE[valueTone]}`}>{value}</span>
        )}
        {delta && (
          <span className={`text-[11px] px-1.5 py-0.5 rounded-full font-medium ${deltaTone}`}>
            {delta.value >= 0 ? "+" : ""}{delta.value}{delta.suffix ?? "%"}
          </span>
        )}
      </div>
      {hint && <p className="mt-1 text-xs text-ink-2">{hint}</p>}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}
