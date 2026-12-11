"use client";
/** Attendance by month (+ absences by person) and Approvals by approver — the two small reports. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Segmented, Table } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { api, downloadAuthed } from "@/lib/api";
import { Avatar, ProgressBar } from "@/components/ui";

const n1 = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const pct = (v: number | null | undefined) => (v == null ? "—" : `${v}%`);
const hrs = (h: number | null | undefined) => (h == null ? "—" : h >= 48 ? `${Math.round(h / 24)} d` : `${Math.round(h)} h`);

interface AttendanceOut {
  months: { month: string; working: number; present: number; half: number; absent: number; fixable: number; leave: number; overrides: number; present_pct: number | null; closed_at: string | null }[];
  people: { user_id: string; name: string; department: string | null; present: number; half: number; absent: number; fixable: number; leave: number; present_pct: number | null }[];
  from: string; to: string;
}
export function AttendanceReport({ qs }: { qs: string }) {
  const [months, setMonths] = useState(6);
  const q = useQuery({ queryKey: ["leave-reports", "attendance", months, qs], queryFn: () => api.get<AttendanceOut>(`/leave-reports/attendance?months=${months}${qs}`), staleTime: 60_000 });
  const d = q.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented size="small" value={months} onChange={(v) => setMonths(Number(v))} options={[{ label: "3 months", value: 3 }, { label: "6 months", value: 6 }, { label: "12 months", value: 12 }]} />
        <span className="text-[12px] text-ink-3">Tracked people only · present % = (present + ½·half) ÷ (present + half + absent)</span>
        <Button size="small" className="ml-auto" icon={<DownloadOutlined />} onClick={() => downloadAuthed(`/leave-reports/attendance?months=${months}${qs}&format=csv`, `attendance-${months}m.csv`)}>CSV</Button>
      </div>
      <div className="rounded-md border border-line bg-surface">
        <div className="px-4 py-2.5 border-b border-line"><div className="font-medium text-ink">By month</div><div className="text-[11.5px] text-ink-3">Working days counted through today for the open month</div></div>
        <Table rowKey="month" size="small" loading={q.isLoading} dataSource={d?.months ?? []} pagination={false} scroll={{ x: 820 }}
          columns={[
            { title: "Month", dataIndex: "month", render: (v: string) => <span className="text-ink">{dayjs(v + "-01").format("MMM YYYY")}</span> },
            { title: "Working", dataIndex: "working", align: "right" as const },
            { title: "Present %", key: "pct", width: 190, render: (_v: unknown, r: AttendanceOut["months"][number]) => <span className="inline-flex items-center gap-2"><ProgressBar pct={r.present_pct ?? 0} size="sm" width={90} tone={(r.present_pct ?? 0) >= 90 ? "complete" : (r.present_pct ?? 0) >= 75 ? "progress" : "attention"} ariaLabel="Present" /><span className="tabular-nums">{pct(r.present_pct)}</span></span> },
            { title: "Half", dataIndex: "half", align: "right" as const, render: (v: number) => n1(v) },
            { title: "Leave", dataIndex: "leave", align: "right" as const, render: (v: number) => n1(v) },
            { title: "Absent", dataIndex: "absent", align: "right" as const, render: (v: number) => <span className={`tabular-nums ${v ? "text-rose-600 dark:text-rose-400" : ""}`}>{n1(v)}</span> },
            { title: "Fixable", dataIndex: "fixable", align: "right" as const, render: (v: number) => <span className={`tabular-nums ${v ? "text-amber-700 dark:text-amber-400" : "text-ink-3"}`}>{n1(v)}</span> },
            { title: "Overrides", dataIndex: "overrides", align: "right" as const, render: (v: number) => n1(v) },
            { title: "Closed", dataIndex: "closed_at", render: (v: string | null) => v ? <span className="inline-flex rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 text-[11px]">{dayjs(v).format("D MMM")}</span> : <span className="inline-flex rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-400 px-2 py-0.5 text-[11px]">open</span> },
          ]} />
      </div>
      <div className="rounded-md border border-line bg-surface">
        <div className="px-4 py-2.5 border-b border-line"><div className="font-medium text-ink">Absences by person</div><div className="text-[11.5px] text-ink-3">{d ? `${dayjs(d.from).format("D MMM YYYY")} → ${dayjs(d.to).format("D MMM YYYY")}` : ""} · most absences first · the number to have before a conversation</div></div>
        <Table rowKey="user_id" size="small" loading={q.isLoading} dataSource={d?.people ?? []} pagination={(d?.people.length ?? 0) > 15 ? { pageSize: 15, size: "small", showSizeChanger: false } : false} scroll={{ x: 760 }}
          columns={[
            { title: "Person", key: "name", render: (_v: unknown, p: AttendanceOut["people"][number]) => <span className="flex items-center gap-2"><Avatar name={p.name} size={22} /><span><span className="block text-ink">{p.name}</span><span className="block text-[11px] text-ink-3">{p.department || "—"}</span></span></span> },
            { title: "Present %", key: "pct", width: 190, render: (_v: unknown, p: AttendanceOut["people"][number]) => <span className="inline-flex items-center gap-2"><ProgressBar pct={p.present_pct ?? 0} size="sm" width={90} tone={(p.present_pct ?? 0) >= 90 ? "complete" : (p.present_pct ?? 0) >= 75 ? "progress" : "attention"} ariaLabel="Present" /><span className="tabular-nums">{pct(p.present_pct)}</span></span> },
            { title: "Present", dataIndex: "present", align: "right" as const, render: (v: number) => n1(v) },
            { title: "Half", dataIndex: "half", align: "right" as const, render: (v: number) => n1(v) },
            { title: "Leave", dataIndex: "leave", align: "right" as const, render: (v: number) => n1(v) },
            { title: "Absent", dataIndex: "absent", align: "right" as const, render: (v: number) => <span className={`tabular-nums font-semibold ${v ? "text-rose-600 dark:text-rose-400" : "text-ink-3"}`}>{n1(v)}</span> },
            { title: "Fixable", dataIndex: "fixable", align: "right" as const, render: (v: number) => <span className={`tabular-nums ${v ? "text-amber-700 dark:text-amber-400" : "text-ink-3"}`}>{n1(v)}</span> },
          ]} locale={{ emptyText: <span className="text-ink-3">No tracked people in scope</span> }} />
      </div>
    </div>
  );
}

interface ApprovalsOut { days: number; rows: { approver_id: string; approver: string; decided: number; approved: number; rejected: number; median_h: number | null; over_48: number; pending: number; oldest_h: number | null }[]; total: { requests: number; decided: number; pending: number; median_h: number | null; over_48: number } }
export function ApprovalsReport({ qs }: { qs: string }) {
  const [days, setDays] = useState(90);
  const q = useQuery({ queryKey: ["leave-reports", "approvals", days, qs], queryFn: () => api.get<ApprovalsOut>(`/leave-reports/approvals?days=${days}${qs}`), staleTime: 60_000 });
  const d = q.data; const t = d?.total;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented size="small" value={days} onChange={(v) => setDays(Number(v))} options={[{ label: "30 days", value: 30 }, { label: "90 days", value: 90 }, { label: "1 year", value: 365 }]} />
        <span className="text-[12px] text-ink-3">Turnaround = decided − applied · over 48 h is flagged</span>
        <Button size="small" className="ml-auto" icon={<DownloadOutlined />} onClick={() => downloadAuthed(`/leave-reports/approvals?days=${days}${qs}&format=csv`, `leave-approvals-${days}d.csv`)}>CSV</Button>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        {([["Requests", t?.requests], ["Decided", t?.decided], ["Median", t ? hrs(t.median_h) : undefined], ["Over 48 h", t?.over_48], ["Pending now", t?.pending]] as [string, number | string | undefined][]).map(([l, v]) => (
          <div key={l} className="rounded-md border border-line bg-surface px-3 py-2"><div className="text-[11px] uppercase tracking-wide text-ink-3">{l}</div><div className={`text-2xl font-semibold tabular-nums leading-tight ${l === "Over 48 h" && v ? "text-amber-700 dark:text-amber-400" : "text-ink"}`}>{v ?? "…"}</div></div>
        ))}
      </div>
      <div className="rounded-md border border-line bg-surface">
        <div className="px-4 py-2.5 border-b border-line"><div className="font-medium text-ink">By approver</div><div className="text-[11.5px] text-ink-3">Requests routed to each person as the first approver</div></div>
        <Table rowKey="approver_id" size="small" loading={q.isLoading} dataSource={d?.rows ?? []} pagination={false} scroll={{ x: 760 }}
          columns={[
            { title: "Approver", dataIndex: "approver", render: (v: string) => <span className="text-ink">{v}</span> },
            { title: "Decided", dataIndex: "decided", align: "right" as const },
            { title: "Approved", dataIndex: "approved", align: "right" as const },
            { title: "Rejected", dataIndex: "rejected", align: "right" as const },
            { title: "Median", dataIndex: "median_h", align: "right" as const, render: (v: number | null) => <span className="tabular-nums">{hrs(v)}</span> },
            { title: "Over 48 h", dataIndex: "over_48", align: "right" as const, render: (v: number) => <span className={`tabular-nums ${v ? "text-amber-700 dark:text-amber-400" : "text-ink-3"}`}>{v}</span> },
            { title: "Pending", dataIndex: "pending", align: "right" as const },
            { title: "Oldest pending", dataIndex: "oldest_h", align: "right" as const, render: (v: number | null) => <span className={`tabular-nums ${(v ?? 0) > 48 ? "text-rose-600 dark:text-rose-400" : ""}`}>{hrs(v)}</span> },
          ]} locale={{ emptyText: <span className="text-ink-3">No leave requests in this window</span> }} />
      </div>
    </div>
  );
}
