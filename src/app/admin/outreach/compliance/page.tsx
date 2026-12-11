"use client";

import { useMemo, useState } from "react";
import { Table, Segmented, Tag, Empty } from "antd";
import { Loading, SkeletonRows, PAGE_SHELL } from "@/components/ui";
import type { ColumnsType } from "antd/es/table";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import { useEntityLookup } from "@/hooks/useEntityLookup";
import { EntityLink } from "@/components/EntityLink";
import { formatDateTime } from "@/lib/datetime";
import type { ComplianceReport, ComplianceRow, UserRow } from "@/lib/types";

const DAY_OPTIONS = [
  { value: 7, label: "Last 7 days" },
  { value: 14, label: "Last 14 days" },
  { value: 30, label: "Last 30 days" },
];

const CHANNEL_COLOR: Record<string, string> = {
  call: "blue",
  email: "purple",
  linkedin: "geekblue",
};

export default function CompliancePage() {
  const { allowed, loading: permLoading } = useRequirePermission("reports", "view", "all");
  const [days, setDays] = useState(7);

  const { data, isLoading } = useQuery({
    queryKey: ["compliance-report", days],
    queryFn: () => api.get<ComplianceReport>(`/outreach/compliance-report?days=${days}`),
    enabled: allowed,
  });

  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
    enabled: allowed,
  });
  const usersById = useMemo(
    () => new Map((users || []).map((u) => [u.id, u.name] as const)),
    [users],
  );

  const rows = data?.rows || [];
  const lookup = useEntityLookup(rows.map((r) => ({ entity_type: "lead", entity_id: r.lead_id })));

  const columns: ColumnsType<ComplianceRow> = useMemo(() => [
    {
      title: "When", dataIndex: "attempted_at", key: "attempted_at",
      render: (v: string) => formatDateTime(v),
      sorter: (a, b) => new Date(a.attempted_at).getTime() - new Date(b.attempted_at).getTime(),
      defaultSortOrder: "descend",
    },
    {
      title: "User", dataIndex: "user_id", key: "user_id",
      render: (id: string) => usersById.get(id) || id.slice(0, 8),
    },
    {
      title: "Channel", dataIndex: "channel", key: "channel",
      render: (c: string) => <Tag color={CHANNEL_COLOR[c] || "default"}>{c}</Tag>,
      filters: Array.from(new Set(rows.map((r) => r.channel))).map((c) => ({ text: c, value: c })),
      onFilter: (val, r) => r.channel === val,
    },
    {
      title: "Lead", dataIndex: "lead_id", key: "lead_id",
      render: (id: string) => {
        const hit = lookup.resolve("lead", id);
        return (
          <EntityLink
            entityType="lead"
            entityId={id}
            label={hit?.name || id.slice(0, 8)}
            deleted={hit?.deleted}
          />
        );
      },
    },
    {
      title: "Contact TZ", dataIndex: "contact_timezone", key: "contact_timezone",
      render: (v: string | null) => v || "—",
    },
    {
      title: "Override reason", dataIndex: "override_reason", key: "override_reason",
      render: (v: string | null) => v || <span className="text-ink-3">—</span>,
    },
  ], [usersById, rows, lookup]);

  if (permLoading || !allowed) return <SkeletonRows rows={5} cols={4} />;

  return (
    <div className={PAGE_SHELL}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-semibold m-0">Outreach compliance</h1>
          <div className="text-sm text-ink-2 mt-1">
            Out-of-window outreach attempts and their override reasons
            {data ? ` · ${data.total} total` : ""}
          </div>
        </div>
        <Segmented
          value={days}
          onChange={(v) => setDays(v as number)}
          options={DAY_OPTIONS}
        />
      </div>

      {isLoading ? (
        <Loading />
      ) : (
        <Table<ComplianceRow>
          size="small"
          rowKey="id"
          columns={columns}
          dataSource={rows}
          pagination={{ pageSize: 20, showSizeChanger: true }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No overrides in this window" /> }}
        />
      )}
    </div>
  );
}
