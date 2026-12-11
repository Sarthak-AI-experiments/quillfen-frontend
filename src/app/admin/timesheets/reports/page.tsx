"use client";
/**
 * Timesheets → Reports (2026-09-18). People first: activity, attendance and
 * consistency per member — projects are only an activity label and sit last.
 * Days are the unit (full = 1, half = ½); hours are never shown. One page, the
 * layout follows the caller's scope: own (my numbers), team (my reports),
 * department / all (everyone + turnaround by manager). Same pattern as the AI
 * Screener reports: filters in the header, every tile is a door into the
 * register, definitions printed at the bottom so every table agrees.
 */
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DatePicker, Input, Segmented, Select, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { SearchOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import { Avatar, PageHeader, PAGE_SHELL, ProgressBar, SkeletonRows } from "@/components/ui";

// ── types mirror app/routers/timesheet_reports.py ─────────────────────────────
type Scope = "own" | "team" | "department" | "all";
interface Attendance { present: number; half: number; leave: number; absent: number; holiday: number }
interface Person {
  user_id: string; name: string; department: string | null; manager_id: string | null; designation: string | null;
  working_days: number; updated: number; missing: number; missing_dates: string[]; notes: number; same_day_pct: number | null; median_lag: number | null;
  late: number; backdated: number; days_logged: number; days_approved: number; full: number; half: number; by_project: Record<string, number>;
  attendance: Attendance; closed_weeks: number; on_time: number; on_time_pct: number | null; awaiting: number; unsubmitted: number;
  calendar?: { date: string; state: "weekend" | "holiday" | "leave" | "future" | "updated" | "half" | "missing" }[];
}
interface Summary {
  generated_at: string; scope: Scope; from: string; to: string; until: string;
  total: { people: number; working_days: number; updated: number; missing: number; notes: number; same_day_pct: number | null; median_lag: number | null; late: number; backdated: number;
    closed_weeks: number; on_time: number; on_time_pct: number | null; unsubmitted: number; awaiting: number; awaiting_oldest_h: number | null; over_48: number; locked: number;
    days_logged: number; days_approved: number; full: number; half: number; attendance: Attendance; turnaround_median_h: number | null };
  people: Person[]; timing: { by_hour_ist: number[]; by_weekday: number[]; nudge_hour: number };
  managers: { manager_id: string; manager: string; decided: number; median_h: number | null; over_48: number; pending: number; returned: number }[];
  trend: { week_start: string; expected: number; updated: number; pct: number | null; open: boolean }[];
  projects: { project_id: string; code: string | null; name: string; days: number; days_approved: number; people: number; share_pct: number | null }[];
  options: { people: { id: string; name: string }[]; managers: { id: string; name: string }[]; departments: { id: string; name: string }[]; projects: { id: string; name: string; code: string }[] };
}
interface WeekRow {
  id: string; user_id: string; name: string; department: string | null; manager: string | null; period_start: string; period_end: string; status: string; locked: boolean;
  days: number; expected: number; submitted_at: string | null; decided_at: string | null; turnaround_h: number | null; waiting_h: number | null;
  on_time: boolean | null; closed: boolean; unsubmitted: boolean; missing: number; missing_dates: string[];
}
interface Page { total: number; page: number; page_size: number; rows: WeekRow[] }
type Preset = "all" | "awaiting" | "late" | "unsubmitted" | "missing" | "locked";
type Range = "week" | "lastweek" | "month" | "lastmonth" | "4w" | "custom";

const PRESET_LABEL: Record<Preset, string> = { all: "All weeks", awaiting: "Awaiting decision", late: "Submitted late", unsubmitted: "Not submitted", missing: "With missing days", locked: "Locked" };
const STATUS_PILL: Record<string, string> = {
  approved: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400", submitted: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  returned: "bg-rose-500/10 text-rose-600 dark:text-rose-400", rejected: "bg-rose-500/10 text-rose-600 dark:text-rose-400", draft: "bg-ink/10 text-ink-2",
};
const STATUS_WORD: Record<string, string> = { approved: "Approved", submitted: "Submitted", returned: "Returned", rejected: "Rejected", draft: "Draft" };
const Pill = ({ tone, children }: { tone: "good" | "warn" | "bad" | "mute"; children: React.ReactNode }) => (
  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${tone === "good" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : tone === "warn" ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : tone === "bad" ? "bg-rose-500/10 text-rose-600 dark:text-rose-400" : "bg-ink/10 text-ink-2"}`}>{children}</span>
);
const pct = (v: number | null | undefined) => (v == null ? "—" : `${v}%`);
const hrs = (h: number | null | undefined) => (h == null ? "—" : h >= 48 ? `${Math.round(h / 24)} d` : `${Math.round(h)} h`);
const d = (s: string | null | undefined, f = "D MMM") => (s ? dayjs(s).format(f) : "—");
const weekLabel = (a: string, b: string) => `${dayjs(a).format("D MMM")} – ${dayjs(b).format("D MMM")}`;
const missingTone = (n: number) => (n === 0 ? "good" : n <= 2 ? "warn" : "bad");
const sameDayCls = (v: number | null) => (v == null ? "text-ink-3" : v >= 80 ? "text-emerald-700 dark:text-emerald-400" : v >= 50 ? "text-ink" : "text-amber-700 dark:text-amber-400");

export default function TimesheetReportsPage() {
  return <Suspense fallback={<div className={PAGE_SHELL}><SkeletonRows rows={6} cols={4} /></div>}><Inner /></Suspense>;
}

function Inner() {
  useRequirePermission("timesheets", "view");
  const [range, setRange] = useState<Range>("month");
  const [custom, setCustom] = useState<[Dayjs, Dayjs] | null>(null);
  const [userId, setUserId] = useState<string | undefined>();
  const [projectId, setProjectId] = useState<string | undefined>();
  const [deptId, setDeptId] = useState<string | undefined>();
  const [managerId, setManagerId] = useState<string | undefined>();
  const [who, setWho] = useState<"everyone" | "team" | "mine">("everyone");
  const [preset, setPreset] = useState<Preset>("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: "period_start", desc: true });
  const registerRef = useRef<HTMLDivElement>(null);

  const { from, to } = useMemo(() => {
    const today = dayjs();
    const mon = today.startOf("week").add(1, "day"); // dayjs weeks start Sunday; ours start Monday
    const monday = today.day() === 0 ? mon.subtract(7, "day") : mon;
    if (range === "week") return { from: monday, to: today };
    if (range === "lastweek") return { from: monday.subtract(7, "day"), to: monday.subtract(1, "day") };
    if (range === "month") return { from: today.startOf("month"), to: today };
    if (range === "lastmonth") return { from: today.subtract(1, "month").startOf("month"), to: today.subtract(1, "month").endOf("month") };
    if (range === "4w") return { from: today.subtract(27, "day"), to: today };
    if (custom) return { from: custom[0], to: custom[1] };
    return { from: today.startOf("month"), to: today };
  }, [range, custom]);

  const baseQs = useMemo(() => {
    const p = new URLSearchParams();
    p.set("from", from.format("YYYY-MM-DD")); p.set("to", to.format("YYYY-MM-DD"));
    if (who === "mine") p.set("mine", "true");
    else if (userId) p.set("user_id", userId);
    if (projectId) p.set("project_id", projectId);
    if (deptId) p.set("department_id", deptId);
    if (managerId) p.set("manager_id", managerId);
    return p;
  }, [from, to, who, userId, projectId, deptId, managerId]);

  const summaryQ = useQuery({ queryKey: ["ts-reports", "summary", baseQs.toString()], queryFn: () => api.get<Summary>(`/timesheets/reports/summary?${baseQs}`), staleTime: 60_000 });
  const registerQs = useMemo(() => {
    const p = new URLSearchParams(baseQs);
    p.set("preset", preset); if (q.trim()) p.set("q", q.trim());
    p.set("sort", sort.key); p.set("desc", String(sort.desc)); p.set("page", String(page)); p.set("page_size", String(pageSize));
    return p;
  }, [baseQs, preset, q, sort, page, pageSize]);
  const registerQ = useQuery({ queryKey: ["ts-reports", "weeks", registerQs.toString()], queryFn: () => api.get<Page>(`/timesheets/reports/weeks?${registerQs}`), placeholderData: (prev) => prev });
  useEffect(() => { setPage(1); }, [baseQs, preset, q, sort]);

  const s = summaryQ.data; const t = s?.total;
  const scope: Scope = s?.scope ?? "own";
  const own = scope === "own";
  const wide = scope === "all" || scope === "department";
  // "My team" for an admin means: people whose manager is me — the API filters by manager_id, so we need our own id.
  const meQ = useQuery({ queryKey: ["me"], queryFn: () => api.get<{ id: string }>("/auth/me"), staleTime: 5 * 60_000 });
  const me = meQ.data;
  const jumpTo = (p: Preset) => { setPreset(p); setTimeout(() => registerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); };
  const projName = (id: string) => { const p = s?.options.projects.find((x) => x.id === id); return p ? p.name : "—"; };
  const single = s && s.people.length === 1 ? s.people[0] : null;
  const maxHour = Math.max(1, ...(s?.timing.by_hour_ist ?? [0])); const maxDay = Math.max(1, ...(s?.timing.by_weekday ?? [0]));
  const openWeek = (r: WeekRow) => { window.location.href = own ? `/admin/timesheets?week=${r.period_start}` : `/admin/timesheets/team?open=${r.id}`; };

  const peopleCols: ColumnsType<Person> = [
    { title: "Person", key: "name", fixed: "left", width: 220, render: (_v, p) => <span className="flex items-center gap-2 min-w-0"><Avatar name={p.name} size={24} /><span className="min-w-0"><span className="block truncate text-ink">{p.name}</span><span className="block truncate text-[11px] text-ink-3">{[p.designation, p.department].filter(Boolean).join(" · ") || "—"}</span></span></span> },
    ...(wide ? [{ title: "Manager", key: "mgr", width: 140, render: (_v: unknown, p: Person) => <span className="text-ink-2">{s?.options.managers.find((m) => m.id === p.manager_id)?.name || "—"}</span> }] : []),
    { title: "Updated", key: "updated", width: 150, align: "right", sorter: (a, b) => a.updated / (a.working_days || 1) - b.updated / (b.working_days || 1), render: (_v, p) => <span className="inline-flex items-center gap-2 justify-end"><ProgressBar pct={p.working_days ? (100 * p.updated) / p.working_days : 0} size="sm" width={56} tone={p.missing === 0 ? "complete" : p.missing <= 2 ? "progress" : "attention"} ariaLabel="Updated" /><span className="tabular-nums">{p.updated} / {p.working_days}</span></span> },
    { title: "Missing", key: "missing", width: 104, align: "center", sorter: (a, b) => a.missing - b.missing, defaultSortOrder: "descend", render: (_v, p) => <Pill tone={missingTone(p.missing)}>{p.missing}</Pill> },
    { title: "Same-day", key: "same", width: 110, align: "right", sorter: (a, b) => (a.same_day_pct ?? -1) - (b.same_day_pct ?? -1), render: (_v, p) => <span className={`tabular-nums ${sameDayCls(p.same_day_pct)}`}>{pct(p.same_day_pct)}</span> },
    { title: "On time", key: "ontime", width: 104, align: "right", sorter: (a, b) => (a.on_time_pct ?? -1) - (b.on_time_pct ?? -1), render: (_v, p) => <span className="tabular-nums">{p.closed_weeks ? pct(p.on_time_pct) : <span className="text-ink-3">—</span>}</span> },
    { title: wide ? "Awaiting" : "Awaiting me", key: "await", width: 100, align: "right", render: (_v, p) => <span className="tabular-nums">{p.awaiting || <span className="text-ink-3">0</span>}</span> },
    { title: "Present · half · leave", key: "att", width: 200, render: (_v, p) => <span className="tabular-nums text-ink-2">{p.attendance.present} · {p.attendance.half} · {p.attendance.leave}{p.attendance.absent ? <> · <Pill tone="bad">{p.attendance.absent} absent</Pill></> : null}</span> },
    { title: "Days by project", key: "proj", width: 340, render: (_v, p) => <span className="block truncate text-ink-2 text-[12px]" title={Object.entries(p.by_project).sort((a, b) => b[1] - a[1]).map(([id, n]) => `${projName(id)} ${n}`).join(" · ")}>{Object.entries(p.by_project).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => `${projName(id)} ${n}`).join(" · ") || "—"}</span> },
  ];
  const weekCols: ColumnsType<WeekRow> = [
    ...(own ? [] : [{ title: "Person", key: "name", width: 180, sorter: true, render: (_v: unknown, r: WeekRow) => <span className="text-ink">{r.name}</span> }]),
    { title: "Week", key: "period_start", width: 150, sorter: true, render: (_v, r) => <span className="tabular-nums">{weekLabel(r.period_start, r.period_end)}</span> },
    { title: "Status", key: "status", width: 110, sorter: true, render: (_v, r) => <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_PILL[r.status] || STATUS_PILL.draft}`}>{r.locked ? "Locked" : r.closed ? STATUS_WORD[r.status] : r.status === "draft" ? "In progress" : STATUS_WORD[r.status]}</span> },
    { title: "Days", key: "days", width: 90, align: "right", sorter: true, render: (_v, r) => <span className="tabular-nums">{r.days} <span className="text-ink-3">/ {r.expected}</span></span> },
    { title: "Submitted", key: "submitted_at", width: 190, sorter: true, render: (_v, r) => r.submitted_at ? <span className="tabular-nums">{d(r.submitted_at, "ddd D MMM, HH:mm")} {r.on_time === true ? <Pill tone="good">on time</Pill> : r.on_time === false ? <Pill tone="warn">late</Pill> : null}</span> : r.unsubmitted ? <Pill tone="bad">not submitted</Pill> : <span className="text-ink-3">—</span> },
    { title: "Decided", key: "decided_at", width: 150, sorter: true, render: (_v, r) => <span className="tabular-nums text-ink-2">{d(r.decided_at, "ddd D MMM, HH:mm")}</span> },
    { title: "Turnaround", key: "turnaround_h", width: 110, align: "right", sorter: true, render: (_v, r) => r.status === "submitted" ? <span className={`tabular-nums ${(r.waiting_h ?? 0) > 48 ? "text-amber-700 dark:text-amber-400" : "text-ink-2"}`}>{hrs(r.waiting_h)} waiting</span> : <span className={`tabular-nums ${(r.turnaround_h ?? 0) > 48 ? "text-amber-700 dark:text-amber-400" : ""}`}>{hrs(r.turnaround_h)}</span> },
    { title: "Missing", key: "missing", sorter: true, render: (_v, r) => r.missing ? <span className="text-rose-600 dark:text-rose-400 text-[12px]">{r.missing_dates.map((x) => dayjs(x).format("ddd D")).join(" · ")}</span> : <span className="text-ink-3">—</span> },
  ];
  const onTableChange = (pg: { current?: number; pageSize?: number }, _f: unknown, sorter: unknown) => {
    const sx = (Array.isArray(sorter) ? sorter[0] : sorter) as { columnKey?: string; order?: string } | undefined;
    if (sx?.columnKey && sx.order) setSort({ key: String(sx.columnKey), desc: sx.order === "descend" }); else setSort({ key: "period_start", desc: true });
    if (pg.current) setPage(pg.current); if (pg.pageSize) setPageSize(pg.pageSize);
  };

  const tiles: [string, React.ReactNode, Preset, string, string][] = own ? [
    ["Days updated", t ? `${t.updated} / ${t.working_days}` : "…", "all", "working days, minus leave and holidays", ""],
    ["Missing", t?.missing ?? "…", "missing", single?.missing_dates.length ? single.missing_dates.slice(0, 3).map((x) => dayjs(x).format("ddd D")).join(" · ") + (single.missing_dates.length > 3 ? " …" : "") : "nothing missing", t?.missing ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"],
    ["Same-day", pct(t?.same_day_pct), "all", t ? `${t.notes} notes${t.median_lag != null ? ` · median lag ${t.median_lag} d` : ""}` : "", ""],
    ["Full · half", t ? `${t.full} · ${t.half}` : "…", "all", t ? `${t.days_logged} day credits${t.days_approved !== t.days_logged ? ` · ${t.days_approved} approved` : ""}` : "", ""],
    ["Weeks on time", t ? `${t.on_time} / ${t.closed_weeks}` : "…", "late", t?.unsubmitted ? `${t.unsubmitted} not submitted` : "closed weeks", t && t.closed_weeks && t.on_time === t.closed_weeks ? "text-emerald-600 dark:text-emerald-400" : ""],
    ["Attendance", t ? `${t.attendance.present} · ${t.attendance.half} · ${t.attendance.leave}` : "…", "all", "present · half · leave" + (t?.attendance.absent ? ` · ${t.attendance.absent} absent` : ""), ""],
  ] : [
    ["Days updated", t ? `${t.updated} / ${t.working_days}` : "…", "all", t ? `${t.people} people · ${pct(t.working_days ? Math.round((100 * t.updated) / t.working_days) : null)}` : "", ""],
    ["Missing days", t?.missing ?? "…", "missing", t ? `${s!.people.filter((p) => p.missing > 0).length} people with gaps` : "", t?.missing ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"],
    ["Same-day", pct(t?.same_day_pct), "all", t ? `${t.notes} notes · median lag ${t.median_lag ?? "—"} d` : "", ""],
    ["Submitted on time", pct(t?.on_time_pct), "late", t ? `${t.on_time} of ${t.closed_weeks} closed weeks` : "", t && t.on_time_pct != null && t.on_time_pct < 80 ? "text-amber-700 dark:text-amber-400" : ""],
    [wide ? "Awaiting decision" : "Awaiting me", t?.awaiting ?? "…", "awaiting", t?.awaiting ? `oldest ${hrs(t.awaiting_oldest_h)}${t.over_48 ? ` · ${t.over_48} over 48 h` : ""}` : "queue is clear", t?.awaiting ? "text-amber-700 dark:text-amber-400" : ""],
    ["Attendance", t ? pct(t.attendance.present + t.attendance.half + t.attendance.leave + t.attendance.absent ? Math.round((100 * (t.attendance.present + t.attendance.half)) / (t.attendance.present + t.attendance.half + t.attendance.leave + t.attendance.absent)) : null) : "…", "all", t ? `present or half · ${t.attendance.leave} leave · ${t.attendance.absent} absent` : "", ""],
  ];

  return (
    <>
      <PageHeader filters={<>
        <Select value={range} className="!w-[140px]" onChange={(v) => { const r = v as Range; if (r === "custom" && !custom) setCustom([dayjs().startOf("month"), dayjs()]); setRange(r); }}
          options={[{ label: "This week", value: "week" }, { label: "Last week", value: "lastweek" }, { label: "This month", value: "month" }, { label: "Last month", value: "lastmonth" }, { label: "Last 4 weeks", value: "4w" }, { label: "Custom", value: "custom" }]} />
        <DatePicker.RangePicker className="!w-[236px]" allowClear={false} value={[from, to]} onChange={(v) => { if (v && v[0] && v[1]) { setCustom([v[0], v[1]]); setRange("custom"); } }} />
        {!own && <Select allowClear showSearch optionFilterProp="label" placeholder="Person" className="!w-[160px]" value={userId} disabled={who === "mine"} onChange={setUserId} options={(s?.options.people ?? []).map((p) => ({ value: p.id, label: p.name }))} />}
        <Select allowClear showSearch optionFilterProp="label" placeholder="Project" className="!w-[170px]" value={projectId} onChange={setProjectId} options={(s?.options.projects ?? []).map((p) => ({ value: p.id, label: p.name }))} />
        {wide && <Select allowClear showSearch optionFilterProp="label" placeholder="Department" className="!w-[150px]" value={deptId} onChange={setDeptId} options={(s?.options.departments ?? []).map((x) => ({ value: x.id, label: x.name }))} />}
        {wide && <Select allowClear showSearch optionFilterProp="label" placeholder="Manager" className="!w-[150px]" value={managerId} onChange={setManagerId} options={(s?.options.managers ?? []).map((x) => ({ value: x.id, label: x.name }))} />}
        {!own && <Segmented size="small" value={who} onChange={(v) => { setWho(v as typeof who); if (v === "team" && me) setManagerId(me.id); else if (v !== "team" && managerId === me?.id) setManagerId(undefined); }}
          options={[...(wide ? [{ label: "Everyone", value: "everyone" }] : [{ label: "My team", value: "everyone" }]), ...(wide && me ? [{ label: "My team", value: "team" }] : []), { label: "Mine", value: "mine" }]} />}
      </>} />

      <div className={PAGE_SHELL + " space-y-6"}>
        {/* tiles — each one filters the register */}
        <div>
          <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
            {tiles.map(([label, value, p, sub, cls]) => (
              <button key={label} type="button" onClick={() => jumpTo(p)}
                className={`text-left rounded-md border px-3 py-2.5 transition-colors hover:border-indigo-400 dark:hover:border-indigo-500 ${preset === p && p !== "all" ? "border-indigo-500 bg-indigo-50/60 dark:bg-indigo-500/10" : "border-line bg-surface"}`}>
                <div className="text-[11px] uppercase tracking-wide text-ink-3">{label}</div>
                <div className={`text-2xl font-semibold tabular-nums leading-tight ${cls || "text-ink"}`}>{summaryQ.isLoading ? "…" : value}</div>
                <div className="text-[11.5px] text-ink-3 truncate">{sub}</div>
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
            {([["late", "late notes (3–7 d)", t?.late], ["backdated", "backdated (>7 d)", t?.backdated], ["unsubmitted", "closed weeks not submitted", t?.unsubmitted], ["locked", "locked weeks", t?.locked]] as [Preset | "late" | "backdated", string, number | undefined][]).map(([p, label, v]) => (
              <button key={label} type="button" onClick={() => jumpTo(p === "backdated" || p === "late" ? "all" : (p as Preset))} className="hover:underline underline-offset-4 decoration-dotted">
                <b className={`tabular-nums ${v ? "text-ink" : "text-ink-3"}`}>{v ?? 0}</b> {label}
              </button>
            ))}
            <span className="ml-auto text-ink-3">{own ? "Your numbers only — nobody is ranked against you" : `${t?.people ?? "…"} people`}{s ? ` · ${dayjs(s.from).format("D MMM")} → ${dayjs(s.until).format("D MMM")} · as of ${dayjs(s.generated_at).format("HH:mm")}` : ""}</span>
          </div>
        </div>

        {/* OWN: calendar + days by project */}
        {own && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-md border border-line bg-surface p-4">
              <div className="font-medium text-ink">Day by day</div>
              <div className="text-[11.5px] text-ink-3 mb-3">Click a day to open it in My Timesheet</div>
              {single?.calendar ? <Calendar days={single.calendar} /> : <div className="text-[12.5px] text-ink-3">{summaryQ.isLoading ? "…" : "Pick one person to see the calendar."}</div>}
            </div>
            <ProjectsCard title="Days by project" hint="secondary · where your days went · approved in brackets" rows={Object.entries(single?.by_project ?? {}).map(([id, n]) => ({ id, name: projName(id), days: n }))} total={single?.days_logged ?? 0} loading={summaryQ.isLoading} />
          </div>
        )}

        {/* TEAM / ALL: people scorecard */}
        {!own && (
          <div className="rounded-md border border-line bg-surface">
            <div className="px-4 py-2.5 border-b border-line flex items-center justify-between">
              <div><div className="font-medium text-ink">{wide ? "People" : "Team scorecard"}</div><div className="text-[11.5px] text-ink-3">Click a row to see only that person's weeks below · quiet people stay on the list</div></div>
            </div>
            <Table<Person> rowKey="user_id" size="small" loading={summaryQ.isLoading} dataSource={s?.people ?? []} columns={peopleCols} scroll={{ x: 1360 }}
              pagination={(s?.people.length ?? 0) > 15 ? { pageSize: 15, size: "small", showSizeChanger: false } : false}
              onRow={(p) => ({ onClick: () => { setWho("everyone"); setUserId(userId === p.user_id ? undefined : p.user_id); }, className: `cursor-pointer ${userId === p.user_id ? "bg-indigo-50/60 dark:bg-indigo-500/10" : ""}` })} />
          </div>
        )}

        {/* TEAM / ALL: timing, attendance mix, trend, turnaround */}
        {!own && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-md border border-line bg-surface p-4">
              <div className="font-medium text-ink">When notes get written</div>
              <div className="text-[11.5px] text-ink-3 mb-3">Hour of day, IST · green = the 6 pm nudge</div>
              <div className="flex items-end gap-[3px] h-[90px]">
                {(s?.timing.by_hour_ist ?? Array(24).fill(0)).map((v, h) => <Tooltip key={h} title={`${h}:00 · ${v} notes`}><div className={`flex-1 rounded-t-sm ${h === (s?.timing.nudge_hour ?? 18) ? "bg-emerald-500" : "bg-indigo-500/80"}`} style={{ height: `${Math.max(2, (100 * v) / maxHour)}%` }} /></Tooltip>)}
              </div>
              <div className="flex justify-between text-[10.5px] text-ink-3 mt-1"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div>
              <div className="mt-4 space-y-1">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w, i) => <div key={w} className="grid grid-cols-[32px_1fr_32px] gap-2 items-center text-[12px] text-ink-2"><span>{w}</span><ProgressBar pct={(100 * (s?.timing.by_weekday[i] ?? 0)) / maxDay} size="sm" ariaLabel={w} /><span className="text-right tabular-nums">{s?.timing.by_weekday[i] ?? 0}</span></div>)}
              </div>
            </div>
            <div className="rounded-md border border-line bg-surface p-4">
              <div className="font-medium text-ink">Attendance mix</div>
              <div className="text-[11.5px] text-ink-3 mb-3">{t?.working_days ?? "…"} working days · from the nightly attendance record</div>
              <AttendanceBars a={t?.attendance} />
              <div className="mt-3 font-medium text-ink">Weekly trend</div>
              <div className="text-[11.5px] text-ink-3 mb-2">% of working days updated</div>
              <div className="space-y-1">
                {(s?.trend ?? []).map((w) => <div key={w.week_start} className="grid grid-cols-[52px_1fr_60px] gap-2 items-center text-[12px] text-ink-2"><span className="tabular-nums">{dayjs(w.week_start).format("D MMM")}</span><ProgressBar pct={w.pct ?? 0} size="sm" tone={(w.pct ?? 0) >= 90 ? "complete" : (w.pct ?? 0) >= 70 ? "progress" : "attention"} ariaLabel={w.week_start} /><span className="text-right tabular-nums">{pct(w.pct)}{w.open ? <span className="text-ink-3"> · open</span> : ""}</span></div>)}
              </div>
            </div>
            <div className="rounded-md border border-line bg-surface">
              <div className="px-4 py-2.5 border-b border-line"><div className="font-medium text-ink">{wide ? "Approval turnaround by manager" : "My turnaround"}</div><div className="text-[11.5px] text-ink-3">submitted → decided</div></div>
              <Table size="small" rowKey="manager_id" loading={summaryQ.isLoading} dataSource={s?.managers ?? []} pagination={false}
                columns={[
                  { title: "Manager", dataIndex: "manager", render: (v: string) => <span className="text-ink">{v}</span> },
                  { title: "Decided", dataIndex: "decided", align: "right" as const, render: (v: number) => <span className="tabular-nums">{v}</span> },
                  { title: "Median", dataIndex: "median_h", align: "right" as const, render: (v: number | null) => <span className="tabular-nums">{hrs(v)}</span> },
                  { title: "Over 48 h", dataIndex: "over_48", align: "right" as const, render: (v: number) => <span className={`tabular-nums ${v ? "text-amber-700 dark:text-amber-400" : "text-ink-3"}`}>{v}</span> },
                  { title: "Pending", dataIndex: "pending", align: "right" as const, render: (v: number) => <span className="tabular-nums">{v}</span> },
                  { title: "Returned", dataIndex: "returned", align: "right" as const, render: (v: number) => <span className="tabular-nums text-ink-2">{v}</span> },
                ]} locale={{ emptyText: <span className="text-ink-3">No decisions in this range</span> }} />
            </div>
          </div>
        )}

        {/* projects — secondary */}
        {!own && <ProjectsCard title="Projects" hint="secondary · an activity label, not a cost centre · approved in brackets" rows={(s?.projects ?? []).map((p) => ({ id: p.project_id, name: p.name, code: p.code, days: p.days, approved: p.days_approved, people: p.people, share: p.share_pct }))} total={s?.projects.reduce((a, p) => a + p.days, 0) ?? 0} loading={summaryQ.isLoading} />}

        {/* register */}
        <div ref={registerRef} className="rounded-md border border-line bg-surface scroll-mt-4">
          <div className="px-4 py-2.5 border-b border-line flex flex-wrap items-center gap-2">
            <div className="font-medium text-ink mr-2">{own ? "My weeks" : "Weeks"}</div>
            <Select size="small" value={preset} className="!w-[180px]" onChange={(v) => setPreset(v as Preset)} options={(Object.keys(PRESET_LABEL) as Preset[]).map((p) => ({ value: p, label: PRESET_LABEL[p] }))} />
            {!own && <Input size="small" allowClear prefix={<SearchOutlined className="text-ink-3" />} placeholder="Search person or department" className="!w-[240px]" value={q} onChange={(e) => setQ(e.target.value)} />}
            <span className="ml-auto text-[11.5px] text-ink-3">{registerQ.data ? `${registerQ.data.total} weeks` : ""}{userId && s ? ` · ${s.options.people.find((p) => p.id === userId)?.name}` : ""}</span>
          </div>
          <Table<WeekRow> rowKey="id" size="small" loading={registerQ.isLoading} dataSource={registerQ.data?.rows ?? []} columns={weekCols} scroll={{ x: own ? 900 : 1150 }}
            pagination={{ current: page, pageSize, total: registerQ.data?.total ?? 0, showSizeChanger: true, pageSizeOptions: [25, 50, 100], showTotal: (n) => `${n} weeks`, size: "small" }}
            onChange={onTableChange} onRow={(r) => ({ onClick: () => openWeek(r), className: "cursor-pointer" })}
            locale={{ emptyText: <span className="text-ink-3">No weeks match</span> }} />
        </div>

        {/* definitions — the page prints the rules it computes */}
        <details className="text-[12.5px] text-ink-2">
          <summary className="cursor-pointer text-ink-3 hover:text-ink">How these numbers are defined</summary>
          <dl className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1">
            <div><dt className="font-medium text-ink">Working day</dt><dd>A weekday in the range that is not a non-optional holiday and not an approved full-day leave, never after today.</dd></div>
            <div><dt className="font-medium text-ink">Updated · Missing</dt><dd>Updated = at least one non-empty note dated that day. Missing = a working day with no note.</dd></div>
            <div><dt className="font-medium text-ink">Same-day · Late · Backdated</dt><dd>Note written within 1 working day of its date · 3–7 days after · more than 7 days after. Same thresholds as the Audit tab.</dd></div>
            <div><dt className="font-medium text-ink">On time</dt><dd>Week submitted by end of the Monday after the week ends. Closed weeks never submitted count as not on time.</dd></div>
            <div><dt className="font-medium text-ink">Turnaround</dt><dd>Decided time minus submitted time; over 48 hours is flagged.</dd></div>
            <div><dt className="font-medium text-ink">Days</dt><dd>Full = 1, half = ½. Logged counts every saved day; approved counts only approved weeks.</dd></div>
            <div><dt className="font-medium text-ink">Attendance</dt><dd>From the nightly attendance record. Absent = a working day with no note and no approved leave — the same day the Missing count flags.</dd></div>
            <div><dt className="font-medium text-ink">Projects</dt><dd>Only an activity label: where the day credits went. A day shared across projects splits its credit equally.</dd></div>
          </dl>
        </details>
      </div>
    </>
  );
}

