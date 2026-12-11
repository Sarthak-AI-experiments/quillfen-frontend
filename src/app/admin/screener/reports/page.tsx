"use client";

/**
 * AI Screener — Reports (the second page of the screener section).
 *
 * Every number is a door: the funnel tiles, scorecard rows and role rows all
 * filter the register underneath. Financials are deliberately absent (they
 * live in another app); the API's CSV export exists but has no button here
 * (Satish 2026-09-15: "export csv removed").
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { ColumnsType, TablePaginationConfig } from "antd/es/table";
import type { SorterResult } from "antd/es/table/interface";
import { useQuery } from "@tanstack/react-query";
import { DatePicker, Input, Segmented, Select, Table, Tooltip } from "antd";
import { SearchOutlined, CloseOutlined } from "@ant-design/icons";
import dayjs, { Dayjs } from "dayjs";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import { Avatar, PageHeader, PAGE_SHELL } from "@/components/ui";
import { ScreeningDrawer } from "@/components/screener/ScreeningDrawer";
import { Pill, STATUS_PILL, REC_TONE } from "@/components/screener/pills";
import { formatDateTime } from "@/lib/datetime";

/* ── types (mirror app/routers/screening_reports.py) ─────────────────────── */

interface Group {
  sessions: number; invited: number; opened: number; started: number; completed: number;
  expired: number; cancelled: number; lost: number;
  open_pct: number | null; complete_pct: number | null;
  med_hours_to_open: number | null; med_hours_to_start: number | null;
  avg_score: number | null; avg_fit: number | null; avg_trust: number | null;
  flagged: number; awaiting: number; decided: number; proceed: number; hold: number; reject: number;
  med_hours_to_decide: number | null; rescreens: number;
  avg_candidate_rating: number | null; ratings: number; avg_live_min: number | null;
}
interface RecruiterRow extends Group { recruiter_id: string | null; recruiter: string; jds: number; candidates: number }
interface RoleRow extends Group {
  jd_id: string | null; jd_code: string | null; jd_title: string; client_id: string | null; client: string | null;
  positions: number | null; recruiters: number; candidates: number;
}
interface ClientRow extends Group { client_id: string | null; client: string; roles: number; shared: number }
interface Summary {
  generated_at: string;
  total: Group & { unopened: number; expiring: number; candidates: number; jds: number; recruiters: number };
  recruiters: RecruiterRow[]; roles: RoleRow[]; clients: ClientRow[];
  timing: {
    by_hour_ist: number[]; by_weekday: number[];
    scheduled: { invited: number; completed: number; lost: number };
    anytime: { invited: number; completed: number; lost: number };
  };
  agreement: Record<string, Record<string, number>>;
  options: {
    recruiters: { id: string; name: string }[];
    jds: { id: string; code: string | null; title: string; client: string | null }[];
    clients: { id: string; name: string }[];
  };
}
interface Row {
  id: string; candidate_id: string; candidate: string | null; candidate_email: string | null;
  jd_id: string | null; jd_code: string | null; jd_title: string | null; client: string | null;
  recruiter_id: string | null; recruiter: string | null; attempt_no: number; status: string;
  created_at: string; invite_sent_at: string | null; invite_opened_at: string | null; consent_given_at: string | null;
  invite_expires_at: string | null; hours_left: number | null; scheduled_at: string | null;
  started_at: string | null; ended_at: string | null; hours_to_open: number | null; hours_to_start: number | null;
  live_min: number | null; questions: number; score: number | null; ai_verdict: string | null;
  fit: number | null; coverage: number | null; trust: number | null; flag_count: number; flagged: boolean;
  decision: string | null; decision_status: string | null; decided_by: string | null; decided_at: string | null;
  hours_to_decide: number | null; awaiting: boolean; candidate_rating: number | null; share_active: boolean;
  outcome_reason: string | null;
}
interface Page { total: number; page: number; page_size: number; rows: Row[] }

type Range = "today" | "7d" | "28d" | "month" | "all" | "custom";
type Preset = "all" | "queue" | "unopened" | "expiring" | "lost" | "rescreens" | "flagged" | "decided" | "proceed";

