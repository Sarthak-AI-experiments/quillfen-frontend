"use client";

import { Table, Tag, Empty } from "antd";
import { PAGE_SHELL } from "@/components/ui";
import type { ColumnsType } from "antd/es/table";
import { ThunderboltOutlined, ClockCircleOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import type { AutomationRule, AutomationRulesResponse, AutomationStatus, AutomationKind } from "@/lib/types";

const STATUS_COLOR: Record<AutomationStatus, string> = {
  active: "green",
  partial: "orange",
  planned: "default",
};

function KindTag({ kind }: { kind: AutomationKind }) {
  return kind === "scheduled"
    ? <Tag icon={<ClockCircleOutlined />} color="geekblue">scheduled</Tag>
    : <Tag icon={<ThunderboltOutlined />} color="purple">event</Tag>;
}

const columns: ColumnsType<AutomationRule> = [
  { title: "Code", dataIndex: "code", key: "code", render: (v) => <span className="font-mono text-xs">{v}</span> },
  { title: "Name", dataIndex: "name", key: "name", render: (v) => <span className="font-medium">{v}</span> },
  { title: "Kind", dataIndex: "kind", key: "kind", render: (v: AutomationKind) => <KindTag kind={v} />,
    filters: [{ text: "Event", value: "event" }, { text: "Scheduled", value: "scheduled" }],
    onFilter: (val, r) => r.kind === val },
  { title: "Trigger", dataIndex: "trigger", key: "trigger" },
  { title: "Effect", dataIndex: "effect", key: "effect" },
  { title: "Schedule", dataIndex: "beat", key: "beat", render: (v) => v ? <span className="font-mono text-xs">{v}</span> : <span className="text-ink-3">—</span> },
  { title: "Implemented in", dataIndex: "implemented_in", key: "implemented_in", render: (v) => <span className="font-mono text-xs text-ink-2">{v}</span> },
  { title: "Status", dataIndex: "status", key: "status", render: (v: AutomationStatus) => <Tag color={STATUS_COLOR[v]}>{v}</Tag>,
    filters: [{ text: "Active", value: "active" }, { text: "Partial", value: "partial" }, { text: "Planned", value: "planned" }],
    onFilter: (val, r) => r.status === val },
];

export default function AutomationPage() {
  const { loading, allowed } = useRequirePermission("automation", "view");
  const { data, isLoading } = useQuery({
    queryKey: ["automation-rules"],
    queryFn: () => api.get<AutomationRulesResponse>("/sales-admin/automation-rules"),
    enabled: allowed,
  });

  if (loading || !allowed) return null;

  const rules = data?.rules ?? [];
  const byStatus = (s: AutomationStatus) => rules.filter((r) => r.status === s).length;

  return (
    <div className={PAGE_SHELL}>
      <div className="mb-6">
        <div className="text-xs uppercase tracking-wider text-ink-3 font-medium">Settings</div>
        <h1 className="text-2xl font-semibold mt-1">Automation Rules</h1>
        <div className="text-sm text-ink-2 mt-1">
          Read-only catalogue of event-driven and scheduled automations.
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <Tag color="green">Active: {byStatus("active")}</Tag>
        <Tag color="orange">Partial: {byStatus("partial")}</Tag>
        <Tag>Planned: {byStatus("planned")}</Tag>
      </div>

      <div className="bg-surface border border-line rounded-xl p-4">
        <Table<AutomationRule>
          size="small"
          rowKey="code"
          loading={isLoading}
          columns={columns}
          dataSource={rules}
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No automation rules" /> }}
        />
      </div>
    </div>
  );
}