function Calendar({ days }: { days: NonNullable<Person["calendar"]> }) {
  const first = dayjs(days[0].date); const lead = (first.day() + 6) % 7; // Monday-first
  const cls: Record<string, string> = { updated: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400", half: "bg-emerald-500/10 text-emerald-700/70 dark:text-emerald-400/70", missing: "bg-rose-500/15 text-rose-600 dark:text-rose-400 font-semibold", leave: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-400", holiday: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-400", weekend: "bg-surface-2 text-ink-3/60", future: "bg-surface-2 text-ink-3/50" };
  return (
    <>
      <div className="grid grid-cols-7 gap-1 text-[10.5px] text-ink-3 mb-1">{["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((w) => <span key={w} className="text-center">{w}</span>)}</div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: lead }).map((_, i) => <span key={`l${i}`} />)}
        {days.map((x) => <a key={x.date} href={`/admin/timesheets?date=${x.date}`} title={`${dayjs(x.date).format("ddd D MMM")} · ${x.state}`} className={`aspect-square rounded-md grid place-items-center text-[11px] tabular-nums ${cls[x.state]}`}>{dayjs(x.date).date()}</a>)}
      </div>
      <div className="flex flex-wrap gap-3 text-[11px] text-ink-3 mt-2">{[["updated", "Updated"], ["half", "Half day"], ["missing", "Missing"], ["leave", "Leave / holiday"], ["weekend", "Weekend"]].map(([k, l]) => <span key={k} className="inline-flex items-center gap-1"><i className={`inline-block w-2.5 h-2.5 rounded-sm ${cls[k]}`} />{l}</span>)}</div>
    </>
  );
}

function AttendanceBars({ a }: { a?: Attendance }) {
  const rows: [string, number, "progress" | "complete" | "critical" | "attention"][] = a ? [["Present", a.present, "complete"], ["Half", a.half, "progress"], ["Leave", a.leave, "progress"], ["Absent", a.absent, "critical"], ["Holiday", a.holiday, "progress"]] : [];
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return <div className="space-y-1">{rows.map(([l, v, tone]) => <div key={l} className="grid grid-cols-[52px_1fr_40px] gap-2 items-center text-[12px] text-ink-2"><span>{l}</span><ProgressBar pct={(100 * v) / max} size="sm" tone={tone} ariaLabel={l} /><span className="text-right tabular-nums">{v}</span></div>)}{!a && <div className="text-[12px] text-ink-3">…</div>}</div>;
}

function ProjectsCard({ title, hint, rows, total, loading }: { title: string; hint: string; rows: { id: string; name: string; code?: string | null; days: number; approved?: number; people?: number; share?: number | null }[]; total: number; loading: boolean }) {
  return (
    <div className="rounded-md border border-line bg-surface">
      <div className="px-4 py-2.5 border-b border-line"><div className="font-medium text-ink">{title}</div><div className="text-[11.5px] text-ink-3">{hint}</div></div>
      <Table size="small" rowKey="id" loading={loading} dataSource={rows.sort((a, b) => b.days - a.days)} pagination={false}
        columns={[
          { title: "Project", key: "name", render: (_v: unknown, r: typeof rows[number]) => <span className="text-ink">{r.name}{r.code ? <span className="text-ink-3 text-[11px]"> · {r.code}</span> : null}</span> },
          ...(rows.some((r) => r.people != null) ? [{ title: "People", key: "people", align: "right" as const, render: (_v: unknown, r: typeof rows[number]) => <span className="tabular-nums">{r.people}</span> }] : []),
          { title: "Days", key: "days", align: "right" as const, render: (_v: unknown, r: typeof rows[number]) => <span className="tabular-nums">{r.days}{r.approved != null && r.approved !== r.days ? <span className="text-ink-3"> ({r.approved})</span> : null}</span> },
          { title: "Share", key: "share", width: 160, render: (_v: unknown, r: typeof rows[number]) => <ProgressBar pct={total ? (100 * r.days) / total : 0} size="sm" label={pct(total ? Math.round((100 * r.days) / total) : null)} ariaLabel={r.name} /> },
        ]} locale={{ emptyText: <span className="text-ink-3">No days logged in this range</span> }} />
    </div>
  );
}
