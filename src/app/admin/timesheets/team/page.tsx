"use client";

/**
 * Manager review: filterable team timesheets + bulk approve/reject/return,
 * with a drill-in drawer (inline day review, Approve & next, reopen).
 */
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  App, Badge, Button, DatePicker, Drawer, Input, Modal, Segmented, Select, Spin, Table, Tabs, Tag, Timeline, Tooltip,
} from "antd";
import {
  CheckOutlined, CloseOutlined, RollbackOutlined, DownloadOutlined, UndoOutlined,
  InfoCircleOutlined, LeftOutlined, RightOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import dayjs from "dayjs";
import { EXPECTED_WEEK_HOURS, timesheetApi, projectApi } from "@/lib/timesheets";
import { leaveApi } from "@/lib/leave";
import { api } from "@/lib/api";
import { usePermissions, useRequirePermission } from "@/lib/permissions";
import { startTour } from "@/lib/tours";
import { timesheetsManagerTour } from "@/lib/tours/timesheets-manager";
import type { Timesheet, TimesheetStatus, TimesheetStep, UserRow } from "@/lib/types";
import { ProgressBar, Avatar, StatusChip, SkeletonRows } from "@/components/ui";
import { EmptyState } from "@/components/EmptyState";
import { timeAgo, formatDateTime } from "@/lib/datetime";
import { STEP_LABELS, STEP_TONE, renderDiff, LagChip } from "../_history";
import { AuditTab } from "./_AuditTab";
import { MonthSummary } from "@/components/timesheets/MonthSummary";

const ALL_STATUSES: TimesheetStatus[] = ["draft", "submitted", "returned", "approved", "rejected"];

type DecideAction = "approve" | "reject" | "return";

/** Relative age with a consistent unit ladder — "14h ago", "15d ago" —
 *  so old submissions read as urgency, not as a calendar date. */
function relAge(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days >= 1) return `${days}d ago`;
  return timeAgo(iso);
}

export default function TeamTimesheetsPage() {
  return (
    <Suspense
      // Same shape as this route's loading.tsx — swapping the skeleton for a
      // centred spinner mid-load was a visible downgrade and a layout jump.
      fallback={<div className="p-6"><SkeletonRows rows={10} cols={6} /></div>}
    >
      <TeamTimesheetsInner />
    </Suspense>
  );
}

