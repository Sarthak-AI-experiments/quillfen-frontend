"use client";

/** Projects admin: list, create, edit, manage members. */
import { useState } from "react";
import { PAGE_SHELL } from "@/components/ui";
import {
  Card, Button, Modal, Form, Input, Select, App, Switch, Tag, Table,
  ColorPicker, InputNumber, Drawer, Tooltip, Popconfirm, DatePicker,
} from "antd";
import { PlusOutlined, DeleteOutlined, TeamOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { projectApi } from "@/lib/timesheets";
import { api } from "@/lib/api";
import { useRequirePermission, Can } from "@/lib/permissions";
import type { Project, ProjectMember, UserRow } from "@/lib/types";

const STATUS_COLORS: Record<string, string> = {
  active: "green", on_hold: "orange", completed: "blue", archived: "default",
};

export default function ProjectsPage() {
  // Project administration (rates, membership) — team-level. Members reach
  // their projects through the timesheet dropdown, not this screen.
  useRequirePermission("projects", "view", "team");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [memberDrawer, setMemberDrawer] = useState<Project | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["projects-admin"],
    queryFn: () => projectApi.list(),
  });

  function refetch() {
    qc.invalidateQueries({ queryKey: ["projects-admin"] });
    qc.invalidateQueries({ queryKey: ["projects"] });
  }

  return (
    <div className={PAGE_SHELL}>
      {/* No page H1 (Satish, 2026-08-28): the header pill names the page and
          New project rides the table card's own header. */}
      <Card
        title={<span className="text-sm font-medium text-ink-2">Track work, assign members, log time against them.</span>}
        extra={
          <Can module="projects" action="create">
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>New project</Button>
          </Can>
        }
      >
        <Table<Project>
          rowKey="id"
          loading={isLoading}
          dataSource={data || []}
          pagination={false}
          onRow={(p) => ({ onClick: () => setEditing(p), style: { cursor: "pointer" } })}
          columns={[
            {
              title: "Code", dataIndex: "code", width: 130,
              render: (code, p) => (
                <span className="inline-flex items-center gap-2 max-w-full">
                  <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: p.color || "#c7c9d1" }} />
                  <Tooltip title={code.length > 10 ? code : undefined}>
                    <span className="font-mono text-[11px] bg-surface-2 border border-line rounded px-1.5 py-0.5 truncate max-w-[92px]">
                      {code}
                    </span>
                  </Tooltip>
                </span>
              ),
            },
            {
              title: "Name", dataIndex: "name",
              render: (n, p) => (
                <div className="min-w-0">
                  <div className="font-medium text-ink">{n}</div>
                  {p.description && (
                    <div className="text-xs text-ink-3 truncate max-w-[380px]">{p.description}</div>
                  )}
                </div>
              ),
            },
            { title: "Status", dataIndex: "status", width: 110, render: (s) => <Tag color={STATUS_COLORS[s]}>{s.replace("_", " ")}</Tag> },
            {
              title: "Rate", dataIndex: "default_hourly_rate", width: 110,
              render: (r, p) => p.billable
                ? <span className="tabular-nums">{r ? `$${r}/hr` : "billable"}</span>
                : <span className="text-ink-3">non-billable</span>,
            },
            {
              title: "Timeline", width: 150,
              render: (_, p) => (p.start_date || p.end_date) ? (
                <span className="text-xs text-ink-2 tabular-nums">
                  {p.start_date ? dayjs(p.start_date).format("MMM D, YY") : "…"} → {p.end_date ? dayjs(p.end_date).format("MMM D, YY") : "…"}
                </span>
              ) : <span className="text-ink-3">—</span>,
            },
            {
              title: "Members", width: 130,
              render: (_, p) => (
                <Button
                  size="small"
                  icon={<TeamOutlined />}
                  onClick={(e) => { e.stopPropagation(); setMemberDrawer(p); }}
                >
                  {p.member_count ?? 0} · Manage
                </Button>
              ),
            },
          ]}
        />
      </Card>

      <ProjectFormModal
        open={creating || !!editing}
        record={editing}
        onClose={() => { setCreating(false); setEditing(null); }}
        onSaved={() => { refetch(); message.success("Saved"); }}
      />

      <MembersDrawer
        project={memberDrawer}
        onClose={() => setMemberDrawer(null)}
      />
    </div>
  );
}

