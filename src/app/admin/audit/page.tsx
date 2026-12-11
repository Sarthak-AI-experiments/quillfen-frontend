"use client";

import { useState } from "react";
import { PAGE_SHELL } from "@/components/ui";
import {
  Table, Input, Select, Button, Tag, Space, Empty, App, Tooltip,
} from "antd";
import {
  DownloadOutlined, ReloadOutlined, ArrowRightOutlined,
} from "@ant-design/icons";
import type { ColumnsType } from "antd/es/table";
import { useQuery } from "@tanstack/react-query";
import { api, downloadAuthed } from "@/lib/api";
import { useRequirePermission, usePermissions, Can } from "@/lib/permissions";
import { formatDateTime } from "@/lib/datetime";
import type { AuditEntry, AuditDiff, ExportLogEntry } from "@/lib/types";

const ENTITY_OPTIONS = [
  { label: "All entities", value: "" },
  { label: "Lead", value: "lead" },
  { label: "Opportunity", value: "opportunity" },
  { label: "Company", value: "company" },
  { label: "Contact", value: "contact" },
  { label: "Activity", value: "activity" },
];

const EXPORT_ENTITIES: { entity: "leads" | "opportunities" | "companies"; label: string }[] = [
  { entity: "leads", label: "Leads" },
  { entity: "opportunities", label: "Opportunities" },
  { entity: "companies", label: "Companies" },
];

