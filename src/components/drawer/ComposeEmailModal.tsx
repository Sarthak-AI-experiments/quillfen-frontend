"use client";

import { useState } from "react";
import { Modal, Form, Input, App, Upload, Button, Tag } from "antd";
import { PaperClipOutlined } from "@ant-design/icons";
import { api } from "@/lib/api";

interface Attachment { s3_key: string; name: string; content_type?: string; size_bytes?: number }

interface Props {
  open: boolean;
  defaultTo?: string | null;
  entityType?: "lead" | "company" | "candidate";
  entityId?: string;
  inReplyTo?: string;
  threadId?: string;
  defaultSubject?: string;
  onClose: () => void;
}

export function ComposeEmailModal({
  open, defaultTo, entityType, entityId, inReplyTo, threadId, defaultSubject, onClose,
}: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);

  async function uploadFile(file: File) {
    setUploading(true);
    try {
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/uploads/presign",
        { filename: file.name, content_type: file.type || undefined },
      );
      const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
      if (!r.ok) throw new Error(`Upload failed: ${r.status}`);
      setAttachments((prev) => [...prev, {
        s3_key: presign.s3_key,
        name: file.name,
        content_type: file.type || undefined,
        size_bytes: file.size,
      }]);
    } catch (e: any) { message.error(e?.detail?.detail || e?.message || "Upload failed"); }
    finally { setUploading(false); }
  }

  function close() {
    form.resetFields();
    setAttachments([]);
    onClose();
  }

  async function onOk() {
    try {
      const v = await form.validateFields();
      const to = (v.to as string).split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
      const invalid = to.filter((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
      if (invalid.length) {
        message.error(`Invalid email address: ${invalid.join(", ")}`);
        return;
      }
      // Confirm when sending to many recipients — easy to mis-paste a list.
      if (to.length > 5) {
        const ok = await new Promise<boolean>((resolve) => {
          Modal.confirm({
            title: `Send to ${to.length} recipients?`,
            content: (
              <div className="text-xs text-ink-2 max-h-40 overflow-auto">
                {to.map((e) => <div key={e}>{e}</div>)}
              </div>
            ),
            okText: "Send",
            onOk: () => resolve(true),
            onCancel: () => resolve(false),
          });
        });
        if (!ok) return;
      }
      await api.post("/messages/send", {
        to,
        subject: v.subject,
        body_text: v.body_text,
        in_reply_to: inReplyTo,
        thread_id: threadId,
        entity_type: entityType,
        entity_id: entityId,
        attachments: attachments.length ? attachments : undefined,
      });
      message.success("Sent");
      close();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.message || "Send failed");
    }
  }

  return (
    <Modal
      open={open}
      title={inReplyTo ? "Reply" : "Compose email"}
      width={640}
      onCancel={close}
      onOk={onOk}
      okText="Send"
      destroyOnClose
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{ to: defaultTo || "", subject: defaultSubject || "" }}
      >
        <Form.Item name="to" label="To (comma-separated)" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="subject" label="Subject" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="body_text" label="Message" rules={[{ required: true }]}>
          <Input.TextArea rows={10} autoFocus />
        </Form.Item>
        <Form.Item label="Attachments">
          <Upload
            beforeUpload={(f) => { uploadFile(f as File); return false; }}
            showUploadList={false}
            multiple
          >
            <Button icon={<PaperClipOutlined />} loading={uploading}>Attach file</Button>
          </Upload>
          <div className="mt-2 flex flex-wrap gap-2">
            {attachments.map((a) => (
              <Tag key={a.s3_key} closable onClose={() => setAttachments((p) => p.filter((x) => x.s3_key !== a.s3_key))}>
                {a.name}
              </Tag>
            ))}
          </div>
        </Form.Item>
      </Form>
    </Modal>
  );
}
