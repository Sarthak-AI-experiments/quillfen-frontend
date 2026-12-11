"use client";

/** LMS reports — production-grade. Course drill-down, summary, overdue. */
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { App, Button, Drawer, Input, Select, Table, Tabs } from "antd";
import { ProgressBar, PAGE_SHELL } from "@/components/ui";
import {
  CheckCircleFilled, ClockCircleOutlined, CloseOutlined,
  DownloadOutlined, PlayCircleOutlined, FileTextOutlined, FileOutlined,
  LinkOutlined, QuestionCircleOutlined, SearchOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { lmsApi } from "@/lib/lms";
import { useRequirePermission } from "@/lib/permissions";
import type { LmsCourseDetailReport } from "@/lib/lms";
import type { LmsEnrollment } from "@/lib/types";
import { HUB_TABS } from "@/components/ui/PageShell";

/* ─── shared design primitives ─────────────────────────────────────────── */

const STATUS_DOTS: Record<string, string> = {
  not_started: "bg-gray-300",
  in_progress: "bg-blue-500",
  completed: "bg-emerald-500",
  failed: "bg-red-500",
};
const STATUS_LABELS: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  completed: "Completed",
  failed: "Failed",
};
const TYPE_ICONS: Record<string, React.ReactNode> = {
  video: <PlayCircleOutlined />, document: <FileOutlined />,
  text: <FileTextOutlined />, link: <LinkOutlined />, quiz: <QuestionCircleOutlined />,
};

function fmtDuration(secs: number): string {
  if (!secs) return "—";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  if (m > 0) return `${m}m`;
  return `${secs}s`;
}

function StatusPill({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-ink">
      <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOTS[status] || "bg-gray-300"}`} />
      {STATUS_LABELS[status] || status.replace(/_/g, " ")}
    </span>
  );
}

function ProgressRail({ pct, status }: { pct: number; status?: string }) {
  return (
    <ProgressBar
      pct={pct} size="sm" label={`${pct}%`}
      tone={status === "failed" ? "critical" : status === "completed" ? "complete" : "progress"}
      ariaLabel="Course completion"
    />
  );
}

function Avatar({ name, email }: { name: string | null; email: string | null }) {
  const initials = (name || email || "??")
    .split(/\s+|@/)[0]
    .slice(0, 2)
    .toUpperCase();
  // Stable color from name hash
  const palette = ["bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-400", "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400", "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400", "bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-400", "bg-pink-100 dark:bg-pink-900/40 text-pink-700 dark:text-pink-400", "bg-cyan-100 dark:bg-cyan-900/40 text-cyan-700 dark:text-cyan-400"];
  const seed = (name || email || "").split("").reduce((n, c) => n + c.charCodeAt(0), 0);
  const cls = palette[seed % palette.length];
  return (
    <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-semibold tracking-tight shrink-0 ${cls}`}>
      {initials}
    </span>
  );
}

/* ─── page shell ───────────────────────────────────────────────────────── */

function ReportsInner() {
  return (
    <div className="bg-surface min-h-screen">
      <div className={PAGE_SHELL}>
        <div className="mb-6">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Reports</h1>
          <p className="text-sm text-ink-2 mt-1">Per-learner progress, time spent, and quiz attempts.</p>
        </div>

        <Tabs className={HUB_TABS}
          items={[
            { key: "course", label: "By course", children: <CourseDrilldown /> },
            { key: "summary", label: "Summary", children: <SummaryTab /> },
            { key: "overdue", label: "Overdue", children: <OverdueTab /> },
          ]}
        />
      </div>
    </div>
  );
}

export default function LmsReportsPage() {
  useRequirePermission("lms", "view", "team");
  return (
    <Suspense fallback={<div className="p-6"><LoadingSkeleton rows={6} /></div>}>
      <ReportsInner />
    </Suspense>
  );
}

/* ─── tab: course drill-down ───────────────────────────────────────────── */

type StatusKey = "all" | "not_started" | "in_progress" | "completed" | "failed";

