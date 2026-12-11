"use client";

/** Admin LMS dashboard: course list + create. */
import { useState } from "react";
import { PAGE_SHELL } from "@/components/ui";
import { useRouter } from "next/navigation";
import {
  Card, Button, Modal, Form, Input, Select, App, Tag, Table, InputNumber, Switch, Empty,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lmsApi } from "@/lib/lms";
import { useRequirePermission, Can } from "@/lib/permissions";
import type { LmsCourse, CourseVisibility, LmsCategory } from "@/lib/types";

const VIS_COLORS: Record<string, string> = {
  draft: "default", published: "green", archived: "red",
};

export default function AdminLmsPage() {
  useRequirePermission("lms", "view", "team");
  const router = useRouter();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [visFilter, setVisFilter] = useState<CourseVisibility | undefined>();

  const { data, isLoading } = useQuery({
    queryKey: ["lms-courses", visFilter],
    queryFn: () => lmsApi.listCourses(visFilter ? { visibility: visFilter } : {}),
  });
  const { data: categories } = useQuery({
    queryKey: ["lms-categories"],
    queryFn: () => lmsApi.listCategories(),
    staleTime: 5 * 60_000,
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["lms-courses"] }); }

  return (
    <div className={PAGE_SHELL}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold">Learning</h1>
          <p className="text-sm text-ink-2">Author courses, manage modules and lessons.</p>
        </div>
        <Can module="lms" action="create"><Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>New course</Button></Can>
      </div>

      <div className="mb-3 flex gap-2 items-center">
        <Select
          allowClear placeholder="Filter visibility"
          style={{ width: 200 }}
          value={visFilter}
          onChange={(v) => setVisFilter(v as CourseVisibility | undefined)}
          options={[
            { value: "draft", label: "Draft" },
            { value: "published", label: "Published" },
            { value: "archived", label: "Archived" },
          ]}
        />
      </div>

      <Card>
        <Table<LmsCourse>
          rowKey="id"
          loading={isLoading}
          dataSource={data || []}
          pagination={false}
          onRow={(r) => ({ onClick: () => router.push(`/admin/lms/courses?id=${r.id}`), style: { cursor: "pointer" } })}
          columns={[
            { title: "Code", dataIndex: "code", width: 140, render: (c) => <span className="font-mono text-xs">{c}</span> },
            { title: "Title", dataIndex: "title" },
            { title: "Category", dataIndex: "category_id", render: (id) => (categories || []).find((c) => c.id === id)?.name || "—" },
            { title: "Difficulty", dataIndex: "difficulty", width: 110 },
            { title: "Visibility", dataIndex: "visibility", width: 110, render: (v) => <Tag color={VIS_COLORS[v]}>{v}</Tag> },
            { title: "Cert", dataIndex: "issues_certificate", width: 70, render: (b) => b ? "✓" : "" },
          ]}
        />
      </Card>

      <CreateCourseModal
        open={creating}
        onClose={() => setCreating(false)}
        categories={categories || []}
        onSaved={(c) => { setCreating(false); refetch(); router.push(`/admin/lms/courses?id=${c.id}`); }}
      />
    </div>
  );
}

function CreateCourseModal({
  open, onClose, onSaved, categories,
}: { open: boolean; onClose: () => void; onSaved: (c: LmsCourse) => void; categories: LmsCategory[] }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      const c = await lmsApi.createCourse(v);
      onSaved(c);
      form.resetFields();
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} title="New course" onCancel={onClose} onOk={submit} confirmLoading={submitting} destroyOnHidden width={560}>
      <Form form={form} layout="vertical" initialValues={{ pass_threshold_pct: 70, max_attempts: 3, cooldown_hours: 24 }}>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="code" label="Code" rules={[{ required: true }]}><Input placeholder="e.g. SEC-101" /></Form.Item>
          <Form.Item name="title" label="Title" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="category_id" label="Category">
            <Select allowClear options={categories.map((c) => ({ value: c.id, label: c.name }))} />
          </Form.Item>
          <Form.Item name="difficulty" label="Difficulty">
            <Select allowClear options={["beginner", "intermediate", "advanced"].map((d) => ({ value: d, label: d }))} />
          </Form.Item>
          <Form.Item name="estimated_minutes" label="Estimated minutes"><InputNumber min={0} className="w-full" /></Form.Item>
          <Form.Item name="pass_threshold_pct" label="Pass threshold %"><InputNumber min={0} max={100} className="w-full" /></Form.Item>
          <Form.Item name="max_attempts" label="Max attempts"><InputNumber min={1} max={20} className="w-full" /></Form.Item>
          <Form.Item name="cooldown_hours" label="Cooldown hours"><InputNumber min={0} className="w-full" /></Form.Item>
          <Form.Item name="issues_certificate" label="Issues certificate" valuePropName="checked"><Switch /></Form.Item>
        </div>
        <Form.Item name="description" label="Description"><Input.TextArea rows={3} /></Form.Item>
      </Form>
    </Modal>
  );
}