function ProjectFormModal({
  open, record, onClose, onSaved,
}: { open: boolean; record: Project | null; onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  // Used for the Resource Manager picker. Cached at the global users query key.
  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 5 * 60_000,
  });

  async function submit() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      const body: Record<string, unknown> = { ...v };
      if (typeof body.color === "object" && body.color && (body.color as { toHexString: () => string }).toHexString) {
        body.color = (body.color as { toHexString: () => string }).toHexString();
      }
      // DatePicker yields dayjs objects; the API wants YYYY-MM-DD strings.
      for (const k of ["start_date", "end_date"] as const) {
        const dv = body[k] as { format?: (f: string) => string } | null | undefined;
        body[k] = dv && typeof dv === "object" && dv.format ? dv.format("YYYY-MM-DD") : dv ?? null;
      }
      if (record) await projectApi.update(record.id, body);
      else await projectApi.create(body);
      onSaved();
      onClose();
      form.resetFields();
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Save failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open} title={record ? `Edit ${record.name}` : "New project"}
      onCancel={onClose} onOk={submit} confirmLoading={submitting} width={620}
      centered
      okText={record ? "Save changes" : "Create project"}
      styles={{ body: { maxHeight: "70vh", overflowY: "auto", paddingRight: 4 } }}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        className="[&_.ant-form-item]:mb-3"
        initialValues={record ? {
          ...record,
          start_date: record.start_date ? dayjs(record.start_date) : null,
          end_date: record.end_date ? dayjs(record.end_date) : null,
        } : { status: "active", billable: true }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="code" label="Code" rules={[{ required: true }]}><Input disabled={!!record} placeholder="e.g. PROJ-X" /></Form.Item>
          <Form.Item name="name" label="Name" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="status" label="Status">
            <Select options={["active", "on_hold", "completed", "archived"].map((s) => ({ value: s, label: s.replace("_", " ") }))} />
          </Form.Item>
          <Form.Item name="color" label="Color"><ColorPicker /></Form.Item>
          <Form.Item name="default_hourly_rate" label="Default rate ($/hr)"><InputNumber min={0} className="w-full" /></Form.Item>
          <Form.Item name="billable" label="Billable" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="start_date" label="Start"><DatePicker className="w-full" format="MMM D, YYYY" /></Form.Item>
          <Form.Item name="end_date" label="End"><DatePicker className="w-full" format="MMM D, YYYY" /></Form.Item>
          <Form.Item
            name="resource_manager_id"
            label="Resource Manager"
            help="Reviews timesheets logged against this project (separate from approval)"
            className="col-span-2"
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Optional — leave blank to skip L2 review"
              options={(users || []).filter((u) => u.active).map((u) => ({
                value: u.id, label: `${u.name} (${u.email})`,
              }))}
            />
          </Form.Item>
        </div>
        <Form.Item name="description" label="Description">
          <Input.TextArea rows={3} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function MembersDrawer({ project, onClose }: { project: Project | null; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const open = !!project;
  const { data: members, isLoading: loadingMembers } = useQuery({
    queryKey: ["project-members", project?.id],
    queryFn: () => projectApi.listMembers(project!.id),
    enabled: open,
  });
  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 5 * 60_000,
  });

  const [form] = Form.useForm();

  function refetch() {
    qc.invalidateQueries({ queryKey: ["project-members", project?.id] });
    // Membership changes must show up on My Timesheet immediately — its
    // project rows come from these memberships (different cache keys).
    qc.invalidateQueries({ queryKey: ["my-projects"] });
    qc.invalidateQueries({ queryKey: ["my-timesheet"] });
  }

  const userById = new Map((users || []).map((u) => [u.id, u]));
  const memberIds = new Set((members || []).map((m) => m.user_id));
  const candidates = (users || []).filter((u) => u.active && !memberIds.has(u.id));

  async function add() {
    try {
      const v = await form.validateFields();
      await projectApi.addMember(project!.id, v);
      message.success("Added");
      form.resetFields();
      refetch();
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    }
  }

  async function remove(m: ProjectMember) {
    await projectApi.removeMember(project!.id, m.user_id);
    refetch();
  }

  return (
    <Drawer open={open} title={project ? `Members of ${project.name}` : ""} onClose={onClose} width={520}>
      {project && (
        <>
          <Form form={form} layout="inline" className="mb-3" initialValues={{ role: "member" }}>
            <Form.Item name="user_id" rules={[{ required: true }]}>
              <Select
                showSearch optionFilterProp="label" placeholder="User"
                style={{ minWidth: 220 }}
                options={candidates.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))}
              />
            </Form.Item>
            <Form.Item name="role">
              <Select style={{ width: 110 }} options={[{ value: "member", label: "Member" }, { value: "lead", label: "Lead" }]} />
            </Form.Item>
            <Form.Item name="allocation_pct">
              <InputNumber min={0} max={100} placeholder="alloc %" style={{ width: 100 }} />
            </Form.Item>
            <Button type="primary" onClick={add}>Add</Button>
          </Form>

          <Table<ProjectMember>
            rowKey="id" pagination={false} loading={loadingMembers}
            dataSource={members || []}
            columns={[
              { title: "Name", render: (_, m) => userById.get(m.user_id)?.name || m.user_id },
              { title: "Role", dataIndex: "role", width: 100 },
              { title: "Alloc %", dataIndex: "allocation_pct", width: 80, render: (a) => a ?? "—" },
              {
                title: "", width: 50,
                render: (_, m) => (
                  <Popconfirm title="Remove member?" onConfirm={() => remove(m)}>
                    <Button type="text" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                ),
              },
            ]}
          />
        </>
      )}
    </Drawer>
  );
}