function CourseDrilldown() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCourse = searchParams.get("course") || undefined;

  const [courseId, setCourseId] = useState<string | undefined>(initialCourse);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusKey>("all");
  const [openLearner, setOpenLearner] = useState<LmsCourseDetailReport["rows"][number] | null>(null);

  // Sync ?course= into the URL.
  useEffect(() => {
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    if (courseId) params.set("course", courseId); else params.delete("course");
    router.replace(`?${params.toString()}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  // Esc closes drawer + "/" focuses search.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && openLearner) { setOpenLearner(null); return; }
      const t = e.target as HTMLElement | null;
      if (e.key === "/" && (!t || (t.tagName !== "INPUT" && t.tagName !== "TEXTAREA"))) {
        const el = document.getElementById("reports-search") as HTMLInputElement | null;
        if (el) { e.preventDefault(); el.focus(); }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openLearner]);

  const { data: courses } = useQuery({
    queryKey: ["lms-courses-all"],
    queryFn: () => lmsApi.listCourses(),
  });
  const { data: report, isLoading } = useQuery({
    queryKey: ["lms-course-detail", courseId],
    queryFn: () => lmsApi.courseDetail(courseId!),
    enabled: !!courseId,
  });

  const filteredRows = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();
    return report.rows.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (r.user_name || "").toLowerCase().includes(q) ||
        (r.user_email || "").toLowerCase().includes(q)
      );
    });
  }, [report, search, statusFilter]);

  function exportCsv() {
    if (!report) return;
    const header = ["Learner", "Email", "Status", "Progress %", "Lessons", "Score", "Attempts", "Time (sec)", "Due", "Started", "Completed"];
    const rows = filteredRows.map((r) => [
      r.user_name || "", r.user_email || "", r.status, r.completion_pct,
      `${r.lessons_completed}/${r.lessons_total}`,
      r.score_pct ?? "", r.attempts_used, r.time_spent_seconds,
      r.due_date || "", r.started_at || "", r.completed_at || "",
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${report.course.code}-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const statusCounts: Record<StatusKey, number> = {
    all: report?.rows.length || 0,
    not_started: report?.rows.filter((r) => r.status === "not_started").length || 0,
    in_progress: report?.rows.filter((r) => r.status === "in_progress").length || 0,
    completed: report?.rows.filter((r) => r.status === "completed").length || 0,
    failed: report?.rows.filter((r) => r.status === "failed").length || 0,
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <Select
          showSearch optionFilterProp="label" allowClear
          placeholder="Pick a course"
          style={{ minWidth: 320 }}
          value={courseId}
          onChange={(v) => { setCourseId(v); setSearch(""); setStatusFilter("all"); }}
          options={(courses || []).map((c) => ({ value: c.id, label: `${c.code} · ${c.title}` }))}
          size="middle"
        />
        {courseId && (
          <>
            <Input
              id="reports-search"
              prefix={<SearchOutlined className="text-ink-3" />}
              placeholder="Search learner by name or email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              allowClear
              style={{ width: 280 }}
            />
            <span className="flex-1" />
            <Button icon={<DownloadOutlined />} onClick={exportCsv} disabled={filteredRows.length === 0}>
              Export CSV
            </Button>
          </>
        )}
      </div>

      {!courseId && (
        <EmptyPanel title="Pick a course" subtitle="Choose a course above to see who's where, time spent, and quiz attempts." />
      )}

      {courseId && isLoading && <LoadingSkeleton rows={5} />}

      {courseId && report && (
        <>
          <SummaryStrip summary={report.summary} />

          {/* Status filter chips */}
          <div className="flex items-center gap-1 -mb-1 overflow-x-auto">
            {(Object.keys(statusCounts) as StatusKey[]).map((k) => {
              const active = statusFilter === k;
              const label = k === "all" ? "All" : STATUS_LABELS[k];
              return (
                <button
                  key={k}
                  onClick={() => setStatusFilter(k)}
                  className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md transition-colors ${
                    active ? "text-ink" : "text-ink-2 hover:text-ink"
                  }`}
                >
                  {k !== "all" && <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOTS[k]}`} />}
                  {label}
                  <span className="text-[11px] text-ink-3 tabular-nums">{statusCounts[k]}</span>
                  {active && <span className="absolute -bottom-0.5 left-2 right-2 h-0.5 rounded-full bg-blue-500" />}
                </button>
              );
            })}
          </div>

          <div className="rounded-xl border border-line/70 overflow-hidden bg-surface">
            <Table
              rowKey="enrollment_id"
              size="middle"
              dataSource={filteredRows}
              pagination={filteredRows.length > 25 ? { pageSize: 25, hideOnSinglePage: true } : false}
              onRow={(r) => ({ onClick: () => setOpenLearner(r), style: { cursor: "pointer" } })}
              locale={{ emptyText: <div className="py-10 text-center text-sm text-ink-3">No learners match these filters.</div> }}
              columns={[
                {
                  title: "Learner",
                  render: (_, r) => (
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={r.user_name} email={r.user_email} />
                      <div className="min-w-0">
                        <div className="font-medium text-ink truncate">{r.user_name || "—"}</div>
                        <div className="text-xs text-ink-2 truncate">{r.user_email}</div>
                      </div>
                    </div>
                  ),
                },
                {
                  title: "Status", dataIndex: "status", width: 140,
                  render: (s) => <StatusPill status={s} />,
                },
                {
                  title: "Progress", width: 220,
                  render: (_, r) => (
                    <div>
                      <ProgressRail pct={r.completion_pct} status={r.status} />
                      <div className="text-[11px] text-ink-3 mt-1 tabular-nums">{r.lessons_completed}/{r.lessons_total} lessons</div>
                    </div>
                  ),
                },
                {
                  title: "Score", dataIndex: "score_pct", width: 80, align: "right",
                  render: (s) => <span className="tabular-nums">{s != null ? `${s}%` : <span className="text-ink-3">—</span>}</span>,
                },
                {
                  title: "Attempts", dataIndex: "attempts_used", width: 90, align: "right",
                  render: (n) => <span className="tabular-nums">{n}</span>,
                },
                {
                  title: "Time", dataIndex: "time_spent_seconds", width: 90, align: "right",
                  render: (s) => <span className="tabular-nums">{fmtDuration(s)}</span>,
                },
                {
                  title: "Due", dataIndex: "due_date", width: 110,
                  render: (d, r) => {
                    if (!d) return <span className="text-ink-3">—</span>;
                    const overdue = r.status !== "completed" && dayjs(d).isBefore(dayjs(), "day");
                    return (
                      <span className={`text-sm tabular-nums ${overdue ? "text-red-600 dark:text-red-400" : "text-ink"}`}>
                        {dayjs(d).format("MMM D")}
                      </span>
                    );
                  },
                },
              ]}
            />
          </div>
        </>
      )}

      <LearnerDrawer
        learner={openLearner}
        report={report}
        onClose={() => setOpenLearner(null)}
      />
    </div>
  );
}

/* ─── inline summary strip (replaces 7 boxed cards) ────────────────────── */

function SummaryStrip({ summary }: { summary: LmsCourseDetailReport["summary"] }) {
  type Cell = { label: string; value: React.ReactNode; dot?: string };
  const cells: Cell[] = [
    { label: "Enrolled", value: summary.enrolled },
    { label: "Completed", value: summary.completed ?? 0, dot: STATUS_DOTS.completed },
    { label: "In progress", value: summary.in_progress ?? 0, dot: STATUS_DOTS.in_progress },
    { label: "Not started", value: summary.not_started ?? 0, dot: STATUS_DOTS.not_started },
    { label: "Failed", value: summary.failed ?? 0, dot: STATUS_DOTS.failed },
    { label: "Avg score", value: summary.avg_score_pct != null ? `${summary.avg_score_pct}%` : "—" },
    { label: "Avg time", value: summary.avg_time_min != null ? `${summary.avg_time_min}m` : "—" },
  ];
  return (
    <div className="rounded-xl border border-line/70 bg-surface px-6 py-4 flex items-stretch gap-6 overflow-x-auto">
      {cells.map((c, i) => (
        <div key={c.label} className="flex items-stretch gap-6 shrink-0">
          {i > 0 && <span className="w-px bg-surface-2" />}
          <div>
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-medium text-ink-3">
              {c.dot && <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />}
              {c.label}
            </div>
            <div className="text-xl font-semibold tabular-nums tracking-tight text-ink mt-0.5">{c.value}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ─── learner drawer ───────────────────────────────────────────────────── */

function LearnerDrawer({
  learner, report, onClose,
}: {
  learner: LmsCourseDetailReport["rows"][number] | null;
  report: LmsCourseDetailReport | undefined;
  onClose: () => void;
}) {
  const open = !!learner;
  if (!learner || !report) return <Drawer open={open} onClose={onClose} width={760} closeIcon={<CloseOutlined />} />;

  // Group lessons under module headers, in lesson order.
  const groups: { module: string; lessons: typeof report.lessons }[] = [];
  let curMod = "";
  let curBucket: typeof report.lessons = [];
  for (const l of report.lessons) {
    if (l.module_title !== curMod) {
      if (curBucket.length) groups.push({ module: curMod, lessons: curBucket });
      curMod = l.module_title;
      curBucket = [];
    }
    curBucket.push(l);
  }
  if (curBucket.length) groups.push({ module: curMod, lessons: curBucket });

  const perLessonById = new Map(learner.per_lesson.map((pl) => [pl.lesson_id, pl]));

  return (
    <Drawer
      open={open} onClose={onClose} width={760}
      closeIcon={<CloseOutlined />}
      headerStyle={{ display: "none" }}
      bodyStyle={{ padding: 0 }}
    >
      {/* Header */}
      <div className="px-6 pt-6 pb-5 border-b border-line">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={learner.user_name} email={learner.user_email} />
            <div className="min-w-0">
              <div className="text-base font-semibold tracking-tight text-ink truncate">{learner.user_name || "—"}</div>
              <div className="text-sm text-ink-2 truncate">{learner.user_email}</div>
            </div>
          </div>
          <button onClick={onClose} className="text-ink-3 hover:text-ink transition-colors p-1">
            <CloseOutlined />
          </button>
        </div>

        <div className="mt-5">
          <ProgressRail pct={learner.completion_pct} status={learner.status} />
        </div>

        <div className="mt-4 flex items-stretch gap-5 overflow-x-auto">
          <DrawerStat label="Status" value={<StatusPill status={learner.status} />} />
          <Sep />
          <DrawerStat label="Lessons" value={<span className="tabular-nums">{learner.lessons_completed}/{learner.lessons_total}</span>} />
          <Sep />
          <DrawerStat label="Score" value={<span className="tabular-nums">{learner.score_pct != null ? `${learner.score_pct}%` : "—"}</span>} />
          <Sep />
          <DrawerStat label="Attempts" value={<span className="tabular-nums">{learner.attempts_used}/{report.course.max_attempts}</span>} />
          <Sep />
          <DrawerStat label="Time" value={<span className="tabular-nums">{fmtDuration(learner.time_spent_seconds)}</span>} />
          {learner.due_date && (
            <>
              <Sep />
              <DrawerStat
                label="Due"
                value={
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <ClockCircleOutlined className="text-ink-3 text-xs" />
                    {dayjs(learner.due_date).format("MMM D")}
                  </span>
                }
              />
            </>
          )}
        </div>
      </div>

      {/* Lesson detail */}
      <div className="px-6 py-5 space-y-6">
        {groups.map((g) => (
          <div key={g.module}>
            <div className="text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-2">
              {g.module || "(unsorted)"}
            </div>
            <div className="rounded-lg border border-line/70 divide-y divide-line overflow-hidden">
              {g.lessons.map((l) => {
                const pl = perLessonById.get(l.id);
                const done = !!pl?.completed_at;
                return (
                  <div key={l.id} className="flex items-center gap-3 px-4 py-3">
                    {done ? (
                      <CheckCircleFilled className="text-emerald-500 text-base shrink-0" />
                    ) : (
                      <span className="h-3.5 w-3.5 rounded-full border-2 border-line shrink-0" />
                    )}
                    <span className="text-ink-3 text-sm shrink-0">{TYPE_ICONS[l.type]}</span>
                    <span className={`text-sm flex-1 truncate ${done ? "text-ink" : "text-ink"}`}>
                      {l.title}
                    </span>
                    <div className="text-[11px] text-ink-3 tabular-nums shrink-0 inline-flex items-center gap-3">
                      {pl && pl.attempts > 0 && (
                        <span title={pl.best_score_pct != null ? `Best ${pl.best_score_pct}%` : undefined}>
                          {pl.attempts} attempt{pl.attempts === 1 ? "" : "s"}
                        </span>
                      )}
                      {pl && pl.time_spent_seconds > 0 && <span>{fmtDuration(pl.time_spent_seconds)}</span>}
                      {pl?.last_accessed_at && <span>{dayjs(pl.last_accessed_at).format("MMM D")}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Drawer>
  );
}

function DrawerStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="shrink-0">
      <div className="text-[11px] uppercase tracking-wider font-medium text-ink-3">{label}</div>
      <div className="text-sm font-medium text-ink mt-0.5">{value}</div>
    </div>
  );
}

function Sep() { return <span className="w-px bg-surface-2 shrink-0" />; }

/* ─── tab: summary ─────────────────────────────────────────────────────── */

function SummaryTab() {
  const { data: funnel, isLoading: fLoading } = useQuery({ queryKey: ["lms-funnel"], queryFn: () => lmsApi.funnel() });
  const { data: perCourse, isLoading: pcLoading } = useQuery({ queryKey: ["lms-per-course"], queryFn: () => lmsApi.perCourse() });
  const { data: courses } = useQuery({ queryKey: ["lms-courses-all"], queryFn: () => lmsApi.listCourses() });
  const courseById = new Map((courses || []).map((c) => [c.id, c]));

  return (
    <div className="space-y-6">
      <section>
        <div className="text-[11px] uppercase tracking-wider font-medium text-ink-3 mb-2">Funnel</div>
        {fLoading ? (
          <div className="rounded-xl border border-line/70 bg-surface px-6 py-5 h-20 animate-pulse" />
        ) : (funnel || []).length === 0 ? (
          <EmptyPanel title="No funnel data yet" subtitle="Once learners begin courses, status counts will appear here." />
        ) : (
          <div className="rounded-xl border border-line/70 bg-surface px-6 py-5 flex items-stretch gap-6 overflow-x-auto">
            {(funnel || []).map((row, i) => (
              <div key={row.status} className="flex items-stretch gap-6 shrink-0">
                {i > 0 && <Sep />}
                <div>
                  <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-medium text-ink-3">
                    <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOTS[row.status] || "bg-gray-300"}`} />
                    {STATUS_LABELS[row.status] || row.status}
                  </div>
                  <div className="text-xl font-semibold tabular-nums tracking-tight text-ink mt-0.5">{row.count}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="text-[11px] uppercase tracking-wider font-medium text-ink-3 mb-2">Per course</div>
        {pcLoading ? (
          <LoadingSkeleton rows={4} />
        ) : (perCourse || []).length === 0 ? (
          <EmptyPanel title="No course data yet" />
        ) : (
          <div className="rounded-xl border border-line/70 overflow-hidden bg-surface">
            <Table
              rowKey={(r) => `${r.course_id}-${r.status}`}
              dataSource={perCourse}
              pagination={false}
              size="middle"
              columns={[
                {
                  title: "Course", dataIndex: "course_id",
                  render: (cid) => {
                    const c = courseById.get(cid);
                    return c ? (
                      <div className="min-w-0">
                        <div className="font-medium text-ink truncate">{c.title}</div>
                        <div className="text-[11px] text-ink-3 font-mono">{c.code}</div>
                      </div>
                    ) : <span className="font-mono text-ink-2">{cid.slice(0, 8)}</span>;
                  },
                },
                {
                  title: "Status", dataIndex: "status", width: 160,
                  render: (s) => <StatusPill status={s} />,
                  sorter: (a, b) => a.status.localeCompare(b.status),
                },
                {
                  title: "Count", dataIndex: "count", width: 100, align: "right",
                  render: (n) => <span className="tabular-nums">{n}</span>,
                  sorter: (a, b) => a.count - b.count,
                  defaultSortOrder: "descend",
                },
              ]}
            />
          </div>
        )}
      </section>
    </div>
  );
}

