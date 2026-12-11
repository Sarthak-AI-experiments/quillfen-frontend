"use client";

import { useCallback, useEffect, useState } from "react";
import { Drawer, Form, Input, Select, Checkbox, DatePicker, InputNumber, App, Tabs, Button, Space } from "antd";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { useDebouncedSave } from "@/hooks/useDebouncedSave";
import { SaveIndicator } from "@/components/SaveIndicator";
import { DocumentsTab } from "./DocumentsTab";
import { TasksTab } from "./TasksTab";
import { ActivityTab } from "./ActivityTab";
import { EmailsTab } from "./EmailsTab";
import { MeetingsTab } from "./MeetingsTab";
import { CommentThread } from "@/components/CommentThread";
import { ConversionsTab } from "./ConversionsTab";
import { LeadQualificationSection } from "./LeadQualificationSection";
import { OutreachSection } from "./OutreachSection";
import { DuplicateLeadModal, asLeadDuplicateConflict } from "./DuplicateLeadModal";
import { ConvertToOpportunityModal } from "@/components/pipeline/ConvertToOpportunityModal";
import { Can } from "@/lib/permissions";
import type { CustomFieldDefinition, Lead, LeadDuplicate } from "@/lib/types";
import { Loading } from "@/components/ui";

interface Props {
  leadId: string | null;
  defs: CustomFieldDefinition[];
  onClose: () => void;
  onSaved: () => void;
  onCreated?: (row: Lead) => void;
}

export const LEAD_NEW = "__new__";

export function LeadDrawer({ leadId, defs, onClose, onSaved, onCreated }: Props) {
  const { message } = App.useApp();
  const isNew = leadId === LEAD_NEW;
  const [lead, setLead] = useState<Lead | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();
  // Duplicate-409 handling on create.
  const [dupPayload, setDupPayload] = useState<Record<string, unknown> | null>(null);
  const [dups, setDups] = useState<LeadDuplicate[]>([]);
  // Convert-to-opportunity (offered when a lead is MEETING_SCHEDULED).
  const [converting, setConverting] = useState(false);

  // Reload the loaded lead in place (after qualification/transition/merge).
  const reloadLead = useCallback(() => {
    if (!leadId || isNew) return;
    api.get<Lead>(`/leads/${leadId}`).then(setLead).catch(() => {});
  }, [leadId, isNew]);

  useEffect(() => {
    if (!leadId) { setLead(null); return; }
    if (isNew) {
      setLead(null);
      form.resetFields();
      // No state init — backend defaults new leads to NEW.
      return;
    }
    setLoading(true);
    api.get<Lead>(`/leads/${leadId}`)
      .then((l) => {
        setLead(l);
        form.setFieldsValue(toFormValues(l, defs));
      })
      .catch(() => message.error("Failed to load lead"))
      .finally(() => setLoading(false));
  }, [leadId, isNew, defs, form, message]);

  const doSave = useCallback(async (payload: Record<string, unknown>) => {
    if (!leadId || isNew) return;
    await api.patch(`/leads/${leadId}`, payload);
    onSaved();
  }, [leadId, isNew, onSaved]);

  const { status, error, lastSavedAt, schedule, flush } =
    useDebouncedSave<Record<string, unknown>>(doSave);

  function onValuesChange() {
    if (isNew) return;
    form.validateFields(["full_name"])
      .then(() => {
        const values = form.getFieldsValue(true);
        schedule(fromFormValues(values, defs));
      })
      .catch(() => { /* leave status as 'dirty' until valid */ });
  }

  function handleClose() {
    if (!isNew) void flush();
    onClose();
  }

  async function handleCreate() {
    let payload: Record<string, unknown>;
    try {
      const values = await form.validateFields();
      payload = fromFormValues(values, defs);
    } catch {
      return; // validation errors already shown on the form
    }
    setCreating(true);
    try {
      const row = await api.post<Lead>("/leads", payload);
      message.success("Created");
      onCreated?.(row);
      onClose();
    } catch (e: unknown) {
      const conflict = asLeadDuplicateConflict(e);
      if (conflict) {
        setDupPayload(payload);
        setDups(conflict.duplicates);
        return;
      }
      message.error((e as { detail?: { detail?: string } })?.detail?.detail || "Create failed");
    } finally {
      setCreating(false);
    }
  }

  const active = defs.filter((d) => !d.archived).sort((a, b) => a.order - b.order);

  return (
    <Drawer
      open={!!leadId}
      onClose={handleClose}
      title={
        <div className="flex items-center gap-3">
          <span>{isNew ? "New Lead" : (lead?.full_name || "Lead")}</span>
          {!isNew && <SaveIndicator status={status} error={error} lastSavedAt={lastSavedAt} />}
        </div>
      }
      width={520}
      destroyOnClose
      extra={isNew ? (
        <Space>
          <Button onClick={handleClose}>Cancel</Button>
          <Button type="primary" loading={creating} onClick={handleCreate}>Create</Button>
        </Space>
      ) : undefined}
    >
      {loading && !lead ? (
        <Loading />
      ) : (
        <Tabs
          items={[
            {
              key: "details",
              label: "Details",
              children: (
                <>
                  {!isNew && lead && (
                    <LeadQualificationSection lead={lead} onChanged={() => { reloadLead(); onSaved(); }} />
                  )}
                  {!isNew && lead && lead.state === "MEETING_SCHEDULED" && (
                    <Can module="pipeline" action="create">
                      <div className="mb-3">
                        <Button type="primary" block onClick={() => setConverting(true)}>
                          Convert to Opportunity
                        </Button>
                      </div>
                    </Can>
                  )}
                  {!isNew && lead && <OutreachSection lead={lead} />}
                  <Form form={form} layout="vertical" onValuesChange={onValuesChange}>
                    <Form.Item name="full_name" label="Name" rules={[{ required: true }]}>
                      <Input />
                    </Form.Item>
                    <Form.Item name="primary_email" label="Email">
                      <Input />
                    </Form.Item>
                    <Form.Item name="primary_phone" label="Phone">
                      <Input />
                    </Form.Item>
                    <Form.Item name="source" label="Source">
                      <Input />
                    </Form.Item>
                    <Form.Item name="notes" label="Notes">
                      <Input.TextArea rows={3} />
                    </Form.Item>
                    {active.map((def) => (
                      <FieldFor key={def.id} def={def} />
                    ))}
                  </Form>
                </>
              ),
            },
            {
              key: "comments", label: "Comments", disabled: isNew,
              children: leadId && !isNew ? <CommentThread entityType="lead" entityId={leadId} /> : null,
            },
            {
              key: "tasks", label: "Tasks", disabled: isNew,
              children: leadId && !isNew ? <TasksTab entityType="lead" entityId={leadId} /> : null,
            },
            {
              key: "emails", label: "Emails", disabled: isNew,
              children: leadId && !isNew ? <EmailsTab entityType="lead" entityId={leadId} primaryEmail={lead?.primary_email} /> : null,
            },
            {
              key: "conversions", label: "Conversions", disabled: isNew,
              children: leadId && !isNew ? <ConversionsTab leadId={leadId} /> : null,
            },
            {
              key: "meetings", label: "Meetings", disabled: isNew,
              children: leadId && !isNew ? <MeetingsTab entityType="lead" entityId={leadId} /> : null,
            },
            {
              key: "documents", label: "Documents", disabled: isNew,
              children: leadId && !isNew ? <DocumentsTab entityType="lead" entityId={leadId} /> : null,
            },
            {
              key: "activity", label: "Activity", disabled: isNew,
              children: leadId && !isNew ? <ActivityTab entityType="lead" entityId={leadId} /> : null,
            },
          ]}
        />
      )}
      <DuplicateLeadModal
        open={!!dupPayload}
        duplicates={dups}
        pendingPayload={dupPayload}
        onClose={() => setDupPayload(null)}
        onCreated={(row) => { setDupPayload(null); onCreated?.(row); onClose(); }}
        onMerged={() => { setDupPayload(null); onSaved(); onClose(); }}
      />
      {leadId && !isNew && (
        <ConvertToOpportunityModal
          open={converting}
          leadId={leadId}
          onClose={() => setConverting(false)}
          onConverted={() => { setConverting(false); reloadLead(); onSaved(); }}
        />
      )}
    </Drawer>
  );
}

