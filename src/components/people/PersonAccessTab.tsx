"use client";

/**
 * Access tab — profile, manager hierarchy, and permission sets, all inline on
 * the Person record. This replaced the legacy /admin/settings/users page and
 * carries its safety rails: demoting yourself or the last active admin out of
 * the Administrator profile requires an explicit confirmation.
 */
import { useState } from "react";
import { App, Button, Card, Form, Select, Switch } from "antd";
import { EditOutlined, SaveOutlined, CloseOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { peopleApi, type PersonOut } from "@/lib/people";
import { api } from "@/lib/api";
import type { Me, PermissionSetSummary, ProfileSummary, UserRow } from "@/lib/types";

interface Props {
  person: PersonOut;
  onChanged: () => void;
}

export function PersonAccessTab({ person, onChanged }: Props) {
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [form] = Form.useForm();

  const { data: profiles } = useQuery({
    queryKey: ["profiles"],
    queryFn: () => api.get<ProfileSummary[]>("/permissions/profiles"),
    staleTime: 60_000,
  });
  const { data: users } = useQuery({
    queryKey: ["users-for-managers"],
    queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 60_000,
  });
  const { data: me } = useQuery({
    queryKey: ["me"],
    queryFn: () => api.get<Me>("/auth/me"),
    staleTime: 5 * 60_000,
  });
  // Permission sets (admin-only endpoints — the queries simply stay empty
  // for non-admins and the card shows a note instead of the editor).
  const { data: allSets } = useQuery({
    queryKey: ["permission-sets"],
    queryFn: () => api.get<PermissionSetSummary[]>("/permissions/sets"),
    staleTime: 60_000,
    retry: false,
  });
  const { data: userSets } = useQuery({
    queryKey: ["user-permission-sets", person.id],
    queryFn: () => api.get<{ set_ids: string[] }>(`/permissions/users/${person.id}/sets`),
    retry: false,
  });
  const [savingSets, setSavingSets] = useState(false);

  async function saveSets(set_ids: string[]) {
    setSavingSets(true);
    try {
      await api.put(`/permissions/users/${person.id}/sets`, { set_ids });
      qc.invalidateQueries({ queryKey: ["user-permission-sets", person.id] });
      message.success("Permission sets updated");
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSavingSets(false);
    }
  }

  function confirmAsync(opts: { title: string; content: string; okText: string }): Promise<boolean> {
    return new Promise((resolve) => {
      modal.confirm({
        title: opts.title,
        content: opts.content,
        okText: opts.okText,
        okButtonProps: { danger: true },
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
  }

  async function save() {
    let values: any;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    // Safety rails ported from the retired Settings → Users page.
    const adminProfileId = (profiles ?? []).find((p) => p.is_system && p.name === "Administrator")?.id;
    const wasAdmin = !!adminProfileId && person.profile_id === adminProfileId;
    const movingOffAdmin = wasAdmin && values.profile_id !== adminProfileId;
    if (movingOffAdmin) {
      const isSelf = me?.id === person.id;
      const activeAdmins = (users ?? []).filter((u) => u.profile_id === adminProfileId && u.active).length;
      if (isSelf) {
        const ok = await confirmAsync({
          title: "Demote yourself from admin?",
          content: "You'll lose access to user management and other admin-only pages immediately.",
          okText: "Demote",
        });
        if (!ok) return;
      }
      if (activeAdmins <= 1) {
        const ok = await confirmAsync({
          title: "This is the only active admin",
          content: "Demoting leaves the system without an administrator. Promote someone else first.",
          okText: "Demote anyway",
        });
        if (!ok) return;
      }
    }
    try {
      await peopleApi.patch(person.id, {
        profile_id: values.profile_id ?? null,
        manager_id: values.manager_id ?? null,
        secondary_manager_id: values.secondary_manager_id ?? null,
        attendance_tracked: values.attendance_tracked !== false,
      });
      message.success("Access updated");
      setEditing(false);
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  const profileName = profiles?.find((p) => p.id === person.profile_id)?.name;
  const managerName = users?.find((u) => u.id === person.manager_id)?.name;
  const secondaryName = users?.find((u) => u.id === person.secondary_manager_id)?.name;

  const userOptions = (users ?? [])
    .filter((u) => u.id !== person.id) // can't be their own manager
    .map((u) => ({ value: u.id, label: `${u.name} · ${u.email}` }));

  if (editing) {
    return (
      <Card
        title="Edit access"
        extra={
          <div className="flex gap-2">
            <Button icon={<CloseOutlined />} onClick={() => setEditing(false)}>Cancel</Button>
            <Button type="primary" icon={<SaveOutlined />} onClick={save}>Save</Button>
          </div>
        }
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{
            profile_id: person.profile_id ?? undefined,
            manager_id: person.manager_id ?? undefined,
            secondary_manager_id: person.secondary_manager_id ?? undefined,
            attendance_tracked: person.attendance_tracked !== false,
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Form.Item name="profile_id" label="Profile">
              <Select
                allowClear
                options={(profiles ?? []).filter((p) => p.name !== "Candidate").map((p) => ({ value: p.id, label: p.name }))}
              />
            </Form.Item>
            <Form.Item name="manager_id" label="Reporting manager">
              <Select allowClear showSearch options={userOptions}
                filterOption={(input, opt) => (opt?.label as string).toLowerCase().includes(input.toLowerCase())} />
            </Form.Item>
            <Form.Item name="secondary_manager_id" label="Secondary manager">
              <Select allowClear showSearch options={userOptions}
                filterOption={(input, opt) => (opt?.label as string).toLowerCase().includes(input.toLowerCase())} />
            </Form.Item>
            <Form.Item name="attendance_tracked" label="Attendance tracked" valuePropName="checked" extra="Off for roles that never write daily updates (management, accounts, housekeeping): their days read as not tracked, never absent.">
              <Switch />
            </Form.Item>
          </div>
        </Form>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
          Edit access
        </Button>
      </div>

      <Card title="Profile + hierarchy">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <Row k="Profile" v={profileName ?? null} />
          <Row k="Active" v={person.active ? "Yes" : "No"} />
          <Row k="Attendance" v={person.attendance_tracked === false ? "Not tracked" : "Tracked from daily updates"} />
          <Row k="Manager" v={managerName ?? null} />
          <Row k="Secondary manager" v={secondaryName ?? null} />
        </div>
      </Card>

      <Card title="Permission sets">
        {allSets ? (
          <>
            <Select
              mode="multiple"
              className="w-full"
              placeholder="No extra permission sets"
              loading={savingSets}
              value={userSets?.set_ids ?? []}
              options={allSets.map((s) => ({ value: s.id, label: s.name }))}
              onChange={(ids) => saveSets(ids as string[])}
            />
            <p className="text-xs text-ink-3 mt-2 mb-0">
              Add-on grants on top of the profile — changes save immediately.
            </p>
          </>
        ) : (
          <p className="text-sm text-ink-2 mb-0">
            Permission sets are managed by administrators.
          </p>
        )}
      </Card>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-center sm:gap-3">
      <span className="text-ink-2 min-w-[140px]">{k}</span>
      <span className="text-ink">{v || <span className="text-ink-3">—</span>}</span>
    </div>
  );
}
