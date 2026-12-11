"use client";

import { useCallback, useEffect, useState } from "react";
import { Drawer, Form, Input, Select, App, Tabs, Checkbox, DatePicker, InputNumber, Button, Space, Modal } from "antd";
import dayjs from "dayjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useDebouncedSave } from "@/hooks/useDebouncedSave";
import { SaveIndicator } from "@/components/SaveIndicator";
import { DocumentsTab } from "./DocumentsTab";
import { EngagementsTab } from "./EngagementsTab";
import { InterviewsTab } from "./InterviewsTab";
import { OffersTab } from "@/components/offers/OffersTab";
import { TasksTab } from "./TasksTab";
import { ActivityTab } from "./ActivityTab";
import { EmailsTab } from "./EmailsTab";
import { MeetingsTab } from "./MeetingsTab";
import type { Candidate, Company, CustomFieldDefinition } from "@/lib/types";
import type { FormInstance } from "antd";
import { Upload } from "antd";
import { UploadOutlined, DownloadOutlined } from "@ant-design/icons";
import { uploadCandidateResume, downloadDocument } from "@/lib/candidates";
import { Loading } from "@/components/ui";

const STATUS_OPTIONS = ["active", "on_hold", "placed", "rejected", "withdrawn"];

interface Props {
  candidateId: string | null;
  defs: CustomFieldDefinition[];
  onClose: () => void;
  onCreated?: (row: Candidate) => void;
}

export const CANDIDATE_NEW = "__new__";

