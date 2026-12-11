"use client";

import Link from "next/link";
import { Button, Card, Empty, Skeleton, Tag, Tooltip } from "antd";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  CheckCircleTwoTone, ClockCircleTwoTone, FireTwoTone, RiseOutlined,
  TeamOutlined, ScheduleOutlined, SolutionOutlined, FlagOutlined,
} from "@ant-design/icons";
import { api } from "@/lib/api";
import { usePermissions } from "@/lib/permissions";
import { timesheetApi } from "@/lib/timesheets";
import { leaveApi } from "@/lib/leave";
import { lmsApi } from "@/lib/lms";
import { jdApi } from "@/lib/jds";
import { formatDateTime } from "@/lib/datetime";
import { ProgressBar, KPITile, PAGE_SHELL } from "@/components/ui";
import type { ListResponse, Task, Meeting } from "@/lib/types";

interface OverviewResponse {
  funnel: { counts: Record<string, number>; total: number };
}

function startOfDay(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function endOfWeek(d = new Date()) {
  const e = new Date(d);
  e.setDate(e.getDate() + 7);
  return e;
}

/** "Today's update" strip — shown to every user on both dashboards. Mirrors
 *  the daily-first timesheet flow: the note is the act, hours are optional. */
function TodayUpdateCard() {
  const { can } = usePermissions();
  const today = dayjs();
  const dow = today.day();
  const monday = today.add(dow === 0 ? -6 : 1 - dow, "day").startOf("day");
  const mondayStr = monday.format("YYYY-MM-DD");
  const todayStr = today.format("YYYY-MM-DD");

  const { data: week, isLoading } = useQuery({
    queryKey: ["dash-my-week"],
    queryFn: () => timesheetApi.myWeek(),
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const { data: overlap } = useQuery({
    queryKey: ["dash-leave-overlap", mondayStr],
    queryFn: () => timesheetApi.leaveOverlap(mondayStr),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const canTeam = can("timesheets", "view", "team");
  const { data: teamToday } = useQuery({
    queryKey: ["dash-team-daily", todayStr],
    queryFn: () => timesheetApi.teamDailyUpdates(todayStr),
    enabled: canTeam,
    retry: false,
    refetchOnMount: "always",
  });
  const { data: waiting } = useQuery({
    queryKey: ["dash-waiting-review"],
    queryFn: () => timesheetApi.list({ approver_id: "me", status: ["submitted"], limit: 50 }),
    enabled: canTeam,
    retry: false,
  });

  const off = new Set([...(overlap?.holiday_dates || []), ...(overlap?.on_leave_dates || [])]);
  const noted = new Set((week?.entries || []).filter((e) => e.note && e.note.trim()).map((e) => e.date));
  const workdays = Array.from({ length: 5 }, (_, i) => monday.add(i, "day").format("YYYY-MM-DD"))
    .filter((d) => !off.has(d));
  const updated = workdays.filter((d) => noted.has(d)).length;
  const todayDone = noted.has(todayStr);
  const todayOff = off.has(todayStr);
  const status = week?.status || "draft";
  const STATUS_TONE: Record<string, string> = {
    draft: "default", submitted: "processing", approved: "success", returned: "warning", rejected: "error",
  };
  const waitingCount = (waiting || []).length;

  return (
    <Card>
      {isLoading ? (
        <Skeleton active paragraph={{ rows: 1 }} />
      ) : (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-2xl" aria-hidden>{todayDone ? "✅" : "✍️"}</span>
            <div className="min-w-0">
              <div className="font-semibold text-ink">
                {todayOff
                  ? "No update expected today"
                  : todayDone
                    ? "Today's update is in"
                    : "Today's update — not written yet"}
              </div>
              <div className="text-sm text-ink-2">
                Updated <b className="text-ink">{updated}</b> of {workdays.length} days this week
                <Tag className="ml-2 capitalize" color={STATUS_TONE[status] || "default"}>{status}</Tag>
              </div>
            </div>
          </div>
          <div className="flex-1" />
          {canTeam && (teamToday || waiting) && (
            <div className="text-sm text-ink-2">
              Team today:{" "}
              <Link href="/admin/timesheets/team" className="text-blue-600 dark:text-blue-400">
                {teamToday?.people.length ?? 0} updated
              </Link>
              {" · "}
              <Link href="/admin/timesheets/team" className="text-blue-600 dark:text-blue-400">
                {waitingCount} waiting review
              </Link>
            </div>
          )}
          <Link href="/admin/timesheets">
            <Button type={todayDone || todayOff ? "default" : "primary"}>
              {todayDone || todayOff ? "Open my timesheet" : "Write today's update"}
            </Button>
          </Link>
        </div>
      )}
    </Card>
  );
}

export default function DashboardPage() {
  const { can, loading: permsLoading } = usePermissions();
  // Pipeline data is only meaningful to people who work the pipeline. Everyone
  // else gets the self-service dashboard below.
  const canLeads = can("leads", "view");
  const canJdsTeam = can("jds", "view", "team");
  const canCandidates = can("candidates", "view");
  const canClients = can("companies", "view");
  const isSalesUser = canLeads || canCandidates || canClients;

  if (!permsLoading && !isSalesUser) return <MemberDashboard />;
  return <SalesDashboard canLeads={canLeads} canCandidates={canCandidates} canClients={canClients} canJdsTeam={canJdsTeam} />;
}

function SalesDashboard({
  canLeads, canCandidates, canClients, canJdsTeam,
}: { canLeads: boolean; canCandidates: boolean; canClients: boolean; canJdsTeam: boolean }) {
  const { data: me } = useQuery({
    queryKey: ["me"], queryFn: () => api.get<{ id: string; name: string; role: string }>("/auth/me"),
  });
  const { data: overview, isLoading: loadingOverview } = useQuery({
    queryKey: ["overview"],
    queryFn: () => api.get<OverviewResponse>("/reports/overview"),
    enabled: canLeads, // avoid a guaranteed 403 for non-pipeline users
  });
  const { data: myTasks, isLoading: loadingTasks } = useQuery({
    queryKey: ["dash-my-tasks"],
    queryFn: () => api.post<ListResponse<Task>>("/tasks/list", {
      assignee_id: "me", only_open: true,
      sort_model: [{ colId: "due_at", sort: "asc" }],
      start_row: 0, end_row: 25,
    }),
  });
  const { data: meetings, isLoading: loadingMeetings } = useQuery({
    queryKey: ["dash-meetings"],
    queryFn: () => api.get<Meeting[]>("/meetings?upcoming=true&organizer_id=me"),
  });

  const tasks = myTasks?.rows || [];
  const today0 = startOfDay();
  const tomorrow = new Date(today0.getTime() + 86400000);
  const overdue   = tasks.filter((t) => t.due_at && new Date(t.due_at) <  today0 && t.status !== "done");
  const dueToday  = tasks.filter((t) => t.due_at && new Date(t.due_at) >= today0 && new Date(t.due_at) < tomorrow);
  const upcoming  = tasks.filter((t) => t.due_at && new Date(t.due_at) >= tomorrow);
  const meetingsThisWeek = (meetings || []).filter((m) => {
    const d = new Date(m.start_at);
    return d >= today0 && d <= endOfWeek();
  });
  const counts = overview?.funnel?.counts || {};
  const openLeads = (counts.new || 0) + (counts.contacted || 0) + (counts.qualified || 0);
  // Closures KPI — the number the business runs on, one click from Pipeline.
  const { data: pipelineData, isLoading: loadingClosures } = useQuery({
    queryKey: ["dash-jd-pipeline"],
    enabled: canJdsTeam,
    queryFn: () => jdApi.pipeline({ state: "selected", limit: 500 }),
    staleTime: 60_000,
  });
  const selectedThisMonth = (pipelineData?.rows || []).filter(
    (r) => r.decided_at && dayjs(r.decided_at).isSame(dayjs(), "month"),
  ).length;

  // Collapse the funnel card when it's been empty — a wall of zeros helps nobody.
  const showPipeline = canLeads && (loadingOverview || (overview?.funnel?.total ?? 0) > 0);

  return (
    <div className={PAGE_SHELL + " space-y-6"}>
      <div>
        <h1 className="text-2xl font-semibold">
          {greeting()}, {me?.name?.split(" ")[0] || "there"} 👋
        </h1>
        <p className="text-ink-2 mt-1">Here&rsquo;s what needs your attention today.</p>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi
          icon={<FireTwoTone twoToneColor="#ef4444" />}
          label="Overdue tasks" value={overdue.length}
          tone="red" href="/admin/my-tasks"
          loading={loadingTasks}
        />
        <Kpi
          icon={<ClockCircleTwoTone twoToneColor="#f59e0b" />}
          label="Due today" value={dueToday.length}
          tone="amber" href="/admin/my-tasks"
          loading={loadingTasks}
        />
        <Kpi
          icon={<ScheduleOutlined style={{ color: "#3b82f6" }} />}
          label="Meetings this week" value={meetingsThisWeek.length}
          tone="blue" href="/admin/meetings"
          loading={loadingMeetings}
        />
        {canLeads && (
          <Kpi
            icon={<RiseOutlined style={{ color: "#10b981" }} />}
            label="Open leads" value={openLeads}
            tone="green" href="/admin/leads"
            loading={loadingOverview}
          />
        )}
        {canJdsTeam && (
          <Kpi
            icon={<FlagOutlined style={{ color: "#059669" }} />}
            label="Client selected this month" value={selectedThisMonth}
            tone="green" href="/admin/jds/pipeline"
            loading={loadingClosures}
          />
        )}
      </div>

      <TodayUpdateCard />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* My tasks — spans full width when the funnel card is collapsed */}
        <Card
          className={showPipeline ? "lg:col-span-2" : "lg:col-span-3"}
          title={<span className="flex items-center gap-2"><CheckCircleTwoTone twoToneColor="#10b981" /> My tasks</span>}
          extra={<Link href="/admin/my-tasks" className="text-blue-600 dark:text-blue-400 text-sm">View all →</Link>}
        >
          {loadingTasks ? (
            <Skeleton active paragraph={{ rows: 4 }} />
          ) : tasks.length === 0 ? (
            <p className="text-sm text-ink-3 m-0">No open tasks — nice work.</p>
          ) : (
            <>
              <TaskGroup label="Overdue" tone="red" tasks={overdue} />
              <TaskGroup label="Today"   tone="amber" tasks={dueToday} />
              <TaskGroup label="Upcoming" tone="blue" tasks={upcoming.slice(0, 5)} />
            </>
          )}
        </Card>

        {/* Pipeline funnel — hidden while empty (see showPipeline) */}
        {showPipeline && (
          <Card
            title={<span className="flex items-center gap-2"><FlagOutlined style={{ color: "#6366f1" }} /> Pipeline (30d)</span>}
            extra={<Link href="/admin/reports" className="text-blue-600 dark:text-blue-400 text-sm">Reports →</Link>}
          >
            {loadingOverview ? <Skeleton active paragraph={{ rows: 5 }} /> : <Funnel counts={counts} />}
          </Card>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {canLeads && <QuickLink href="/admin/leads"      icon={<RiseOutlined />} label="Leads"      hint="Pipeline & follow-ups" />}
        {canCandidates && <QuickLink href="/admin/resources" icon={<TeamOutlined />} label="Resources" hint="People & pool" />}
        {canClients && <QuickLink href="/admin/companies/clients" icon={<SolutionOutlined />} label="Clients" hint="Active accounts" />}
      </div>
    </div>
  );
}

/* ─── Employee dashboard ──────────────────────────────────────────────────
 * What a non-pipeline user actually needs on login: their week's timesheet,
 * leave balance, open tasks, assigned learning and upcoming meetings. No
 * leads/candidates/clients — none of it applies to them.
 */
function MemberDashboard() {
  const { data: me } = useQuery({
    queryKey: ["me"], queryFn: () => api.get<{ id: string; name: string; role: string }>("/auth/me"),
  });
  const { data: myTasks, isLoading: loadingTasks } = useQuery({
    queryKey: ["dash-my-tasks"],
    queryFn: () => api.post<ListResponse<Task>>("/tasks/list", {
      assignee_id: "me", only_open: true,
      sort_model: [{ colId: "due_at", sort: "asc" }],
      start_row: 0, end_row: 25,
    }),
  });
  const { data: meetings, isLoading: loadingMeetings } = useQuery({
    queryKey: ["dash-meetings"],
    queryFn: () => api.get<Meeting[]>("/meetings?upcoming=true&organizer_id=me"),
  });
  const { data: balances, isLoading: loadingBalances } = useQuery({
    queryKey: ["dash-my-balances"], queryFn: () => leaveApi.myBalances(),
  });
  const { data: enrollments, isLoading: loadingLearning } = useQuery({
    queryKey: ["dash-my-learning"],
    queryFn: () => lmsApi.listEnrollments({ user_id: "me", limit: 50 }),
  });

  const tasks = myTasks?.rows || [];
  const today0 = startOfDay();
  const tomorrow = new Date(today0.getTime() + 86400000);
  const overdue  = tasks.filter((t) => t.due_at && new Date(t.due_at) <  today0 && t.status !== "done");
  const dueToday = tasks.filter((t) => t.due_at && new Date(t.due_at) >= today0 && new Date(t.due_at) < tomorrow);
  const upcoming = tasks.filter((t) => t.due_at && new Date(t.due_at) >= tomorrow);
  const meetingsThisWeek = (meetings || []).filter((m) => {
    const d = new Date(m.start_at);
    return d >= today0 && d <= endOfWeek();
  });
  const leaveAvailable = (balances || []).reduce((n, b) => n + (b.available || 0), 0);
  const activeLearning = (enrollments || []).filter((e) => e.status !== "completed");

  return (
    <div className={PAGE_SHELL + " space-y-6"}>
      <div>
        <h1 className="text-2xl font-semibold">
          {greeting()}, {me?.name?.split(" ")[0] || "there"} 👋
        </h1>
        <p className="text-ink-2 mt-1">Here&rsquo;s what needs your attention today.</p>
      </div>

      {/* KPI cards — all self-service */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi
          icon={<FireTwoTone twoToneColor="#ef4444" />}
          label="Overdue tasks" value={overdue.length}
          tone="red" href="/admin/my-tasks" loading={loadingTasks}
        />
        <Kpi
          icon={<ClockCircleTwoTone twoToneColor="#f59e0b" />}
          label="Due today" value={dueToday.length}
          tone="amber" href="/admin/my-tasks" loading={loadingTasks}
        />
        <Kpi
          icon={<ScheduleOutlined style={{ color: "#3b82f6" }} />}
          label="Meetings this week" value={meetingsThisWeek.length}
          tone="blue" href="/admin/meetings" loading={loadingMeetings}
        />
        <Kpi
          icon={<SolutionOutlined style={{ color: "#10b981" }} />}
          label="Leave available" value={leaveAvailable}
          tone="green" href="/admin/attendance" loading={loadingBalances}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* My day — tasks */}
        <Card
          className="lg:col-span-2"
          title={<span className="flex items-center gap-2"><CheckCircleTwoTone twoToneColor="#10b981" /> My day</span>}
          extra={<Link href="/admin/my-tasks" className="text-blue-600 dark:text-blue-400 text-sm">View all →</Link>}
        >
          {loadingTasks ? (
            <Skeleton active paragraph={{ rows: 4 }} />
          ) : tasks.length === 0 ? (
            <Empty description="No open tasks. Nice work." />
          ) : (
            <>
              <TaskGroup label="Overdue" tone="red" tasks={overdue} />
              <TaskGroup label="Today"   tone="amber" tasks={dueToday} />
              <TaskGroup label="Upcoming" tone="blue" tasks={upcoming.slice(0, 5)} />
            </>
          )}
        </Card>

        {/* Today's update — the daily-first timesheet flow */}
        <TodayUpdateCard />
      </div>

      {/* Assigned learning */}
      <Card
        title={<span className="flex items-center gap-2"><FlagOutlined style={{ color: "#6366f1" }} /> My learning</span>}
        extra={<Link href="/admin/learn" className="text-blue-600 dark:text-blue-400 text-sm">View all →</Link>}
      >
        {loadingLearning ? (
          <Skeleton active paragraph={{ rows: 2 }} />
        ) : activeLearning.length === 0 ? (
          <Empty description="No courses in progress." />
        ) : (
          <div className="divide-y divide-line">
            {activeLearning.slice(0, 5).map((e) => (
              <Link
                key={e.id}
                href={`/admin/learn/play?enrollment=${e.id}`}
                className="flex items-center justify-between py-2.5 group"
              >
                <div className="min-w-0">
                  <div className="text-sm text-ink truncate group-hover:text-blue-600 dark:group-hover:text-blue-400">
                    {e.course_title || e.course_code || "Course"}
                  </div>
                  {e.due_date && (
                    <div className="text-xs text-ink-2">Due {formatDateTime(e.due_date)}</div>
                  )}
                </div>
                <Tag color={e.status === "in_progress" ? "processing" : "default"} className="capitalize shrink-0">
                  {String(e.status).replace("_", " ")}
                </Tag>
              </Link>
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <QuickLink href="/admin/timesheets" icon={<ClockCircleTwoTone twoToneColor="#6366f1" />} label="My Timesheet" hint="Log your hours" />
        <QuickLink href="/admin/attendance" icon={<ScheduleOutlined />} label="My Leave" hint="Balance & requests" />
        <QuickLink href="/admin/learn"      icon={<FlagOutlined />} label="My Learning" hint="Assigned courses" />
      </div>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function Kpi({
  icon, label, value, tone, href, loading,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  tone: "red" | "amber" | "blue" | "green";
  href: string;
  loading?: boolean;
}) {
  // Delegates to the shared kit tile so every KPI in the app — dashboard,
  // pipeline, bench, feedback — is literally the same component (2026-08-27).
  const accent = ({ red: "red", amber: "amber", blue: "sky", green: "green" } as const)[tone];
  return (
    <KPITile
      label={label} value={value} icon={icon}
      accent={accent} href={href} loading={loading}
    />
  );
}

function TaskGroup({ label, tone, tasks }: { label: string; tone: "red"|"amber"|"blue"; tasks: Task[] }) {
  if (tasks.length === 0) return null;
  const color = tone === "red" ? "red" : tone === "amber" ? "orange" : "blue";
  return (
    <div className="mb-3">
      <div className="text-xs font-medium text-ink-2 mb-1.5 flex items-center gap-2">
        <Tag color={color} className="!m-0">{label}</Tag>
        <span>{tasks.length}</span>
      </div>
      <ul className="divide-y">
        {tasks.map((t) => (
          <li key={t.id} className="py-2 flex items-center justify-between text-sm">
            <span className="truncate">{t.title}</span>
            {t.due_at && (
              <Tooltip title={formatDateTime(t.due_at)}>
                <span className="text-xs text-ink-2 ml-2">{shortDate(t.due_at)}</span>
              </Tooltip>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function shortDate(iso: string) {
  const d = new Date(iso);
  const today = startOfDay();
  if (d < today) return "overdue";
  if (d.toDateString() === today.toDateString()) {
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function Funnel({ counts }: { counts: Record<string, number> }) {
  const stages = [
    { key: "new",         label: "New",          color: "#3b82f6" },
    { key: "contacted",   label: "Contacted",    color: "#f59e0b" },
    { key: "qualified",   label: "Qualified",    color: "#10b981" },
    { key: "converted",   label: "Converted",    color: "#8b5cf6" },
    { key: "disqualified",label: "Disqualified", color: "#9ca3af" },
  ];
  const max = Math.max(1, ...stages.map((s) => counts[s.key] || 0));
  return (
    <div className="space-y-2">
      {stages.map((s) => {
        const n = counts[s.key] || 0;
        const pct = (n / max) * 100;
        return (
          <div key={s.key}>
            <div className="flex justify-between text-xs text-ink-2 mb-0.5">
              <span>{s.label}</span>
              <span className="font-medium">{n}</span>
            </div>
            <ProgressBar pct={pct} color={s.color} ariaLabel={s.label} />
          </div>
        );
      })}
    </div>
  );
}

function QuickLink({ href, icon, label, hint }: { href: string; icon: React.ReactNode; label: string; hint: string }) {
  return (
    <Link href={href}>
      <Card size="small" className="hover:shadow-md transition-shadow cursor-pointer">
        <div className="flex items-center gap-3">
          <div className="text-2xl text-ink-2">{icon}</div>
          <div>
            <div className="font-medium">{label}</div>
            <div className="text-xs text-ink-2">{hint}</div>
          </div>
        </div>
      </Card>
    </Link>
  );
}