export default function AuditPage() {
  const { loading, allowed } = useRequirePermission("audit", "view", "all");
  const { can } = usePermissions();
  const canExport = can("reports", "export", "all");
  const { message } = App.useApp();

  const [entityType, setEntityType] = useState<string>("");
  const [entityId, setEntityId] = useState<string>("");
  const [actorId, setActorId] = useState<string>("");
  // Applied filters (decoupled so typing doesn't refetch on each keystroke).
  const [applied, setApplied] = useState<{ entityType: string; entityId: string; actorId: string }>({
    entityType: "", entityId: "", actorId: "",
  });

  const qs = (() => {
    const sp = new URLSearchParams();
    if (applied.entityType) sp.set("entity_type", applied.entityType);
    if (applied.entityId) sp.set("entity_id", applied.entityId);
    if (applied.actorId) sp.set("actor_id", applied.actorId);
    sp.set("limit", "100");
    return sp.toString();
  })();

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["audit", applied],
    queryFn: () => api.get<AuditEntry[]>(`/sales-admin/audit?${qs}`),
    enabled: allowed,
  });

  const exportLog = useQuery({
    queryKey: ["export-log"],
    queryFn: () => api.get<ExportLogEntry[]>("/sales-admin/export-log?limit=100"),
    enabled: allowed && canExport,
  });

  async function bulkExport(entity: string) {
    const stamp = new Date().toISOString().slice(0, 10);
    try {
      await downloadAuthed(`/sales-admin/export/${entity}`, `${entity}-${stamp}.csv`);
      message.success(`Exported ${entity}`);
      exportLog.refetch();
    } catch (e: any) {
      message.error(e?.message || `Failed to export ${entity}`);
    }
  }

  function applyFilters() {
    setApplied({ entityType, entityId: entityId.trim(), actorId: actorId.trim() });
  }

  const columns: ColumnsType<AuditEntry> = [
    { title: "When", dataIndex: "created_at", key: "when", width: 180, render: (v) => formatDateTime(v) },
    { title: "Entity", key: "entity", render: (_v, r) => (
      <span><Tag>{r.entity_type}</Tag><span className="font-mono text-xs text-ink-2">{r.entity_id}</span></span>
    ) },
    { title: "Action", dataIndex: "action", key: "action", render: (v) => <ActionTag action={v} /> },
    { title: "Actor", key: "actor", render: (_v, r) => r.actor_name || <span className="text-ink-3">{r.actor_id || "system"}</span> },
    { title: "Change", key: "change", render: (_v, r) => <PayloadView action={r.action} payload={r.payload} /> },
  ];

  if (loading || !allowed) return null;

  return (
    <div className={PAGE_SHELL}>
      <div className="mb-6">
        <div className="text-xs uppercase tracking-wider text-ink-3 font-medium">Sales Admin</div>
        <h1 className="text-2xl font-semibold mt-1">Audit Log</h1>
        <div className="text-sm text-ink-2 mt-1">Track changes across leads, opportunities and companies.</div>
      </div>

      {/* Bulk export */}
      <Can module="reports" action="export" minScope="all">
        <div className="bg-surface border border-line rounded-xl p-4 mb-6">
          <div className="font-semibold mb-1">Bulk export</div>
          <div className="text-sm text-ink-2 mb-3">Download a full CSV snapshot of an entity.</div>
          <Space wrap>
            {EXPORT_ENTITIES.map((e) => (
              <Button key={e.entity} icon={<DownloadOutlined />} onClick={() => bulkExport(e.entity)}>
                {e.label}
              </Button>
            ))}
          </Space>
        </div>
      </Can>

      {/* Filters */}
      <div className="bg-surface border border-line rounded-xl p-4 mb-6">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Entity type">
            <Select style={{ minWidth: 160 }} value={entityType} onChange={setEntityType} options={ENTITY_OPTIONS} />
          </Field>
          <Field label="Entity ID">
            <Input style={{ minWidth: 220 }} value={entityId} onChange={(e) => setEntityId(e.target.value)}
              placeholder="UUID" allowClear onPressEnter={applyFilters} />
          </Field>
          <Field label="Actor ID">
            <Input style={{ minWidth: 220 }} value={actorId} onChange={(e) => setActorId(e.target.value)}
              placeholder="User UUID" allowClear onPressEnter={applyFilters} />
          </Field>
          <Button type="primary" onClick={applyFilters}>Apply</Button>
          <Button icon={<ReloadOutlined />} onClick={() => refetch()}>Refresh</Button>
        </div>
      </div>

      {/* Audit table */}
      <div className="bg-surface border border-line rounded-xl p-4 mb-6">
        <Table<AuditEntry>
          size="small"
          rowKey="id"
          loading={isLoading}
          columns={columns}
          dataSource={data}
          pagination={{ pageSize: 20 }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No audit entries" /> }}
        />
      </div>

      {/* Export log */}
      {canExport && (
        <div className="bg-surface border border-line rounded-xl p-4">
          <div className="font-semibold mb-3">Export log</div>
          <Table<ExportLogEntry>
            size="small"
            rowKey="id"
            loading={exportLog.isLoading}
            columns={exportLogColumns}
            dataSource={exportLog.data}
            pagination={{ pageSize: 10 }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No exports yet" /> }}
          />
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-ink-3 mb-1">{label}</div>
      {children}
    </div>
  );
}

function ActionTag({ action }: { action: string }) {
  const color =
    action === "created" ? "green" :
    action === "deleted" ? "red" :
    action === "state_changed" ? "purple" :
    action === "updated" ? "blue" : "default";
  return <Tag color={color}>{action}</Tag>;
}

const exportLogColumns: ColumnsType<ExportLogEntry> = [
  { title: "When", dataIndex: "created_at", key: "when", width: 180, render: (v) => formatDateTime(v) },
  { title: "Entity", dataIndex: "entity", key: "entity", render: (v) => <Tag>{v}</Tag> },
  { title: "Format", dataIndex: "fmt", key: "fmt", render: (v) => <Tag>{v}</Tag> },
  { title: "Rows", dataIndex: "row_count", key: "rows", align: "right", render: (v) => v?.toLocaleString?.() ?? v },
  { title: "User", dataIndex: "user_id", key: "user", render: (v) => <span className="font-mono text-xs text-ink-2">{v}</span> },
];

// ── Payload / diff renderer ──────────────────────────────────────────────

function isDiff(payload: unknown): payload is AuditDiff {
  if (!payload || typeof payload !== "object") return false;
  const vals = Object.values(payload as Record<string, unknown>);
  if (vals.length === 0) return false;
  return vals.every((v) => v != null && typeof v === "object" && "before" in (v as object) && "after" in (v as object));
}

function fmtScalar(v: unknown): string {
  if (v == null) return "∅";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function PayloadView({ action, payload }: { action: string; payload: AuditEntry["payload"] }) {
  if (!payload || (typeof payload === "object" && Object.keys(payload).length === 0)) {
    return <span className="text-ink-3">—</span>;
  }
  if ((action === "updated" || action === "state_changed") && isDiff(payload)) {
    return (
      <div className="space-y-1">
        {Object.entries(payload).map(([field, { before, after }]) => (
          <div key={field} className="flex items-center gap-2 text-xs flex-wrap">
            <span className="font-medium text-ink">{field}</span>
            <span className="px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-900/25 text-red-700 dark:text-red-400 line-through">{fmtScalar(before)}</span>
            <ArrowRightOutlined className="text-ink-3" />
            <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-900/25 text-emerald-700 dark:text-emerald-400">{fmtScalar(after)}</span>
          </div>
        ))}
      </div>
    );
  }
  // Non-diff payload (e.g. "created" snapshot): show compact key/values.
  const obj = payload as Record<string, unknown>;
  return (
    <Tooltip title={<pre className="text-[10px] m-0 whitespace-pre-wrap">{JSON.stringify(obj, null, 2)}</pre>}>
      <span className="text-xs text-ink-2">{Object.keys(obj).slice(0, 4).join(", ")}{Object.keys(obj).length > 4 ? "…" : ""}</span>
    </Tooltip>
  );
}
