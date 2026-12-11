"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Segmented, Select, Tag, Table, Empty, Tooltip } from "antd";
import { ProgressBar, SkeletonRows, PAGE_SHELL } from "@/components/ui";
import { CheckCircleFilled, CloseCircleFilled, MinusCircleFilled } from "@ant-design/icons";
import type { ColumnsType } from "antd/es/table";
import { Column } from "@ant-design/plots";
import { useTheme } from "@/components/ThemeProvider";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { usePermissions, useRequirePermission } from "@/lib/permissions";
import { formatDate } from "@/lib/datetime";
import type {
  LeadGenDashboard, BdmDashboard, BdHeadDashboard, DashboardMetric,
  StalledDeal, WeightedPipelineMonth, StageConversions, LossReason, Me,
} from "@/lib/types";

type ViewKey = "lead-gen" | "bdm" | "bd-head";

const VIEW_LABEL: Record<ViewKey, string> = {
  "lead-gen": "Lead Gen",
  "bdm": "BDM",
  "bd-head": "BD Head",
};

export default function DashboardsPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={5} cols={4} />}>
      <Dashboards />
    </Suspense>
  );
}

function Dashboards() {
  // Org KPI dashboards are a management surface, not self-service.
  useRequirePermission("dashboards", "view", "team");
  const { can, loading: permsLoading } = usePermissions();
  const params = useSearchParams();
  const router = useRouter();

  // Which views the user can access. bd-head needs all-scope.
  const availableViews = useMemo<ViewKey[]>(() => {
    if (!can("dashboards", "view")) return [];
    const v: ViewKey[] = ["lead-gen", "bdm"];
    if (can("dashboards", "view", "all")) v.push("bd-head");
    return v;
  }, [can]);

  const requestedView = params.get("view") as ViewKey | null;
  const view: ViewKey | undefined =
    requestedView && availableViews.includes(requestedView)
      ? requestedView
      : availableViews[0];
  const days = Number(params.get("days")) || (view === "bd-head" ? 30 : 7);

  function setParam(next: Partial<{ view: ViewKey; days: number }>) {
    const sp = new URLSearchParams(params.toString());
    if (next.view) sp.set("view", next.view);
    if (next.days != null) sp.set("days", String(next.days));
    router.replace(`/admin/dashboards?${sp.toString()}`);
  }

  // Page guard: redirect out if no dashboards access at all.
  useEffect(() => {
    if (permsLoading) return;
    if (!can("dashboards", "view")) router.replace("/admin");
  }, [permsLoading, can, router]);

  if (permsLoading) return <SkeletonRows rows={5} cols={4} />;
  if (availableViews.length === 0 || !view) {
    return <div className={PAGE_SHELL}><Empty description="No dashboards available" /></div>;
  }

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="mb-6 flex flex-col xl:flex-row xl:items-end xl:justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-wider text-ink-3 font-medium">Insights</div>
          <h1 className="text-2xl font-semibold mt-1">Dashboards</h1>
          <div className="text-sm text-ink-2 mt-1">KPI performance against targets</div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <Segmented
            value={view}
            onChange={(v) => setParam({ view: v as ViewKey })}
            options={availableViews.map((v) => ({ label: VIEW_LABEL[v], value: v }))}
          />
          {view !== "bd-head" && (
            <Select
              value={days}
              style={{ minWidth: 140 }}
              onChange={(d) => setParam({ days: d })}
              options={[
                { label: "Last 7 days", value: 7 },
                { label: "Last 14 days", value: 14 },
                { label: "Last 30 days", value: 30 },
              ]}
            />
          )}
        </div>
      </div>

      {view === "lead-gen" && <LeadGenView days={days} />}
      {view === "bdm" && <BdmView days={days} />}
      {view === "bd-head" && <BdHeadView />}
    </div>
  );
}

// ── Metric tile ────────────────────────────────────────────────────────────

function fmtMetricValue(m: DashboardMetric): string {
  if (m.unit === "percent") return `${Math.round(m.value * 10) / 10}%`;
  return m.value.toLocaleString();
}
function fmtBand(m: DashboardMetric): string {
  const suffix = m.unit === "percent" ? "%" : "";
  return `${m.target_low}${suffix} – ${m.target_high}${suffix}`;
}

