"use client";

/** My History — the employee's own cross-week ledger: every edit (with the
 *  field-level diff), submission, decision and lock across all their weeks.
 *  Backdated edits carry a chip; nothing here is hidden from the user — it's
 *  their record. */
import { useMemo, useState } from "react";
import { Segmented, Tooltip } from "antd";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { SkeletonRows } from "@/components/ui";
import { EmptyState } from "@/components/EmptyState";
import { useRequirePermission } from "@/lib/permissions";
import { timesheetApi, projectApi } from "@/lib/timesheets";
import { timeAgo, formatDateTime } from "@/lib/datetime";
import type { TimesheetHistoryStep } from "@/lib/types";
import { STEP_LABELS, renderDiff, stepMaxLag, lagLevel } from "../_history";

const DECISION_STEPS = new Set(["submitted", "approved", "returned", "rejected", "reopened", "locked", "unlocked"]);
type Quick = "all" | "edits" | "decisions";

export default function MyTimesheetHistoryPage() {
  useRequirePermission("timesheets", "view");
  const [quick, setQuick] = useState<Quick>("all");

  const { data: rows, isLoading } = useQuery({
    queryKey: ["my-ts-history"],
    queryFn: () => timesheetApi.myHistory(300),
  });
  const { data: projects } = useQuery({
    queryKey: ["projects"],
    queryFn: () => projectApi.list(),
    staleTime: 5 * 60_000,
  });
  const projectById = useMemo(() => new Map((projects || []).map((p) => [p.id, p])), [projects]);

  const visible = useMemo(() => {
    const all = rows || [];
    if (quick === "edits") return all.filter((s) => s.step === "edited" || s.step === "force_edited");
    if (quick === "decisions") return all.filter((s) => DECISION_STEPS.has(s.step));
    return all;
  }, [rows, quick]);

  // Group by week, keeping the newest-first order from the API.
  const groups = useMemo(() => {
    const out: { period_start: string; steps: TimesheetHistoryStep[] }[] = [];
    for (const s of visible) {
      const last = out[out.length - 1];
      if (last && last.period_start === s.period_start) last.steps.push(s);
      else out.push({ period_start: s.period_start, steps: [s] });
    }
    return out;
  }, [visible]);

  const editCount = (rows || []).filter((s) => s.step === "edited" || s.step === "force_edited").length;
  const decisionCount = (rows || []).filter((s) => DECISION_STEPS.has(s.step)).length;

  return (
    <div>
      {/* No page H1 (Satish, 2026-08-28) — the header pill names the page and
          the All/Edits/Decisions chips say what it holds. */}
      <div className="p-4 md:p-6 max-w-3xl">
        <div className="mb-3">
          <Segmented
            value={quick}
            onChange={(v) => setQuick(v as typeof quick)}
            options={[
              { value: "all", label: `All ${(rows || []).length}` },
              { value: "edits", label: `Edits ${editCount}` },
              { value: "decisions", label: `Decisions ${decisionCount}` },
            ]}
          />
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-line bg-surface p-4"><SkeletonRows rows={8} cols={3} /></div>
        ) : groups.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface">
            <EmptyState
              title="No history yet"
              description="Write a daily update or submit a week and every action will be recorded here."
            />
          </div>
        ) : (
          <div className="space-y-4">
            {groups.map((g, gi) => (
              <div key={`${g.period_start}-${gi}`} className="rounded-xl border border-line bg-surface overflow-hidden">
                <div className="px-4 py-2.5 border-b border-line flex items-center justify-between">
                  <span className="text-sm font-semibold text-ink">
                    Week of {dayjs(g.period_start).format("MMM D, YYYY")}
                  </span>
                  <span className="text-xs text-ink-2 tabular-nums">{g.steps.length} event{g.steps.length === 1 ? "" : "s"}</span>
                </div>
                <div className="divide-y divide-line">
                  {g.steps.map((s) => {
                    const lag = stepMaxLag(s);
                    const level = lagLevel(lag);
                    return (
                      <div key={s.id} className="px-4 py-2.5 text-sm">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-ink">{STEP_LABELS[s.step] || s.step.replace(/_/g, " ")}</span>
                          {level !== "ok" && (
                            <span className={`inline-flex items-center rounded-full border px-1.5 text-[10px] font-medium ${
                              level === "backdated" ? "bg-red-50 dark:bg-red-900/25 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800" : "bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                            }`}>
                              {level === "backdated" ? "backdated" : "late"} · {lag}d
                            </span>
                          )}
                          <span className="flex-1" />
                          <span className="text-xs text-ink-2 whitespace-nowrap">
                            {s.actor_name ? `${s.actor_name} · ` : ""}
                            <Tooltip title={formatDateTime(s.created_at)}>{timeAgo(s.created_at)}</Tooltip>
                          </span>
                        </div>
                        {s.note && <div className="text-ink mt-0.5">{s.note}</div>}
                        {renderDiff((s.diff || {}) as Record<string, unknown>, projectById)}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