export function CandidateDrawer({ candidateId, defs, onClose, onCreated }: Props) {
  const { message } = App.useApp();
  const isNew = candidateId === CANDIDATE_NEW;
  const [cand, setCand] = useState<Candidate | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [hiring, setHiring] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [form] = Form.useForm();

  useEffect(() => {
    if (!candidateId) { setCand(null); return; }
    if (isNew) {
      setCand(null);
      form.resetFields();
      form.setFieldsValue({ status: "active" });
      return;
    }
    setLoading(true);
    api.get<Candidate>(`/candidates/${candidateId}`)
      .then((c) => { setCand(c); form.setFieldsValue(toFormValues(c, defs)); })
      .catch(() => message.error("Failed to load"))
      .finally(() => setLoading(false));
  }, [candidateId, isNew, defs, form, message]);

  const doSave = useCallback(async (payload: Record<string, unknown>) => {
    if (!candidateId || isNew) return;
    await api.patch(`/candidates/${candidateId}`, payload);
  }, [candidateId, isNew]);

  const { status, error, lastSavedAt, schedule, flush } =
    useDebouncedSave<Record<string, unknown>>(doSave);

  function onValuesChange() {
    if (isNew) return;
    form.validateFields(["full_name"])
      .then(() => {
        const values = form.getFieldsValue(true);
        schedule(fromFormValues(values, defs));
      })
      .catch(() => {});
  }

  function handleClose() { if (!isNew) void flush(); onClose(); }

  async function handleCreate() {
    try {
      const values = await form.validateFields();
      setCreating(true);
      const row = await api.post<Candidate>("/candidates", fromFormValues(values, defs));
      message.success("Created");
      onCreated?.(row);
      onClose();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || "Create failed");
    } finally {
      setCreating(false);
    }
  }

  const active = defs.filter((d) => !d.archived).sort((a, b) => a.order - b.order);

  async function reloadCand() {
    if (!candidateId || isNew) return;
    const c = await api.get<Candidate>(`/candidates/${candidateId}`);
    setCand(c);
    form.setFieldsValue(toFormValues(c, defs));
  }

  return (
    <>
    <Drawer
      open={!!candidateId}
      onClose={handleClose}
      title={
        <div className="flex items-center gap-3">
          <span>{isNew ? "New Candidate" : (cand?.full_name || "Candidate")}</span>
          {!isNew && <SaveIndicator status={status} error={error} lastSavedAt={lastSavedAt} />}
        </div>
      }
      width={600}
      destroyOnClose
      extra={isNew ? (
        <Space>
          <Button onClick={handleClose}>Cancel</Button>
          <Button type="primary" loading={creating} onClick={handleCreate}>Create</Button>
        </Space>
      ) : (
        cand && cand.status !== "placed" && cand.status !== "rejected" ? (
          <Space>
            <Button danger onClick={() => setRejecting(true)}>Reject</Button>
            <Button type="primary" onClick={() => setHiring(true)}>Hire</Button>
          </Space>
        ) : undefined
      )}
    >
      {loading && !cand ? <Loading /> : (
        <Tabs items={[
          {
            key: "details",
            label: "Details",
            children: (
              <Form form={form} layout="vertical" onValuesChange={onValuesChange}>
                <Form.Item name="full_name" label="Name" rules={[{ required: true }]}><Input /></Form.Item>
                <Form.Item name="primary_email" label="Email"><Input /></Form.Item>
                <Form.Item name="primary_phone" label="Phone"><Input /></Form.Item>
                <Form.Item name="current_title" label="Current title"><Input /></Form.Item>
                <Form.Item name="current_company" label="Current company"><Input /></Form.Item>
                <Form.Item name="location" label="Location"><Input /></Form.Item>
                <Form.Item name="status" label="Status">
                  <Select options={STATUS_OPTIONS.map((s) => ({ value: s, label: s }))} />
                </Form.Item>
                <Form.Item name="candidate_type" label="Type">
                  <Select
                    allowClear
                    placeholder="Unclassified"
                    options={[
                      { value: "V", label: "V — Vendor" },
                      { value: "MR", label: "MR — Managed Resource" },
                    ]}
                  />
                </Form.Item>
                <CandidateVendorField
                  form={form}
                  onPicked={(vid) => {
                    if (!isNew && candidateId) {
                      void api.patch(`/candidates/${candidateId}`, { vendor_company_id: vid });
                    }
                  }}
                />
                <Form.Item name="source" label="Source"><Input /></Form.Item>
                <Form.Item name="notes" label="Notes"><Input.TextArea rows={3} /></Form.Item>
                {!isNew && candidateId && (
                  <Form.Item label="Resume">
                    <CandidateResumeField
                      candidateId={candidateId}
                      resumeDocId={cand?.resume_document_id ?? null}
                      onUploaded={() => void reloadCand()}
                    />
                  </Form.Item>
                )}
                {active.map((def) => <FieldFor key={def.id} def={def} />)}
              </Form>
            ),
          },
          {
            key: "engagements", label: "Engagements", disabled: isNew,
            children: candidateId && !isNew ? <EngagementsTab candidateId={candidateId} /> : null,
          },
          {
            key: "interviews", label: "Interviews", disabled: isNew,
            children: candidateId && !isNew ? <InterviewsTab candidateId={candidateId} /> : null,
          },
          {
            key: "offers", label: "Offers", disabled: isNew,
            children: candidateId && !isNew ? <OffersTab candidateId={candidateId} /> : null,
          },
          {
            key: "tasks", label: "Tasks", disabled: isNew,
            children: candidateId && !isNew ? <TasksTab entityType="candidate" entityId={candidateId} /> : null,
          },
          {
            key: "emails", label: "Emails", disabled: isNew,
            children: candidateId && !isNew ? <EmailsTab entityType="candidate" entityId={candidateId} primaryEmail={cand?.primary_email} /> : null,
          },
          {
            key: "meetings", label: "Meetings", disabled: isNew,
            children: candidateId && !isNew ? <MeetingsTab entityType="candidate" entityId={candidateId} /> : null,
          },
          {
            key: "documents", label: "Documents", disabled: isNew,
            children: candidateId && !isNew ? <DocumentsTab entityType="candidate" entityId={candidateId} /> : null,
          },
          {
            key: "activity", label: "Activity", disabled: isNew,
            children: candidateId && !isNew ? <ActivityTab entityType="candidate" entityId={candidateId} /> : null,
          },
        ]} />
      )}
    </Drawer>

      {cand && (
        <HireModal
          open={hiring}
          candidate={cand}
          onClose={() => setHiring(false)}
          onDone={() => { setHiring(false); void reloadCand(); }}
        />
      )}
      {cand && (
        <RejectModal
          open={rejecting}
          candidate={cand}
          onClose={() => setRejecting(false)}
          onDone={() => { setRejecting(false); void reloadCand(); }}
        />
      )}
    </>
  );
}