function TeamTimesheetsInner() {
  useRequirePermission("timesheets", "view", "team");
  const { can } = usePermissions();
  // Deciding (approve/return/reject/reopen) needs edit rights at team scope —
  // a view-only manager gets a read-only list. The backend enforces regardless.
  const canDecide = can("timesheets", "edit", "team");
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname() || "/admin/timesheets/team";

  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  // Review queue (approve/return weeks) vs the daily-updates feed (the
  // Google Chat habit, in-app). Email deep links (?open=) land on the queue.
  const [tab, setTab] = useState<"queue" | "daily" | "audit">("queue");
  // Deep link from emails / the bell: ?open=<timesheet id> opens the drawer.
  const searchParams = useSearchParams();
  useEffect(() => {
    const open = searchParams.get("open");
    if (open) setDrawerId(open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [statusFilter, setStatusFilter] = useState<TimesheetStatus[]>(["submitted"]);
  const [employeeFilter, setEmployeeFilter] = useState<string | undefined>(undefined);
  const [monthFilter, setMonthFilter] = useState<dayjs.Dayjs | null>(null);
  const [search, setSearch] = useState("");
  // Reason prompt for return / reject (a non-empty reason is required).
  const [reasonFor, setReasonFor] = useState<{ action: DecideAction; ids: string[] } | null>(null);

  const listKey = useMemo(() => ({
    status: statusFilter.length ? statusFilter : undefined,
    user_id: employeeFilter,
    period_start: monthFilter ? monthFilter.startOf("month").format("YYYY-MM-DD") : undefined,
    period_end: monthFilter ? monthFilter.endOf("month").format("YYYY-MM-DD") : undefined,
  }), [statusFilter, employeeFilter, monthFilter]);

  const { data: rows, isLoading } = useQuery({
    queryKey: ["team-timesheets", listKey],
    queryFn: () => timesheetApi.list({ team: true, limit: 200, ...listKey }),
    refetchOnWindowFocus: true,
  });
  const { data: pendingRows } = useQuery({
    queryKey: ["pending-timesheets"],
    queryFn: () => timesheetApi.list({ approver_id: "me", status: ["submitted"], limit: 200 }),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  // Today's update count for the Daily-updates tab badge (cache shared with
  // the feed itself via the same query key).
  const todayStr = dayjs().format("YYYY-MM-DD");
  const { data: dailyToday } = useQuery({
    queryKey: ["team-daily-updates", todayStr],
    queryFn: () => timesheetApi.teamDailyUpdates(todayStr),
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 5 * 60_000,
  });
  const userById = useMemo(() => new Map((users || []).map((u) => [u.id, u])), [users]);
  const pendingCount = (pendingRows || []).length;

  // Reports who haven't submitted last week — with a one-click nudge.
  const lastWeekStart = useMemo(() => {
    const d = dayjs();
    const dow = d.day();
    return d.add(dow === 0 ? -6 : 1 - dow, "day").subtract(7, "day").format("YYYY-MM-DD");
  }, []);
  const { data: missing } = useQuery({
    queryKey: ["ts-missing", lastWeekStart],
    queryFn: () => timesheetApi.teamMissing(lastWeekStart),
    retry: false,
    staleTime: 60_000,
  });
  // Department first, designation as fallback — whichever the org actually
  // fills in; ungrouped people land under "Unassigned" rather than vanishing.
  const missingGroups = useMemo(() => {
    const groups = new Map<string, NonNullable<typeof missing>>();
    for (const m of missing || []) {
      const key = (m.department || m.designation || "Unassigned").trim() || "Unassigned";
      groups.set(key, [...(groups.get(key) || []), m]);
    }
    return Array.from(groups.entries()).sort((a, b) =>
      a[0] === "Unassigned" ? 1 : b[0] === "Unassigned" ? -1 : a[0].localeCompare(b[0]));
  }, [missing]);
  const [reminding, setReminding] = useState(false);
  async function remindAll(ids?: string[]) {
    const targets = ids?.length ? ids : (missing || []).map((m) => m.user_id);
    if (!targets.length) return;
    setReminding(true);
    try {
      const r = await timesheetApi.remind({
        user_ids: targets,
        period_start: lastWeekStart,
      });
      message.success(`Reminded ${r.reminded} ${r.reminded === 1 ? "person" : "people"}`);
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setReminding(false);
    }
  }

  // Employee is a server-side filter (the page is capped at 200 rows); only
  // the free-text name search runs client-side, on a once-sorted list.
  const sortedRows = useMemo(
    () => [...(rows || [])].sort((a, b) =>
      ((b.submitted_at || b.updated_at) < (a.submitted_at || a.updated_at) ? -1 : 1)),
    [rows],
  );
  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sortedRows;
    return sortedRows.filter((t) => (userById.get(t.user_id)?.name || "").toLowerCase().includes(q));
  }, [sortedRows, search, userById]);

  // One-tap triage: short weeks and reviews waiting 48h+ surface as chips.
  const [quickFilter, setQuickFilter] = useState<"all" | "short" | "overdue">("all");
  const isOverdue = (t: Timesheet) =>
    t.status === "submitted" && !!t.submitted_at &&
    Date.now() - new Date(t.submitted_at).getTime() > 48 * 3600_000;
  const isShort = (t: Timesheet) =>
    t.status === "submitted" && ((t.total_days || 0) > 0
      ? (t.total_days || 0) < Math.round((t.expected_hours ?? EXPECTED_WEEK_HOURS) / 8) - 0.01
      : t.total_hours < (t.expected_hours ?? EXPECTED_WEEK_HOURS) - 0.01);
  const shortCount = useMemo(() => visibleRows.filter(isShort).length, [visibleRows]);
  const overdueCount = useMemo(() => visibleRows.filter(isOverdue).length, [visibleRows]);
  const displayRows = useMemo(() => {
    if (quickFilter === "short") return visibleRows.filter(isShort);
    if (quickFilter === "overdue") return visibleRows.filter(isOverdue);
    return visibleRows;
  }, [visibleRows, quickFilter]);

  const employeeOptions = useMemo(
    () => (users || [])
      .map((u) => ({ value: u.id, label: u.name }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    [users],
  );

  const submittedQueue = useMemo(
    () => displayRows.filter((t) => t.status === "submitted").map((t) => t.id),
    [displayRows],
  );

  // Selection is meaningless across a filter change — clear it without
  // churning a new array identity on every keystroke.
  useEffect(() => { setSelected((s) => (s.length ? [] : s)); }, [listKey, search, quickFilter]);

  function refetch() {
    qc.invalidateQueries({ queryKey: ["team-timesheets"] });
    qc.invalidateQueries({ queryKey: ["pending-timesheets"] });
  }

  const tsById = useMemo(() => new Map((rows || []).map((t) => [t.id, t])), [rows]);
  function nameOf(id: string): string {
    const row = tsById.get(id);
    return row ? (userById.get(row.user_id)?.name || row.user_id.slice(0, 8)) : id.slice(0, 8);
  }

  async function runBulk(action: DecideAction, ids: string[], note?: string) {
    try {
      const r = await timesheetApi.bulkDecide({ timesheet_ids: ids, action, note });
      message.success(`${r.updated} ${action === "approve" ? "approved" : action === "reject" ? "rejected" : "returned"}`);
      if (r.skipped.length) {
        modal.info({
          title: `${r.skipped.length} skipped`,
          content: (
            <div className="text-sm">
              <div className="mb-1">These could not be decided (only submitted timesheets can be):</div>
              <ul className="list-disc pl-5">{r.skipped.map((id) => <li key={id}>{nameOf(id)}</li>)}</ul>
            </div>
          ),
        });
      }
      setSelected([]);
      refetch();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  function requestDecide(action: DecideAction, ids: string[]) {
    if (!ids.length) return;
    if (action === "approve") {
      // Review-first (Satish, 2026-08-30): approval only happens inside the
      // review drawer — opening it means the reviewer actually looked at the
      // week, so the drawer's Approve stays confirm-free. This branch guards
      // any future caller that tries to approve from a list again.
      modal.confirm({
        title: ids.length === 1 ? "Approve this timesheet?" : `Approve ${ids.length} timesheets?`,
        content: "Approved weeks are locked for the employee and count for payroll.",
        okText: ids.length === 1 ? "Approve" : `Approve ${ids.length}`,
        onOk: () => runBulk("approve", ids),
      });
    } else setReasonFor({ action, ids });
  }

  function exportCsv() {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const header = ["Employee", "Week start", "Week end", "Days", "Hours", "Status", "Submitted at"];
    const lines = visibleRows.map((t) => [
      esc(userById.get(t.user_id)?.name || t.user_id),
      esc(t.period_start), esc(t.period_end), esc(String(t.total_days ?? 0)), esc(t.total_hours.toFixed(2)),
      esc(t.status), esc(t.submitted_at || ""),
    ].join(","));
    const blob = new Blob([[header.map(esc).join(","), ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `team-timesheets_${dayjs().format("YYYY-MM-DD")}.csv`;
    // Some engines ignore clicks on detached anchors, and revoking in the same
    // tick can abort the download — attach, click, defer the revoke.
    document.body.appendChild(a);
    a.click();
    message.success(`Exported ${visibleRows.length} row${visibleRows.length === 1 ? "" : "s"}`);
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <div>
      {/* No page H1 (Satish, 2026-08-28): the header pill names the page. The
          "waiting on you" count moved onto the Review queue tab it counts, and
          Export CSV rides the right edge of the filter row. */}
      {tab !== "daily" && (
        <div className="px-4 md:px-6 pt-4 max-w-7xl mx-auto">
          <div data-tour="timesheets-team-filters" className="flex flex-wrap items-center gap-2">
            <Select
              mode="multiple"
              placeholder="Status"
              value={statusFilter}
              onChange={(v) => setStatusFilter(v)}
              options={ALL_STATUSES.map((s) => ({ value: s, label: s.charAt(0).toUpperCase() + s.slice(1) }))}
              style={{ minWidth: 180 }}
              maxTagCount="responsive"
              allowClear
            />
            <Select
              showSearch allowClear optionFilterProp="label"
              placeholder="Employee"
              value={employeeFilter}
              onChange={(v) => setEmployeeFilter(v)}
              options={employeeOptions}
              style={{ minWidth: 180 }}
            />
            <DatePicker
              picker="month"
              placeholder="All weeks"
              value={monthFilter}
              onChange={(v) => setMonthFilter(v)}
            />
            <Input.Search
              placeholder="Search name…"
              allowClear
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: 200 }}
            />
            <Tooltip title="Show walkthrough">
              <button
                type="button"
                onClick={() => startTour(timesheetsManagerTour, { pathname, push: (h) => router.push(h) })}
                className="text-ink-3 hover:text-blue-500 transition-colors"
                aria-label="Show walkthrough"
              >
                <InfoCircleOutlined style={{ fontSize: 16 }} />
              </button>
            </Tooltip>
            <span className="flex-1" />
            <Button icon={<DownloadOutlined />} onClick={exportCsv} disabled={!visibleRows.length}>
              Export CSV
            </Button>
          </div>
        </div>
      )}

      <div className="p-4 md:p-6 max-w-7xl mx-auto">
        <Tabs
          activeKey={tab}
          onChange={(k) => setTab(k as "queue" | "daily" | "audit")}
          items={[
            {
              key: "queue",
              // Weeks waiting on YOU as approver — the count belongs on the
              // queue it describes, not on a page title.
              label: (
                <span className="inline-flex items-center">
                  Review queue
                  {pendingCount > 0 && (
                    <Badge count={pendingCount} size="small" className="!ml-1.5" />
                  )}
                </span>
              ),
            },
            {
              key: "daily",
              label: (
                <span className="inline-flex items-center">
                  Daily updates
                  {(dailyToday?.people.length ?? 0) > 0 && (
                    <Badge
                      count={dailyToday!.people.length}
                      size="small"
                      className="!ml-1.5"
                      // Informational, not alarming — the red default is
                      // reserved for the review queue beside it.
                      style={{ backgroundColor: "#6366f1" }}
                    />
                  )}
                </span>
              ),
            },
            ...(canDecide ? [{ key: "audit", label: "Audit" }] : []),
          ]}
        />
        {tab === "audit" ? (
          <AuditTab />
        ) : tab === "daily" ? (
          <DailyUpdatesFeed canNudge={canDecide} />
        ) : (<>
        {/* Segmented, but the counts keep their severity colour — amber/red
            here is information (what needs attention), not decoration, so it
            survives the move off hand-rolled pills. */}
        <div className="mb-3">
          <Segmented
            value={quickFilter}
            onChange={(v) => setQuickFilter(v as typeof quickFilter)}
            options={([
              ["all", "All", visibleRows.length, ""],
              ["short", "Short weeks", shortCount, "text-amber-600 dark:text-amber-400"],
              ["overdue", "Waiting 48h+", overdueCount, "text-red-600 dark:text-red-400"],
            ] as const).map(([value, label, count, tone]) => ({
              value,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  {label}
                  <span className={`tabular-nums ${count > 0 ? tone : "text-ink-3"}`}>{count}</span>
                </span>
              ),
            }))}
          />
        </div>
        {(missing?.length ?? 0) > 0 && (
          <div className="border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 dark:border-amber-800 dark:bg-amber-900/25 rounded-lg p-3 mb-3 text-sm">
            <div className="flex items-center gap-2 flex-wrap mb-2">
              <b className="text-amber-800 dark:text-amber-200 dark:text-amber-200">Not submitted — week of {dayjs(lastWeekStart).format("MMM D")}:</b>
              <span className="text-amber-700 dark:text-amber-400 dark:text-amber-300">{missing!.length} {missing!.length === 1 ? "person" : "people"}</span>
              <div className="flex-1" />
              {canDecide && missingGroups.length > 1 && (
                <Button size="small" type="text" className="!text-amber-800 dark:!text-amber-200 dark:!text-amber-200" loading={reminding} onClick={() => remindAll()}>
                  Remind everyone
                </Button>
              )}
            </div>
            {/* Grouped so a manager chases one team at a time — a single
                blanket "Remind all" over 20 names is nobody's follow-up
                (Satish, 2026-08-30). */}
            <div className="space-y-1.5">
              {missingGroups.map(([group, people]) => (
                // Label · wrapping names · Remind pinned RIGHT — the button
                // used to trail the last tag and land at a different x on
                // every row (Satish, 2026-08-31).
                <div key={group} className="flex items-start gap-3">
                  <span className="text-[11px] uppercase tracking-wide text-amber-800/70 dark:text-amber-200 dark:text-amber-200/70 font-semibold w-[130px] shrink-0 pt-1">
                    {group}
                  </span>
                  <div className="flex-1 min-w-0 flex items-center gap-1.5 flex-wrap">
                    {people.map((m) => (
                      <Tag key={m.user_id} className="!mr-0 !rounded-full !bg-surface !border-amber-200 dark:!border-amber-800 dark:!border-amber-800 !text-ink">
                        {m.name}
                        <span className="text-ink-3 text-xs ml-1">
                          ({m.status === "none" ? "not started" : m.status})
                        </span>
                      </Tag>
                    ))}
                  </div>
                  {canDecide && (
                    <Button
                      size="small"
                      className="shrink-0"
                      loading={reminding}
                      onClick={() => remindAll(people.map((m) => m.user_id))}
                    >
                      Remind {people.length}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        {canDecide && selected.length > 0 && (
          <div className="sticky top-0 z-10 bg-indigo-50 dark:bg-indigo-900/25 border border-indigo-200 dark:border-indigo-800 rounded-lg p-2 mb-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{selected.length} selected</span>
            <Button size="small" icon={<RollbackOutlined />} onClick={() => requestDecide("return", selected)}>Return…</Button>
            <Button danger size="small" icon={<CloseOutlined />} onClick={() => requestDecide("reject", selected)}>Reject…</Button>
            <span className="text-xs text-ink-2">Return & reject require a reason · approving happens inside the review (open a week, then Approve & next)</span>
            <div className="flex-1" />
            <Button size="small" type="text" onClick={() => setSelected([])}>Clear</Button>
          </div>
        )}

        {(rows?.length ?? 0) >= 200 && (
          <div className="text-xs text-amber-600 dark:text-amber-400 mb-2">
            Showing the first 200 timesheets — narrow the month, status, or employee filters for a complete view.
          </div>
        )}
        {isLoading ? (
          <SkeletonRows rows={8} cols={6} />
        ) : !displayRows.length ? (
          <EmptyState
            title="Nothing to review"
            // The page subtitle used to explain the three actions; it lives
            // here now, where a manager with an empty queue actually reads it.
            description="Submitted weeks land here for you to approve, return for changes, or reject. If you expected something, try widening the status, employee, or month filters."
          />
        ) : (
          <div data-tour="timesheets-team-table" className="[&_.ant-table-expanded-row>td]:!px-3 [&_.ant-table-expanded-row>td]:!py-2 [&_.ant-table-expanded-row>td]:!bg-gray-50/60">
          <Table<Timesheet>
            rowKey="id"
            size="middle"
            dataSource={displayRows}
            scroll={{ x: 900 }}
            pagination={displayRows.length > 25 ? { pageSize: 25, showSizeChanger: false } : false}
            expandable={{
              // The expanded row IS a review: the whole week — hours, note
              // excerpts, leave/holiday context — renders before the quick
              // Approve exists to click (review-first, Satish 2026-08-30).
              expandedRowRender: (r) => (
                <WeekExpand
                  ts={r}
                  canDecide={canDecide && r.status === "submitted"}
                  onApprove={() => runBulk("approve", [r.id])}
                  onReturn={() => requestDecide("return", [r.id])}
                  onOpenFull={() => setDrawerId(r.id)}
                />
              ),
              rowExpandable: () => true,
              expandRowByClick: false,
            }}
            rowSelection={canDecide ? {
              selectedRowKeys: selected,
              onChange: (keys) => setSelected(keys as string[]),
              getCheckboxProps: (r) => ({
                disabled: r.status !== "submitted",
                title: r.status !== "submitted" ? "Only submitted timesheets can be decided" : undefined,
              }),
            } : undefined}
            onRow={(r) => ({
              onClick: () => setDrawerId(r.id),
              // No row tabIndex: with a checkbox and four buttons per row it
              // made ~150 tab stops before the pagination. The buttons are
              // the keyboard path; the row itself is a mouse affordance.
              style: { cursor: "pointer" },
              // Weeks sitting 7d+ get a quiet tint — age visible without
              // switching to the "Waiting 48h+" filter.
              className: r.status === "submitted" && r.submitted_at &&
                Date.now() - new Date(r.submitted_at).getTime() > 7 * 86400000
                ? "bg-amber-50/40 dark:bg-amber-900/25" : undefined,
            })}
            columns={[
              {
                title: "Employee",
                dataIndex: "user_id",
                render: (uid: string) => <span className="font-medium">{userById.get(uid)?.name || uid.slice(0, 8)}</span>,
              },
              {
                title: "Week",
                render: (_, r) => `${dayjs(r.period_start).format("MMM D")} – ${dayjs(r.period_end).format("MMM D")}`,
                sorter: (a, b) => a.period_start.localeCompare(b.period_start),
              },
              {
                title: "Days vs expected",
                dataIndex: "total_hours",
                sorter: (a, b) => (a.total_days || a.total_hours / 8) - (b.total_days || b.total_hours / 8),
                render: (h: number, r) => {
                  // Days are the unit (2026-08-31). Legacy typed-hours weeks
                  // display in their own era's units — both truthful.
                  // Holiday-adjusted expectation from the backend; severely
                  // short weeks (<50%) escalate to red.
                  const expH = r.expected_hours ?? EXPECTED_WEEK_HOURS;
                  const daysEra = (r.total_days || 0) > 0 || h === 0;
                  const amount = daysEra ? (r.total_days || 0) : h;
                  const exp = daysEra ? Math.max(1, Math.round(expH / 8)) : expH;
                  const pct = Math.min(100, exp > 0 ? (amount / exp) * 100 : 100);
                  const short = r.status !== "draft" && amount < exp - 0.01;
                  const severe = short && amount < exp * 0.5;
                  const over = amount > exp + 0.01;
                  return (
                    <span className="inline-flex items-center gap-2">
                      <span className="tabular-nums text-[13px]">{daysEra ? `${amount % 1 ? amount.toFixed(1) : amount}d / ${exp}d` : `${h.toFixed(1)} / ${exp}`}</span>
                      <ProgressBar pct={pct} width={64} size="sm"
                        tone={over || severe ? "critical" : short ? "attention" : "complete"}
                        ariaLabel="Days logged vs expected" />
                      {short && (severe
                        ? <StatusChip status="short" tone="danger" />
                        : <StatusChip status="short" domain="timesheet" />)}
                      {over && <StatusChip status="over" domain="timesheet" />}
                    </span>
                  );
                },
              },
              {
                title: "Updates",
                width: 96,
                render: (_, r) => {
                  const noted = new Set(
                    r.entries.filter((e) => e.note && e.note.trim()).map((e) => e.date),
                  ).size;
                  const workdays = Math.max(1, Math.round((r.expected_hours ?? EXPECTED_WEEK_HOURS) / 8));
                  const full = noted >= workdays;
                  return (
                    <Tooltip title="Days with a written work update">
                      <span className={`tabular-nums text-[13px] ${
                        full ? "text-emerald-600 dark:text-emerald-400 font-medium" : noted === 0 ? "text-ink-3" : "text-amber-600 dark:text-amber-400"
                      }`}>
                        {full ? "✓ " : ""}{noted}/{workdays}
                      </span>
                    </Tooltip>
                  );
                },
              },
              {
                title: "Status",
                dataIndex: "status",
                width: 120,
                render: (s: string) => <StatusChip status={s} domain="timesheet" />,
              },
              {
                title: "Submitted",
                dataIndex: "submitted_at",
                width: 130,
                sorter: (a, b) => (a.submitted_at || "").localeCompare(b.submitted_at || ""),
                render: (d: string | null) => d ? (
                  <Tooltip title={formatDateTime(d)}><span className="text-ink-2">{relAge(d)}</span></Tooltip>
                ) : <span className="text-ink-3">—</span>,
              },
              {
                title: "Actions",
                width: 190,
                render: (_, r) => (
                  <span className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    {canDecide && r.status === "submitted" && (
                      <>
                        <Button size="small" type="primary" ghost onClick={() => setDrawerId(r.id)}>
                          Review
                        </Button>
                        <Tooltip title="Return for changes">
                          <Button size="small" icon={<RollbackOutlined />} aria-label="Return for changes" onClick={() => requestDecide("return", [r.id])} />
                        </Tooltip>
                        <Tooltip title="Reject">
                          <Button size="small" danger icon={<CloseOutlined />} aria-label="Reject" onClick={() => requestDecide("reject", [r.id])} />
                        </Tooltip>
                      </>
                    )}
                    <Button size="small" type="link" onClick={() => setDrawerId(r.id)}>Open</Button>
                  </span>
                ),
              },
            ]}
          />
          </div>
        )}
        </>)}
      </div>

      <ReasonModal
        state={reasonFor}
        onCancel={() => setReasonFor(null)}
        onSubmit={async (note) => {
          const s = reasonFor!;
          setReasonFor(null);
          await runBulk(s.action, s.ids, note);
        }}
      />

      <ReviewDrawer
        timesheetId={drawerId}
        queue={submittedQueue}
        canDecide={canDecide}
        onOpen={setDrawerId}
        onClose={() => setDrawerId(null)}
        onChanged={refetch}
        userById={userById}
      />
    </div>
  );
}

/** Read-only feed of everyone's daily work updates — the team's Google Chat
 *  habit, sourced live from timesheet notes instead of a separate post. */
function DailyUpdatesFeed({ canNudge }: { canNudge: boolean }) {
  const { message } = App.useApp();
  const [day, setDay] = useState(() => dayjs().startOf("day"));
  const [nudging, setNudging] = useState(false);
  const ds = day.format("YYYY-MM-DD");
  const { data, isLoading, error } = useQuery({
    queryKey: ["team-daily-updates", ds],
    queryFn: () => timesheetApi.teamDailyUpdates(ds),
    retry: false,
    staleTime: 30_000,
  });
  const people = data?.people || [];
  const missing = data?.missing || [];
  const isToday = day.isSame(dayjs(), "day");
  const isYesterday = day.isSame(dayjs().subtract(1, "day"), "day");
  const isWeekend = day.day() === 0 || day.day() === 6;

  async function nudgeMissing() {
    setNudging(true);
    try {
      const r = await timesheetApi.teamDailyNudge(missing.map((m) => m.user_id));
      message.success(`Nudged ${r.nudged} ${r.nudged === 1 ? "person" : "people"}`);
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setNudging(false);
    }
  }

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Button size="small" aria-label="Previous day" icon={<LeftOutlined />} onClick={() => setDay((d) => d.subtract(1, "day"))} />
        <DatePicker
          value={day}
          onChange={(v) => v && setDay(v.startOf("day"))}
          allowClear={false}
          format="ddd, MMM D"
          style={{ width: 150 }}
        />
        <Button size="small" aria-label="Next day" icon={<RightOutlined />} disabled={isToday} onClick={() => setDay((d) => d.add(1, "day"))} />
        <Button
          size="small"
          type={isToday ? "primary" : "default"}
          ghost={isToday}
          onClick={() => setDay(dayjs().startOf("day"))}
        >
          Today
        </Button>
        <Button
          size="small"
          type={isYesterday ? "primary" : "default"}
          ghost={isYesterday}
          onClick={() => setDay(dayjs().subtract(1, "day").startOf("day"))}
        >
          Yesterday
        </Button>
        <div className="flex-1" />
        <span className="text-sm text-ink-2 tabular-nums">
          {isWeekend
            ? `${people.length} update${people.length === 1 ? "" : "s"}`
            : `${people.length} of ${people.length + missing.length} updated`}
        </span>
      </div>

      {/* Who hasn't written yet — the manager's real question */}
      {!isLoading && !error && !isWeekend && missing.length > 0 && (
        <div className="border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 rounded-lg p-3 mb-4 text-sm flex flex-wrap items-center gap-2">
          <b className="text-amber-800 dark:text-amber-200">No update yet:</b>
          {missing.map((m) => (
            <Tag key={m.user_id} className="!mr-0 !rounded-full !bg-surface !border-amber-200 dark:!border-amber-800 dark:!border-amber-800 !text-ink">
              {m.name}
            </Tag>
          ))}
          <div className="flex-1" />
          {canNudge && isToday && (
            <Button size="small" loading={nudging} onClick={nudgeMissing}>
              Nudge now
            </Button>
          )}
        </div>
      )}

      {isLoading ? (
        <SkeletonRows rows={4} cols={2} />
      ) : error ? (
        <EmptyState title="Couldn't load updates" description={(error as Error).message} />
      ) : !people.length ? (
        isWeekend ? (
          <EmptyState title="Weekend" description="No updates expected on weekends." />
        ) : (
          <EmptyState
            title="No updates yet"
            description={`Nobody has written a work update for ${day.format("dddd, MMM D")}${isToday ? " yet — the evening nudge goes out at 6:30 PM" : ""}.`}
          />
        )
      ) : (
        <div className="space-y-3">
          {people.map((p) => {
            const total = p.entries.reduce((s, e) => s + e.hours, 0);
            return (
              <div key={p.user_id} className="rounded-xl border border-line bg-surface p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Avatar name={p.name} size={28} />
                  <span className="font-medium text-ink">{p.name}</span>
                  <div className="flex-1" />
                  {total > 0 && (
                    <span className="text-xs text-ink-3 tabular-nums">{parseFloat(total.toFixed(2))}h</span>
                  )}
                </div>
                <div className="space-y-2">
                  {p.entries.map((e, i) => (
                    <div key={i}>
                      <div className="text-[11px] uppercase tracking-wide text-ink-3 mb-0.5">
                        {e.project}
                        {e.hours > 0 ? ` · ${parseFloat(e.hours.toFixed(2))}h` : ""}
                      </div>
                      <ol className="list-decimal ml-5 text-sm text-ink space-y-0.5">
                        {e.note
                          .split("\n")
                          .map((line) => line.replace(/^\s*\d+[.)]\s*/, "").trim())
                          .filter(Boolean)
                          .map((line, j) => <li key={j}>{line}</li>)}
                      </ol>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ReasonModal({
  state, onCancel, onSubmit,
}: {
  state: { action: DecideAction; ids: string[] } | null;
  onCancel: () => void;
  onSubmit: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (state) setNote(""); }, [state]);
  const isReject = state?.action === "reject";
  return (
    <Modal
      open={!!state}
      title={isReject ? "Reject — reason required" : "Return for changes — reason required"}
      okText={isReject ? "Reject" : "Return"}
      okButtonProps={{ danger: isReject, disabled: !note.trim(), loading: busy }}
      onCancel={onCancel}
      onOk={async () => {
        setBusy(true);
        try { await onSubmit(note.trim()); } finally { setBusy(false); }
      }}
      destroyOnHidden
    >
      <Input.TextArea
        rows={3}
        autoFocus
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={isReject
          ? "Why is this timesheet rejected?"
          : "What should the employee fix? They see this next to their grid."}
      />
    </Modal>
  );
}

function ReviewDrawer({
  timesheetId, queue, canDecide, onOpen, onClose, onChanged, userById,
}: {
  timesheetId: string | null;
  queue: string[];
  canDecide: boolean;
  onOpen: (id: string) => void;
  onClose: () => void;
  onChanged: () => void;
  userById: Map<string, UserRow>;
}) {
  const { message, modal } = App.useApp();
  const qcDrawer = useQueryClient();
  const open = !!timesheetId;
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<{ action: DecideAction; ids: string[] } | null>(null);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const { data: ts, isError: tsError, refetch: refetchTs } = useQuery({
    queryKey: ["ts-detail", timesheetId],
    queryFn: () => timesheetApi.get(timesheetId!),
    enabled: open,
  });
  const { data: steps } = useQuery({
    queryKey: ["ts-steps", timesheetId],
    queryFn: () => timesheetApi.steps(timesheetId!),
    enabled: open,
  });
  const { data: projects } = useQuery({
    queryKey: ["projects"],
    queryFn: () => projectApi.list(),
    staleTime: 5 * 60_000,
    enabled: open, // don't fetch the whole project list until a drawer opens
  });
  const projectById = useMemo(() => new Map((projects || []).map((p) => [p.id, p])), [projects]);

  const days = useMemo(
    () => (ts ? Array.from({ length: 7 }, (_, i) => dayjs(ts.period_start).add(i, "day")) : []),
    [ts],
  );

  const grid = useMemo(() => {
    if (!ts) return null;
    const byProject = new Map<string, Record<string, { hours: number; note?: string | null }>>();
    for (const e of ts.entries) {
      if (!byProject.has(e.project_id)) byProject.set(e.project_id, {});
      byProject.get(e.project_id)![e.date] = { hours: e.hours, note: e.note };
    }
    return byProject;
  }, [ts]);

  const notedEntries = useMemo(
    () => (ts?.entries || []).filter((e) => e.note && e.note.trim()).sort((a, b) => a.date.localeCompare(b.date)),
    [ts],
  );

  // Default the inline day panel to the first day that carries a note.
  useEffect(() => {
    setSelectedDay(notedEntries.length ? notedEntries[0].date : null);
  }, [timesheetId, notedEntries.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const dayEntries = useMemo(
    () => (selectedDay ? (ts?.entries || []).filter((e) => e.date === selectedDay) : []),
    [ts, selectedDay],
  );

  const queuePos = useMemo(() => (timesheetId ? queue.indexOf(timesheetId) : -1), [queue, timesheetId]);
  const nextInQueue = queuePos >= 0 && queuePos + 1 < queue.length ? queue[queuePos + 1] : null;
  const remaining = queuePos >= 0 ? queue.length - queuePos - 1 : 0;

  async function decide(action: DecideAction, note?: string, thenNext?: boolean) {
    if (!ts) return;
    setBusyAction(thenNext ? "approve-next" : action);
    try {
      await timesheetApi.decide(ts.id, { action, note });
      message.success(
        action === "approve" ? "Approved" : action === "reject" ? "Rejected" : "Returned for changes",
      );
      onChanged();
      if (thenNext && nextInQueue) onOpen(nextInQueue);
      else onClose();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setBusyAction(null);
    }
  }


  function unlock() {
    if (!ts) return;
    let reason = "";
    modal.confirm({
      title: "Unlock this week",
      content: (
        <div className="space-y-2">
          <p className="text-sm text-ink-2 m-0">
            The employee can edit it again until the nightly lock re-applies. The reason goes on the record.
          </p>
          <Input.TextArea rows={2} placeholder="Why is this being unlocked?" onChange={(e) => { reason = e.target.value; }} />
        </div>
      ),
      okText: "Unlock",
      onOk: async () => {
        if (reason.trim().length < 3) {
          message.warning("A short reason is required.");
          return Promise.reject();
        }
        try {
          await timesheetApi.unlock(ts.id, reason.trim());
          message.success("Unlocked — it will re-lock automatically overnight if left stale.");
          qcDrawer.invalidateQueries({ queryKey: ["ts-detail", ts.id] });
          qcDrawer.invalidateQueries({ queryKey: ["ts-steps", ts.id] });
          onChanged();
        } catch (e) {
          message.error((e as Error).message);
          return Promise.reject(e);
        }
      },
    });
  }

  function reopen() {
    if (!ts) return;
    modal.confirm({
      title: "Reopen this timesheet?",
      content: "It goes back to the employee as editable, and they must resubmit.",
      okText: "Reopen",
      onOk: async () => {
        try {
          await timesheetApi.reopen(ts.id);
          message.success("Reopened — the employee can edit it again");
          onChanged();
          onClose();
        } catch (e) {
          message.error((e as Error).message);
        }
      },
    });
  }

  useEffect(() => {
    // The arrow-key hint is only true once this surface has focus — give it
    // focus when the content lands rather than making the user find it.
    if (open && ts) bodyRef.current?.focus();
  }, [open, ts]);

  function onDrawerKeyDown(e: React.KeyboardEvent) {
    if (!days.length || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    const list = days.map((d) => d.format("YYYY-MM-DD"));
    const i = selectedDay ? list.indexOf(selectedDay) : -1;
    const next = e.key === "ArrowRight" ? Math.min(list.length - 1, i + 1) : Math.max(0, i - 1);
    setSelectedDay(list[next === -1 ? 0 : next]);
  }

  const employeeName = ts ? (userById.get(ts.user_id)?.name || ts.user_id.slice(0, 8)) : "";

  return (
    <Drawer
      open={open}
      title={ts ? `${employeeName} — week of ${dayjs(ts.period_start).format("MMM D")}` : "Review timesheet"}
      onClose={onClose}
      width={typeof window !== "undefined" ? Math.min(760, window.innerWidth - 24) : 760}
    >
      {tsError ? (
        <EmptyState
          title="Couldn't load this timesheet"
          description="The details didn't come back — probably a blip. Nothing was decided."
          primaryAction={{ label: "Try again", onClick: () => void refetchTs() }}
        />
      ) : !ts ? (
        // Shaped like what arrives: status row, hours-by-day, notes, history.
        <div className="space-y-4">
          <SkeletonRows rows={1} cols={3} />
          <SkeletonRows rows={7} cols={4} />
          <SkeletonRows rows={3} cols={2} />
        </div>
      ) : (
        <div
          ref={bodyRef}
          className="space-y-4 outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 rounded"
          tabIndex={0}
          onKeyDown={onDrawerKeyDown}
        >
          {/* Decisions — at the top, sticky: the whole review scrolls under
              the verdict buttons instead of hiding them below it (Satish). */}
          <div className="sticky -top-0.5 z-10 -mx-1 px-1 py-2 bg-surface/95 backdrop-blur border-b border-line flex flex-wrap items-center gap-2">
            {canDecide && ts.status === "submitted" ? (
              <>
                <Button
                  type="primary" icon={<CheckOutlined />}
                  loading={busyAction === "approve"}
                  disabled={!!busyAction && busyAction !== "approve"}
                  onClick={() => decide("approve")}
                >
                  Approve
                </Button>
                {nextInQueue && (
                  <Button
                    type="primary" ghost
                    loading={busyAction === "approve-next"}
                    disabled={!!busyAction && busyAction !== "approve-next"}
                    onClick={() => decide("approve", undefined, true)}
                  >
                    Approve & next ({remaining} left) ›
                  </Button>
                )}
                <Button
                  icon={<RollbackOutlined />}
                  disabled={!!busyAction}
                  onClick={() => setReasonFor({ action: "return", ids: [ts.id] })}
                >
                  Return…
                </Button>
                <Button
                  danger icon={<CloseOutlined />}
                  disabled={!!busyAction}
                  onClick={() => setReasonFor({ action: "reject", ids: [ts.id] })}
                >
                  Reject…
                </Button>
              </>
            ) : (
              <span className="text-[12px] text-ink-3">
                {ts.status !== "submitted" ? `This week is ${ts.status} — nothing to decide.` : "View-only access."}
              </span>
            )}
            <div className="flex-1" />
            {canDecide && ts.locked && (ts.status === "draft" || ts.status === "returned") && (
              <Button size="small" onClick={unlock}>Unlock…</Button>
            )}
            {canDecide && (ts.status === "approved" || ts.status === "rejected") && (
              <Button size="small" icon={<UndoOutlined />} onClick={reopen}>Reopen</Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={ts.status} domain="timesheet" size="md" />
            <span className="text-sm">
              {(ts.total_days || 0) > 0 || ts.total_hours === 0
                ? <><b>{(ts.total_days || 0) % 1 ? (ts.total_days || 0).toFixed(1) : (ts.total_days || 0)}</b> / {Math.max(1, Math.round((ts.expected_hours ?? EXPECTED_WEEK_HOURS) / 8))} days</>
                : <><b>{ts.total_hours.toFixed(2)}</b> / {EXPECTED_WEEK_HOURS} hours</>}
            </span>
            {((ts.total_days || 0) > 0
              ? (ts.total_days || 0) < Math.round((ts.expected_hours ?? EXPECTED_WEEK_HOURS) / 8) - 0.01
              : ts.total_hours < EXPECTED_WEEK_HOURS - 0.01) && <StatusChip status="short" domain="timesheet" />}
            {queuePos >= 0 && queue.length > 1 && (
              <span className="ml-auto text-xs text-ink-3 tabular-nums">
                {queuePos + 1} of {queue.length} in queue
              </span>
            )}
          </div>

          {/* Private reviewer feedback — never shown to the employee */}
          <FeedbackSection timesheetId={ts.id} userById={userById} />

          {/* Hours by day — click a day to review it inline */}
          <div>
            <div className="text-xs uppercase tracking-wide text-ink-2 mb-1">
              Hours by day <span className="normal-case tracking-normal">— click a day to review it inline</span>
            </div>
            <div className="border rounded-lg overflow-x-auto">
              <table className="text-sm w-full">
                <thead className="bg-surface-2 border-b">
                  <tr>
                    <th scope="col" className="text-left p-2">Project</th>
                    {days.map((d) => {
                      const ds = d.format("YYYY-MM-DD");
                      const on = selectedDay === ds;
                      return (
                        <th key={ds} scope="col" className={`p-0 text-center w-16 ${on ? "bg-indigo-50 dark:bg-indigo-900/25" : ""}`}>
                          <button
                            type="button"
                            onClick={() => setSelectedDay(on ? null : ds)}
                            aria-label={`Review ${d.format("dddd, MMM D")}`}
                            className={`w-full p-2 hover:bg-indigo-50 dark:hover:bg-indigo-900/25 dark:hover:bg-indigo-900/25 focus:outline-none focus:bg-indigo-50 dark:focus:bg-indigo-900/25 dark:focus:bg-indigo-900/25 ${on ? "text-indigo-700 dark:text-indigo-400" : ""}`}
                          >
                            {d.format("ddd")}<br />
                            <span className={`text-xs ${on ? "text-indigo-600 dark:text-indigo-400 font-semibold" : "text-ink-2"}`}>{d.format("D")}</span>
                          </button>
                        </th>
                      );
                    })}
                    <th scope="col" className="p-2 text-center w-16">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {grid && Array.from(grid.entries()).map(([pid, row]) => {
                    const proj = projectById.get(pid);
                    const tot = Object.values(row).reduce((s, c) => s + c.hours, 0);
                    return (
                      <tr key={pid} className="border-b last:border-b-0">
                        <td className="p-2">
                          <span className="flex items-center gap-2">
                            <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: proj?.color || "rgb(var(--color-text-faint))" }} />
                            {proj?.name || pid.slice(0, 8)}
                          </span>
                        </td>
                        {days.map((d) => {
                          const ds = d.format("YYYY-MM-DD");
                          const c = row[ds];
                          const on = selectedDay === ds;
                          return (
                            <td
                              key={ds}
                              className={`p-2 text-center cursor-pointer ${on ? "bg-indigo-50 dark:bg-indigo-900/25" : ""}`}
                              onClick={() => setSelectedDay(on ? null : ds)}
                            >
                              {c ? (
                                <span className={c.note ? "underline decoration-dotted decoration-indigo-400 underline-offset-2" : ""}>
                                  {c.hours}
                                </span>
                              ) : "—"}
                            </td>
                          );
                        })}
                        <td className="p-2 text-center font-semibold">{tot.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {selectedDay && (
              <div className="mt-2 border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-900/25 rounded-lg p-3 text-sm">
                <div className="font-semibold text-indigo-800 dark:text-indigo-200 mb-1">
                  {dayjs(selectedDay).format("dddd, MMM D")}
                  {(() => {
                    const st = dayEntries.find((e) => e.day_type)?.day_type;
                    if (st) return <Tag color={st === "half" ? "orange" : "green"} className="!ml-2">{st === "half" ? "Half day" : "Full day"}</Tag>;
                    const h = dayEntries.reduce((s2, e) => s2 + e.hours, 0);
                    return h > 0 ? ` — ${h.toFixed(2)} hours` : null;
                  })()}
                </div>
                {dayEntries.length === 0 ? (
                  <div className="text-ink-2">No entries this day.</div>
                ) : dayEntries.map((e) => (
                  <div key={e.id} className="flex gap-3 py-0.5">
                    <span className="font-medium min-w-[90px]">{projectById.get(e.project_id)?.name || e.project_id.slice(0, 8)}</span>
                    {e.hours > 0 && <span className="tabular-nums min-w-[44px]">{e.hours.toFixed(2)}h</span>}
                    {e.note && <span className="text-ink-2 italic">“{e.note}”</span>}
                  </div>
                ))}
                <div className="text-[11px] text-ink-3 mt-1">← → move between days</div>
              </div>
            )}
          </div>

          {/* AI summary of the month this week belongs to. */}
          {ts && <MonthSummary month={dayjs(ts.period_start).format("YYYY-MM")} userId={ts.user_id} compact />}

          {/* Entry notes, surfaced as a list */}
          {notedEntries.length > 0 && (
            <div>
              <div className="text-xs uppercase tracking-wide text-ink-2 mb-1">Entry notes</div>
              <div className="border rounded-lg divide-y">
                {notedEntries.map((e) => (
                  <div key={e.id} className="flex gap-3 p-2 text-sm">
                    <span className="text-ink-2 whitespace-nowrap tabular-nums">
                      {dayjs(e.date).format("ddd")} · {projectById.get(e.project_id)?.name || e.project_id.slice(0, 8)}
                    </span>
                    <span className="flex-1">“{e.note}”</span>
                    <LagChip date={e.date} writtenAt={e.updated_at} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* History, humanized */}
          <div>
            <div className="text-xs uppercase tracking-wide text-ink-2 mb-1">History</div>
            <div className="border rounded-lg px-3 pt-3 bg-surface-2 max-h-52 overflow-y-auto">
              {(steps || []).length === 0 ? (
                <span className="text-ink-3 text-sm block pb-3">No history yet.</span>
              ) : (
                <Timeline
                  items={(steps || []).map((s: TimesheetStep) => ({
                    key: s.id,
                    // The dot carries the verdict, which is what a reviewer
                    // scans this list for.
                    color: STEP_TONE[s.step] || "gray",
                    children: (
                      <div className="text-sm">
                        <span className="font-medium">{STEP_LABELS[s.step] || s.step.replace(/_/g, " ")}</span>
                        <span className="text-ink-2 ml-2 text-xs">
                          <Tooltip title={formatDateTime(s.created_at)}>{timeAgo(s.created_at)}</Tooltip>
                          {s.actor_id ? ` · ${userById.get(s.actor_id)?.name || s.actor_id.slice(0, 8)}` : ""}
                        </span>
                        {s.note && <div className="text-ink">{s.note}</div>}
                        {renderDiff((s.diff || {}) as Record<string, unknown>, projectById)}
                      </div>
                    ),
                  }))}
                />
              )}
            </div>
          </div>

        </div>
      )}

      <ReasonModal
        state={reasonFor}
        onCancel={() => setReasonFor(null)}
        onSubmit={async (note) => {
          const s = reasonFor!;
          setReasonFor(null);
          await decide(s.action, note);
        }}
      />
    </Drawer>
  );
}

// ── Private reviewer feedback ───────────────────────────────────────────
// Backend enforces visibility (employee gets 403). UI here just renders
// what the caller is allowed to see and gives them a composer if they're
// a reviewer for this timesheet. We optimistically assume they are; if not,
// the GET returns 403 and we hide the whole section.
interface TimesheetFeedbackRow {
  id: string;
  timesheet_id: string;
  reviewer_id: string | null;
  reviewer_role: string;
  body: string;
  created_at: string;
  updated_at: string;
}

function FeedbackSection({
  timesheetId, userById,
}: { timesheetId: string; userById: Map<string, UserRow> }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const queryKey = ["ts-feedback", timesheetId];

  const { data: me } = useQuery({
    queryKey: ["me"], queryFn: () => api.get<{ id: string; is_admin: boolean }>("/auth/me"),
  });

  const { data, isError } = useQuery({
    queryKey,
    queryFn: async () => {
      try {
        return await api.get<{ rows: TimesheetFeedbackRow[] }>(
          `/timesheets/${timesheetId}/feedback`,
        );
      } catch (e: any) {
        // 403 = not a reviewer (or employee). Treat as "hide section."
        if (e?.status === 403) return null;
        throw e;
      }
    },
  });

  const [draft, setDraft] = useState("");
  const [posting, setPosting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");

  if (isError || data === null) return null;  // Caller isn't a reviewer; hide entirely.

  const rows = data?.rows || [];
  const myRow = me ? rows.find((r) => r.reviewer_id === me.id) : null;

  const [savingEdit, setSavingEdit] = useState(false);

  async function postNew() {
    const body = draft.trim();
    if (!body || posting) return;
    setPosting(true);
    try {
      await api.post(`/timesheets/${timesheetId}/feedback`, { body });
      setDraft("");
      message.success("Feedback posted");
      qc.invalidateQueries({ queryKey });
    } catch (e: any) {
      message.error(e?.detail?.detail || "Failed to post");
    } finally {
      setPosting(false);
    }
  }

  async function saveEdit(id: string) {
    const body = editBody.trim();
    if (!body || savingEdit) return;
    setSavingEdit(true);
    try {
      await api.patch(`/timesheet-feedback/${id}`, { body });
      setEditingId(null);
      message.success("Feedback updated");
      qc.invalidateQueries({ queryKey });
    } catch (e: any) {
      message.error(e?.detail?.detail || "Failed to save");
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="border rounded p-3 bg-amber-50/40 dark:bg-amber-900/25 border-amber-200 dark:border-amber-800">
      <div className="flex items-center gap-2 mb-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-200">
          Reviewer feedback
        </span>
        <span className="text-[10px] text-amber-700 dark:text-amber-400">
          Private — not shown to the employee
        </span>
      </div>

      {rows.length === 0 && !myRow && (
        <div className="text-sm text-ink-2 mb-2 italic">
          No feedback yet.
        </div>
      )}

      <ul className="space-y-2">
        {rows.map((r) => {
          const author = r.reviewer_id ? userById.get(r.reviewer_id) : null;
          const isOwn = !!me && r.reviewer_id === me.id;
          const isEditing = editingId === r.id;
          return (
            <li key={r.id} className="bg-surface border border-amber-200 dark:border-amber-800 rounded p-2">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-medium text-ink">
                  {author?.name || "Unknown"}
                </span>
                <Tag color={r.reviewer_role === "resource_manager" ? "purple" : "blue"}>
                  {r.reviewer_role === "resource_manager" ? "Resource Manager" : "Line Manager"}
                </Tag>
                <span className="text-[10px] text-ink-2">
                  {dayjs(r.updated_at).format("MMM D, HH:mm")}
                </span>
                {isOwn && !isEditing && (
                  <Button
                    type="link" size="small"
                    onClick={() => { setEditingId(r.id); setEditBody(r.body); }}
                  >
                    Edit
                  </Button>
                )}
              </div>
              {isEditing ? (
                <div>
                  <Input.TextArea
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    autoSize={{ minRows: 2, maxRows: 8 }}
                  />
                  <div className="flex justify-end gap-2 mt-1">
                    <Button size="small" onClick={() => setEditingId(null)}>Cancel</Button>
                    <Button size="small" type="primary" loading={savingEdit} onClick={() => saveEdit(r.id)}>
                      Save
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="text-sm text-ink whitespace-pre-wrap">{r.body}</div>
              )}
            </li>
          );
        })}
      </ul>

      {!myRow && (
        <div className="mt-2">
          <Input.TextArea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Leave your private feedback…"
            autoSize={{ minRows: 2, maxRows: 6 }}
          />
          <div className="flex justify-end mt-1.5">
            <Button
              type="primary" size="small"
              loading={posting} disabled={!draft.trim()}
              onClick={postNew}
            >
              Post feedback
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Inline week review inside the expanded row: seven day cells with hours,
 *  note excerpts and leave/holiday badges, warning flags, and the quick
 *  Approve — which exists only here, after the week is on screen. */
function WeekExpand({ ts, canDecide, onApprove, onReturn, onOpenFull }: {
  ts: Timesheet;
  canDecide: boolean;
  onApprove: () => void;
  onReturn: () => void;
  onOpenFull: () => void;
}) {
  const leaves = useQuery({
    queryKey: ["expand-leaves", ts.user_id, ts.period_start],
    queryFn: () => leaveApi.list({
      user_id: ts.user_id, status: ["approved"],
      start_date: ts.period_start, end_date: ts.period_end, limit: 10,
    }),
    staleTime: 60_000,
  });
  const holidays = useQuery({
    queryKey: ["holidays", dayjs(ts.period_start).year()],
    queryFn: () => leaveApi.listHolidays(dayjs(ts.period_start).year()),
    staleTime: 300_000,
  });
  const holidayByDate = new Map((holidays.data || []).filter((h) => !h.optional).map((h) => [h.date, h.name]));
  const leaveByDate = new Map<string, { half: boolean; slot?: string | null }>();
  for (const lr of leaves.data || []) {
    let d = dayjs(lr.start_date);
    const end = dayjs(lr.end_date);
    while (!d.isAfter(end, "day")) {
      leaveByDate.set(d.format("YYYY-MM-DD"), { half: !!lr.half_day, slot: lr.half_day_slot });
      d = d.add(1, "day");
    }
  }
  const leaveDates = new Set(leaveByDate.keys());

  const days = Array.from({ length: 7 }, (_, i) => dayjs(ts.period_start).add(i, "day"));
  const byDay = new Map<string, typeof ts.entries>();
  for (const e of ts.entries) {
    const k = e.date;
    byDay.set(k, [...(byDay.get(k) || []), e]);
  }
  const flags: string[] = [];
  const exp = ts.expected_hours ?? 40;
  const noNoteDays = days.filter((d) => {
    const ds = d.format("YYYY-MM-DD");
    const cells = byDay.get(ds) || [];
    const isOff = d.day() === 0 || d.day() === 6 || holidayByDate.has(ds)
      || (leaveByDate.has(ds) && leaveByDate.get(ds)!.half !== true);
    return !isOff && cells.some((e) => e.hours > 0) && !cells.some((e) => e.note?.trim());
  });
  if (noNoteDays.length) flags.push(`${noNoteDays.length} day(s) with hours but no note`);
  if (ts.total_hours < exp - 0.01 && leaveDates.size === 0 && holidayByDate.size === 0) {
    flags.push("short week with no leave or holiday explaining it");
  }

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <div className="grid grid-cols-2 sm:grid-cols-7 gap-1.5">
        {days.map((d) => {
          const ds = d.format("YYYY-MM-DD");
          const cells = byDay.get(ds) || [];
          const hours = cells.reduce((s2, e) => s2 + (e.hours || 0), 0);
          const dayState = cells.find((e) => e.day_type)?.day_type as "full" | "half" | undefined;
          const notes = cells.filter((e) => e.note?.trim());
          const weekend = d.day() === 0 || d.day() === 6;
          const holiday = holidayByDate.get(ds);
          const leave = leaveByDate.get(ds);
          const halfLeave = leave?.half === true;
          const fullLeave = !!leave && !halfLeave;
          const workingDay = !weekend && !holiday && !fullLeave;
          return (
            <div key={ds} className={`rounded-lg border px-2 py-1.5 text-[12px] min-w-0 ${
              weekend || holiday || fullLeave ? "border-line bg-surface-2/60 text-ink-3" : "border-line bg-surface"
            }`}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-ink-2">{d.format("dd D")}</span>
                {/* The day state is the number now (2026-08-31); typed hours
                    show only on legacy weeks. An empty working day stays
                    visibly owed. */}
                {dayState ? (
                  <span className={`text-[11px] font-semibold ${dayState === "half" ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                    {dayState === "half" ? "Half" : "Full"}
                  </span>
                ) : (
                  <span className={`tabular-nums ${hours > 0 ? "text-ink font-medium" : workingDay ? "text-amber-600 dark:text-amber-400" : "text-ink-3"}`}>
                    {hours > 0 ? `${parseFloat(hours.toFixed(2))}h` : workingDay || halfLeave ? "—" : ""}
                  </span>
                )}
              </div>
              {holiday && <Tag className="!m-0" color="default">{holiday}</Tag>}
              {fullLeave && <Tag className="!m-0" color="blue">On leave</Tag>}
              {halfLeave && (
                <Tag className="!m-0 !mb-1" color="cyan">
                  ½ leave{leave?.slot ? ` · ${leave.slot} half` : ""}
                </Tag>
              )}
              {weekend && !holiday && !leave && <span className="text-[11px]">Weekend</span>}
              {!fullLeave && !holiday && !weekend && (
                notes.length > 0 ? (
                  <div className="text-ink-2 leading-snug" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                    {notes.map((e) => e.note).join(" · ")}
                  </div>
                ) : hours > 0 ? (
                  <span className="text-amber-600 dark:text-amber-400 text-[11px]">hours, no note</span>
                ) : halfLeave ? (
                  <span className="text-amber-600 dark:text-amber-400 text-[11px]">worked half has no update yet</span>
                ) : (
                  <span className="text-ink-3 text-[11px]">no entry</span>
                )
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <span className="text-[12px] text-ink-2">
          Week total <b className="text-ink tabular-nums">
            {(ts.total_days || 0) > 0 || ts.total_hours === 0
              ? `${(ts.total_days || 0) % 1 ? (ts.total_days || 0).toFixed(1) : (ts.total_days || 0)}d`
              : ts.total_hours.toFixed(1)}
          </b> / {(ts.total_days || 0) > 0 || ts.total_hours === 0 ? `${Math.max(1, Math.round(exp / 8))}d` : exp} expected
          {leaveDates.size > 0 && (() => {
            const halves = Array.from(leaveByDate.values()).filter((l) => l.half).length;
            const fulls = leaveDates.size - halves;
            const parts = [];
            if (fulls) parts.push(`${fulls} full`);
            if (halves) parts.push(`${halves} half`);
            return <span className="text-sky-600 dark:text-sky-400"> · approved leave: {parts.join(" + ")} day(s)</span>;
          })()}
        </span>
        {flags.map((f) => (
          <span key={f} className="text-[12px] text-amber-600 dark:text-amber-400">⚠ {f}</span>
        ))}
        <div className="flex-1" />
        <Button size="small" type="text" onClick={onOpenFull}>Full review ›</Button>
        {canDecide && (
          <>
            <Button size="small" icon={<RollbackOutlined />} onClick={onReturn}>Return…</Button>
            <Button size="small" type="primary" icon={<CheckOutlined />} onClick={onApprove}>
              Approve
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
