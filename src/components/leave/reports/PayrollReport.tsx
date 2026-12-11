"use client";
/** Payroll — one row per person for the month, ending in payable days and loss of pay.
 *  Reads the nightly attendance record + approved leave through /leave-reports/payroll. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { App, Button, Segmented, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { DownloadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { api, downloadAuthed } from "@/lib/api";
import { attendanceApi } from "@/lib/attendance";
import { Avatar, ProgressBar } from "@/components/ui";
import { Can } from "@/lib/permissions";

export interface PayrollPerson { user_id: string; name: string; department: string | null; tracked: boolean; working: number; present: number; half: number; paid: number; unpaid: number; absent: number; fixable: number; holiday: number; overrides: number; payable: number; lop: number; pending_days: number }
export interface PayrollOut {
  month: string; from: string; to: string; counted_until: string; generated_at: string; scope: string;
  state: { status: "open" | "closed"; closed_at: string | null; closed_by: string | null; export_version: number; reopened_at: string | null };
  working_days: number; counted_working_days: number; holidays: { date: string; name: string }[];
  total: { people: number; tracked: number; not_tracked: number; payable: number; lop: number; present: number; half: number; paid: number; unpaid: number; absent: number; fixable: number; pending_requests: number; pending_days: number; overrides: number };
  people: PayrollPerson[];
  leave: { id: string; user_id: string; name: string; type: string; kind: string; paid: boolean; start_date: string; end_date: string; days: number; sandwich_days: number; lop_days: number; status: string; half_day: boolean }[];
  carried: { user_id: string; name: string; day?: string; from?: string; to?: string; days?: number; note?: string }[];
  by_department: { department: string; people: number; payable: number; lop: number; fixable: number }[];
  options: { departments: { id: string; name: string }[]; managers: { id: string; name: string }[] };
}
const n1 = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const Pill = ({ tone, children }: { tone: "good" | "warn" | "bad" | "mute" | "violet"; children: React.ReactNode }) => (
  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${tone === "good" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : tone === "warn" ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : tone === "bad" ? "bg-rose-500/10 text-rose-600 dark:text-rose-400" : tone === "violet" ? "bg-violet-500/10 text-violet-700 dark:text-violet-400" : "bg-ink/10 text-ink-2"}`}>{children}</span>
);

export function PayrollReport({ month, qs }: { month: string; qs: string }) {
  const { message } = App.useApp();
  const [view, setView] = useState<"all" | "lop" | "fixable" | "untracked">("all");
  const q = useQuery({ queryKey: ["leave-reports", "payroll", month, qs], queryFn: () => api.get<PayrollOut>(`/leave-reports/payroll?month=${month}${qs}`), staleTime: 60_000 });
  const d = q.data; const t = d?.total;
  const rows = (d?.people ?? []).filter((p) => view === "all" ? true : view === "lop" ? p.lop > 0 : view === "fixable" ? p.fixable > 0 : !p.tracked);
  const closed = d?.state.status === "closed";
  const monthLabel = dayjs(month + "-01").format("MMMM YYYY");
  const ended = dayjs(month + "-01").endOf("month").isBefore(dayjs(), "day");
  async function closeMonth() {
    try { await attendanceApi.close(month); message.success(`${monthLabel} closed — the versioned CSV went to payroll`); q.refetch(); }
    catch (e) { message.error((e as Error).message); }
  }
  const cols: ColumnsType<PayrollPerson> = [
    { title: "Person", key: "name", fixed: "left", width: 220, render: (_v, p) => <span className="flex items-center gap-2 min-w-0"><Avatar name={p.name} size={24} /><span className="min-w-0"><span className={`block truncate ${p.tracked ? "text-ink" : "text-ink-3"}`}>{p.name}</span><span className="block truncate text-[11px] text-ink-3">{p.department || "—"}</span></span></span> },
    { title: "Working", key: "working", width: 100, align: "right", render: (_v, p) => <span className="tabular-nums">{p.working}</span> },
    { title: "Present", key: "present", width: 84, align: "right", render: (_v, p) => p.tracked ? <span className="tabular-nums">{n1(p.present)}</span> : <span className="text-ink-3">—</span> },
    { title: "Half", key: "half", width: 70, align: "right", render: (_v, p) => p.tracked ? <span className="tabular-nums">{n1(p.half)}</span> : <span className="text-ink-3">—</span> },
    { title: "Paid leave", key: "paid", width: 96, align: "right", render: (_v, p) => <span className="tabular-nums">{n1(p.paid)}</span> },
    { title: "Unpaid", key: "unpaid", width: 84, align: "right", render: (_v, p) => <span className={`tabular-nums ${p.unpaid ? "text-violet-700 dark:text-violet-400" : ""}`}>{n1(p.unpaid)}</span> },
    { title: "Absent", key: "absent", width: 84, align: "right", render: (_v, p) => p.tracked ? <span className={`tabular-nums ${p.absent ? "text-rose-600 dark:text-rose-400" : ""}`}>{n1(p.absent)}</span> : <span className="text-ink-3">—</span> },
    { title: "Holiday", key: "holiday", width: 84, align: "right", render: (_v, p) => p.tracked ? <span className="tabular-nums">{n1(p.holiday)}</span> : <span className="text-ink-3">—</span> },
    { title: "Payable", key: "payable", width: 96, align: "right", sorter: (a, b) => a.payable - b.payable, render: (_v, p) => <span className="tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">{n1(p.payable)}</span> },
    { title: "LOP", key: "lop", width: 76, align: "right", sorter: (a, b) => a.lop - b.lop, defaultSortOrder: "descend", render: (_v, p) => <span className={`tabular-nums font-semibold ${p.lop ? "text-rose-600 dark:text-rose-400" : "text-ink-3"}`}>{n1(p.lop)}</span> },
    { title: "Status", key: "status", render: (_v, p) => <span className="flex flex-wrap gap-1">
      {!p.tracked && <Pill tone="mute">not tracked</Pill>}
      {p.tracked && p.fixable > 0 && <Pill tone="warn">{n1(p.fixable)} fixable</Pill>}
      {p.tracked && p.absent > 0 && p.fixable === 0 && <Pill tone="bad">{n1(p.absent)} absent</Pill>}
      {p.unpaid > 0 && <Pill tone="violet">unpaid leave</Pill>}
      {p.pending_days > 0 && <Pill tone="mute">leave pending {n1(p.pending_days)} d</Pill>}
      {p.tracked && p.lop === 0 && p.fixable === 0 && p.pending_days === 0 && <Pill tone="good">clean</Pill>}
    </span> },
  ];
  return (
    <div className="space-y-4">
      {d && (
        <div className={`flex flex-wrap items-center gap-3 rounded-md border px-3 py-2 text-[12.5px] ${closed ? "border-emerald-500/30 bg-emerald-500/5" : "border-amber-500/30 bg-amber-500/5"}`}>
          {closed ? <Pill tone="good">Closed · v{d.state.export_version}</Pill> : <Pill tone="warn">Open · provisional</Pill>}
          <span className="text-ink-2">{closed
            ? <>Frozen {d.state.closed_at ? dayjs(d.state.closed_at).format("D MMM, HH:mm") : ""}{d.state.closed_by ? ` by ${d.state.closed_by}` : ""}. Later corrections appear under “Carried” next month.</>
            : <><b className="text-ink">Updates nightly through {dayjs(d.counted_until).format("D MMM")}.</b> {n1(t!.fixable)} absent days are still fixable by the people themselves; {t!.pending_requests} leave request{t!.pending_requests === 1 ? "" : "s"} pending would change {n1(t!.pending_days)} days. Figures become final at month close.</>}
          </span>
          <span className="ml-auto flex items-center gap-2">
            <Button size="small" icon={<DownloadOutlined />} onClick={() => downloadAuthed(`/leave-reports/payroll?month=${month}${qs}&format=csv`, `payroll-${month}.csv`)}>CSV</Button>
            {!closed && ended && <Can module="leaves" action="edit" minScope="team"><Button size="small" type="primary" href={`/admin/attendance/grid?month=${month}&close=1`}>Close month…</Button></Can>}
            {closed && <Button size="small" onClick={() => downloadAuthed(`/attendance-days/export?month=${month}`, `attendance-${month}.csv`)}>Payroll CSV v{d.state.export_version}</Button>}
          </span>
        </div>
      )}
      <div className="grid grid-cols-3 md:grid-cols-7 gap-2">
        {([["People", t ? `${t.people}` : "…", t ? `${t.tracked} tracked · ${t.not_tracked} not` : "", ""],
           ["Working days", d ? `${d.working_days}` : "…", d ? `${d.holidays.length} holiday${d.holidays.length === 1 ? "" : "s"}` : "", ""],
           ["Payable days", t ? n1(t.payable) : "…", "present + half + paid leave + holiday", "text-emerald-700 dark:text-emerald-400"],
           ["Loss of pay", t ? n1(t.lop) : "…", t ? `absent ${n1(t.absent)} · unpaid ${n1(t.unpaid)}` : "", t?.lop ? "text-rose-600 dark:text-rose-400" : ""],
           ["Paid leave", t ? n1(t.paid) : "…", "approved, in month", ""],
           ["Unpaid leave", t ? n1(t.unpaid) : "…", "approved, in month", t?.unpaid ? "text-violet-700 dark:text-violet-400" : ""],
           ["Still fixable", t ? n1(t.fixable) : "…", "provisional absents", t?.fixable ? "text-amber-700 dark:text-amber-400" : ""],
          ] as [string, string, string, string][]).map(([l, v, s, cls]) => (
          <div key={l} className="rounded-md border border-line bg-surface px-3 py-2"><div className="text-[11px] uppercase tracking-wide text-ink-3">{l}</div><div className={`text-2xl font-semibold tabular-nums leading-tight ${cls || "text-ink"}`}>{v}</div><div className="text-[11.5px] text-ink-3 truncate">{s}</div></div>
        ))}
      </div>
      <div className="rounded-md border border-line bg-surface">
        <div className="px-4 py-2.5 border-b border-line flex flex-wrap items-center gap-2">
          <div><div className="font-medium text-ink">Payroll sheet</div><div className="text-[11.5px] text-ink-3">One row per person · red costs pay · sorted by loss of pay</div></div>
          <Segmented className="ml-auto" size="small" value={view} onChange={(v) => setView(v as typeof view)} options={[{ label: "All", value: "all" }, { label: "With LOP", value: "lop" }, { label: "Fixable", value: "fixable" }, { label: "Not tracked", value: "untracked" }]} />
        </div>
        <Table<PayrollPerson> rowKey="user_id" size="small" loading={q.isLoading} dataSource={rows} columns={cols} pagination={false} scroll={{ x: 1180 }}
          summary={() => t ? (
            <Table.Summary fixed><Table.Summary.Row className="font-semibold bg-surface-2">
              <Table.Summary.Cell index={0}>Total · {t.people} people</Table.Summary.Cell>
              <Table.Summary.Cell index={1} align="right"><span className="tabular-nums">{d!.working_days}</span></Table.Summary.Cell>
              <Table.Summary.Cell index={2} align="right"><span className="tabular-nums">{n1(t.present)}</span></Table.Summary.Cell>
              <Table.Summary.Cell index={3} align="right"><span className="tabular-nums">{n1(t.half)}</span></Table.Summary.Cell>
              <Table.Summary.Cell index={4} align="right"><span className="tabular-nums">{n1(t.paid)}</span></Table.Summary.Cell>
              <Table.Summary.Cell index={5} align="right"><span className="tabular-nums">{n1(t.unpaid)}</span></Table.Summary.Cell>
              <Table.Summary.Cell index={6} align="right"><span className="tabular-nums">{n1(t.absent)}</span></Table.Summary.Cell>
              <Table.Summary.Cell index={7} align="right" />
              <Table.Summary.Cell index={8} align="right"><span className="tabular-nums text-emerald-700 dark:text-emerald-400">{n1(t.payable)}</span></Table.Summary.Cell>
              <Table.Summary.Cell index={9} align="right"><span className="tabular-nums text-rose-600 dark:text-rose-400">{n1(t.lop)}</span></Table.Summary.Cell>
              <Table.Summary.Cell index={10} />
            </Table.Summary.Row></Table.Summary>
          ) : null} locale={{ emptyText: <span className="text-ink-3">No one in scope for this month</span> }} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-md border border-line bg-surface">
          <div className="px-4 py-2.5 border-b border-line"><div className="font-medium text-ink">Leave in this month</div><div className="text-[11.5px] text-ink-3">What the paid and unpaid columns are made of · hover a count for sandwiched days</div></div>
          <Table rowKey="id" size="small" loading={q.isLoading} dataSource={d?.leave ?? []} pagination={(d?.leave.length ?? 0) > 12 ? { pageSize: 12, size: "small", showSizeChanger: false } : false}
            columns={[
              { title: "Person", dataIndex: "name", render: (v: string) => <span className="text-ink">{v}</span> },
              { title: "Type", key: "type", render: (_v: unknown, r: PayrollOut["leave"][number]) => <Pill tone={r.kind === "wfh" || r.kind === "comp_off" ? "mute" : r.paid ? "good" : "violet"}>{r.type}</Pill> },
              { title: "Dates", key: "dates", render: (_v: unknown, r: PayrollOut["leave"][number]) => <span className="tabular-nums">{dayjs(r.start_date).format("D MMM")}{r.end_date !== r.start_date ? ` – ${dayjs(r.end_date).format("D MMM")}` : ""}</span> },
              { title: "Days", key: "days", align: "right" as const, render: (_v: unknown, r: PayrollOut["leave"][number]) => <Tooltip title={r.sandwich_days ? `incl. ${n1(r.sandwich_days)} sandwiched weekend/holiday day(s)` : undefined}><span className={`tabular-nums ${r.sandwich_days ? "underline decoration-dotted underline-offset-4" : ""}`}>{n1(r.days)}</span></Tooltip> },
              { title: "Status", key: "status", render: (_v: unknown, r: PayrollOut["leave"][number]) => r.status === "pending" ? <Pill tone="warn">pending · not counted</Pill> : r.kind === "wfh" ? <Pill tone="mute">counts as present</Pill> : <Pill tone="good">approved</Pill> },
            ]} locale={{ emptyText: <span className="text-ink-3">No leave touches this month</span> }} />
        </div>
        <div className="space-y-4">
          <div className="rounded-md border border-line bg-surface">
            <div className="px-4 py-2.5 border-b border-line"><div className="font-medium text-ink">By department</div><div className="text-[11.5px] text-ink-3">Where the loss of pay sits</div></div>
            <Table rowKey="department" size="small" loading={q.isLoading} dataSource={d?.by_department ?? []} pagination={false}
              columns={[
                { title: "Department", dataIndex: "department" },
                { title: "People", dataIndex: "people", align: "right" as const },
                { title: "Payable", dataIndex: "payable", align: "right" as const, render: (v: number) => <span className="tabular-nums">{n1(v)}</span> },
                { title: "LOP", dataIndex: "lop", align: "right" as const, render: (v: number) => <span className={`tabular-nums ${v ? "text-rose-600 dark:text-rose-400" : "text-ink-3"}`}>{n1(v)}</span> },
                { title: "Share", key: "share", width: 140, render: (_v: unknown, r: PayrollOut["by_department"][number]) => <ProgressBar pct={t?.lop ? (100 * r.lop) / t.lop : 0} size="sm" tone="critical" ariaLabel={r.department} /> },
              ]} />
          </div>
          <div className="rounded-md border border-line bg-surface">
            <div className="px-4 py-2.5 border-b border-line"><div className="font-medium text-ink">Carried from last month</div><div className="text-[11.5px] text-ink-3">Corrections after that close, paid this month</div></div>
            {d && d.carried.length === 0 ? <div className="px-4 py-3 text-[12.5px] text-ink-3">Nothing carried.</div> : (
              <Table rowKey={(r: PayrollOut["carried"][number], i) => `${r.user_id}-${i}`} size="small" loading={q.isLoading} dataSource={d?.carried ?? []} pagination={false}
                columns={[{ title: "Person", dataIndex: "name" }, { title: "What changed", key: "what", render: (_v: unknown, r: PayrollOut["carried"][number]) => <span className="text-ink-2">{r.note || `${r.from || ""} → ${r.to || ""}`}{r.day ? ` · ${dayjs(r.day).format("D MMM")}` : ""}</span> }, { title: "Days", dataIndex: "days", align: "right" as const, render: (v: number) => <span className="tabular-nums">{v != null ? (v > 0 ? `+${n1(v)}` : n1(v)) : "—"}</span> }]} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
