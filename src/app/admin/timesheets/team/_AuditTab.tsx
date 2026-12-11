"use client";

/** Audit tab — the manager/admin lens over timesheet_steps.
 *  Left brain: per-person diary hygiene (lag between the day a note describes
 *  and when it was first written). Right brain: the cross-user event feed with
 *  every edit's field-level diff. Managers see their reports; admins everyone
 *  (enforced server-side). */
import { useMemo, useState } from "react";
import { Checkbox, Segmented, Select, Table, Tooltip } from "antd";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { timesheetApi, projectApi } from "@/lib/timesheets";
import { timeAgo, formatDateTime } from "@/lib/datetime";
import type { TimesheetAuditStep, TimesheetAuditStatsRow } from "@/lib/types";
import { STEP_LABELS, renderDiff, stepMaxLag, lagLevel } from "../_history";
import { SkeletonRows } from "@/components/ui";
import { EmptyState } from "@/components/EmptyState";

const CHIP_STEPS: Record<string, string[] | undefined> = {
  all: undefined,
  edits: ["edited", "force_edited"],
  decisions: ["submitted", "approved", "returned", "rejected", "reopened"],
  locks: ["locked", "unlocked"],
  reminders: ["reminded"],
};
type Quick = keyof typeof CHIP_STEPS;

export function AuditTab() {
  const [quick, setQuick] = useState<Quick>("all");
  const [personId, setPersonId] = useState<string | undefined>();
  const [backdatedOnly, setBackdatedOnly] = useState(false);

  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ["ts-audit-stats"],
    queryFn: () => timesheetApi.auditStats(60),
  });
  const { data: feed, isLoading: feedLoading } = useQuery({
    queryKey: ["ts-audit", quick, personId],
    queryFn: () => timesheetApi.audit({ user_id: personId, steps: CHIP_STEPS[quick], limit: 200 }),
  });
  const { data: projects } = useQuery({
    queryKey: ["projects"],
    queryFn: () => projectApi.list(),
    staleTime: 5 * 60_000,
  });
  const projectById = useMemo(() => new Map((projects || []).map((p) => [p.id, p])), [projects]);

  const people = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of stats || []) seen.set(r.user_id, r.user_name || r.user_id.slice(0, 8));
    for (const r of feed || []) if (!seen.has(r.user_id)) seen.set(r.user_id, r.user_name || r.user_id.slice(0, 8));
    return Array.from(seen, ([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [stats, feed]);

  const visible = useMemo(() => {
    const rows = feed || [];
    if (!backdatedOnly) return rows;
    return rows.filter((s) => lagLevel(stepMaxLag(s)) !== "ok");
  }, [feed, backdatedOnly]);

  return (
    <div className="space-y-4">
      {/* Diary hygiene — who keeps the diary honestly, at a glance */}
      <div className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="px-4 py-2.5 border-b border-line flex items-center justify-between">
          <span className="text-sm font-semibold text-ink">Diary hygiene</span>
          <span className="text-xs text-ink-2">last 60 days · lag = written vs the day described, in working days</span>
        </div>
        {statsLoading ? (
          <div className="p-4"><SkeletonRows rows={4} cols={6} /></div>
        ) : (stats || []).length === 0 ? (
          <EmptyState size="compact" title="No notes in the window" description="Once your team writes daily updates, their promptness shows up here." />
        ) : (
          <Table<TimesheetAuditStatsRow>
            rowKey="user_id" size="small" pagination={false}
            dataSource={stats}
            columns={[
              { title: "Person", dataIndex: "user_name", render: (n, r) => n || r.user_id.slice(0, 8) },
              { title: "Notes", dataIndex: "notes", width: 80, align: "right" as const,
                render: (n: number) => <span className="tabular-nums">{n}</span> },
              { title: "Same-day", dataIndex: "same_day_pct", width: 110, align: "right" as const,
                sorter: (a, b) => a.same_day_pct - b.same_day_pct,
                render: (v: number) => (
                  <span className={`tabular-nums font-medium ${v >= 80 ? "text-emerald-700 dark:text-emerald-400" : v >= 50 ? "text-ink" : "text-amber-600 dark:text-amber-400"}`}>{v}%</span>
                ) },
              { title: "Median lag", dataIndex: "median_lag", width: 110, align: "right" as const,
                sorter: (a, b) => a.median_lag - b.median_lag,
                render: (v: number) => <span className="tabular-nums">{v}d</span> },
              { title: "Late (3–7d)", dataIndex: "late", width: 110, align: "right" as const,
                render: (n: number) => n ? <span className="tabular-nums text-amber-600 dark:text-amber-400 font-medium">{n}</span> : <span className="text-ink-3">0</span> },
              { title: "Backdated (>7d)", dataIndex: "backdated", width: 130, align: "right" as const,
                sorter: (a, b) => a.backdated - b.backdated,
                render: (n: number) => n ? <span className="tabular-nums text-red-600 dark:text-red-400 font-medium">{n}</span> : <span className="text-ink-3">0</span> },
            ]}
          />
        )}
      </div>

      {/* Event feed */}
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          value={quick}
          onChange={(v) => setQuick(v as Quick)}
          options={(Object.keys(CHIP_STEPS) as Quick[]).map((key) => ({
            value: key,
            label: key === "all" ? "All" : key[0].toUpperCase() + key.slice(1),
          }))}
        />
        {/* A boolean narrowing, not one of a set — a checkbox says that, where
            a pill in the same row read as another mutually-exclusive option. */}
        <Checkbox
          checked={backdatedOnly}
          onChange={(e) => setBackdatedOnly(e.target.checked)}
        >
          <span className="text-xs text-ink-2">Late / backdated only</span>
        </Checkbox>
        <span className="flex-1" />
        <Select
          allowClear showSearch optionFilterProp="label"
          placeholder="Everyone" style={{ minWidth: 200 }}
          value={personId} onChange={setPersonId}
          options={people}
        />
      </div>

      <div className="rounded-xl border border-line bg-surface overflow-hidden">
        {feedLoading ? (
          <div className="p-4"><SkeletonRows rows={8} cols={4} /></div>
        ) : visible.length === 0 ? (
          <EmptyState title="Nothing to show" description="No events match these filters." />
        ) : (
          <div className="divide-y divide-line">
            {visible.map((s: TimesheetAuditStep) => {
              const lag = stepMaxLag(s);
              const level = lagLevel(lag);
              return (
                <div key={s.id} className="px-4 py-2.5 text-sm">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-ink">{s.user_name || s.user_id.slice(0, 8)}</span>
                    <span className="text-ink-2">· {STEP_LABELS[s.step] || s.step.replace(/_/g, " ")}</span>
                    <span className="text-xs text-ink-3">week of {dayjs(s.period_start).format("MMM D")}</span>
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
        )}
      </div>
    </div>
  );
}