function MetricTile({ label, metric }: { label: string; metric: DashboardMetric }) {
  const tone =
    metric.on_target == null
      ? { icon: <MinusCircleFilled className="text-ink-3" />, badge: "bg-surface-2 text-ink-2", word: "—" }
      : metric.on_target
        ? { icon: <CheckCircleFilled className="text-emerald-500" />, badge: "bg-emerald-50 dark:bg-emerald-900/25 text-emerald-700 dark:text-emerald-400", word: "On target" }
        : { icon: <CloseCircleFilled className="text-red-500" />, badge: "bg-red-50 dark:bg-red-900/25 text-red-700 dark:text-red-400", word: "Off target" };
  return (
    <div className="relative overflow-hidden rounded-xl border border-line bg-surface p-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-wide font-medium text-ink-2">{label}</span>
        <span className="text-lg">{tone.icon}</span>
      </div>
      <div className="mt-2 text-2xl font-semibold text-ink leading-tight">{fmtMetricValue(metric)}</div>
      <div className="mt-1 flex items-center gap-2">
        <Tooltip title={`Target band for ${metric.period}`}>
          <span className="text-xs text-ink-2">Target {fmtBand(metric)}</span>
        </Tooltip>
        <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${tone.badge}`}>{tone.word}</span>
      </div>
    </div>
  );
}

function RangeNote({ from, to }: { from: string; to: string }) {
  return (
    <div className="text-sm text-ink-2 mb-4">{formatDate(from)} – {formatDate(to)}</div>
  );
}

// ── Lead Gen ─────────────────────────────────────────────────────────────

function LeadGenView({ days }: { days: number }) {
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/auth/me") });
  const ownerParam = me?.id ? `&owner_id=${me.id}` : "";
  const { data, isLoading } = useQuery({
    queryKey: ["dash-lead-gen", days, me?.id],
    queryFn: () => api.get<LeadGenDashboard>(`/dashboards/lead-gen?days=${days}${ownerParam}`),
  });
  if (isLoading || !data) return <SkeletonRows rows={5} cols={4} />;
  const m = data.metrics;
  return (
    <>
      <RangeNote from={data.from} to={data.to} />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Leads / week" metric={m.leads_per_week} />
        <MetricTile label="Emails / week" metric={m.emails_per_week} />
        <MetricTile label="Reply rate" metric={m.reply_rate_pct} />
        <MetricTile label="Sequence compliance" metric={m.sequence_compliance_pct} />
      </div>
    </>
  );
}

// ── BDM ────────────────────────────────────────────────────────────────────

const stalledColumns: ColumnsType<StalledDeal> = [
  { title: "Opportunity", dataIndex: "opportunity_id", key: "opp", render: (v) => <span className="font-mono text-xs">{v}</span> },
  { title: "Lead", dataIndex: "lead_id", key: "lead", render: (v) => <span className="font-mono text-xs">{v}</span> },
  { title: "State", dataIndex: "state", key: "state", render: (v) => <Tag>{v}</Tag> },
  { title: "SLA (days)", dataIndex: "sla_days", key: "sla", align: "right" },
  {
    title: "Idle (days)", dataIndex: "idle_days", key: "idle", align: "right",
    render: (v: number, r) => <span className={v > r.sla_days ? "text-red-600 dark:text-red-400 font-semibold" : ""}>{v}</span>,
    sorter: (a, b) => a.idle_days - b.idle_days,
    defaultSortOrder: "descend",
  },
  {
    title: "Escalated", dataIndex: "escalated", key: "escalated",
    render: (v: boolean) => (v ? <Tag color="red">Escalated</Tag> : <Tag>No</Tag>),
  },
];

function BdmView({ days }: { days: number }) {
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/auth/me") });
  const ownerParam = me?.id ? `&owner_id=${me.id}` : "";
  const { data, isLoading } = useQuery({
    queryKey: ["dash-bdm", days, me?.id],
    queryFn: () => api.get<BdmDashboard>(`/dashboards/bdm?days=${days}${ownerParam}`),
  });
  if (isLoading || !data) return <SkeletonRows rows={5} cols={4} />;
  const m = data.metrics;
  return (
    <>
      <RangeNote from={data.from} to={data.to} />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
        <MetricTile label="Dials / day" metric={m.dials_per_day} />
        <MetricTile label="Connect rate" metric={m.connect_rate_pct} />
        <MetricTile label="Meetings / week" metric={m.meetings_per_week} />
      </div>
      <div className="bg-surface border border-line rounded-xl">
        <div className="px-4 py-3 border-b font-semibold">Stalled deals</div>
        <div className="p-4">
          <Table<StalledDeal>
            size="small"
            rowKey="opportunity_id"
            columns={stalledColumns}
            dataSource={data.stalled_deals}
            pagination={{ pageSize: 10 }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No stalled deals" /> }}
          />
        </div>
      </div>
    </>
  );
}

// ── BD Head ─────────────────────────────────────────────────────────────────

function BdHeadView() {
  const { data, isLoading } = useQuery({
    queryKey: ["dash-bd-head"],
    queryFn: () => api.get<BdHeadDashboard>(`/dashboards/bd-head?days=30`),
  });
  if (isLoading || !data) return <SkeletonRows rows={5} cols={4} />;
  const m = data.metrics;
  return (
    <>
      <RangeNote from={data.from} to={data.to} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
        <MetricTile label="Closures / month" metric={m.closures_per_month} />
        <MetricTile label="Proposal → close" metric={m.proposal_to_close_pct} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="bg-surface border border-line rounded-xl">
          <div className="px-4 py-3 border-b font-semibold">Weighted pipeline by month</div>
          <div className="p-4">
            <WeightedPipelineChart data={data.weighted_pipeline_by_month} />
          </div>
        </div>
        <div className="bg-surface border border-line rounded-xl">
          <div className="px-4 py-3 border-b font-semibold">Stage conversion funnel</div>
          <div className="p-4">
            <StageFunnel data={data.stage_conversions} />
          </div>
        </div>
      </div>

      <div className="bg-surface border border-line rounded-xl">
        <div className="px-4 py-3 border-b font-semibold">Loss reasons (ranked)</div>
        <div className="p-4">
          <LossReasonsTable data={data.loss_reasons_ranked} />
        </div>
      </div>
    </>
  );
}

function WeightedPipelineChart({ data }: { data: WeightedPipelineMonth[] }) {
  const { effective } = useTheme();
  if (!data || data.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No pipeline data" />;
  }
  return (
    <Column
      data={data}
      xField="month"
      yField="weighted_value"
      height={260}
      theme={effective === "dark" ? "classicDark" : "classic"}
      columnStyle={{ radiusTopLeft: 4, radiusTopRight: 4 }}
      color="#6366f1"
      label={{ position: "top" } as never}
      meta={{ weighted_value: { alias: "Weighted value" } }}
    />
  );
}

const FUNNEL_STAGES: { key: keyof StageConversions; label: string; color: string }[] = [
  { key: "qualified", label: "Qualified", color: "#3b82f6" },
  { key: "meeting_scheduled", label: "Meeting scheduled", color: "#0ea5e9" },
  { key: "proposal_sent", label: "Proposal sent", color: "#f59e0b" },
  { key: "negotiation", label: "Negotiation", color: "#8b5cf6" },
  { key: "won", label: "Won", color: "#10b981" },
  { key: "lost", label: "Lost", color: "#9ca3af" },
];

function StageFunnel({ data }: { data: StageConversions }) {
  const max = Math.max(1, ...FUNNEL_STAGES.map((s) => data[s.key] || 0));
  return (
    <div className="space-y-3">
      {FUNNEL_STAGES.map((s) => {
        const v = data[s.key] || 0;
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

const lossColumns: ColumnsType<LossReason> = [
  { title: "#", key: "rank", width: 50, render: (_v, _r, i) => i + 1 },
  { title: "Reason", dataIndex: "reason", key: "reason" },
  { title: "Count", dataIndex: "count", key: "count", align: "right", sorter: (a, b) => a.count - b.count },
];

function LossReasonsTable({ data }: { data: LossReason[] }) {
  return (
    <Table<LossReason>
      size="small"
      rowKey="reason"
      columns={lossColumns}
      dataSource={data}
      pagination={false}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No losses in range" /> }}
    />
  );
}
