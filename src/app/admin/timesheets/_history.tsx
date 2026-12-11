"use client";

/** Shared timesheet history rendering + lateness ("lag") helpers.
 *
 *  Lag = when a note was written − the working day it describes, in working
 *  days. ≤2 = on time (no marker) · 3–7 = late · >7 = backdated. Used by the
 *  employee page, the team drawer, and the My History page so all three tell
 *  the same story.
 */
import dayjs from "dayjs";
import { Tooltip } from "antd";
import type { Project } from "@/lib/types";

/** Dot colour per step — approvals green, anything sent back amber/red.
 *  Shared by every history Timeline so a verdict reads the same everywhere. */
export const STEP_TONE: Record<string, string> = {
  approved: "green", submitted: "blue",
  returned: "orange", unlocked: "orange", reopened: "orange",
  rejected: "red",
};

export const STEP_LABELS: Record<string, string> = {
  created: "Created",
  edited: "Edited",
  submitted: "Submitted",
  returned: "Returned",
  approved: "Approved",
  rejected: "Rejected",
  reopened: "Reopened",
  force_edited: "Edited by admin",
  unlocked: "Unlocked",
  locked: "Locked",
  reminded: "Reminded to submit",
  feedback_added: "Reviewer feedback added",
  feedback_edited: "Reviewer feedback edited",
};

type EntryShape = {
  date?: string;
  note?: string | null;
  hours?: number;
  billable?: boolean;
  project_id?: string;
  custom_fields?: Record<string, unknown>;
};

const FIELD_LABELS: Record<string, string> = {
  hours: "Hours",
  note: "Note",
  billable: "Billable",
  date: "Date",
  project_id: "Project",
  custom_fields: "Custom fields",
};

function formatValue(field: string, value: unknown, projectById: Map<string, Project>): string {
  if (value === null || value === undefined || value === "") return "—";
  if (field === "project_id" && typeof value === "string") {
    const p = projectById.get(value);
    return p ? `${p.name} (${p.code})` : value.slice(0, 8);
  }
  if (field === "date" && typeof value === "string") {
    return dayjs(value).format("MMM D, YYYY");
  }
  if (field === "billable") return value ? "Yes" : "No";
  if (field === "custom_fields") {
    const obj = (value as Record<string, unknown>) || {};
    const keys = Object.keys(obj);
    return keys.length === 0 ? "—" : keys.map((k) => `${k}: ${String(obj[k])}`).join(", ");
  }
  return String(value);
}

function describeEntry(e: EntryShape, projectById: Map<string, Project>): string {
  const parts: string[] = [];
  if (e.project_id) parts.push(formatValue("project_id", e.project_id, projectById));
  if (e.date) parts.push(formatValue("date", e.date, projectById));
  if (typeof e.hours === "number") parts.push(`${e.hours}h`);
  return parts.join(" • ");
}

export function renderDiff(diff: Record<string, unknown>, projectById: Map<string, Project>) {
  const added = (diff.added as EntryShape[] | undefined) || [];
  const removed = (diff.removed as EntryShape[] | undefined) || [];
  const changedKeys = Object.keys(diff).filter((k) => k !== "added" && k !== "removed");

  if (added.length === 0 && removed.length === 0 && changedKeys.length === 0) return null;

  return (
    <div className="mt-1 space-y-1 text-[12px]">
      {added.map((e, i) => (
        <div key={`a${i}`} className="text-green-700 dark:text-green-400">
          + Added {describeEntry(e, projectById)}
          {e.note ? ` — "${e.note}"` : ""}
        </div>
      ))}
      {removed.map((e, i) => (
        <div key={`r${i}`} className="text-red-700 dark:text-red-400">
          − Removed {describeEntry(e, projectById)}
          {e.note ? ` — "${e.note}"` : ""}
        </div>
      ))}
      {changedKeys.map((entryId) => {
        const fields = diff[entryId] as Record<string, { before: unknown; after: unknown }>;
        return (
          <div key={entryId} className="text-ink">
            <div className="text-ink-2">Entry {entryId.slice(0, 8)}</div>
            {Object.entries(fields).map(([field, ba]) => (
              <div key={field} className="ml-3">
                {FIELD_LABELS[field] || field}:{" "}
                <span className="text-red-700 dark:text-red-400 line-through">
                  {formatValue(field, ba.before, projectById)}
                </span>{" "}
                →{" "}
                <span className="text-green-700 dark:text-green-400">
                  {formatValue(field, ba.after, projectById)}
                </span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/* ─── Lag (lateness) helpers ─────────────────────────────────────────── */

/** Working days (Mon–Fri) strictly after `dayISO`, up to and including the
 *  calendar day of `writtenAt`. 0 = same day or earlier. */
export function workingDaysLate(dayISO: string, writtenAt: string): number {
  const day = dayjs(dayISO).startOf("day");
  const written = dayjs(writtenAt).startOf("day");
  if (!day.isValid() || !written.isValid() || !written.isAfter(day)) return 0;
  let n = 0;
  let d = day.add(1, "day");
  while (d.isBefore(written) || d.isSame(written, "day")) {
    const wd = d.day();
    if (wd !== 0 && wd !== 6) n++;
    d = d.add(1, "day");
  }
  return n;
}

export function lagLevel(n: number): "ok" | "late" | "backdated" {
  return n <= 2 ? "ok" : n <= 7 ? "late" : "backdated";
}

/** Small chip for a note written well after the day it describes. Renders
 *  nothing when the note is on time. */
export function LagChip({ date, writtenAt }: { date: string; writtenAt?: string | null }) {
  if (!writtenAt) return null;
  const n = workingDaysLate(date, writtenAt);
  const level = lagLevel(n);
  if (level === "ok") return null;
  const cls = level === "backdated"
    ? "bg-red-50 dark:bg-red-900/25 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800"
    : "bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800";
  return (
    <Tooltip title={`Describes ${dayjs(date).format("ddd, MMM D")} · written ${dayjs(writtenAt).format("ddd, MMM D")}`}>
      <span className={`inline-flex items-center self-center rounded-full border px-1.5 text-[10px] font-medium whitespace-nowrap ${cls}`}>
        {level === "backdated" ? "backdated" : "late"} · {n}d
      </span>
    </Tooltip>
  );
}

/** Worst lag an edit step carries: how far in the past were the days it
 *  touched (added/removed entries carry their date; field-only changes may
 *  not, so this is a best-effort floor, never an overcount). */
export function stepMaxLag(step: { step: string; diff: Record<string, unknown>; created_at: string }): number {
  if (step.step !== "edited" && step.step !== "force_edited") return 0;
  let max = 0;
  const scan = (e?: { date?: string }) => {
    if (e?.date) max = Math.max(max, workingDaysLate(e.date, step.created_at));
  };
  const diff = step.diff || {};
  ((diff.added as { date?: string }[]) || []).forEach(scan);
  ((diff.removed as { date?: string }[]) || []).forEach(scan);
  return max;
}
