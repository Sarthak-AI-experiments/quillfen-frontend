"use client";

import { useEffect, useState } from "react";
import { App, Button, Drawer, Input, Modal, Popconfirm, Select, Space, Switch, Table, Tooltip } from "antd";
import { DeleteOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import type {
  PermissionAction, PermissionEntry, PermissionScope, PermissionSetSummary,
} from "@/lib/types";

interface Registry { modules: string[]; actions: PermissionAction[]; scopes: PermissionScope[]; }

const SCOPE_LABEL: Record<PermissionScope, string> = { none: "None", own: "Own", team: "Team", department: "Department", all: "All" };
const ACTION_LABEL: Record<PermissionAction, string> = { view: "View", create: "Create", edit: "Edit", delete: "Delete", export: "Export" };


export function PermissionSetsPanel() {
  useRequirePermission("profiles", "view");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<PermissionSetSummary | null>(null);
  const [creating, setCreating] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createDescription, setCreateDescription] = useState("");

  const { data: registry } = useQuery({
    queryKey: ["permissions-registry"],
    queryFn: () => api.get<Registry>("/permissions/registry"),
    staleTime: 60 * 60_000,
  });

  const { data: sets, isLoading } = useQuery({
    queryKey: ["permission-sets"],
    queryFn: () => api.get<PermissionSetSummary[]>("/permissions/sets"),
  });

  const createMut = useMutation({
    mutationFn: (body: { name: string; description?: string; permissions: PermissionEntry[] }) =>
      api.post<PermissionSetSummary>("/permissions/sets", body),
    onSuccess: (s) => {
      message.success(`Created "${s.name}"`);
      setCreating(false);
      setCreateName("");
      setCreateDescription("");
      qc.invalidateQueries({ queryKey: ["permission-sets"] });
      setEditing(s);
    },
    onError: (e: Error) => message.error(e.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/permissions/sets/${id}`),
    onSuccess: () => {
      message.success("Deleted");
      qc.invalidateQueries({ queryKey: ["permission-sets"] });
    },
    onError: (e: Error) => message.error(e.message),
  });

  function submitCreate() {
    if (!createName.trim()) { message.error("Name required"); return; }
    createMut.mutate({
      name: createName.trim(),
      description: createDescription.trim() || undefined,
      permissions: [],
    });
  }

  return (
    <div>
      <div className="flex justify-end mb-3">
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>New set</Button>
      </div>

      <Table<PermissionSetSummary>
        rowKey="id"
        loading={isLoading}
        dataSource={sets || []}
        pagination={false}
        columns={[
          { title: "Name", dataIndex: "name", render: (n: string) => <span className="font-medium">{n}</span> },
          { title: "Description", dataIndex: "description", render: (d?: string | null) => d || <span className="text-ink-3">—</span> },
          { title: "Permissions", render: (_, r) => (
            <span className="text-ink-2">{r.permissions.filter((p) => p.scope !== "none").length} grants</span>
          ) },
          { title: "Actions", width: 180, render: (_, r) => (
            <Space>
              <Tooltip title="Edit permissions">
                <Button size="small" icon={<EditOutlined />} onClick={() => setEditing(r)}>Edit</Button>
              </Tooltip>
              <Popconfirm
                title="Delete this set?"
                okText="Delete"
                okButtonProps={{ danger: true }}
                onConfirm={() => deleteMut.mutate(r.id)}
              >
                <Button size="small" danger icon={<DeleteOutlined />} />
              </Popconfirm>
            </Space>
          ) },
        ]}
      />

      <Modal
        open={creating}
        title="New permission set"
        onCancel={() => setCreating(false)}
        onOk={submitCreate}
        confirmLoading={createMut.isPending}
        okText="Create"
      >
        <div className="space-y-3">
          <div>
            <div className="text-xs mb-1 text-ink-2">Name</div>
            <Input value={createName} onChange={(e) => setCreateName(e.target.value)} placeholder="e.g. Reports Export" autoFocus />
          </div>
          <div>
            <div className="text-xs mb-1 text-ink-2">Description (optional)</div>
            <Input.TextArea rows={2} value={createDescription} onChange={(e) => setCreateDescription(e.target.value)} />
          </div>
        </div>
      </Modal>

      {registry && (
        <SetMatrixDrawer
          open={!!editing}
          set={editing}
          registry={registry}
          onClose={() => setEditing(null)}
          onSaved={() => qc.invalidateQueries({ queryKey: ["permission-sets"] })}
        />
      )}
    </div>
  );
}


function SetMatrixDrawer({
  open, set, registry, onClose, onSaved,
}: {
  open: boolean;
  set: PermissionSetSummary | null;
  registry: Registry;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [matrix, setMatrix] = useState<Record<string, Partial<Record<PermissionAction, PermissionScope>>>>({});
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  useEffect(() => {
    if (!set) return;
    const m: typeof matrix = {};
    for (const p of set.permissions) {
      m[p.module] = m[p.module] || {};
      m[p.module][p.action] = p.scope;
    }
    setMatrix(m);
    setName(set.name);
    setDescription(set.description || "");
  }, [set?.id]);

  const saveMut = useMutation({
    mutationFn: () => {
      if (!set) return Promise.reject(new Error("No set"));
      const permissions: PermissionEntry[] = [];
      for (const m of registry.modules) {
        for (const a of registry.actions) {
          const scope = matrix[m]?.[a] || "none";
          if (scope !== "none") permissions.push({ module: m, action: a, scope });
        }
      }
      return api.put<PermissionSetSummary>(`/permissions/sets/${set.id}`, {
        name, description, permissions,
      });
    },
    onSuccess: () => {
      message.success("Saved");
      onSaved();
      onClose();
    },
    onError: (e: Error) => message.error(e.message),
  });

  return (
    <Drawer
      title={set ? `Edit: ${set.name}` : ""}
      width={Math.min(960, typeof window !== "undefined" ? window.innerWidth - 60 : 960)}
      open={open}
      onClose={onClose}
      destroyOnClose
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="primary" loading={saveMut.isPending} onClick={() => saveMut.mutate()}>Save</Button>
        </div>
      }
    >
      <div className="space-y-3 mb-4">
        <div>
          <div className="text-xs mb-1 text-ink-2">Name</div>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <div className="text-xs mb-1 text-ink-2">Description</div>
          <Input.TextArea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>

      <Table
        rowKey={(r: { module: string }) => r.module}
        size="small"
        pagination={false}
        scroll={{ y: "calc(100vh - 360px)" }}
        dataSource={registry.modules.map((m) => ({ module: m }))}
        columns={[
          { title: "Enabled", fixed: "left", width: 90,
            render: (_v, r) => {
              const enabled = registry.actions.some(
                (a) => (matrix[r.module]?.[a] ?? "none") !== "none",
              );
              return (
                <Tooltip title={enabled ? "Disable all actions" : "Grant 'own' on all actions"}>
                  <Switch
                    size="small"
                    checked={enabled}
                    onChange={(v) => {
                      const next = v ? "own" : "none";
                      const row: Partial<Record<PermissionAction, PermissionScope>> = {};
                      for (const a of registry.actions) row[a] = next;
                      setMatrix((prev) => ({ ...prev, [r.module]: row }));
                    }}
                  />
                </Tooltip>
              );
            },
          },
          { title: "Module", dataIndex: "module", fixed: "left", width: 180,
            render: (m: string) => <span className="font-medium">{m}</span> },
          ...registry.actions.map((a): import("antd/es/table").ColumnType<{ module: string }> => ({
            title: ACTION_LABEL[a], dataIndex: a, width: 130,
            render: (_v: unknown, r) => (
              <Select<PermissionScope>
                size="small"
                value={(matrix[r.module]?.[a]) || "none"}
                onChange={(v) => setMatrix((prev) => ({ ...prev, [r.module]: { ...(prev[r.module] || {}), [a]: v } }))}
                options={registry.scopes.map((s) => ({ value: s, label: SCOPE_LABEL[s] }))}
                style={{ width: "100%" }}
              />
            ),
          })),
        ]}
      />
    </Drawer>
  );
}
