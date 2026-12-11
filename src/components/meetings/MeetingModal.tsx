"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Modal, Form, Input, DatePicker, Select, App, Button, Tag, Popconfirm, Space, Divider,
} from "antd";
import {
  VideoCameraOutlined, CalendarOutlined, EditOutlined, DeleteOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { usePermissions } from "@/lib/permissions";
import type { Meeting, UserRow } from "@/lib/types";

type Mode = "view" | "edit" | "create";

interface Props {
  open: boolean;
  mode: Mode;
  meeting?: Meeting | null;            // required for view/edit
  initialRange?: [dayjs.Dayjs, dayjs.Dayjs] | null;  // for create from calendar slot
  onClose: () => void;
  onSaved?: () => void;
  onDeleted?: () => void;
}

export function MeetingModal({
  open, mode: initialMode, meeting, initialRange, onClose, onSaved, onDeleted,
}: Props) {
  const { message } = App.useApp();
  const { can } = usePermissions();
  const [form] = Form.useForm();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => { setMode(initialMode); }, [initialMode, open]);

  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
    enabled: open,
  });
  const userById = useMemo(
    () => new Map((users || []).map((u) => [u.id, u])),
    [users],
  );

  // Reset form whenever the underlying record or mode changes.
  useEffect(() => {
    if (!open) return;
    if (mode === "create") {
      form.setFieldsValue({
        title: "",
        range: initialRange || [dayjs().add(1, "hour").startOf("hour"), dayjs().add(2, "hour").startOf("hour")],
        location: "",
        description: "",
        attendee_user_ids: [],
        attendee_emails: "",
        notes: "",
      });
    } else if (meeting) {
      form.setFieldsValue({
        title: meeting.title,
        range: [dayjs(meeting.start_at), dayjs(meeting.end_at)],
        location: meeting.location || "",
        description: meeting.description || "",
        attendee_user_ids: meeting.attendee_user_ids || [],
        attendee_emails: (meeting.attendee_emails || []).join(", "),
        notes: meeting.notes || "",
      });
    }
  }, [open, mode, meeting, initialRange, form]);

  async function onSave() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      const [start, end] = v.range as [dayjs.Dayjs, dayjs.Dayjs];
      const externalEmails = v.attendee_emails
        ? (v.attendee_emails as string).split(",").map((s) => s.trim()).filter(Boolean)
        : null;
      const body = {
        title: v.title,
        description: v.description || null,
        location: v.location || null,
        start_at: start.toISOString(),
        end_at: end.toISOString(),
        attendee_user_ids: v.attendee_user_ids?.length ? v.attendee_user_ids : null,
        attendee_emails: externalEmails,
        notes: v.notes || null,
      };
      if (mode === "create") {
        await api.post("/meetings", body);
        message.success("Meeting scheduled");
      } else if (meeting) {
        await api.patch(`/meetings/${meeting.id}`, body);
        message.success("Meeting updated");
      }
      onSaved?.();
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || e?.message || "Failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function onDelete() {
    if (!meeting) return;
    try {
      await api.delete(`/meetings/${meeting.id}`);
      message.success("Meeting cancelled");
      onDeleted?.();
      onClose();
    } catch (e: any) {
      message.error(e?.detail?.detail || "Failed");
    }
  }

  const isView = mode === "view";
  const canEdit = !!meeting && !meeting.is_external && can("meetings", "edit", "own");
  const canDelete = !!meeting && !meeting.is_external && can("meetings", "delete", "own");

  const title = mode === "create" ? "New meeting" : (meeting?.title || "Meeting");

  return (
    <Modal
      open={open}
      title={null}
      width={620}
      onCancel={onClose}
      footer={null}
      destroyOnClose
    >
      {/* Custom header for view mode (Google-Calendar-popover style) */}
      {isView && meeting ? (
        <div className="mb-4">
          <h2 className="text-lg font-semibold leading-tight">{meeting.title}</h2>
          <div className="text-sm text-ink-2 mt-1">
            {dayjs(meeting.start_at).format("ddd, MMM D · h:mm A")} – {dayjs(meeting.end_at).format("h:mm A")}
          </div>
          {meeting.is_external ? <Tag className="mt-2" color="orange">External (synced from Google)</Tag> : null}
          {meeting.status === "cancelled" ? <Tag className="mt-2" color="red">Cancelled</Tag> : null}

          <div className="mt-4 space-y-2">
            {meeting.location ? (
              <div className="text-sm"><span className="text-ink-2">Where:</span> {meeting.location}</div>
            ) : null}
            {meeting.description ? (
              <div className="text-sm"><span className="text-ink-2">Description:</span> {meeting.description}</div>
            ) : null}
            {(meeting.attendee_user_ids?.length || meeting.attendee_emails?.length) ? (
              <div className="text-sm">
                <span className="text-ink-2">Attendees:</span>{" "}
                {(meeting.attendee_user_ids || []).map((id) => userById.get(id)?.name || id).join(", ")}
                {meeting.attendee_user_ids?.length && meeting.attendee_emails?.length ? ", " : ""}
                {(meeting.attendee_emails || []).join(", ")}
              </div>
            ) : null}
            {meeting.notes ? (
              <div className="text-sm"><span className="text-ink-2">Notes:</span> {meeting.notes}</div>
            ) : null}
          </div>

          <Divider className="!my-4" />

          <Space wrap>
            {meeting.meet_link ? (
              <Button type="primary" icon={<VideoCameraOutlined />} href={meeting.meet_link} target="_blank">
                Join Meet
              </Button>
            ) : null}
            {meeting.gcal_html_link ? (
              <Button icon={<CalendarOutlined />} href={meeting.gcal_html_link} target="_blank">
                Open in Calendar
              </Button>
            ) : null}
            {canEdit ? (
              <Button icon={<EditOutlined />} onClick={() => setMode("edit")}>Edit</Button>
            ) : null}
            {canDelete && meeting.status !== "cancelled" ? (
              <Popconfirm title="Cancel this meeting?" onConfirm={onDelete} okText="Yes, cancel" cancelText="No">
                <Button danger icon={<DeleteOutlined />}>Cancel meeting</Button>
              </Popconfirm>
            ) : null}
          </Space>
        </div>
      ) : (
        <>
          <h2 className="text-lg font-semibold mb-4">{title}</h2>
          <Form form={form} layout="vertical" disabled={submitting}>
            <Form.Item name="title" label="Title" rules={[{ required: true }]}>
              <Input autoFocus />
            </Form.Item>
            <Form.Item name="range" label="When" rules={[{ required: true }]}>
              <DatePicker.RangePicker showTime className="w-full" />
            </Form.Item>
            <Form.Item name="location" label="Location">
              <Input placeholder="Office / video link" />
            </Form.Item>
            <Form.Item name="description" label="Description">
              <Input.TextArea rows={2} />
            </Form.Item>
            <Form.Item name="attendee_user_ids" label="Internal attendees">
              <Select
                mode="multiple" showSearch optionFilterProp="label"
                options={(users || []).map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))}
              />
            </Form.Item>
            <Form.Item name="attendee_emails" label="External emails (comma-separated)">
              <Input placeholder="alice@example.com, bob@example.com" />
            </Form.Item>
            <Form.Item name="notes" label="Notes">
              <Input.TextArea rows={2} />
            </Form.Item>
          </Form>
          <div className="flex justify-end gap-2 mt-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button type="primary" loading={submitting} onClick={onSave}>
              {mode === "create" ? "Schedule" : "Save changes"}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