const PRESET_LABEL: Record<Preset, string> = {
  all: "All records", queue: "Decision queue", unopened: "Unopened invites", expiring: "Expiring in 48h",
  lost: "Expired & cancelled", rescreens: "Re-screens", flagged: "Red flags", decided: "Decided", proceed: "Proceed",
};
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DECISION_WORD: Record<string, string> = { proceed: "Move forward", hold: "Second look", reject: "Not now" };

const num = (v: number | null | undefined, d = 0) => (v == null ? "–" : v.toFixed(d));
const pct = (v: number | null | undefined) => (v == null ? "–" : `${v}%`);
const hrs = (v: number | null | undefined) => (v == null ? "–" : v < 48 ? `${v.toFixed(v < 10 ? 1 : 0)} h` : `${(v / 24).toFixed(1)} d`);
const short = (iso: string | null | undefined) => (iso ? dayjs(iso).format("D MMM, HH:mm") : "–");

/* ── page ─────────────────────────────────────────────────────────────────── */

export default function ScreenerReportsPage() {
  useRequirePermission("interviews", "view");

  // filters
  const [range, setRange] = useState<Range>("7d");
  const [custom, setCustom] = useState<[Dayjs, Dayjs] | null>(null);
  const [recruiterId, setRecruiterId] = useState<string | undefined>();
  const [jdId, setJdId] = useState<string | undefined>();
  const [clientId, setClientId] = useState<string | undefined>();
  const [mine, setMine] = useState(false);
  // register
  const [preset, setPreset] = useState<Preset>("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: "created_at", desc: true });
  const [openId, setOpenId] = useState<string | null>(null);
  const registerRef = useRef<HTMLDivElement>(null);

  const { from, to } = useMemo(() => {
    const today = dayjs();
    if (range === "today") return { from: today, to: today };
    if (range === "7d") return { from: today.subtract(6, "day"), to: today };
    if (range === "28d") return { from: today.subtract(27, "day"), to: today };
    if (range === "month") return { from: today.startOf("month"), to: today };
    if (range === "custom" && custom) return { from: custom[0], to: custom[1] };
    return { from: null, to: null };
  }, [range, custom]);

  const baseQs = useMemo(() => {
    const p = new URLSearchParams();
    // Today = interviews scheduled or started today (one day of activity);
    // every other range is a window over when the invite was created.
    if (range === "today") p.set("on", dayjs().format("YYYY-MM-DD"));
    else {
      if (from) p.set("from", from.format("YYYY-MM-DD"));
      if (to) p.set("to", to.format("YYYY-MM-DD"));
    }
    if (mine) p.set("mine", "true");
    else if (recruiterId) p.set("recruiter_id", recruiterId);
    if (jdId) p.set("jd_id", jdId);
    if (clientId) p.set("client_id", clientId);
    return p;
  }, [range, from, to, mine, recruiterId, jdId, clientId]);

  const summaryQ = useQuery({
    queryKey: ["screener-reports", "summary", baseQs.toString()],
    queryFn: () => api.get<Summary>(`/screenings/reports/summary?${baseQs}`),
    staleTime: 60_000,
  });
  const registerQs = useMemo(() => {
    const p = new URLSearchParams(baseQs);
    p.set("preset", preset);
    if (q.trim()) p.set("q", q.trim());
    p.set("sort", sort.key); p.set("desc", String(sort.desc));
    p.set("page", String(page)); p.set("page_size", String(pageSize));
    return p;
  }, [baseQs, preset, q, sort, page, pageSize]);
  const registerQ = useQuery({
    queryKey: ["screener-reports", "sessions", registerQs.toString()],
    queryFn: () => api.get<Page>(`/screenings/reports/sessions?${registerQs}`),
    placeholderData: (prev) => prev,
  });

  // any filter change goes back to page 1
  useEffect(() => { setPage(1); }, [baseQs, preset, q, sort]);

  const s = summaryQ.data;
  const t = s?.total;

  const jumpTo = (p: Preset) => {
    setPreset(p);
    registerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const activeChips: { label: string; clear: () => void }[] = [];
  if (recruiterId && s) activeChips.push({ label: s.options.recruiters.find((r) => r.id === recruiterId)?.name || "Recruiter", clear: () => setRecruiterId(undefined) });
  if (jdId && s) activeChips.push({ label: s.options.jds.find((j) => j.id === jdId)?.title || "Role", clear: () => setJdId(undefined) });
  if (clientId && s) activeChips.push({ label: s.options.clients.find((c) => c.id === clientId)?.name || "Client", clear: () => setClientId(undefined) });

  /* ── scorecard columns ── */
  const recruiterCols: ColumnsType<RecruiterRow> = [
    { title: "Recruiter", dataIndex: "recruiter", render: (v: string) => <span className="inline-flex items-center gap-2"><Avatar name={v} size={22} /><span className="font-medium text-ink">{v}</span></span> },
    { title: "Invited", dataIndex: "invited", align: "right", className: "tabular-nums" },
    { title: "Done", dataIndex: "completed", align: "right", className: "tabular-nums" },
    { title: <Tooltip title="Completed as a share of invited · opened as a share of invited">Done % · Opened %</Tooltip>, key: "rates", align: "right", className: "tabular-nums",
      render: (_v, r) => <span>{pct(r.complete_pct)}<span className="text-ink-3"> · {pct(r.open_pct)}</span></span> },
    { title: <Tooltip title="Median time from invite to the candidate opening the link">To open</Tooltip>, dataIndex: "med_hours_to_open", align: "right", className: "tabular-nums", render: hrs },
    { title: <Tooltip title="Invites that expired unopened · cancelled">Lost</Tooltip>, key: "lost", align: "right", className: "tabular-nums",
      render: (_v, r) => <span className={r.expired ? "text-amber-600 dark:text-amber-400" : ""}>{r.expired}<span className="text-ink-3 font-normal"> · {r.cancelled}</span></span> },
    { title: "Avg score", dataIndex: "avg_score", align: "right", className: "tabular-nums", render: (v) => num(v, 1) },
    { title: "Avg fit", dataIndex: "avg_fit", align: "right", className: "tabular-nums", render: (v) => (v == null ? "–" : `${Math.round(v)}%`) },
    { title: <Tooltip title="Completed interviews still waiting for a human decision">Awaiting</Tooltip>, dataIndex: "awaiting", align: "right", className: "tabular-nums", render: (v: number) => <span className={v ? "text-amber-600 dark:text-amber-400 font-medium" : ""}>{v}</span> },
    { title: <Tooltip title="Human decisions: proceed · hold · reject">Decided</Tooltip>, key: "decisions", align: "right", className: "tabular-nums",
      render: (_v, r) => r.decided ? <span><span className={r.proceed ? "text-emerald-600 dark:text-emerald-400 font-medium" : ""}>{r.proceed}</span><span className="text-ink-3"> · {r.hold} · {r.reject}</span></span> : <span className="text-ink-3">–</span> },
    { title: <Tooltip title="Average candidate exit-survey rating (responses)">Cand.</Tooltip>, dataIndex: "avg_candidate_rating", align: "right", className: "tabular-nums", render: (v, r) => v == null ? "–" : `${v.toFixed(1)} (${r.ratings})` },
  ];
  const roleCols: ColumnsType<RoleRow> = [
    { title: "Role", dataIndex: "jd_title", render: (v: string, r) => <div className="min-w-0"><div className="font-medium text-ink truncate max-w-[220px]">{v}</div><div className="text-[11.5px] text-ink-3 truncate">{[r.jd_code, r.client].filter(Boolean).join(" · ")}</div></div> },
    { title: "Screened", dataIndex: "sessions", align: "right", className: "tabular-nums" },
    { title: "Done", dataIndex: "completed", align: "right", className: "tabular-nums" },
    { title: <Tooltip title="Proceed decisions against open positions">Proceed</Tooltip>, dataIndex: "proceed", align: "right", className: "tabular-nums", render: (v: number, r) => <span className={v ? "text-emerald-600 dark:text-emerald-400 font-medium" : ""}>{v}{r.positions ? <span className="text-ink-3 font-normal"> / {r.positions}</span> : null}</span> },
    { title: "Avg score", dataIndex: "avg_score", align: "right", className: "tabular-nums", render: (v) => num(v, 1) },
    { title: "Avg fit", dataIndex: "avg_fit", align: "right", className: "tabular-nums", render: (v) => (v == null ? "–" : `${Math.round(v)}%`) },
    { title: "Awaiting", dataIndex: "awaiting", align: "right", className: "tabular-nums", render: (v: number) => <span className={v ? "text-amber-600 dark:text-amber-400 font-medium" : ""}>{v}</span> },
    { title: "Recruiters", dataIndex: "recruiters", align: "right", className: "tabular-nums" },
  ];

  /* ── register columns ── */
  const cols: ColumnsType<Row> = [
    { title: "Candidate", key: "candidate", dataIndex: "candidate", sorter: true, fixed: "left", width: 210,
      render: (v: string | null, r) => (
        <div className="min-w-0 flex items-center gap-2">
          <Avatar name={v || "?"} size={26} />
          <div className="min-w-0">
            <div className="font-medium text-ink truncate">{v || "Unnamed"}{r.attempt_no > 1 && <span className="ml-1.5 text-[10.5px] text-ink-3">attempt {r.attempt_no}</span>}</div>
            <div className="text-[11.5px] text-ink-3 truncate">{r.candidate_email}</div>
          </div>
        </div>
      ) },
    { title: "Role", key: "jd_title", dataIndex: "jd_title", sorter: true, width: 200,
      render: (v: string | null, r) => <div className="min-w-0"><div className="truncate">{v || "No requirement"}</div><div className="text-[11.5px] text-ink-3 truncate">{r.client || ""}</div></div> },
    { title: "Recruiter", key: "recruiter", dataIndex: "recruiter", sorter: true, width: 140, render: (v: string | null) => v || "–" },
    { title: "Status", key: "status", dataIndex: "status", sorter: true, width: 120,
      render: (v: string, r) => { const p = STATUS_PILL[v] || { label: v, tone: "neutral" as const }; return <div><Pill tone={p.tone}>{p.label}</Pill>{r.status === "invited" && r.hours_left != null && <div className={`text-[11px] mt-0.5 ${r.hours_left <= 48 ? "text-amber-600 dark:text-amber-400" : "text-ink-3"}`}>{r.hours_left <= 0 ? "expired" : `${hrs(r.hours_left)} left`}</div>}</div>; } },
    { title: "Score", key: "score", dataIndex: "score", sorter: true, width: 80, align: "right", className: "tabular-nums",
      render: (v: number | null) => v == null ? "–" : <span className={`font-medium ${v >= 7 ? "text-emerald-600 dark:text-emerald-400" : v >= 4 ? "text-amber-600 dark:text-amber-400" : "text-rose-600 dark:text-rose-400"}`}>{v.toFixed(1)}</span> },
    { title: "AI verdict", key: "ai_verdict", dataIndex: "ai_verdict", width: 110, render: (v: string | null) => v ? <Pill tone={REC_TONE[v] || "neutral"}>{v}</Pill> : "–" },
    { title: "Decision", key: "decision", dataIndex: "decision", width: 170,
      render: (v: string | null, r) => v
        ? <div><span className={`font-medium ${v === "proceed" ? "text-emerald-600 dark:text-emerald-400" : v === "reject" ? "text-rose-600 dark:text-rose-400" : "text-ink"}`}>{DECISION_WORD[v] || v}</span><div className="text-[11.5px] text-ink-3 truncate">{[r.decided_by, r.hours_to_decide != null ? `after ${hrs(r.hours_to_decide)}` : null].filter(Boolean).join(" · ")}</div></div>
        : r.awaiting ? <span className="text-amber-600 dark:text-amber-400">awaiting</span> : <span className="text-ink-3">–</span> },
    { title: "JD fit", key: "fit", dataIndex: "fit", sorter: true, width: 80, align: "right", className: "tabular-nums", render: (v: number | null) => (v == null ? "–" : `${Math.round(v)}%`) },
    { title: <Tooltip title="Trust score /100 · integrity events">Trust</Tooltip>, key: "trust", dataIndex: "trust", sorter: true, width: 100, align: "right", className: "tabular-nums",
      render: (v: number | null, r) => v == null ? "–" : <span className={v < 70 ? "text-rose-600 dark:text-rose-400" : ""}>{Math.round(v)}<span className="text-ink-3 text-[11px]"> · {r.flag_count}</span></span> },
    { title: "Invite sent", key: "invite_sent_at", dataIndex: "invite_sent_at", sorter: true, width: 130, className: "tabular-nums", render: short },
    { title: <Tooltip title="Invite sent → link opened">Opened</Tooltip>, key: "hours_to_open", dataIndex: "hours_to_open", sorter: true, width: 110, className: "tabular-nums",
      render: (v: number | null, r) => r.invite_opened_at ? <span title={formatDateTime(r.invite_opened_at)}>{hrs(v)}</span> : <span className="text-ink-3">not yet</span> },
    { title: "Started", key: "started_at", dataIndex: "started_at", sorter: true, width: 130, className: "tabular-nums", render: short },
    { title: "Live", key: "live_min", dataIndex: "live_min", sorter: true, width: 80, align: "right", className: "tabular-nums", render: (v: number | null) => (v == null ? "–" : `${Math.round(v)} min`) },
    { title: "Q's", key: "questions", dataIndex: "questions", sorter: true, width: 60, align: "right", className: "tabular-nums", render: (v: number) => v || "–" },
    { title: "Cand.", key: "candidate_rating", dataIndex: "candidate_rating", width: 70, align: "right", className: "tabular-nums", render: (v: number | null) => (v == null ? "–" : `${v.toFixed(0)}★`) },
  ];

  const onTableChange = (pg: TablePaginationConfig, _f: unknown, sorter: SorterResult<Row> | SorterResult<Row>[]) => {
    const one = Array.isArray(sorter) ? sorter[0] : sorter;
    if (one?.columnKey && one.order) setSort({ key: String(one.columnKey), desc: one.order === "descend" });
    else if (one && !one.order) setSort({ key: "created_at", desc: true });
    if (pg.current) setPage(pg.current);
    if (pg.pageSize && pg.pageSize !== pageSize) setPageSize(pg.pageSize);
  };

  const maxHour = Math.max(1, ...(s?.timing.by_hour_ist ?? [0]));
  const maxDay = Math.max(1, ...(s?.timing.by_weekday ?? [0]));

  return (
    <>
      <PageHeader
        filters={
          <>
            {/* one compact control instead of six buttons — the row must stay on one line (Satish 2026-09-16) */}
            <Select value={range} className="!w-[150px]" onChange={(v) => { const r = v as Range; if (r === "custom" && !custom) setCustom([dayjs().subtract(6, "day"), dayjs()]); setRange(r); }}
              options={[{ label: "Today", value: "today" }, { label: "Last 7 days", value: "7d" }, { label: "Last 4 weeks", value: "28d" }, { label: "This month", value: "month" }, { label: "All time", value: "all" }, { label: "Custom", value: "custom" }]} />
            <Tooltip title={range === "today" ? "Interviews scheduled or started today" : "Invites created in this window — pick dates to switch to Custom"}>
              <DatePicker.RangePicker
                className="!w-[236px]" allowClear={false} placeholder={["All time", ""]}
                value={range === "all" ? null : from && to ? [from, to] : null}
                onChange={(v) => { if (v && v[0] && v[1]) { setCustom([v[0], v[1]]); setRange("custom"); } }}
              />
            </Tooltip>
            <Select allowClear showSearch optionFilterProp="label" placeholder="Recruiter" className="!w-[150px]" value={recruiterId} disabled={mine}
              onChange={(v) => setRecruiterId(v)} options={(s?.options.recruiters ?? []).map((r) => ({ value: r.id, label: r.name }))} />
            <Select allowClear showSearch optionFilterProp="label" placeholder="Role" className="!w-[190px]" value={jdId}
              onChange={(v) => setJdId(v)} options={(s?.options.jds ?? []).map((j) => ({ value: j.id, label: [j.title, j.client].filter(Boolean).join(" · ") }))} />
            <Select allowClear showSearch optionFilterProp="label" placeholder="Client" className="!w-[150px]" value={clientId}
              onChange={(v) => setClientId(v)} options={(s?.options.clients ?? []).map((c) => ({ value: c.id, label: c.name }))} />
            <Segmented size="small" value={mine ? "mine" : "team"} onChange={(v) => setMine(v === "mine")}
              options={[{ label: "Team", value: "team" }, { label: "Mine", value: "mine" }]} />
          </>
        }
      />

      <div className={PAGE_SHELL + " space-y-6"}>
        {/* Funnel — each tile filters the register */}
        <div>
          <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
            {([
              ["Invited", t?.invited, "all", range === "today" ? "on today's schedule" : "sent an invite"],
              ["Opened", t?.opened, "all", pct(t?.open_pct) + " of invites"],
              ["Started", t?.started, "all", "joined the interview"],
              ["Completed", t?.completed, "decided", pct(t?.complete_pct) + " of invites"],
              ["Awaiting decision", t?.awaiting, "queue", t?.decided ? `${t.decided} decided${t.med_hours_to_decide != null ? ` · median ${hrs(t.med_hours_to_decide)}` : ""}` : "no human decisions yet"],
              ["Proceed", t?.proceed, "proceed", t?.decided ? `${t.hold} hold · ${t.reject} reject` : "no human decisions yet"],
            ] as [string, number | undefined, Preset, string][]).map(([label, value, p, sub]) => (
              <button key={label} type="button" onClick={() => jumpTo(p)}
                className={`text-left rounded-md border px-3 py-2.5 transition-colors hover:border-indigo-400 dark:hover:border-indigo-500 ${preset === p && p !== "all" ? "border-indigo-500 bg-indigo-50/60 dark:bg-indigo-500/10" : "border-line bg-surface"}`}>
                <div className="text-[11px] uppercase tracking-wide text-ink-3">{label}</div>
                <div className={`text-2xl font-semibold tabular-nums leading-tight ${label === "Awaiting decision" && value ? "text-amber-600 dark:text-amber-400" : label === "Proceed" && value ? "text-emerald-600 dark:text-emerald-400" : "text-ink"}`}>{summaryQ.isLoading ? "…" : value ?? 0}</div>
                <div className="text-[11.5px] text-ink-3 truncate">{sub}</div>
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
            {([
              ["unopened", "unopened invites", t?.unopened],
              ["expiring", "expiring within 48 h", t?.expiring],
              ["lost", "expired or cancelled", t?.lost],
              ["flagged", "with red flags", t?.flagged],
              ["rescreens", "re-screens", t?.rescreens],
            ] as [Preset, string, number | undefined][]).map(([p, label, v]) => (
              <button key={p} type="button" onClick={() => jumpTo(p)}
                className={`hover:underline underline-offset-4 decoration-dotted ${preset === p ? "text-indigo-700 dark:text-indigo-400" : ""}`}>
                <b className={`tabular-nums ${p === "expiring" && v ? "text-amber-600 dark:text-amber-400" : "text-ink"}`}>{v ?? 0}</b> {label}
              </button>
            ))}
            {t && <span className="ml-auto text-ink-3">{t.candidates} candidates · {t.jds} roles · {t.recruiters} recruiters{s?.generated_at ? ` · as of ${dayjs(s.generated_at).format("HH:mm")}` : ""}</span>}
          </div>
        </div>

        {/* Scorecards */}
        <div className="grid grid-cols-1 2xl:grid-cols-2 gap-4">
          <div className="rounded-md border border-line bg-surface">
            <div className="px-4 py-2.5 border-b border-line flex items-center justify-between">
              <div><div className="font-medium text-ink">Recruiter scorecard</div><div className="text-[11.5px] text-ink-3">Click a row to see only that recruiter's records</div></div>
            </div>
            <Table<RecruiterRow> rowKey={(r) => r.recruiter_id || "none"} size="small" loading={summaryQ.isLoading} dataSource={s?.recruiters ?? []} columns={recruiterCols}
              pagination={false} scroll={{ x: 820 }}
              onRow={(r) => ({ onClick: () => { if (r.recruiter_id) { setMine(false); setRecruiterId(recruiterId === r.recruiter_id ? undefined : r.recruiter_id); } }, className: `cursor-pointer ${recruiterId === r.recruiter_id ? "bg-indigo-50/60 dark:bg-indigo-500/10" : ""}` })} />
          </div>
          <div className="rounded-md border border-line bg-surface">
            <div className="px-4 py-2.5 border-b border-line flex items-center justify-between">
              <div><div className="font-medium text-ink">Role pipeline</div><div className="text-[11.5px] text-ink-3">Click a row to see only that role's records</div></div>
            </div>
            <Table<RoleRow> rowKey={(r) => r.jd_id || "none"} size="small" loading={summaryQ.isLoading} dataSource={s?.roles ?? []} columns={roleCols}
              pagination={(s?.roles.length ?? 0) > 10 ? { pageSize: 10, size: "small", showSizeChanger: false } : false} scroll={{ x: 760 }}
              onRow={(r) => ({ onClick: () => { if (r.jd_id) setJdId(jdId === r.jd_id ? undefined : r.jd_id); }, className: `cursor-pointer ${jdId === r.jd_id ? "bg-indigo-50/60 dark:bg-indigo-500/10" : ""}` })} />
          </div>
        </div>

        {/* Timing + agreement */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="rounded-md border border-line bg-surface p-4">
            <div className="font-medium text-ink">When interviews start</div>
            <div className="text-[11.5px] text-ink-3 mb-3">Hour of day, IST</div>
            <div className="flex items-end gap-[3px] h-20">
              {(s?.timing.by_hour_ist ?? Array(24).fill(0)).map((v: number, h: number) => (
                <Tooltip key={h} title={`${String(h).padStart(2, "0")}:00 · ${v}`}>
                  <div className="flex-1 rounded-sm bg-indigo-500/80 dark:bg-indigo-400/70 min-h-[2px]" style={{ height: `${Math.max(2, (100 * v) / maxHour)}%` }} />
                </Tooltip>
              ))}
            </div>
            <div className="flex justify-between text-[10.5px] text-ink-3 mt-1 tabular-nums"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
            {s && t && (
              <div className="mt-4 space-y-1.5 text-[12.5px] text-ink-2">
                {(() => { const h = s.timing.by_hour_ist.indexOf(maxHour); return maxHour > 0 && h >= 0 ? <div>Busiest hour <b className="text-ink tabular-nums">{String(h).padStart(2, "0")}:00–{String(h + 1).padStart(2, "0")}:00</b> with {maxHour} starts.</div> : null; })()}
                <div>Average interview <b className="text-ink tabular-nums">{t.avg_live_min != null ? `${Math.round(t.avg_live_min)} min` : "–"}</b> live; candidates open the link in <b className="text-ink tabular-nums">{hrs(t.med_hours_to_open)}</b> and start within <b className="text-ink tabular-nums">{hrs(t.med_hours_to_start)}</b> (median).</div>
                <div><b className="text-ink tabular-nums">{t.rescreens}</b> re-screens · <b className="text-ink tabular-nums">{t.ratings}</b> exit surveys{t.avg_candidate_rating != null ? <> averaging <b className="text-ink tabular-nums">{t.avg_candidate_rating.toFixed(1)}/5</b></> : null}.</div>
              </div>
            )}
          </div>
          <div className="rounded-md border border-line bg-surface p-4">
            <div className="font-medium text-ink">Day of week</div>
            <div className="text-[11.5px] text-ink-3 mb-3">Interviews started</div>
            <div className="space-y-1.5">
              {WEEKDAYS.map((d, i) => { const v = s?.timing.by_weekday[i] ?? 0; return (
                <div key={d} className="grid grid-cols-[32px_1fr_32px] items-center gap-2 text-[12.5px]">
                  <span className="text-ink-2">{d}</span>
                  <div className="h-2.5 rounded-sm bg-surface-2 overflow-hidden"><div className="h-full bg-indigo-500/80 dark:bg-indigo-400/70" style={{ width: `${(100 * v) / maxDay}%` }} /></div>
                  <span className="text-right tabular-nums text-ink-2">{v}</span>
                </div>); })}
            </div>
            {s && (
              <div className="mt-3 text-[12px] text-ink-2">
                Scheduled slots complete at <b className="text-ink tabular-nums">{pct(s.timing.scheduled.invited ? Math.round(100 * s.timing.scheduled.completed / s.timing.scheduled.invited) : null)}</b> ({s.timing.scheduled.invited}), any-time links at <b className="text-ink tabular-nums">{pct(s.timing.anytime.invited ? Math.round(100 * s.timing.anytime.completed / s.timing.anytime.invited) : null)}</b> ({s.timing.anytime.invited}).
              </div>
            )}
          </div>
          <div className="rounded-md border border-line bg-surface p-4">
            <div className="font-medium text-ink">AI verdict vs human decision</div>
            <div className="text-[11.5px] text-ink-3 mb-3">{t?.decided ? `${t.decided} decided interview${t.decided === 1 ? "" : "s"} · ${t.awaiting} still awaiting` : "Decided interviews only"}</div>
            {s && Object.keys(s.agreement).length ? (
              <table className="w-full text-[12.5px] tabular-nums">
                <thead><tr className="text-ink-3 text-[11px] uppercase tracking-wide"><th className="text-left font-medium pb-1">AI said</th><th className="text-right font-medium pb-1">Proceed</th><th className="text-right font-medium pb-1">Hold</th><th className="text-right font-medium pb-1">Reject</th></tr></thead>
                <tbody>
                  {["proceed", "hold", "reject"].filter((k) => s.agreement[k]).map((k) => (
                    <tr key={k} className="border-t border-line">
                      <td className="py-1"><Pill tone={REC_TONE[k] || "neutral"}>{k}</Pill></td>
                      {["proceed", "hold", "reject"].map((h) => <td key={h} className={`py-1 text-right ${h === k ? "font-medium text-ink" : "text-ink-2"}`}>{s.agreement[k]?.[h] ?? 0}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="text-[12.5px] text-ink-3">No decided interviews in this range.</div>}
            <div className="mt-3 text-[11.5px] text-ink-3">Diagonal = agreement. Off-diagonal cells are where a person overruled the AI.</div>
          </div>
        </div>

        {/* Register */}
        <div ref={registerRef} className="rounded-md border border-line bg-surface scroll-mt-4">
          <div className="px-4 py-2.5 border-b border-line flex flex-wrap items-center gap-2">
            <div className="mr-2"><div className="font-medium text-ink">Records</div><div className="text-[11.5px] text-ink-3">{registerQ.data ? `${registerQ.data.total} row${registerQ.data.total === 1 ? "" : "s"}` : "…"} · click a row to open the report</div></div>
            <Select value={preset} onChange={(v) => setPreset(v as Preset)} className="!w-[190px]" size="small"
              options={(Object.keys(PRESET_LABEL) as Preset[]).map((p) => ({ value: p, label: PRESET_LABEL[p] }))} />
            <Input allowClear size="small" prefix={<SearchOutlined className="text-ink-3" />} placeholder="Search candidate, role, client, recruiter…" value={q} onChange={(e) => setQ(e.target.value)} className="!w-[260px]" />
            {activeChips.map((c) => (
              <span key={c.label} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[12px] px-2 py-0.5">
                {c.label}<button type="button" onClick={c.clear} className="hover:text-ink"><CloseOutlined className="text-[10px]" /></button>
              </span>
            ))}
          </div>
          <Table<Row>
            rowKey="id" size="small" loading={registerQ.isLoading} dataSource={registerQ.data?.rows ?? []} columns={cols}
            scroll={{ x: 1900 }} onChange={onTableChange}
            pagination={{ current: page, pageSize, total: registerQ.data?.total ?? 0, showSizeChanger: true, pageSizeOptions: [25, 50, 100], showTotal: (tot, r) => `${r[0]}–${r[1]} of ${tot}` }}
            onRow={(r) => ({ onClick: () => setOpenId(r.id), className: `cursor-pointer ${r.status === "cancelled" ? "opacity-60" : ""}` })}
            locale={{ emptyText: <div className="py-8 text-ink-3">No records match these filters.</div> }}
          />
        </div>
      </div>

      <ScreeningDrawer id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
