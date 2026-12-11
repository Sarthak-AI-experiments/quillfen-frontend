"use client";

import { useMemo, useState } from "react";
import { ProgressBar, PAGE_SHELL } from "@/components/ui";
import {
  DatePicker, Segmented, Select, Button, Tooltip, Empty,
} from "antd";
import {
  DownloadOutlined, RiseOutlined, TrophyOutlined, MailOutlined,
  CalendarOutlined, FlagOutlined, SendOutlined, TeamOutlined,
  ClockCircleOutlined,
} from "@ant-design/icons";
import dayjs, { Dayjs } from "dayjs";
import { useQuery } from "@tanstack/react-query";
import { api, downloadAuthed } from "@/lib/api";
import { projectApi, timesheetApi } from "@/lib/timesheets";
import { useRequirePermission } from "@/lib/permissions";
import type { Project } from "@/lib/types";
import { UserAvatar } from "@/components/grid/cellRenderers";
import type {
  ActivityVolume, CadencePerformanceRow, ConversionsTimeReport,
  FunnelReport, OwnerLeaderboardRow, UserRow, Me,
} from "@/lib/types";

type Scope = "mine" | "team" | "myteam" | "user";

export default function ReportsPage() {
  useRequirePermission("reports", "view");
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(30, "day"), dayjs()]);
  const [scope, setScope] = useState<Scope>("team");
  const [selectedUserId, setSelectedUserId] = useState<string | undefined>(undefined);

  const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/auth/me") });
  const { data: users } = useQuery({
    queryKey: ["users-for-reports"],
    queryFn: () => api.get<UserRow[]>("/users"),
  });

  const isManagerOrAdmin = me?.profile_name === "Manager" || me?.profile_name === "Administrator";
  const directReportIds = useMemo(() => {
    if (!me?.id || !users) return new Set<string>();
    return new Set(
      users
        .filter((u) => u.manager_id === me.id || u.secondary_manager_id === me.id)
        .map((u) => u.id),
    );
  }, [me?.id, users]);

  // Resolve effective owner_id from scope
  const ownerId = useMemo(() => {
    if (scope === "mine") return me?.id;
    if (scope === "user") return selectedUserId;
    return undefined; // team / myteam = no filter at the endpoint level
  }, [scope, me?.id, selectedUserId]);

  const fromIso = range[0].toISOString();
  const toIso = range[1].toISOString();
  const baseParams = `from=${fromIso}&to=${toIso}`;
  const ownerParam = ownerId ? `&owner_id=${ownerId}` : "";

  const funnel = useQuery({
    queryKey: ["report-funnel", baseParams, ownerId],
    queryFn: () => api.get<FunnelReport>(`/reports/funnel?${baseParams}${ownerParam}`),
  });
  const activity = useQuery({
    queryKey: ["report-activity", baseParams],
    queryFn: () => api.get<ActivityVolume>(`/reports/activity?${baseParams}`),
  });
  const conversions = useQuery({
    queryKey: ["report-conversions", baseParams, ownerId],
    queryFn: () => api.get<ConversionsTimeReport>(`/reports/conversions?bucket=day&${baseParams}${ownerParam}`),
  });
  // Cadence performance hidden from UI — query disabled to avoid unnecessary fetches.
  // const cadencePerf = useQuery({
  //   queryKey: ["report-cadence", baseParams],
  //   queryFn: () => api.get<{ rows: CadencePerformanceRow[] }>(`/reports/cadence-performance?${baseParams}`),
  // });
  const leaderboard = useQuery({
    queryKey: ["report-leaderboard", baseParams],
    queryFn: () => api.get<{ rows: OwnerLeaderboardRow[] }>(`/reports/owner-leaderboard?${baseParams}`),
  });
  // Timesheet hours by project. Hidden entirely if the viewer lacks timesheet
  // access (the endpoint 403s) — hence retry: false + isError gating below.
  const fromDay = range[0].format("YYYY-MM-DD");
  const toDay = range[1].format("YYYY-MM-DD");

  const isAnyLoading = funnel.isLoading || activity.isLoading || conversions.isLoading;
  const winRate = funnel.data?.rates?.overall_win_rate;

  function exportCsv(path: string, name: string) {
    const slug = `${range[0].format("YYYYMMDD")}-${range[1].format("YYYYMMDD")}`;
    return downloadAuthed(path, `${name}-${slug}.csv`);
  }

  const scopeLabel = scope === "mine" ? "your" :
    scope === "myteam" ? "your team's" :
    scope === "user" ? `${users?.find((u) => u.id === selectedUserId)?.name || "selected user"}'s` :
    "the team's";

  return (
    <div className={PAGE_SHELL}>
      {/* Header */}
      <div className="mb-6">
        <div className="flex flex-col xl:flex-row xl:items-end xl:justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-wider text-ink-3 font-medium">Insights</div>
            <h1 className="text-2xl font-semibold mt-1">Reports</h1>
            <div className="text-sm text-ink-2 mt-1">
              {prettyRange(range)} · Showing {scopeLabel} performance
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <Segmented
              value={scope}
              onChange={(v) => setScope(v as Scope)}
              options={[
                { label: "Mine",   value: "mine" },
                ...(isManagerOrAdmin && directReportIds.size > 0 ? [{ label: "My team", value: "myteam" as const }] : []),
                { label: "Team",   value: "team" },
                { label: "By rep", value: "user" },
              ]}
            />
            {scope === "user" && (
              <Select
                placeholder="Pick a rep"
                style={{ minWidth: 220 }}
                value={selectedUserId}
                onChange={setSelectedUserId}
                options={(users || []).map((u) => ({
                  value: u.id,
                  label: u.name,
                }))}
                showSearch
                optionFilterProp="label"
              />
            )}
            <DatePicker.RangePicker
              value={range}
              onChange={(v) => v && v[0] && v[1] && setRange([v[0], v[1]])}
              presets={[
                { label: "Last 7 days",  value: [dayjs().subtract(7, "day"), dayjs()] },
                { label: "Last 30 days", value: [dayjs().subtract(30, "day"), dayjs()] },
                { label: "Last 90 days", value: [dayjs().subtract(90, "day"), dayjs()] },
                { label: "This quarter", value: [dayjs().month(Math.floor(dayjs().month() / 3) * 3).startOf("month"), dayjs()] },
              ]}
            />
          </div>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <Kpi tone="blue"   label="Leads"        value={funnel.data?.total ?? 0}                   icon={<RiseOutlined />}
             loading={funnel.isLoading} />
        <Kpi tone="green"  label="Wins"         value={funnel.data?.counts?.converted ?? 0}       icon={<TrophyOutlined />}
             sub={winRate != null ? `${(winRate * 100).toFixed(1)}% win rate` : undefined}
             loading={funnel.isLoading} />
        <Kpi tone="amber"  label="Emails sent"  value={activity.data?.emails_sent ?? 0}            icon={<MailOutlined />}
             sub={activity.data ? `${activity.data.emails_received} received` : undefined}
             loading={activity.isLoading} />
        <Kpi tone="indigo" label="Meetings"     value={activity.data?.meetings ?? 0}               icon={<CalendarOutlined />}
             sub={activity.data ? `${activity.data.tasks_completed} tasks completed` : undefined}
             loading={activity.isLoading} />
      </div>

      {/* Charts grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        {/* Funnel */}
        <Panel
          icon={<FlagOutlined />} iconTone="indigo"
          title="Funnel"
          description={`${funnel.data?.total ?? 0} leads in stage`}
          action={
            <Button size="small" icon={<DownloadOutlined />}
              onClick={() => exportCsv(`/reports/funnel.csv?${baseParams}${ownerParam}`, "funnel")}>
              CSV
            </Button>
          }
          loading={funnel.isLoading}
          loadingHeight={260}
          className="lg:col-span-1"
        >
          {funnel.data ? <Funnel data={funnel.data} /> : <EmptyState text="No leads in range" />}
        </Panel>

        {/* Conversions */}
        <Panel
          icon={<RiseOutlined />} iconTone="green"
          title="Conversions over time"
          description="Daily count"
          action={
            <Button size="small" icon={<DownloadOutlined />}
              onClick={() => exportCsv(`/reports/conversions.csv?bucket=day&${baseParams}${ownerParam}`, "conversions")}>
              CSV
            </Button>
          }
          loading={conversions.isLoading}
          loadingHeight={260}
          className="lg:col-span-2"
        >
          {conversions.data && conversions.data.rows.length > 0
            ? <ConversionsChart data={conversions.data} />
            : <EmptyState text="No conversions in range" />}
        </Panel>
      </div>

      {/* Leaderboard + Cadence perf */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel
          icon={<TeamOutlined />} iconTone="amber"
          title="Rep leaderboard"
          description="Top owners by wins"
          action={
            <Button size="small" icon={<DownloadOutlined />}
              onClick={() => exportCsv(`/reports/owner-leaderboard.csv?${baseParams}`, "owner-leaderboard")}>
              CSV
            </Button>
          }
          loading={leaderboard.isLoading}
          loadingHeight={260}
        >
          <Leaderboard
            rows={(() => {
              const all = leaderboard.data?.rows || [];
              if (scope === "myteam" && me?.id) {
                const allowed = new Set([me.id, ...directReportIds]);
                return all.filter((r) => allowed.has(r.user_id));
              }
              if (scope === "mine" && me?.id) {
                return all.filter((r) => r.user_id === me.id);
              }
              if (scope === "user" && selectedUserId) {
                return all.filter((r) => r.user_id === selectedUserId);
              }
              return all;
            })()}
            currentUserId={me?.id}
            onPickRep={(id) => { setScope("user"); setSelectedUserId(id); }}
          />
        </Panel>

        {/* Timesheet hours by project retired 2026-09-18: hours are zero since daily-first entries; the day-based
            report lives under Timesheets → Reports, people first. */}
        <Panel icon={<ClockCircleOutlined />} iconTone="blue" title="Timesheets" description="Activity, attendance and consistency moved to their own page">
          <a href="/admin/timesheets/reports" className="inline-flex items-center gap-2 text-[13px] text-indigo-600 dark:text-indigo-400 hover:underline">Open Timesheets → Reports →</a>
        </Panel>

        {/* Cadence performance panel hidden — cadences feature is currently disabled in the UI.
        <Panel
          icon={<SendOutlined />} iconTone="blue"
          title="Cadence performance"
          description="Email sequence outcomes"
          action={
            <Button size="small" icon={<DownloadOutlined />}
              onClick={() => exportCsv(`/reports/cadence-performance.csv?${baseParams}`, "cadence-performance")}>
              CSV
            </Button>
          }
          loading={cadencePerf.isLoading}
          loadingHeight={260}
        >
          <CadenceTable rows={cadencePerf.data?.rows || []} />
        </Panel>
        */}
      </div>
    </div>
  );
}

