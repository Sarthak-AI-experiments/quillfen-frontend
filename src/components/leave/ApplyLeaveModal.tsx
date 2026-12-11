"use client";

/** Apply-for-leave modal, shared between My Leave and the timesheet Today
 *  composer (the composer's only absence path is an application — notes
 *  cannot grant leave). Order follows how people think (audit 2026-09-19):
 *  dates first, half-day only when it is a single day, then the type with its
 *  balance beside it, and who will decide — before the note and files. The
 *  live preview shows sandwich days and any loss of pay before submit. */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, App, Button, DatePicker, Form, Input, Modal, Select, Switch, Upload } from "antd";
import { UploadOutlined } from "@ant-design/icons";
import dayjs, { Dayjs } from "dayjs";

import { api } from "@/lib/api";
import { leaveApi } from "@/lib/leave";
import type { LeaveAttachment } from "@/lib/types";

export function ApplyLeaveModal({ open, onClose, onApplied, initialDate }: { open: boolean; onClose: () => void; onApplied: () => void; initialDate?: Dayjs }) {
  const { data: types } = useQuery({ queryKey: ["leave-types"], queryFn: () => leaveApi.listTypes(), enabled: open });
  const year = new Date().getFullYear();
  const { data: balances } = useQuery({ queryKey: ["my-balances", year], queryFn: () => leaveApi.myBalances(year), enabled: open });
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [attachments, setAttachments] = useState<LeaveAttachment[]>([]);
  const halfDay = Form.useWatch("half_day", form);
  const watchType = Form.useWatch("leave_type_id", form);
  const watchRange = Form.useWatch("date_range", form);
  const singleDay = !!watchRange?.[0] && !!watchRange?.[1] && dayjs(watchRange[0]).isSame(watchRange[1], "day");
  const half = singleDay && !!halfDay;

  const previewArgs = useMemo(() => {
    if (!watchType || !watchRange?.[0] || !watchRange?.[1]) return null;
    return { leave_type_id: watchType as string, start_date: watchRange[0].format("YYYY-MM-DD"), end_date: watchRange[1].format("YYYY-MM-DD"), half_day: half };
  }, [watchType, watchRange, half]);
  const preview = useQuery({ queryKey: ["leave-preview", previewArgs], queryFn: () => leaveApi.preview(previewArgs!), enabled: !!previewArgs && open, staleTime: 30_000 });
  const balanceOf = (typeId: string) => (balances || []).find((b) => b.leave_type_id === typeId);

  async function submit() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      const [start, end] = v.date_range as [Dayjs, Dayjs];
      await leaveApi.apply({
        leave_type_id: v.leave_type_id, start_date: start.format("YYYY-MM-DD"), end_date: (half ? start : end).format("YYYY-MM-DD"),
        half_day: half, half_day_slot: half ? v.half_day_slot : undefined, note: v.note, attachments,
      });
      message.success("Submitted — your approver has it");
      form.resetFields(); setAttachments([]); onApplied();
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    } finally { setSubmitting(false); }
  }

  async function uploadFile(file: File): Promise<LeaveAttachment | null> {
    const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>("/uploads/presign", { filename: file.name, content_type: file.type });
    const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
    if (!r.ok) return null;
    return { s3_key: presign.s3_key, filename: file.name, content_type: file.type, size: file.size };
  }

  const typeOptions = (types || []).map((t) => {
    const b = balanceOf(t.id);
    const quota = (t.default_annual_quota || 0) > 0;
    const hint = b && quota ? `${b.available} of ${b.entitled + b.carried_forward} left` : t.kind === "wfh" ? "no limit" : t.paid ? "earned, not granted" : "no quota";
    return { value: t.id, label: <span className="flex items-center justify-between gap-3"><span>{t.name}</span><span className="text-ink-3 text-[12px]">{hint}</span></span>, plain: t.name };
  });

  return (
    <Modal title="Apply for leave" open={open} onCancel={onClose} onOk={submit} confirmLoading={submitting} okText="Submit" width={520}>
      <Form form={form} layout="vertical" preserve={false} initialValues={{ half_day: false, date_range: initialDate ? [initialDate, initialDate] : undefined }}>
        <Form.Item name="date_range" label="Dates" rules={[{ required: true, message: "Pick the day or days" }]} extra={singleDay ? undefined : "Pick one day for a half-day option."}>
          <DatePicker.RangePicker className="w-full" allowEmpty={[false, false]} />
        </Form.Item>
        {singleDay && (
          <div className="grid grid-cols-2 gap-3">
            <Form.Item name="half_day" label="Half day" valuePropName="checked" className="!mb-3"><Switch /></Form.Item>
            {half && <Form.Item name="half_day_slot" label="Which half" rules={[{ required: true, message: "Pick a half" }]} className="!mb-3" initialValue="first">
              <Select options={[{ value: "first", label: "First half" }, { value: "second", label: "Second half" }]} /></Form.Item>}
          </div>
        )}
        <Form.Item name="leave_type_id" label="Leave type" rules={[{ required: true, message: "Pick a type" }]}>
          <Select placeholder="Select" options={typeOptions} optionLabelProp="plain" />
        </Form.Item>
        {preview.data && previewArgs && (
          <div className="mb-4">
            <Alert type={preview.data.lop_projection > 0 ? "warning" : "info"} showIcon
              message={<span>
                This request costs <b>{preview.data.total_days}</b> day{preview.data.total_days === 1 ? "" : "s"}
                {preview.data.sandwich_days > 0 && <> — {preview.data.base_days} working + {preview.data.sandwich_days} sandwiched weekend/holiday</>}
                {preview.data.available !== null && <> · {Math.max(preview.data.available, 0)} available</>}
                {preview.data.lop_projection > 0 && <> · <b>{preview.data.lop_projection} unpaid (LOP)</b></>}
                {preview.data.approver_name && <span className="block text-[12px] text-ink-2 mt-0.5">Goes to <b>{preview.data.approver_name}</b> for approval.</span>}
              </span>}
              description={preview.data.messages.length > 0 ? <ul className="list-disc pl-4 mb-0 text-[12px]">{preview.data.messages.map((m, i) => <li key={i}>{m}</li>)}</ul> : undefined} />
          </div>
        )}
        <Form.Item name="note" label="Reason / note"><Input.TextArea rows={3} placeholder="Tell your approver what's up" /></Form.Item>
        <Form.Item label="Attachments">
          <Upload multiple beforeUpload={async (file) => { const a = await uploadFile(file); if (a) setAttachments((prev) => [...prev, a]); return false; }}
            onRemove={(f) => { setAttachments((prev) => prev.filter((a) => a.filename !== f.name)); }}
            fileList={attachments.map((a, i) => ({ uid: String(i), name: a.filename, status: "done" as const }))}>
            <Button icon={<UploadOutlined />}>Add file</Button>
          </Upload>
        </Form.Item>
      </Form>
    </Modal>
  );
}
