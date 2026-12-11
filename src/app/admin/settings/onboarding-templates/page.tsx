"use client";

/** Admin: manage onboarding doc templates (the checklist). */
import { useState } from "react";
import { PAGE_SHELL } from "@/components/ui";
import {
  Card, Button, Modal, Form, Input, Select, Switch, App, Table, InputNumber,
} from "antd";
import { PlusOutlined, ThunderboltOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { onboardingApi } from "@/lib/onboarding";
import { useRequirePermission } from "@/lib/permissions";
import type { OnboardingDocTemplate, DocCategory, OnboardingKind } from "@/lib/types";

// Keep this list aligned with the DocCategory union in @/lib/types — the
// previous list was missing `exit`, which is required for offboarding templates.
const CATEGORIES: DocCategory[] = [
  "identity", "employment", "education", "financial", "bgv", "nda", "asset", "misc", "exit",
];
const KINDS: OnboardingKind[] = ["onboarding", "offboarding"];

export default function OnboardingTemplatesPage() {
  useRequirePermission("settings", "view", "team");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<OnboardingDocTemplate | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["onb-templates", true],
    queryFn: () => onboardingApi.listTemplates(true),
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["onb-templates"] }); }

  async function seed() {
    const r = await onboardingApi.seedDefaults();
    message.success(`Seeded ${r.inserted} default templates`);
    refetch();
  }

  return (
    <div className={PAGE_SHELL}>
      <div className="flex flex-wrap items-center justify-end gap-2 mb-4">
        <Button icon={<ThunderboltOutlined />} onClick={seed}>Seed defaults</Button>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>New template</Button>
      </div>

      <Card>
        <Table<OnboardingDocTemplate>
          rowKey="id"
          loading={isLoading}
          dataSource={data || []}
          pagination={false} size="middle"
          onRow={(t) => ({ onClick: () => setEditing(t), style: { cursor: "pointer" } })}
          columns={[
            { title: "Order", dataIndex: "order", width: 70 },
            { title: "Kind", dataIndex: "kind", width: 110, render: (k) => <span className="text-ink-2">{k}</span> },
            { title: "Code", dataIndex: "code", width: 140, render: (c) => <span className="font-mono text-xs">{c}</span> },
            { title: "Name", dataIndex: "name" },
            { title: "Category", dataIndex: "category", width: 110, render: (c) => c ? <span className="text-ink-2">{c}</span> : "—" },
            { title: "Required", dataIndex: "required", width: 90, render: (r) => r ? "Yes" : "No" },
            { title: "Multi", dataIndex: "multi_file", width: 70, render: (m) => m ? "✓" : "" },
            { title: "Who uploads", width: 150, render: (_, t) =>
              <span className="text-ink-2">
                {t.inapp_signable ? "In-app sign" : t.hr_uploaded ? "HR" : t.outbound ? "Outbound" : "Candidate"}
              </span>
            },
            { title: "Active", dataIndex: "active", width: 80, render: (a) => a ? "Yes" : <span className="text-ink-3">Off</span> },
          ]}
        />
      </Card>

      <TemplateFormModal
        open={creating || !!editing}
        record={editing}
        onClose={() => { setCreating(false); setEditing(null); }}
        onSaved={() => { refetch(); message.success("Saved"); }}
      />
    </div>
  );
}

function TemplateFormModal({
  open, record, onClose, onSaved,
}: { open: boolean; record: OnboardingDocTemplate | null; onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      const body: Record<string, unknown> = { ...v };
      if (typeof body.allowed_mime_types === "string") {
        body.allowed_mime_types = (body.allowed_mime_types as string)
          .split(",").map((s) => s.trim()).filter(Boolean);
      }
      if (record) await onboardingApi.updateTemplate(record.id, body);
      else await onboardingApi.createTemplate(body);
      onSaved();
      onClose();
      form.resetFields();
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onCancel={onClose} onOk={submit} confirmLoading={submitting}
      title={record ? `Edit ${record.name}` : "New template"} width={620} destroyOnHidden>
      <Form form={form} layout="vertical"
        initialValues={record ? {
          ...record,
          allowed_mime_types: (record.allowed_mime_types || []).join(", "),
        } : {
          kind: "onboarding",
          required: true, multi_file: false,
          hr_uploaded: false, outbound: false,
          inapp_signable: false,
          active: true, order: 100,
        }}>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="code" label="Code" rules={[{ required: true }]}><Input disabled={!!record} /></Form.Item>
          <Form.Item name="name" label="Name" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="kind" label="Kind" rules={[{ required: true }]}>
            <Select options={KINDS.map((k) => ({ value: k, label: k }))} />
          </Form.Item>
          <Form.Item name="category" label="Category">
            <Select allowClear options={CATEGORIES.map((c) => ({ value: c, label: c }))} />
          </Form.Item>
          <Form.Item name="order" label="Order"><InputNumber min={0} className="w-full" /></Form.Item>
          <Form.Item name="required" label="Required" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="multi_file" label="Multi-file" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="hr_uploaded" label="HR uploads" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="outbound" label="Outbound (HR shares, candidate signs)" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="inapp_signable" label="In-app sign (signature pad)" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="max_size_mb" label="Max size (MB)"><InputNumber min={1} max={200} className="w-full" /></Form.Item>
          <Form.Item name="active" label="Active" valuePropName="checked"><Switch /></Form.Item>
        </div>
        <Form.Item name="signing_template_s3_key" label="Signing template S3 key"
          extra="Only used when 'In-app sign' is on. Path to the unsigned PDF in S3 (e.g. legal/templates/nda.pdf).">
          <Input placeholder="legal/templates/your_template.pdf" />
        </Form.Item>
        <Form.Item name="description" label="Description"><Input.TextArea rows={2} /></Form.Item>
        <Form.Item name="allowed_mime_types" label="Allowed MIME types"
          extra="Comma-separated, e.g. application/pdf, image/jpeg. Leave blank to allow any.">
          <Input />
        </Form.Item>
      </Form>
    </Modal>
  );
}
