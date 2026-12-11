"use client";

import { useMemo, useState } from "react";
import {
  Button, Modal, Form, Input, Select, App, List, Tag, Popconfirm, Tooltip,
} from "antd";
import { PlusOutlined, ClockCircleOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { localTimeNowWithZone } from "@/lib/datetime";
import { EmptyState } from "@/components/EmptyState";
import type { SalesContact, ContactRoleInDeal } from "@/lib/types";

const ROLE_OPTIONS: { value: ContactRoleInDeal; label: string }[] = [
  { value: "decision_maker", label: "Decision maker" },
  { value: "influencer", label: "Influencer" },
  { value: "gatekeeper", label: "Gatekeeper" },
];

const ROLE_COLOR: Record<ContactRoleInDeal, string> = {
  decision_maker: "green",
  influencer: "blue",
  gatekeeper: "orange",
};

/** Best-effort IANA timezone list; falls back to a small common set. */
function timezoneOptions(): { value: string; label: string }[] {
  let zones: string[];
  try {
    const supported = (Intl as unknown as {
      supportedValuesOf?: (k: string) => string[];
    }).supportedValuesOf;
    zones = supported ? supported("timeZone") : [];
    if (!zones.length) throw new Error("empty");
  } catch {
    zones = [
      "Asia/Kolkata", "America/New_York", "America/Los_Angeles", "America/Chicago",
      "Europe/London", "Europe/Berlin", "Asia/Singapore", "Asia/Dubai",
      "Australia/Sydney", "UTC",
    ];
  }
  return zones.map((z) => ({ value: z, label: z }));
}

/** "3:05 PM EST" badge for a contact's IANA timezone — outreach helper. */
export function LocalTimeBadge({ timezone }: { timezone?: string | null }) {
  const t = localTimeNowWithZone(timezone);
  if (!t) return null;
  return (
    <Tooltip title={`Local time in ${timezone}`}>
      <span className="inline-flex items-center gap-1 text-xs text-ink-2">
        <ClockCircleOutlined /> {t}
      </span>
    </Tooltip>
  );
}

export function ContactRolePill({ role }: { role?: ContactRoleInDeal | null }) {
  if (!role) return null;
  const opt = ROLE_OPTIONS.find((r) => r.value === role);
  return <Tag color={ROLE_COLOR[role]}>{opt?.label ?? role}</Tag>;
}

interface Props {
  companyId: string;
  /** When true, hides add/edit/delete (e.g. inside read-only Account 360). */
  readOnly?: boolean;
}

/** Sales-contact management for an account: list + add/edit/delete with the
 *  timezone + role_in_deal fields, showing each contact's local time now. */
export function ContactsTab({ companyId, readOnly }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<SalesContact | null>(null);
  const [creating, setCreating] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["sales-contacts", companyId],
    queryFn: () => api.get<SalesContact[]>(`/contacts?company_id=${companyId}`),
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["sales-contacts", companyId] }); }

  async function remove(c: SalesContact) {
    try {
      await api.delete(`/contacts/${c.id}`);
      message.success("Contact removed");
      refetch();
    } catch (e: unknown) {
      message.error((e as Error)?.message || "Failed");
    }
  }

  const [qa, setQa] = useState({ name: "", designation: "", email: "" });
  async function quickAdd() {
    if (!qa.name.trim()) { message.error("A name is required"); return; }
    try {
      await api.post("/contacts", {
        company_id: companyId, full_name: qa.name.trim(),
        designation: qa.designation.trim() || null, email: qa.email.trim() || null,
      });
      setQa({ name: "", designation: "", email: "" });
      message.success("Contact added — click Edit for the rest");
      refetch();
    } catch (e) { message.error((e as Error).message || "Failed"); }
  }

  return (
    <div>
      {!readOnly && (
        <div className="flex gap-1.5 mb-3">
          <Input size="small" placeholder="Name" value={qa.name}
            onChange={(e) => setQa({ ...qa, name: e.target.value })} onPressEnter={quickAdd} />
          <Input size="small" placeholder="Designation" value={qa.designation}
            onChange={(e) => setQa({ ...qa, designation: e.target.value })} onPressEnter={quickAdd} />
          <Input size="small" placeholder="Email" value={qa.email}
            onChange={(e) => setQa({ ...qa, email: e.target.value })} onPressEnter={quickAdd} />
          <Button size="small" type="primary" icon={<PlusOutlined />} onClick={quickAdd} />
        </div>
      )}
      <List
        loading={isLoading}
        dataSource={data || []}
        locale={{
          emptyText: (
            <EmptyState
              size="compact"
              title="No sales contacts yet"
              description="Add the people you talk to at this account in the row above — name is enough to start."
              primaryAction={undefined}
            />
          ),
        }}
        renderItem={(c) => (
          <List.Item
            actions={readOnly ? [] : [
              <Button key="edit" size="small" onClick={() => setEditing(c)}>Edit</Button>,
              <Popconfirm key="del" title="Remove this contact?" onConfirm={() => remove(c)}>
                <Button size="small" danger>Delete</Button>
              </Popconfirm>,
            ]}
          >
            <List.Item.Meta
              title={
                <span className="flex items-center gap-2 flex-wrap">
                  {c.full_name}
                  {c.designation && <span className="text-ink-3 text-xs">{c.designation}</span>}
                  <ContactRolePill role={c.role_in_deal} />
                  <LocalTimeBadge timezone={c.timezone} />
                </span>
              }
              description={
                <div className="text-xs text-ink-2 flex flex-wrap gap-3">
                  {c.email && <span>{c.email}</span>}
                  {c.phone && <span>{c.phone}</span>}
                  {c.linkedin_url && (
                    <a href={c.linkedin_url} target="_blank" rel="noreferrer" className="text-blue-500">LinkedIn</a>
                  )}
                </div>
              }
            />
          </List.Item>
        )}
      />

      <ContactModal
        companyId={companyId}
        open={creating || !!editing}
        contact={editing}
        onClose={() => { setCreating(false); setEditing(null); }}
        onSaved={() => { setCreating(false); setEditing(null); refetch(); }}
      />
    </div>
  );
}