// ── Header / KPIs ─────────────────────────────────────────────────────────

function prettyRange([from, to]: [Dayjs, Dayjs]) {
  const days = Math.round(to.diff(from, "day", true));
  if (days <= 1)   return "Today";
  if (days === 7)  return "Last 7 days";
  if (days === 30) return "Last 30 days";
  if (days === 90) return "Last 90 days";
  return `${from.format("MMM D")} – ${to.format("MMM D, YYYY")}`;
}

const TONES = {
  red:    { bg: "bg-red-50 dark:bg-red-900/25",     text: "text-red-700 dark:text-red-400",     bar: "bg-red-400" },
  amber:  { bg: "bg-amber-50 dark:bg-amber-900/25",   text: "text-amber-700 dark:text-amber-400",   bar: "bg-amber-400" },
  blue:   { bg: "bg-blue-50 dark:bg-blue-900/25",    text: "text-blue-700 dark:text-blue-400",    bar: "bg-blue-400" },
  green:  { bg: "bg-emerald-50 dark:bg-emerald-900/25", text: "text-emerald-700 dark:text-emerald-400", bar: "bg-emerald-400" },
  indigo: { bg: "bg-indigo-50 dark:bg-indigo-900/25",  text: "text-indigo-700 dark:text-indigo-400",  bar: "bg-indigo-400" },
} as const;
type Tone = keyof typeof TONES;

