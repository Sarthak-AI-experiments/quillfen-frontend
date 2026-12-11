"use client";

import { Modal, Form, Input, DatePicker, Select, App } from "antd";
import dayjs from "dayjs";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { UserRow } from "@/lib/types";

interface Props {
  open: boolean;
  entityType?: "lead" | "company" | "candidate";
  entityId?: string;
  onClose: () => void;
}

export function NewMeetingModal({ open, entityType, entityId, onClose }: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm();

  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
  });

  async function onOk() {
    try {
      const v = await form.validateFields();
      const [start, end] = v.range as [dayjs.Dayjs, dayjs.Dayjs];
      const externalEmails = v.attendee_emails
        ? (v.attendee_emails as string).split(",").map((s) => s.trim()).filter(Boolean)
        : null;
      await api.post("/meetings", {
        title: v.title,
        description: v.description || null,
        location: v.location || null,
        start_at: start.toISOString(),
        end_at: end.toISOString(),
        attendee_user_ids: v.attendee_user_ids || null,
        attendee_emails: externalEmails,
        entity_type: entityType,
        entity_id: entityId,
        notes: v.notes || null,
      });
      message.success("Meeting scheduled");
      form.resetFields();
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || "Failed");
    }
  }

  return (
    <Modal open={open} title="New meeting" width={600} onCancel={onClose} onOk={onOk} destroyOnClose>
      <Form form={form} layout="vertical">
        <Form.Item name="title" label="Title" rules={[{ required: true }]}>
          <Input autoFocus />
        </Form.Item>
        <Form.Item name="range" label="When" rules={[{ required: true }]}>
          <DatePicker.RangePicker showTime className="w-full" />
        </Form.Item>
        <Form.Item name="location" label="Location"><Input placeholder="Office / video link" /></Form.Item>
        <Form.Item name="description" label="Description"><Input.TextArea rows={2} /></Form.Item>
        <Form.Item name="attendee_user_ids" label="Internal attendees">
          <Select
            mode="multiple" showSearch optionFilterProp="label"
            options={(users || []).map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))}
          />
        </Form.Item>
        <Form.Item name="attendee_emails" label="External emails (comma-separated)">
          <Input placeholder="alice@example.com, bob@example.com" />
        </Form.Item>
        <Form.Item name="notes" label="Notes"><Input.TextArea rows={2} /></Form.Item>
      </Form>
    </Modal>
  );
}