function ContactModal({
  companyId, open, contact, onClose, onSaved,
}: {
  companyId: string;
  open: boolean;
  contact: SalesContact | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const tzOptions = useMemo(timezoneOptions, []);
  const isEdit = !!contact;

  async function onOk() {
    let values: Record<string, unknown>;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setBusy(true);
    try {
      const payload = {
        full_name: values.full_name,
        designation: values.designation || null,
        email: values.email || null,
        phone: values.phone || null,
        linkedin_url: values.linkedin_url || null,
        timezone: values.timezone || null,
        role_in_deal: values.role_in_deal || null,
      };
      if (isEdit && contact) {
        await api.patch(`/contacts/${contact.id}`, payload);
        message.success("Contact updated");
      } else {
        await api.post("/contacts", { company_id: companyId, ...payload });
        message.success("Contact added");
      }
      form.resetFields();
      onSaved();
    } catch (e: unknown) {
      // 409 = duplicate email within the account.
      const err = e as { status?: number; message?: string };
      if (err?.status === 409) message.error("A contact with this email already exists for this account");
      else message.error(err?.message || "Failed to save contact");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      title={isEdit ? "Edit contact" : "Add contact"}
      onCancel={() => { form.resetFields(); onClose(); }}
      onOk={onOk}
      confirmLoading={busy}
      destroyOnClose
      afterOpenChange={(o) => {
        if (o) {
          form.resetFields();
          if (contact) {
            form.setFieldsValue({
              full_name: contact.full_name,
              designation: contact.designation,
              email: contact.email,
              phone: contact.phone,
              linkedin_url: contact.linkedin_url,
              timezone: contact.timezone,
              role_in_deal: contact.role_in_deal,
            });
          }
        }
      }}
    >
      <Form form={form} layout="vertical">
        <Form.Item name="full_name" label="Full name" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="designation" label="Designation"><Input /></Form.Item>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="email" label="Email" rules={[{ type: "email", message: "Invalid email" }]}>
            <Input />
          </Form.Item>
          <Form.Item name="phone" label="Phone"><Input /></Form.Item>
        </div>
        <Form.Item name="linkedin_url" label="LinkedIn">
          <Input placeholder="https://linkedin.com/in/…" />
        </Form.Item>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="role_in_deal" label="Role in deal">
            <Select allowClear options={ROLE_OPTIONS} />
          </Form.Item>
          <Form.Item name="timezone" label="Timezone">
            <Select
              showSearch
              allowClear
              placeholder="IANA timezone"
              optionFilterProp="value"
              options={tzOptions}
            />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  );
}
