"use client";

/**
 * Recruitment reports — three drill-down lenses with charts + XLSX export.
 *   Requirements | Clients | Team
 * Role-scoped server-side (admin/HR all, manager team, member own).
 */
import { Suspense, useMemo, useState } from "react";
import { App, Button, Card, DatePicker, Segmented, Table, Tag } from "antd";
import { SkeletonRows, PAGE_SHELL } from "@/components/ui";
import { DownloadOutlined } from "@ant-design/icons";
import { Column } from "@ant-design/plots";
import { useTheme } from "@/components/ThemeProvider";
import dayjs, { Dayjs } from "dayjs";
import { useQuery } from "@tanstack/react-query";
import { useRequirePermission } from "@/lib/permissions";
import { recruitmentReportsApi, type ReportLens } from "@/lib/recruitmentReports";

const HEALTH_COLORS: Record<string, string> = { good: "green", at_risk: "gold", bad: "red" };
const SLA_COLORS: Record<string, string> = { ok: "default", at_risk: "gold", bad: "red" };

function Inner() {
  useRequirePermission("reports", "view");
  const { message } = App.useApp();
  const [lens, setLens] = useState<ReportLens>("requirements");
  const [teamBy, setTeamBy] = useState<"recruiter" | "handler">("recruiter");
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(90, "day"), dayjs()]);
  const [exporting, setExporting] = useState(false);

  const params = useMemo(() => ({
    from: range[0].toISOString(),
    to: range[1].toISOString(),
  }), [range]);

  const reqQ = useQuery({
    queryKey: ["rep-requirements", params],
    queryFn: () => recruitmentReportsApi.requirements(params),
    enabled: lens === "requirements",
  });
  const cliQ = useQuery({
    queryKey: ["rep-clients", params],
    queryFn: () => recruitmentReportsApi.clients(params),
    enabled: lens === "clients",
  });
  const teamQ = useQuery({
    queryKey: ["rep-team", params, teamBy],
    queryFn: () => recruitmentReportsApi.team({ ...params, by: teamBy }),
    enabled: lens === "team",
  });

  async function exportXlsx() {
    setExporting(true);
    try {
      await recruitmentReportsApi.exportXlsx(lens, { ...params, by: lens === "team" ? teamBy : undefined });
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className={PAGE_SHELL}>
      <h1 className="text-xl font-semibold">Recruitment Reports</h1>
      <p className="text-sm text-ink-2 mb-4">Requirements, clients and team performance. Scoped to what you can see.</p>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Segmented
          value={lens}
          onChange={(v) => setLens(v as ReportLens)}
          options={[
            { value: "requirements", label: "Requirements" },
            { value: "clients", label: "Clients" },
            { value: "team", label: "Team" },
          ]}
        />
        {lens === "team" && (
          <Segmented
            value={teamBy}
            onChange={(v) => setTeamBy(v as "recruiter" | "handler")}
            options={[{ value: "recruiter", label: "By recruiter" }, { value: "handler", label: "By handler" }]}
          />
        )}
        <DatePicker.RangePicker
          value={range}
          onChange={(v) => v && v[0] && v[1] && setRange([v[0], v[1]])}
          allowClear={false}
        />
        <Button icon={<DownloadOutlined />} loading={exporting} onClick={exportXlsx}>Export XLSX</Button>
      </div>

      {lens === "requirements" && <RequirementsLens q={reqQ} />}
      {lens === "clients" && <ClientsLens q={cliQ} />}
      {lens === "team" && <TeamLens q={teamQ} />}
    </div>
  );
}

