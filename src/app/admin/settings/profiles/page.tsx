"use client";

import { useEffect, useState } from "react";
import { Popover, App, Button, Drawer, Input, List, Modal, Popconfirm, Select, Space, Switch, Table, Tabs, Tag, Tooltip } from "antd";
import { CopyOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import { useSearchParams } from "next/navigation";
import { PermissionSetsPanel } from "./_PermissionSetsPanel";
import type {
  PermissionAction, PermissionEntry, PermissionScope, ProfileSummary, UserRow,
} from "@/lib/types";

interface Registry {
  modules: string[];
  actions: PermissionAction[];
  scopes: PermissionScope[];
}

const SCOPE_LABEL: Record<PermissionScope, string> = {
  none: "None", own: "Own", team: "Team", department: "Department", all: "All",
};

const ACTION_LABEL: Record<PermissionAction, string> = {
  view: "View", create: "Create", edit: "Edit", delete: "Delete", export: "Export",
};


function ProfilesPanel() {
  useRequirePermission("profiles", "view");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<ProfileSummary | null>(null);
  const [creating, setCreating] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [cloneFrom, setCloneFrom] = useState<ProfileSummary | null>(null);

  const { data: registry } = useQuery({
    queryKey: ["permissions-registry"],
    queryFn: () => api.get<Registry>("/permissions/registry"),
    staleTime: 60 * 60_000,
  });

  const { data: profiles, isLoading } = useQuery({
    queryKey: ["profiles"],
    queryFn: () => api.get<ProfileSummary[]>("/permissions/profiles"),
  });

  const createMut = useMutation({
    mutationFn: (body: { name: string; description?: string; permissions: PermissionEntry[] }) =>
      api.post<ProfileSummary>("/permissions/profiles", body),
    onSuccess: (p) => {
      message.success(`Created "${p.name}"`);
      setCreating(false);
      setCloneFrom(null);
      setCreateName("");
      setCreateDescription("");
      qc.invalidateQueries({ queryKey: ["profiles"] });
      setEditing(p);
    },
    onError: (e: Error) => message.error(e.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/permissions/profiles/${id}`),
    onSuccess: () => {
      message.success("Deleted");
      qc.invalidateQueries({ queryKey: ["profiles"] });
    },
    onError: (e: Error) => message.error(e.message),
  });

  // Per-profile usage (client-side join) — admins see the blast radius of an
  // edit, and in-use profiles can't be deleted by accident.
  const { data: allUsers } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 60_000,
  });
  const usersByProfile: Record<string, number> = {};
  for (const u of allUsers || []) {
    if (u.profile_id) usersByProfile[u.profile_id] = (usersByProfile[u.profile_id] || 0) + 1;
  }

  function startCreate() {
    setCloneFrom(null);
    setCreateName("");
    setCreateDescription("");
    setCreating(true);
  }

  function startClone(p: ProfileSummary) {
    setCloneFrom(p);
    setCreateName(`${p.name} (copy)`);
    setCreateDescription(p.description || "");
    setCreating(true);
  }

  function submitCreate() {
    if (!createName.trim()) {
      message.error("Name required");
      return;
    }
    createMut.mutate({
      name: createName.trim(),
      description: createDescription.trim() || undefined,
      permissions: cloneFrom ? cloneFrom.permissions : [],
    });
  }

  return (
    <div>
      <div className="flex justify-end mb-3">
        <Button type="primary" icon={<PlusOutlined />} onClick={startCreate}>New profile</Button>
      </div>

      <Table<ProfileSummary>
        rowKey="id"
        loading={isLoading}
        dataSource={profiles || []}
        pagination={false}
        columns={[
          { title: "Name", dataIndex: "name", render: (n: string) => (
            <span className="font-medium">{n}</span>
          ) },
          { title: "Description", dataIndex: "description", render: (d?: string | null) => d || <span className="text-ink-3">—</span> },
          { title: "Permissions", render: (_, r) => (
            <span className="text-ink-2">{r.permissions.filter((p) => p.scope !== "none").length} grants</span>
          ) },
          { title: "Users", width: 110, render: (_, r) => {
            const n = r.members ?? usersByProfile[r.id] ?? 0;
            if (!n) return <span className="text-ink-3">—</span>;
            return (
              <Popover
                content={
                  <div className="max-h-[240px] overflow-auto space-y-0.5">
                    {(r.member_names || []).map((name) => <div key={name} className="text-[13px]">{name}</div>)}
                  </div>
                }
              >
                <span className="text-ink tabular-nums cursor-default underline decoration-dotted underline-offset-2">{n}</span>
              </Popover>
            );
          } },
          { title: "Actions", width: 220, render: (_, r) => (
            <Space>
              <Tooltip title="Edit permissions">
                <Button size="small" icon={<EditOutlined />} onClick={() => setEditing(r)}>Edit</Button>
              </Tooltip>
              <Tooltip title="Clone this profile">
                <Button size="small" icon={<CopyOutlined />} onClick={() => startClone(r)}>Clone</Button>
              </Tooltip>
              {!r.is_system && (
                (usersByProfile[r.id] || 0) > 0 ? (
                  <Tooltip title={`${usersByProfile[r.id]} user${usersByProfile[r.id] === 1 ? "" : "s"} assigned — move them first`}>
                    <Button size="small" danger disabled icon={<DeleteOutlined />} />
                  </Tooltip>
                ) : (
                  <Popconfirm
                    title="Delete this profile?"
                    okText="Delete"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => deleteMut.mutate(r.id)}
                  >
                    <Button size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                )
              )}
            </Space>
          ) },
        ]}
      />

      <Modal
        open={creating}
        title={cloneFrom ? `Clone "${cloneFrom.name}"` : "New profile"}
        onCancel={() => setCreating(false)}
        onOk={submitCreate}
        confirmLoading={createMut.isPending}
        okText="Create"
      >
        <div className="space-y-3">
          <div>
            <div className="text-xs mb-1 text-ink-2">Name</div>
            <Input value={createName} onChange={(e) => setCreateName(e.target.value)} placeholder="e.g. Sales Rep" autoFocus />
          </div>
          <div>
            <div className="text-xs mb-1 text-ink-2">Description (optional)</div>
            <Input.TextArea
              rows={2}
              value={createDescription}
              onChange={(e) => setCreateDescription(e.target.value)}
              placeholder="Short summary of what this profile is for"
            />
          </div>
        </div>
      </Modal>

      {registry && (
        <PermissionMatrixDrawer
          open={!!editing}
          profile={editing}
          registry={registry}
          onClose={() => setEditing(null)}
          onSaved={() => qc.invalidateQueries({ queryKey: ["profiles"] })}
        />
      )}
    </div>
  );
}


function PermissionMatrixDrawer({
  open, profile, registry, onClose, onSaved,
}: {
  open: boolean;
  profile: ProfileSummary | null;
  registry: Registry;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = App.useApp();

  // Mutable matrix state: module -> action -> scope
  const [matrix, setMatrix] = useState<Record<string, Partial<Record<PermissionAction, PermissionScope>>>>({});
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  useEffect(() => {
    if (!profile) return;
    const m: typeof matrix = {};
    for (const p of profile.permissions) {
      m[p.module] = m[p.module] || {};
      m[p.module][p.action] = p.scope;
    }
    setMatrix(m);
    setName(profile.name);
    setDescription(profile.description || "");
  }, [profile?.id]);

  const isAdminLocked = profile?.is_system && profile.name === "Administrator";
  const isSystem = !!profile?.is_system;

  const saveMut = useMutation({
    mutationFn: () => {
      if (!profile) return Promise.reject(new Error("No profile"));
      const permissions: PermissionEntry[] = [];
      for (const m of registry.modules) {
        for (const a of registry.actions) {
          const scope = matrix[m]?.[a] || "none";
          if (scope !== "none") permissions.push({ module: m, action: a, scope });
        }
      }
      return api.put<ProfileSummary>(`/permissions/profiles/${profile.id}`, {
        name: isSystem ? undefined : name,
        description,
        permissions,
      });
    },
    onSuccess: () => {
      message.success("Saved");
      onSaved();
      onClose();
    },
    onError: (e: Error) => message.error(e.message),
  });

  function setCell(module: string, action: PermissionAction, scope: PermissionScope) {
    setMatrix((prev) => ({ ...prev, [module]: { ...(prev[module] || {}), [action]: scope } }));
  }

  function setRowAll(module: string, scope: PermissionScope) {
    const row: Partial<Record<PermissionAction, PermissionScope>> = {};
    for (const a of registry.actions) row[a] = scope;
    setMatrix((prev) => ({ ...prev, [module]: row }));
  }

  // A module is "enabled" when any action on it grants something stronger than
  // none. Flipping the master toggle off zeroes the row; flipping it on seeds
  // each action with the most restrictive useful scope (own), which the admin
  // can then widen per cell. We deliberately don't memoize a "previous" state —
  // the visible cells are the source of truth.
  function isModuleEnabled(module: string): boolean {
    return registry.actions.some((a) => (matrix[module]?.[a] ?? "none") !== "none");
  }
  function setModuleEnabled(module: string, enabled: boolean) {
    setRowAll(module, enabled ? "own" : "none");
  }

  return (
    <Drawer
      title={profile ? `Edit: ${profile.name}` : ""}
      width={Math.min(960, typeof window !== "undefined" ? window.innerWidth - 60 : 960)}
      open={open}
      onClose={onClose}
      destroyOnClose
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            type="primary"
            loading={saveMut.isPending}
            disabled={!!isAdminLocked}
            onClick={() => saveMut.mutate()}
          >
            Save
          </Button>
        </div>
      }
    >
      {isAdminLocked && (
        <div className="mb-3 p-2 bg-blue-50 dark:bg-blue-900/25 text-blue-800 dark:text-blue-200 text-sm rounded">
          The Administrator profile is locked — admins always have full access.
        </div>
      )}

      <div className="space-y-3 mb-4">
        <div>
          <div className="text-xs mb-1 text-ink-2">Name</div>
          <Input value={name} onChange={(e) => setName(e.target.value)} disabled={isSystem} />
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
            render: (_v, r) => (
              <Tooltip title={isModuleEnabled(r.module) ? "Disable all actions" : "Grant 'own' on all actions"}>
                <Switch
                  size="small"
                  checked={isModuleEnabled(r.module)}
                  disabled={!!isAdminLocked}
                  onChange={(v) => setModuleEnabled(r.module, v)}
                />
              </Tooltip>
            ),
          },
          { title: "Module", dataIndex: "module", fixed: "left", width: 180,
            render: (m: string) => <span className="font-medium">{m}</span> },
          ...registry.actions.map((a): import("antd/es/table").ColumnType<{ module: string }> => ({
            title: ACTION_LABEL[a], dataIndex: a, width: 130,
            render: (_v: unknown, r) => (
              <Select<PermissionScope>
                size="small"
                value={(matrix[r.module]?.[a]) || "none"}
                disabled={!!isAdminLocked}
                onChange={(v) => setCell(r.module, a, v)}
                options={registry.scopes.map((s) => ({ value: s, label: SCOPE_LABEL[s] }))}
                style={{ width: "100%" }}
              />
            ),
          })),
          { title: "Set row", width: 120, render: (_v, r) => (
            <Space size={4}>
              <Button size="small" disabled={!!isAdminLocked} onClick={() => setRowAll(r.module, "all")}>All</Button>
              <Button size="small" disabled={!!isAdminLocked} onClick={() => setRowAll(r.module, "none")}>Clear</Button>
            </Space>
          ) },
        ]}
      />
    </Drawer>
  );
}


export default function PermissionsPage() {
  const params = useSearchParams();
  const [tab, setTab] = useState(params.get("tab") === "sets" ? "sets" : "profiles");
  return (
    <div className="p-6">
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: "profiles", label: "Profiles", children: <ProfilesPanel /> },
          { key: "sets", label: "Permission Sets", children: <PermissionSetsPanel /> },
        ]}
      />
    </div>
  );
}