function Kpi({
  tone, label, value, sub, icon, loading,
}: {
  tone: Tone; label: string; value: number; sub?: string; icon: React.ReactNode; loading?: boolean;
}) {
  const t = TONES[tone];
  return (
    <div className="bg-surface border border-line rounded-xl p-4">
      <div className="flex items-start gap-3">
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${t.bg} ${t.text} text-lg`}>
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-wider text-ink-2 font-medium">{label}</div>
          {loading ? (
            <div className="h-8 w-16 bg-surface-2 rounded animate-pulse mt-1.5" />
          ) : (
            <div className="text-2xl font-semibold mt-0.5 leading-tight">{value.toLocaleString()}</div>
          )}
          {sub && !loading && <div className="text-xs text-ink-2 mt-1">{sub}</div>}
        </div>
      </div>
    </div>
  );
}

// ── Panel + chart pieces ──────────────────────────────────────────────────

function Panel({
  icon, iconTone, title, description, action, loading, loadingHeight, children, className,
}: {
  icon: React.ReactNode; iconTone: Tone; title: string; description?: string;
  action?: React.ReactNode; loading?: boolean; loadingHeight?: number;
  children: React.ReactNode; className?: string;
}) {
  const t = TONES[iconTone];
  return (
    <div className={`bg-surface border border-line rounded-xl flex flex-col ${className || ""}`}>
      <div className="px-4 py-3 border-b flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${t.bg} ${t.text} flex-shrink-0`}>
            {icon}
          </div>
          <div className="min-w-0">
            <div className="font-semibold leading-tight truncate">{title}</div>
            {description && <div className="text-xs text-ink-2 mt-0.5 truncate">{description}</div>}
          </div>
        </div>
        {action}
      </div>
      <div className="p-4 flex-1 min-h-0">
        {loading ? <PanelSkeleton height={loadingHeight} /> : children}
      </div>
    </div>
  );
}

