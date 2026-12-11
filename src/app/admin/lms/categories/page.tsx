"use client";

/** Admin: manage LMS categories (hierarchical). */
import { useMemo, useState } from "react";
import { Card, Button, Modal, Form, Input, Select, App, Tag, Table, Popconfirm, InputNumber, Switch } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lmsApi } from "@/lib/lms";
import { useRequirePermission } from "@/lib/permissions";
import type { LmsCategory } from "@/lib/types";

export default function CategoriesPage() {
  // Sidebar marks this as admin-only (roles: ["admin"]). Match that with
  // min_scope=all so only Administrator can reach it.
  useRequirePermission("lms", "view", "all");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<LmsCategory | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["lms-categories", true],
    queryFn: () => lmsApi.listCategories(true),
  });
  const byId = useMemo(() => new Map((data || []).map((c) => [c.id, c])), [data]);

  function refetch() { qc.invalidateQueries({ queryKey: ["lms-categories"] }); }

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold">LMS categories</h1>
          <p className="text-sm text-ink-2">Hierarchical (unbounded depth). Used to group courses.</p>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>New category</Button>
      </div>
      <Card>
        <Table<LmsCategory>
          rowKey="id" dataSource={data || []} pagination={false} loading={isLoading}
          onRow={(r) => ({ onClick: () => setEditing(r), style: { cursor: "pointer" } })}
          columns={[
            { title: "Name", dataIndex: "name" },
            { title: "Slug", dataIndex: "slug", render: (s) => <code className="text-xs">{s}</code> },
            { title: "Parent", dataIndex: "parent_id", render: (p) => p ? byId.get(p)?.name || p : "—" },
            { title: "Order", dataIndex: "order", width: 80 },
            { title: "Active", dataIndex: "active", width: 80, render: (a) => a ? <Tag color="green">on</Tag> : <Tag>off</Tag> },
          ]}
        />
      </Card>
      <CategoryModal
        open={creating || !!editing}
        record={editing}
        all={data || []}
        onClose={() => { setCreating(false); setEditing(null); }}
        onSaved={() => { refetch(); message.success("Saved"); }}
      />
    </div>
  );
}

function CategoryModal({ open, record, all, onClose, onSaved }: {
  open: boolean; record: LmsCategory | null; all: LmsCategory[];
  onClose: () => void; onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  async function submit() {
    try {
      const v = await form.validateFields();
      if (record) await lmsApi.updateCategory(record.id, v);
      else await lmsApi.createCategory(v);
      onSaved();
      onClose();
      form.resetFields();
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    }
  }
  return (
    <Modal open={open} title={record ? `Edit ${record.name}` : "New category"} onCancel={onClose} onOk={submit} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={record || { active: true, order: 0 }}>
        <Form.Item name="name" label="Name" rules={[{ required: true }]}><Input /></Form.Item>
        <Form.Item name="slug" label="Slug" rules={[{ required: true }]}><Input /></Form.Item>
        <Form.Item name="parent_id" label="Parent (optional)">
          <Select allowClear options={all.filter((c) => c.id !== record?.id).map((c) => ({ value: c.id, label: c.name }))} />
        </Form.Item>
        <Form.Item name="order" label="Order"><InputNumber min={0} className="w-full" /></Form.Item>
        <Form.Item name="active" label="Active" valuePropName="checked"><Switch /></Form.Item>
        <Form.Item name="description" label="Description"><Input.TextArea rows={2} /></Form.Item>
      </Form>
    </Modal>
  );
}
