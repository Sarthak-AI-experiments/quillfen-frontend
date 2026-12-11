"use client";

import { useState } from "react";
import { PAGE_SHELL } from "@/components/ui";
import { Table, InputNumber, Button, Tag, Space, App, Empty } from "antd";
import { EditOutlined, SaveOutlined, CloseOutlined } from "@ant-design/icons";
import type { ColumnsType } from "antd/es/table";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useRequirePermission, usePermissions } from "@/lib/permissions";
import type { KpiTarget } from "@/lib/types";

export default function KpiTargetsPage() {
  const { loading, allowed } = useRequirePermission("kpi_targets", "view");
  const { can } = usePermissions();
  const canEdit = can("kpi_targets", "edit", "all");
  const { message } = App.useApp();
  const qc = useQueryClient();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ target_low?: number; target_high?: number }>({});
  const [saving, setSaving] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["kpi-targets"],
    queryFn: () => api.get<KpiTarget[]>("/sales-admin/kpi-targets"),
    enabled: allowed,
  });

  function startEdit(row: KpiTarget) {
    setEditingId(row.id);
    setDraft({ target_low: row.target_low, target_high: row.target_high });
  }
  function cancelEdit() {
    setEditingId(null);
    setDraft({});
  }
  async function save(row: KpiTarget) {
    setSaving(true);
    try {
      await api.patch<KpiTarget>(`/sales-admin/kpi-targets/${row.id}`, {
        target_low: draft.target_low,
        target_high: draft.target_high,
      });
      await qc.invalidateQueries({ queryKey: ["kpi-targets"] });
      message.success("Target updated");
      cancelEdit();
    } catch (e: any) {
      message.error(e?.message || "Failed to update target");
    } finally {
      setSaving(false);
    }
  }

  const columns: ColumnsType<KpiTarget> = [
    { title: "Role view", dataIndex: "role_view", key: "role_view", render: (v) => <Tag color="blue">{v}</Tag> },
    { title: "Metric", dataIndex: "metric", key: "metric" },
    {
      title: "Target low", dataIndex: "target_low", key: "target_low", align: "right",
      render: (v: number, r) =>
        editingId === r.id
          ? <InputNumber size="small" value={draft.target_low} onChange={(n) => setDraft((d) => ({ ...d, target_low: n ?? undefined }))} />
          : fmtVal(v, r.unit),
    },
    {
      title: "Target high", dataIndex: "target_high", key: "target_high", align: "right",
      render: (v: number, r) =>
        editingId === r.id
          ? <InputNumber size="small" value={draft.target_high} onChange={(n) => setDraft((d) => ({ ...d, target_high: n ?? undefined }))} />
          : fmtVal(v, r.unit),
    },
    { title: "Unit", dataIndex: "unit", key: "unit", render: (v) => <Tag>{v}</Tag> },
    { title: "Period", dataIndex: "period", key: "period" },
    ...(canEdit ? [{
      title: "", key: "actions", width: 120,
      render: (_: unknown, r: KpiTarget) =>
        editingId === r.id ? (
          <Space>
            <Button size="small" type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => save(r)} />
            <Button size="small" icon={<CloseOutlined />} onClick={cancelEdit} disabled={saving} />
          </Space>
        ) : (
          <Button size="small" icon={<EditOutlined />} onClick={() => startEdit(r)} disabled={editingId != null}>Edit</Button>
        ),
    }] as ColumnsType<KpiTarget> : []),
  ];

  if (loading || !allowed) return null;

  return (
    <div className={PAGE_SHELL}>
      <div className="mb-6">
        <div className="text-xs uppercase tracking-wider text-ink-3 font-medium">Settings</div>
        <h1 className="text-2xl font-semibold mt-1">KPI Targets</h1>
        <div className="text-sm text-ink-2 mt-1">
          Target bands used to flag dashboard metrics on/off target.
          {!canEdit && " (read-only — editing requires all-scope on kpi_targets)"}
        </div>
      </div>
      <div className="bg-surface border border-line rounded-xl p-4">
        <Table<KpiTarget>
          size="small"
          rowKey="id"
          loading={isLoading}
          columns={columns}
          dataSource={data}
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No KPI targets" /> }}
        />
      </div>
    </div>
  );
}

function fmtVal(v: number, unit: string): string {
  return unit === "percent" ? `${v}%` : String(v);
}