function FieldFor({ def }: { def: CustomFieldDefinition }) {
  const name = ["custom", def.id];
  const label = def.label;
  switch (def.type) {
    case "long_text":
      return <Form.Item name={name} label={label}><Input.TextArea rows={4} /></Form.Item>;
    case "number":
    case "currency":
      return <Form.Item name={name} label={label}><InputNumber className="w-full" /></Form.Item>;
    case "checkbox":
      return <Form.Item name={name} label={label} valuePropName="checked"><Checkbox /></Form.Item>;
    case "date":
      return <Form.Item name={name} label={label}><DatePicker className="w-full" /></Form.Item>;
    case "datetime":
      return <Form.Item name={name} label={label}><DatePicker showTime className="w-full" /></Form.Item>;
    case "single_select":
      return (
        <Form.Item name={name} label={label}>
          <Select allowClear options={(def.options || []).map((o) => ({ value: o, label: o }))} />
        </Form.Item>
      );
    case "multi_select":
      return (
        <Form.Item name={name} label={label}>
          <Select mode="multiple" options={(def.options || []).map((o) => ({ value: o, label: o }))} />
        </Form.Item>
      );
    default:
      return <Form.Item name={name} label={label}><Input /></Form.Item>;
  }
}

function toFormValues(lead: Lead, defs: CustomFieldDefinition[]): Record<string, unknown> {
  const values: Record<string, unknown> = {
    full_name: lead.full_name,
    primary_email: lead.primary_email,
    primary_phone: lead.primary_phone,
    // state is intentionally omitted — read-only, not part of the edit form.
    source: lead.source,
    notes: lead.notes,
    custom: {},
  };
  const cf = lead.custom_fields || {};
  const custom: Record<string, unknown> = {};
  for (const def of defs) {
    const raw = cf[def.id];
    if (raw == null) { custom[def.id] = undefined; continue; }
    if (def.type === "date" || def.type === "datetime") {
      custom[def.id] = dayjs(raw as string);
    } else {
      custom[def.id] = raw;
    }
  }
  values.custom = custom;
  return values;
}

function fromFormValues(values: any, defs: CustomFieldDefinition[]) {
  const { custom, ...core } = values;
  const cfPatch: Record<string, unknown> = {};
  for (const def of defs) {
    const v = custom?.[def.id];
    if (v === undefined) continue;
    if (def.type === "date") {
      cfPatch[def.id] = v ? (v as dayjs.Dayjs).format("YYYY-MM-DD") : null;
    } else if (def.type === "datetime") {
      cfPatch[def.id] = v ? (v as dayjs.Dayjs).toISOString() : null;
    } else {
      cfPatch[def.id] = v;
    }
  }
  return { ...core, custom_fields: cfPatch };
}