function PanelSkeleton({ height = 200 }: { height?: number }) {
  return (
    <div className="space-y-3" style={{ minHeight: height }}>
      <div className="h-4 w-1/3 bg-surface-2 rounded animate-pulse" />
      <div className="h-3 w-full bg-surface-2 rounded animate-pulse" />
      <div className="h-3 w-5/6 bg-surface-2 rounded animate-pulse" />
      <div className="h-3 w-3/4 bg-surface-2 rounded animate-pulse" />
      <div className="h-3 w-4/5 bg-surface-2 rounded animate-pulse" />
      <div className="h-3 w-2/3 bg-surface-2 rounded animate-pulse" />
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-10 text-ink-3">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<span className="text-ink-3">{text}</span>} />
    </div>
  );
}

function Funnel({ data }: { data: FunnelReport }) {
  const stages = [
    { key: "new",          label: "New",          color: "#3b82f6" },
    { key: "contacted",    label: "Contacted",    color: "#f59e0b" },
    { key: "qualified",    label: "Qualified",    color: "#10b981" },
    { key: "converted",    label: "Converted",    color: "#8b5cf6" },
    { key: "disqualified", label: "Disqualified", color: "#9ca3af" },
  ] as const;
  const max = Math.max(1, ...stages.map((s) => data.counts[s.key as keyof typeof data.counts] || 0));
  return (
    <div className="space-y-3">
      {stages.map((s) => {
        const v = data.counts[s.key as keyof typeof data.counts] || 0;
        const pct = (v / max) * 100;
        return (
          <div key={s.key}>
            <div className="flex justify-between text-xs text-ink-2 mb-1">
              <span>{s.label}</span>
              <span className="font-medium">{v}</span>
            </div>
            <ProgressBar pct={pct} color={s.color} ariaLabel={s.label} />
          </div>
        );
      })}
    </div>
  );
}