function RequirementsLens({ q }: { q: ReturnType<typeof useQuery<any>> }) {
  const rows = q.data?.rows ?? [];
  const chartData = useMemo(() => {
    const tally = { submitted: 0, interviewing: 0, offered: 0, placed: 0 };
    for (const r of rows) {
      tally.submitted += r.submitted; tally.interviewing += r.interviewing;
      tally.offered += r.offered; tally.placed += r.placed;
    }
    return [
      { stage: "Sent to client", count: tally.submitted },
      { stage: "Interviewing", count: tally.interviewing },
      { stage: "Offered", count: tally.offered },
      { stage: "Placed", count: tally.placed },
    ];
  }, [rows]);

  if (q.isLoading) return <SkeletonRows rows={5} cols={4} />;
  return (
    <div className="space-y-3">
      <Card size="small" title="Pipeline funnel">
        <div style={{ height: 220 }}>
          <Column data={chartData} xField="stage" yField="count" theme={useTheme().effective === "dark" ? "classicDark" : "classic"} />
        </div>
      </Card>
      <Card>
        <Table
          rowKey="jd_id" size="middle" dataSource={rows}
          pagination={{ pageSize: 50, showSizeChanger: false }}
          columns={[
            { title: "Code", dataIndex: "code", width: 110, render: (c) => <span className="font-mono text-xs">{c}</span> },
            { title: "Title", dataIndex: "title" },
            { title: "Client", dataIndex: "client", render: (v) => v || "—" },
            { title: "Recruiter", dataIndex: "recruiter", render: (v) => v || "—" },
            { title: "Age (d)", dataIndex: "age_days", width: 80 },
            { title: "Sub", dataIndex: "submitted", width: 60 },
            { title: "Placed", dataIndex: "placed", width: 70 },
            { title: "TTF (d)", dataIndex: "time_to_fill_days", width: 80, render: (v) => v ?? "—" },
            { title: "Health", dataIndex: "health", width: 100, render: (h) => <Tag color={HEALTH_COLORS[h]}>{h.replace("_", " ")}</Tag> },
            { title: "First-send SLA", dataIndex: "submission_sla", width: 130, render: (s) => <Tag color={SLA_COLORS[s]}>{s.replace("_", " ")}</Tag> },
          ]}
        />
      </Card>
    </div>
  );
}

function ClientsLens({ q }: { q: ReturnType<typeof useQuery<any>> }) {
  const rows = q.data?.rows ?? [];
  if (q.isLoading) return <SkeletonRows rows={5} cols={4} />;
  return (
    <Card>
      <Table
        rowKey="client" size="middle" dataSource={rows} pagination={{ pageSize: 50, showSizeChanger: false }}
        columns={[
          { title: "Client", dataIndex: "client" },
          { title: "Requirements", dataIndex: "requirements", width: 120 },
          { title: "Open", dataIndex: "open", width: 80 },
          { title: "Filled", dataIndex: "filled", width: 80 },
          { title: "Sent", dataIndex: "submitted", width: 100 },
          { title: "Placed", dataIndex: "placed", width: 80 },
          { title: "Placement rate", dataIndex: "placement_rate", width: 120, render: (v) => v != null ? `${Math.round(v * 100)}%` : "—" },
          { title: "Avg TTF (d)", dataIndex: "avg_time_to_fill_days", width: 110, render: (v) => v ?? "—" },
          { title: "Good", dataIndex: "good", width: 70, render: (v) => <Tag color="green">{v}</Tag> },
          { title: "Bad", dataIndex: "bad", width: 70, render: (v) => <Tag color="red">{v}</Tag> },
        ]}
      />
    </Card>
  );
}

function TeamLens({ q }: { q: ReturnType<typeof useQuery<any>> }) {
  const rows = q.data?.rows ?? [];
  if (q.isLoading) return <SkeletonRows rows={5} cols={4} />;
  return (
    <div className="space-y-3">
      <Card size="small" title="Placements by person">
        <div style={{ height: 220 }}>
          <Column data={rows.map((r: any) => ({ name: r.name, placements: r.placements }))} xField="name" yField="placements" theme={useTheme().effective === "dark" ? "classicDark" : "classic"} />
        </div>
      </Card>
      <Card>
        <Table
          rowKey="user_id" size="middle" dataSource={rows} pagination={{ pageSize: 50, showSizeChanger: false }}
          columns={[
            { title: "Person", dataIndex: "name" },
            { title: "JDs", dataIndex: "jds", width: 70 },
            { title: "Profiles sent", dataIndex: "submissions", width: 110 },
            { title: "Interviews", dataIndex: "interviews", width: 100 },
            { title: "Placements", dataIndex: "placements", width: 100 },
            { title: "Placement rate", dataIndex: "placement_rate", width: 120, render: (v) => v != null ? `${Math.round(v * 100)}%` : "—" },
            { title: "Reports", dataIndex: "reports", width: 80 },
            { title: "Approval rate", dataIndex: "approval_rate", width: 110, render: (v) => v != null ? `${Math.round(v * 100)}%` : "—" },
            { title: "Approval turnaround (d)", dataIndex: "avg_approval_turnaround_days", width: 160, render: (v) => v ?? "—" },
          ]}
        />
      </Card>
    </div>
  );
}

export default function RecruitmentReportsPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={5} cols={4} />}>
      <Inner />
    </Suspense>
  );
}
