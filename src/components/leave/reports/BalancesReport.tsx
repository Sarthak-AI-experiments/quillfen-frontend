"use client";

/** Balances report — entitled, used, remaining per person, with HR corrections (audit 2026-09-19).
 *  One row per person, one column per active type, the year's balance in
 *  each cell. Edit opens the entitled / carried-forward / notes fields; for
 *  ledger types the server records the change as an adjustment event so the
 *  statement stays honest. Used days come from approved leave and are not
 *  editable here. */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Form, Input, InputNumber, Modal, Select, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { EditOutlined, SearchOutlined } from "@ant-design/icons";
import { api } from "@/lib/api";
import { Can } from "@/lib/permissions";
import { leaveApi } from "@/lib/leave";
import { Avatar } from "@/components/ui";
import type { LeaveBalance, LeaveType, UserRow } from "@/lib/types";

export function BalancesReport() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [year, setYear] = useState(new Date().getFullYear());
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<{ user: UserRow; type: LeaveType; bal?: LeaveBalance } | null>(null);
  const [form] = Form.useForm();

  const types = useQuery({ queryKey: ["leave-types"], queryFn: () => leaveApi.listTypes() });
  const users = useQuery({ queryKey: ["users"], queryFn: () => api.get<UserRow[]>("/users") });
  const balances = useQuery({ queryKey: ["leave-balances", year], queryFn: () => leaveApi.listBalances({ year }) });
  const byKey = useMemo(() => { const m = new Map<string, LeaveBalance>(); (balances.data || []).forEach((b) => m.set(`${b.user_id}:${b.leave_type_id}`, b)); return m; }, [balances.data]);
  const quotaTypes = (types.data || []).filter((t) => (t.default_annual_quota || 0) > 0 || t.kind === "comp_off");
  const people = (users.data || []).filter((u) => u.active).filter((u) => !q.trim() || `${u.name} ${u.email}`.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));

  async function save() {
    if (!editing) return;
    const v = await form.validateFields();
    try {
      await leaveApi.upsertBalance({ user_id: editing.user.id, leave_type_id: editing.type.id, year, entitled: v.entitled, carried_forward: v.carried_forward, notes: v.notes || undefined });
      message.success(`${editing.user.name} · ${editing.type.name} updated`);
      qc.invalidateQueries({ queryKey: ["leave-balances", year] }); setEditing(null);
    } catch (e) { message.error((e as Error).message); }
  }

  const cols: ColumnsType<UserRow> = [
    { title: "Person", key: "name", fixed: "left", width: 240, render: (_v, u) => <span className="flex items-center gap-2 min-w-0"><Avatar name={u.name} size={24} /><span className="min-w-0"><span className="block truncate text-ink">{u.name}</span><span className="block truncate text-[11px] text-ink-3">{u.email}</span></span></span> },
    ...quotaTypes.map((t) => ({
      title: t.name, key: t.id, width: 170, align: "right" as const,
      render: (_v: unknown, u: UserRow) => {
        const b = byKey.get(`${u.id}:${t.id}`);
        const avail = b ? b.entitled + b.carried_forward - b.used - b.pending : null;
        return (
          <span className="inline-flex items-center gap-2 justify-end">
            <Tooltip title={b ? `entitled ${b.entitled} · carried ${b.carried_forward} · used ${b.used} · pending ${b.pending}${b.notes ? ` · ${b.notes}` : ""}` : "No balance row yet — opens on first use or when you edit"}>
              <span className={`tabular-nums ${avail != null && avail < 0 ? "text-rose-600 dark:text-rose-400" : "text-ink"}`}>{avail == null ? <span className="text-ink-3">—</span> : avail}</span>
            </Tooltip>
            <Can module="settings" action="edit">
              <Button type="text" size="small" icon={<EditOutlined />} onClick={() => { setEditing({ user: u, type: t, bal: b }); form.setFieldsValue({ entitled: b?.entitled ?? t.default_annual_quota ?? 0, carried_forward: b?.carried_forward ?? 0, notes: b?.notes ?? "" }); }} />
            </Can>
          </span>
        );
      },
    })),
  ];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Select size="small" value={year} className="!w-[100px]" onChange={setYear} options={[year - 1, year, year + 1].map((y) => ({ value: y, label: String(y) }))} />
        <Input allowClear size="small" prefix={<SearchOutlined className="text-ink-3" />} placeholder="Search people" className="!w-[220px]" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="text-[12px] text-ink-3">Available = entitled + carried forward − used − pending. Used comes from approved leave. Pencil = HR edit, recorded as an adjustment.</span>
      </div>
      <div>
        <div className="rounded-md border border-line bg-surface">
          <Table<UserRow> rowKey="id" size="small" loading={users.isLoading || balances.isLoading || types.isLoading} dataSource={people} columns={cols} pagination={false} scroll={{ x: 240 + quotaTypes.length * 170 }} locale={{ emptyText: <span className="text-ink-3">No active people match</span> }} />
        </div>
      </div>
      <Modal open={!!editing} onCancel={() => setEditing(null)} onOk={save} okText="Save" title={editing ? `${editing.user.name} · ${editing.type.name} · ${year}` : ""} destroyOnHidden>
        <Form form={form} layout="vertical">
          <div className="grid grid-cols-2 gap-3">
            <Form.Item name="entitled" label="Entitled for the year" rules={[{ required: true }]}><InputNumber className="w-full" min={0} step={0.5} /></Form.Item>
            <Form.Item name="carried_forward" label="Carried forward"><InputNumber className="w-full" min={0} step={0.5} /></Form.Item>
          </div>
          <Form.Item name="notes" label="Why" extra="Kept on the balance and, for accruing types, written into the person's statement as an adjustment."><Input.TextArea rows={2} placeholder="e.g. Joined mid-year, pro-rated per HR" /></Form.Item>
          {editing?.bal && <div className="text-[12px] text-ink-3">Used {editing.bal.used} · pending {editing.bal.pending} — from approved and open requests, not editable here.</div>}
        </Form>
      </Modal>
    </>
  );
}