function ConversionsChart({ data }: { data: ConversionsTimeReport }) {
  const byBucket = new Map<string, number>();
  let max = 0;
  for (const r of data.rows) {
    if (!r.bucket) continue;
    const n = (byBucket.get(r.bucket) || 0) + r.count;
    byBucket.set(r.bucket, n);
    if (n > max) max = n;
  }
  const sorted = Array.from(byBucket.entries()).sort(([a], [b]) => a.localeCompare(b));
  if (!sorted.length) return <EmptyState text="No conversions in range" />;

  return (
    <div className="flex gap-1 items-end h-56">
      {sorted.map(([b, n]) => (
        <Tooltip key={b} title={`${new Date(b).toLocaleDateString()}: ${n} conversion${n === 1 ? "" : "s"}`}>
          <div className="flex-1 flex flex-col items-center justify-end h-full group cursor-pointer">
            <div
              className="w-full rounded-t bg-gradient-to-t from-blue-500 to-blue-400 group-hover:from-blue-600 group-hover:to-blue-500 transition-colors"
              style={{ height: `${max ? (n / max) * 100 : 0}%`, minHeight: 2 }}
            />
            <div className="text-[10px] text-ink-3 mt-1.5 truncate w-full text-center">
              {new Date(b).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
            </div>
          </div>
        </Tooltip>
      ))}
    </div>
  );
}

// ── Leaderboard ───────────────────────────────────────────────────────────

function Leaderboard({
  rows, currentUserId, onPickRep,
}: {
  rows: OwnerLeaderboardRow[];
  currentUserId?: string;
  onPickRep: (id: string) => void;
}) {
  if (rows.length === 0) return <EmptyState text="No activity in range" />;
  const sorted = [...rows].sort((a, b) => (b.wins || 0) - (a.wins || 0));
  const maxWins = Math.max(1, ...sorted.map((r) => r.wins || 0));

  return (
    <ol className="space-y-1.5">
      {sorted.slice(0, 10).map((r, i) => {
        const isMe = r.user_id === currentUserId;
        const pct = ((r.wins || 0) / maxWins) * 100;
        const winRate = r.leads ? ((r.wins || 0) / r.leads) : 0;
        return (
          <li
            key={r.user_id}
            onClick={() => onPickRep(r.user_id)}
            className={`group cursor-pointer rounded-lg p-2.5 flex items-center gap-3 transition-colors ${
              isMe ? "bg-blue-50 dark:bg-blue-900/25 border border-blue-100 dark:border-blue-800" : "hover:bg-surface-2 border border-transparent"
            }`}
          >
            <div className="w-6 text-center text-sm font-medium text-ink-3">{i + 1}</div>
            <UserAvatar name={r.name} size={32} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium truncate">{r.name}</span>
                {isMe && <span className="text-[10px] uppercase tracking-wider bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-400 px-1.5 py-0.5 rounded font-semibold">You</span>}
              </div>
              <ProgressBar pct={pct} size="sm" tone="complete" className="!mt-1.5" ariaLabel={r.name} />
            </div>
            <div className="text-right flex-shrink-0">
              <div className="text-sm font-semibold">{r.wins || 0} <span className="text-ink-3 font-normal">/ {r.leads || 0}</span></div>
              <div className="text-[11px] text-ink-2">{(winRate * 100).toFixed(0)}% win</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ── Timesheet hours by project ────────────────────────────────────────────

function CadenceTable({ rows }: { rows: CadencePerformanceRow[] }) {
  if (rows.length === 0) return <EmptyState text="No cadence activity in range" />;
  return (
    <div className="space-y-1.5">
      {rows.map((r) => (
        <div key={r.cadence_id} className="rounded-lg p-2.5 hover:bg-surface-2 border border-transparent hover:border-line transition-colors">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="font-medium text-sm truncate">{r.name}</div>
              <div className="text-xs text-ink-2 mt-0.5">
                {r.enrollments} enrolled · {r.emails_sent} emails sent
              </div>
            </div>
            <div className="flex gap-3 text-xs flex-shrink-0">
              <Stat label="Reply"  value={`${Math.round((r.reply_rate || 0) * 100)}%`} />
              <Stat label="Wins"   value={r.wins || 0} />
              <Stat label="Win rt" value={`${Math.round((r.win_rate || 0) * 100)}%`} highlight />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: number | string; highlight?: boolean }) {
  return (
    <div className="text-right min-w-[44px]">
      <div className={`font-semibold ${highlight ? "text-emerald-600 dark:text-emerald-400" : "text-ink"}`}>{value}</div>
      <div className="text-[10px] uppercase tracking-wider text-ink-3">{label}</div>
    </div>
  );
}
