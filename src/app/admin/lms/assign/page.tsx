"use client";

/** Admin / manager: bulk-assign a course to users. */
import { useState } from "react";
import { Card, Button, Form, Select, App, DatePicker, Alert } from "antd";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { lmsApi } from "@/lib/lms";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import type { UserRow } from "@/lib/types";

export default function AssignPage() {
  useRequirePermission("lms", "create", "team");
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  const { data: courses } = useQuery({
    queryKey: ["lms-published"],
    queryFn: () => lmsApi.listCourses({ visibility: "published" }),
  });
  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 5 * 60_000,
  });

  async function submit() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      const body: Parameters<typeof lmsApi.assign>[0] = {
        course_id: v.course_id,
        user_ids: v.user_ids,
      };
      if (v.due_date) body.due_date = (v.due_date as dayjs.Dayjs).format("YYYY-MM-DD");
      const r = await lmsApi.assign(body);
      message.success(`${r.created} assigned${r.skipped ? `, ${r.skipped} skipped` : ""}`);
      form.resetFields();
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    } finally {
      setSubmitting(false);
    }
  }

  const candidates = (users || []).filter((u) => u.active && u.profile_name !== "Candidate");

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto">
      <h1 className="text-xl md:text-2xl font-semibold mb-1">Assign course</h1>
      <p className="text-sm text-ink-2 mb-4">Pick a published course and the users to enroll.</p>
      <Card>
        <Form form={form} layout="vertical">
          <Form.Item name="course_id" label="Course" rules={[{ required: true }]}>
            <Select showSearch optionFilterProp="label"
              options={(courses || []).map((c) => ({ value: c.id, label: `${c.code} • ${c.title}` }))} />
          </Form.Item>
          <Form.Item name="user_ids" label="Users" rules={[{ required: true }]}>
            <Select mode="multiple" showSearch optionFilterProp="label"
              options={candidates.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))} />
          </Form.Item>
          <Form.Item name="due_date" label="Due date (optional)"><DatePicker className="w-full" /></Form.Item>
          <Button type="primary" loading={submitting} onClick={submit}>Assign</Button>
        </Form>
        <Alert className="mt-3" type="info" showIcon
          message="Already-enrolled users are silently skipped." />
      </Card>
    </div>
  );
}