/* ─── tab: overdue ─────────────────────────────────────────────────────── */

function OverdueTab() {
  const { data, isLoading } = useQuery({ queryKey: ["lms-overdue"], queryFn: () => lmsApi.overdue() });
  if (isLoading) return <LoadingSkeleton rows={5} />;
  if (!data || data.length === 0) {
    return <EmptyPanel title="Nothing overdue" subtitle="Every learner is on track." />;
  }
  return (
    <div className="space-y-3">
      <div className="text-sm text-ink-2">
        <span className="font-semibold text-ink tabular-nums">{data.length}</span>{" "}
        learner{data.length === 1 ? "" : "s"} past due
      </div>
      <div className="rounded-xl border border-line/70 overflow-hidden bg-surface">
        <Table<LmsEnrollment>
          rowKey="id" pagination={false} size="middle"
          dataSource={data}
          columns={[
            {
              title: "Learner",
              render: (_, r) => (
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={r.user_name || null} email={null} />
                  <div className="min-w-0">
                    <div className="font-medium text-ink truncate">{r.user_name || "—"}</div>
                    <div className="text-xs text-ink-2 font-mono truncate">{r.user_id.slice(0, 8)}</div>
                  </div>
                </div>
              ),
            },
            {
              title: "Course",
              render: (_, r) => (
                <div className="min-w-0">
                  <div className="font-medium text-ink truncate">{r.course_title || "—"}</div>
                  <div className="text-[11px] text-ink-3 font-mono truncate">{r.course_code || r.course_id.slice(0, 8)}</div>
                </div>
              ),
            },
            { title: "Status", dataIndex: "status", width: 140, render: (s) => <StatusPill status={s} /> },
            {
              title: "Due", dataIndex: "due_date", width: 120,
              render: (d) => d ? (
                <span className="text-red-600 dark:text-red-400 text-sm tabular-nums">{dayjs(d).format("MMM D")}</span>
              ) : <span className="text-ink-3">—</span>,
              sorter: (a, b) => (a.due_date || "").localeCompare(b.due_date || ""),
              defaultSortOrder: "ascend",
            },
            {
              title: "Score", dataIndex: "score_pct", width: 80, align: "right",
              render: (s) => <span className="tabular-nums">{s != null ? `${s}%` : <span className="text-ink-3">—</span>}</span>,
            },
          ]}
        />
      </div>
    </div>
  );
}

/* ─── shared empty + loading ───────────────────────────────────────────── */

function EmptyPanel({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="rounded-xl border border-line/70 bg-surface px-8 py-12 text-center">
      <h3 className="text-base font-semibold text-ink tracking-tight">{title}</h3>
      {subtitle && <p className="text-sm text-ink-2 mt-1.5 max-w-md mx-auto">{subtitle}</p>}
    </div>
  );
}

function LoadingSkeleton({ rows }: { rows: number }) {
  return (
    <div className="rounded-xl border border-line/70 bg-surface overflow-hidden">
      <div className="divide-y divide-line">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="px-5 py-4 flex items-center gap-3">
            <div className="h-8 w-8 rounded-full bg-surface-2 animate-pulse" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3 w-1/3 bg-surface-2 rounded animate-pulse" />
              <div className="h-2 w-1/4 bg-surface-2 rounded animate-pulse" />
            </div>
            <div className="h-2 w-32 bg-surface-2 rounded animate-pulse" />
          </div>
        ))}
      </div>
    </div>
  );
}