function HireModal({
  open, candidate, onClose, onDone,
}: { open: boolean; candidate: Candidate; onClose: () => void; onDone: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  async function onOk() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      await api.post(`/candidates/${candidate.id}/hire`, {
        email: v.email || undefined,
        name: v.name || undefined,
        role_title: v.role_title || undefined,
        department: v.department || undefined,
        send_invite: v.send_invite ?? true,
      });
      message.success("Onboarding started");
      onDone();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || e?.message || "Failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Hire → start onboarding"
      onCancel={onClose}
      onOk={onOk}
      confirmLoading={submitting}
      okText="Hire & onboard"
      destroyOnClose
    >
      <p className="text-sm text-ink-2 mb-3">
        Creates a person + onboarding record (offer letter + document checklist).
      </p>
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          email: candidate.primary_email,
          name: candidate.full_name,
          role_title: candidate.current_title,
          send_invite: true,
        }}
      >
        <Form.Item name="email" label="Work email" rules={[{ required: true, message: "Email required" }]}>
          <Input />
        </Form.Item>
        <Form.Item name="name" label="Name"><Input /></Form.Item>
        <Form.Item name="role_title" label="Role title"><Input /></Form.Item>
        <Form.Item name="department" label="Department"><Input /></Form.Item>
        <Form.Item name="send_invite" label="Send onboarding invite email" valuePropName="checked">
          <Checkbox />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function RejectModal({
  open, candidate, onClose, onDone,
}: { open: boolean; candidate: Candidate; onClose: () => void; onDone: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  async function onOk() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      await api.post(`/candidates/${candidate.id}/reject`, {
        reason: v.reason || undefined,
        send_email: v.send_email ?? false,
        add_to_talent_pool: v.add_to_talent_pool ?? true,
      });
      message.success("Candidate rejected");
      onDone();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || e?.message || "Failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Reject candidate"
      onCancel={onClose}
      onOk={onOk}
      confirmLoading={submitting}
      okText="Reject"
      okButtonProps={{ danger: true }}
      destroyOnClose
    >
      <Form form={form} layout="vertical" initialValues={{ add_to_talent_pool: true, send_email: false }}>
        <Form.Item name="reason" label="Reason (internal)">
          <Input.TextArea rows={3} maxLength={500} placeholder="Why are they being rejected?" />
        </Form.Item>
        <Form.Item name="send_email" label="Send polite rejection email to candidate" valuePropName="checked">
          <Checkbox />
        </Form.Item>
        <Form.Item name="add_to_talent_pool" label="Keep in talent pool for future roles" valuePropName="checked">
          <Checkbox />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function FieldFor({ def }: { def: CustomFieldDefinition }) {
  const name = ["custom", def.id];
  const label = def.label;
  switch (def.type) {
    case "long_text": return <Form.Item name={name} label={label}><Input.TextArea rows={4} /></Form.Item>;
    case "number": case "currency":
      return <Form.Item name={name} label={label}><InputNumber className="w-full" /></Form.Item>;
    case "checkbox":
      return <Form.Item name={name} label={label} valuePropName="checked"><Checkbox /></Form.Item>;
    case "date":
      return <Form.Item name={name} label={label}><DatePicker className="w-full" /></Form.Item>;
    case "datetime":
      return <Form.Item name={name} label={label}><DatePicker showTime className="w-full" /></Form.Item>;
    case "single_select":
      return <Form.Item name={name} label={label}>
        <Select allowClear options={(def.options || []).map((o) => ({ value: o, label: o }))} />
      </Form.Item>;
    case "multi_select":
      return <Form.Item name={name} label={label}>
        <Select mode="multiple" options={(def.options || []).map((o) => ({ value: o, label: o }))} />
      </Form.Item>;
    default: return <Form.Item name={name} label={label}><Input /></Form.Item>;
  }
}

function toFormValues(c: Candidate, defs: CustomFieldDefinition[]): Record<string, unknown> {
  const v: Record<string, unknown> = {
    full_name: c.full_name, primary_email: c.primary_email, primary_phone: c.primary_phone,
    current_title: c.current_title, current_company: c.current_company,
    location: c.location, status: c.status, candidate_type: c.candidate_type,
    vendor_company_id: c.vendor_company_id, source: c.source, notes: c.notes,
  };
  const cf = c.custom_fields || {};
  const custom: Record<string, unknown> = {};
  for (const def of defs) {
    const raw = cf[def.id];
    if (raw == null) { custom[def.id] = undefined; continue; }
    if (def.type === "date" || def.type === "datetime") custom[def.id] = dayjs(raw as string);
    else custom[def.id] = raw;
  }
  v.custom = custom;
  return v;
}

function fromFormValues(values: any, defs: CustomFieldDefinition[]) {
  const { custom, ...core } = values;
  const cfPatch: Record<string, unknown> = {};
  for (const def of defs) {
    const v = custom?.[def.id];
    if (v === undefined) continue;
    if (def.type === "date") cfPatch[def.id] = v ? (v as dayjs.Dayjs).format("YYYY-MM-DD") : null;
    else if (def.type === "datetime") cfPatch[def.id] = v ? (v as dayjs.Dayjs).toISOString() : null;
    else cfPatch[def.id] = v;
  }
  return { ...core, custom_fields: cfPatch };
}

/** Vendor picker shown for V-type candidates, with inline "create vendor". */
function CandidateVendorField({ form, onPicked }: { form: FormInstance; onPicked: (vendorId: string) => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const type = Form.useWatch("candidate_type", form);
  const [creating, setCreating] = useState(false);
  const [createForm] = Form.useForm();

  const { data: vendors } = useQuery({
    queryKey: ["vendors-for-candidate"],
    queryFn: () =>
      api.post<{ rows: Company[] }>("/companies/list", {
        company_type: "vendor",
        start_row: 0, end_row: 500, sort_model: [], filter_model: {},
      }).then((r) => r.rows),
    enabled: type === "V",
    staleTime: 60_000,
  });

  if (type !== "V") return null;

  async function createVendor() {
    try {
      const v = await createForm.validateFields();
      const row = await api.post<Company>("/companies", {
        company_type: "vendor",
        name: v.name,
        primary_email: v.primary_email || undefined,
        primary_phone: v.primary_phone || undefined,
        priority: v.priority || undefined,
      });
      await qc.invalidateQueries({ queryKey: ["vendors-for-candidate"] });
      form.setFieldValue("vendor_company_id", row.id);
      // setFieldValue doesn't fire the form's onValuesChange, so notify the
      // parent explicitly to persist the link on an existing candidate.
      onPicked(row.id);
      message.success(`Created vendor ${row.name}`);
      setCreating(false);
      createForm.resetFields();
    } catch (e: any) {
      if (e?.errorFields) return;
      message.error(e?.detail?.detail || e?.message || "Failed");
    }
  }

  return (
    <>
      <Form.Item name="vendor_company_id" label="Vendor">
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="Which vendor sourced this candidate?"
          options={(vendors || []).map((v) => ({ value: v.id, label: v.priority ? `${v.name} (${v.priority})` : v.name }))}
          popupRender={(menu) => (
            <>
              {menu}
              <div className="border-t mt-1 pt-1">
                <Button type="link" size="small" onClick={() => setCreating(true)}>+ New vendor</Button>
              </div>
            </>
          )}
        />
      </Form.Item>

      <Modal
        open={creating}
        title="New vendor"
        onCancel={() => setCreating(false)}
        onOk={createVendor}
        okText="Create vendor"
        destroyOnClose
      >
        <Form form={createForm} layout="vertical">
          <Form.Item name="name" label="Company name" rules={[{ required: true }]}><Input /></Form.Item>
          <div className="grid grid-cols-2 gap-3">
            <Form.Item name="priority" label="Priority">
              <Select allowClear options={[
                { value: "A", label: "A" }, { value: "B", label: "B" }, { value: "C", label: "C" },
              ]} />
            </Form.Item>
            <Form.Item name="primary_phone" label="Phone"><Input /></Form.Item>
          </div>
          <Form.Item name="primary_email" label="Email"><Input /></Form.Item>
          <p className="text-xs text-ink-3">Add full vendor details (SPOC, L1–L3) later from Vendors.</p>
        </Form>
      </Modal>
    </>
  );
}

function CandidateResumeField({
  candidateId, resumeDocId, onUploaded,
}: { candidateId: string; resumeDocId: string | null; onUploaded: () => void }) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    try {
      await uploadCandidateResume(candidateId, file);
      message.success("Resume uploaded");
      onUploaded();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setBusy(false);
    }
    return false;
  }

  return (
    <div className="flex items-center gap-2">
      <Upload showUploadList={false} maxCount={1} accept=".pdf,.doc,.docx" beforeUpload={(f) => upload(f as unknown as File)}>
        <Button icon={<UploadOutlined />} loading={busy}>{resumeDocId ? "Replace resume" : "Upload resume"}</Button>
      </Upload>
      {resumeDocId && (
        <Button type="link" icon={<DownloadOutlined />} onClick={() => void downloadDocument(resumeDocId)}>
          View current
        </Button>
      )}
    </div>
  );
}
