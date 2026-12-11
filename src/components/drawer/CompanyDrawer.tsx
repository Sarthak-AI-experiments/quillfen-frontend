"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Drawer, Form, Input, Select, App, Tabs, Checkbox, DatePicker, InputNumber, Button, Space, Divider } from "antd";
import dayjs from "dayjs";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { deploymentApi } from "@/lib/deployments";
import { jdApi } from "@/lib/jds";
import { Loading, StatusChip } from "@/components/ui";
import { useDebouncedSave } from "@/hooks/useDebouncedSave";
import { SaveIndicator } from "@/components/SaveIndicator";
import { usePermissions } from "@/lib/permissions";
import { DocumentsTab } from "./DocumentsTab";
import { TasksTab } from "./TasksTab";
import { ActivityTab } from "./ActivityTab";
import { EmailsTab } from "./EmailsTab";
import { MeetingsTab } from "./MeetingsTab";
import { ContactsTab } from "./ContactsTab";
import type { Company, CompanyContact, CompanySegment, CompanyType, ContactLevel, CustomFieldDefinition, CustomFieldDefinitionList } from "@/lib/types";

const STATUS_OPTIONS = ["active", "inactive", "prospect"];
const SEGMENT_OPTIONS: CompanySegment[] = ["MNC", "GCC", "Enterprise", "MidMarket"];

interface Props {
  companyId: string | null;
  /**
   * Optional preloaded defs. When omitted we fetch the right namespace
   * (vendor or client) based on the company's company_type after it loads.
   */
  defs?: CustomFieldDefinition[];
  /** When companyId === COMPANY_NEW, this tells us which type to create. */
  newCompanyType?: CompanyType;
  onClose: () => void;
  onCreated?: (row: Company) => void;
}

export const COMPANY_NEW = "__new__";

export function CompanyDrawer({ companyId, defs: defsOverride, newCompanyType, onClose, onCreated }: Props) {
  const { message } = App.useApp();
  const isNew = companyId === COMPANY_NEW;
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();

  const ct = (isNew ? newCompanyType : (company?.company_type as CompanyType | undefined));
  // Clients are governed by `companies`, vendors by `vendors` (the BE resolves
  // the module by type the same way, 2026-09-16). Without edit the drawer is
  // read-only: fields disabled, no autosave — the BE would 403 the PATCH.
  const { can } = usePermissions();
  const canEdit = !!ct && can(ct === "vendor" ? "vendors" : "companies", "edit");
  const cfPath = ct ? `/company-${ct}-custom-fields` : "";
  const { data: defsData } = useQuery({
    queryKey: [`company_${ct}-defs`],
    queryFn: () => api.get<CustomFieldDefinitionList>(cfPath),
    enabled: !defsOverride && !!ct,
  });
  const defs: CustomFieldDefinition[] = defsOverride ?? defsData?.definitions ?? [];

  // Analyser templates, for the client-side "Resume template" preference.
  const { data: htmlTemplates } = useQuery({
    queryKey: ["html-templates"],
    queryFn: () => api.get<{ code: string; name: string }[]>("/resume/html-templates"),
    enabled: ct === "client",
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    if (!companyId) { setCompany(null); return; }
    if (isNew) {
      setCompany(null);
      form.resetFields();
      form.setFieldsValue({ status: "active" });
      return;
    }
    setLoading(true);
    api.get<Company>(`/companies/${companyId}`)
      .then((c) => setCompany(c))
      .catch(() => message.error("Failed to load"))
      .finally(() => setLoading(false));
  }, [companyId, isNew, form, message]);

  useEffect(() => {
    if (company) form.setFieldsValue(toFormValues(company, defs));
  }, [company, defs, form]);

  const doSave = useCallback(async (payload: Record<string, unknown>) => {
    if (!companyId || isNew) return;
    await api.patch(`/companies/${companyId}`, payload);
  }, [companyId, isNew]);

  const { status, error, lastSavedAt, schedule, flush } =
    useDebouncedSave<Record<string, unknown>>(doSave);

  function onValuesChange() {
    if (isNew || !canEdit) return;
    form.validateFields(["name"])
      .then(() => {
        const values = form.getFieldsValue(true);
        schedule(fromFormValues(values, defs));
      })
      .catch(() => { /* keep dirty */ });
  }

  function handleClose() { if (!isNew) void flush(); onClose(); }

  async function handleCreate() {
    try {
      const values = await form.validateFields();
      setCreating(true);
      const payload = { ...fromFormValues(values, defs), company_type: newCompanyType };
      const row = await api.post<Company>("/companies", payload);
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

  // The account's live counts — the fact strip, and the data the tabs reuse.
  const isClient = ct === "client" && !isNew && !!companyId;
  const deps = useQuery({
    queryKey: ["deployments", "by-client", companyId],
    queryFn: () => deploymentApi.list({ vendor_id: companyId! }),
    enabled: isClient,
  });
  const reqs = useQuery({
    queryKey: ["jds-for-client", companyId],
    queryFn: () => jdApi.search({ client_company_id: companyId!, limit: 100 }),
    enabled: isClient,
  });
  const contacts = useQuery({
    queryKey: ["contacts", companyId],
    queryFn: () => api.get<import("@/lib/types").SalesContact[]>(`/contacts?company_id=${companyId}`),
    enabled: isClient,
  });
  const liveDeps = (deps.data || []).filter((d) => d.status !== "ended");
  const openReqs = (reqs.data || []).filter((j) => j.status === "open");
  const [tab, setTab] = useState<string>(() =>
    (typeof window !== "undefined" && sessionStorage.getItem("company-drawer-tab")) || "overview");
  const pickTab = (k: string) => { setTab(k); try { sessionStorage.setItem("company-drawer-tab", k); } catch { /* private mode */ } };

  return (
    <Drawer
      open={!!companyId}
      onClose={handleClose}
      title={
        <div className="flex items-center gap-3 min-w-0">
          <span className="truncate">{isNew ? `New ${newCompanyType === "vendor" ? "Vendor" : "Client"}` : (company?.name || "Company")}</span>
          {!isNew && company?.status && <StatusChip status={company.status} domain="generic" />}
          {!isNew && company?.industry && <span className="text-[12px] text-ink-3 font-normal truncate">{company.industry}</span>}
          {!isNew && canEdit && <SaveIndicator status={status} error={error} lastSavedAt={lastSavedAt} />}
          {!isNew && !!ct && !canEdit && <span className="text-[12px] text-ink-3 font-normal">Read-only</span>}
        </div>
      }
      width={ct === "client" ? "max(78%, 720px)" : "max(50%, 420px)"}
      destroyOnClose
      extra={isNew ? (
        <Space>
          <Button onClick={handleClose}>Cancel</Button>
          <Button type="primary" loading={creating} onClick={handleCreate}>Create</Button>
        </Space>
      ) : undefined}
    >
      {loading && !company ? <Loading /> : ct === "client" && !isNew ? (
        <div className="space-y-3">
          {/* Fact strip — chips render only when non-zero, and each jumps to
              its tab (stats are navigation, the house pattern). */}
          <div className="flex flex-wrap items-center gap-2">
            {liveDeps.length > 0 && (
              <button type="button" onClick={() => pickTab("delivery")}
                className="text-[12.5px] rounded-full px-2.5 py-0.5 border border-line hover:border-indigo-300 dark:hover:border-indigo-700 text-ink-2">
                <b className="tabular-nums">{liveDeps.length}</b> deployment{liveDeps.length === 1 ? "" : "s"}
              </button>
            )}
            {openReqs.length > 0 && (
              <button type="button" onClick={() => pickTab("requirements")}
                className="text-[12.5px] rounded-full px-2.5 py-0.5 border border-line hover:border-indigo-300 dark:hover:border-indigo-700 text-ink-2">
                <b className="tabular-nums">{openReqs.length}</b> open requirement{openReqs.length === 1 ? "" : "s"}
              </button>
            )}
            {(contacts.data || []).length > 0 && (
              <button type="button" onClick={() => pickTab("overview")}
                className="text-[12.5px] rounded-full px-2.5 py-0.5 border border-line hover:border-indigo-300 dark:hover:border-indigo-700 text-ink-2">
                <b className="tabular-nums">{(contacts.data || []).length}</b> contact{(contacts.data || []).length === 1 ? "" : "s"}
              </button>
            )}
          </div>
          <Tabs activeKey={tab} onChange={pickTab} items={[
            {
              key: "overview",
              label: "Overview",
              children: (
                <div className="grid gap-6 lg:grid-cols-[11fr_9fr] items-start">
                  <Form form={form} layout="vertical" onValuesChange={onValuesChange} disabled={!isNew && !canEdit}>
                    <div className="grid grid-cols-2 gap-x-3">
                      <Form.Item name="name" label="Name" rules={[{ required: true }]}><Input /></Form.Item>
                      <Form.Item name="status" label="Status">
                        <Select options={STATUS_OPTIONS.map((v) => ({ value: v, label: v }))} />
                      </Form.Item>
                      <Form.Item name="website" label="Website"><Input /></Form.Item>
                      <Form.Item name="industry" label="Industry"><Input /></Form.Item>
                      <Form.Item name="primary_email" label="Email"><Input /></Form.Item>
                      <Form.Item name="primary_phone" label="Phone"><Input /></Form.Item>
                      <Form.Item name="hq_location" label="Location"><Input placeholder="City, country" /></Form.Item>
                      <Form.Item name="priority" label="Priority">
                        <Select allowClear options={["A", "B", "C"].map((v) => ({ value: v, label: v }))} />
                      </Form.Item>
                      <Form.Item name="resume_template_code" label="Resume template" className="col-span-2"
                        tooltip="The analyser pre-selects this template for the client's requirements">
                        <Select allowClear showSearch optionFilterProp="label"
                          options={(htmlTemplates || []).map((t) => ({ value: t.code, label: t.name }))} />
                      </Form.Item>
                    </div>
                    <Form.Item name="notes" label="Notes"><Input.TextArea rows={2} autoSize={{ minRows: 2, maxRows: 6 }} /></Form.Item>
                    {active.length > 0 && (
                      <div className="grid grid-cols-2 gap-x-3">
                        {active.map((d) => <FieldFor key={d.id} def={d} />)}
                      </div>
                    )}
                  </Form>
                  <div>
                    <div className="text-[11px] uppercase tracking-wide text-ink-3 font-semibold mb-2">Contacts</div>
                    {companyId && <ContactsTab companyId={companyId} />}
                  </div>
                </div>
              ),
            },
            {
              key: "delivery",
              label: `Delivery${liveDeps.length ? ` ${liveDeps.length}` : ""}`,
              children: liveDeps.length === 0
                ? <div className="text-[13px] text-ink-3">Nothing running at this client — deployments open automatically when a profile is placed on a requirement.</div>
                : (
                  <div className="space-y-2 max-w-2xl">
                    {liveDeps.map((d) => (
                      <a key={d.id} href={"/admin/deployments?open=" + d.id}
                        className="flex items-center gap-3 border border-line rounded-lg px-3 py-2 hover:border-indigo-300 dark:hover:border-indigo-700 !text-ink">
                        <span className="font-medium text-[13px]">{d.contractor_name || "—"}</span>
                        {d.role && <span className="text-[12px] text-ink-2">{d.role}</span>}
                        <span className="flex-1" />
                        {d.last_checkin_health && (
                          <span className={`inline-block w-2 h-2 rounded-full ${
                            d.last_checkin_health === "problem" ? "bg-red-500" : d.last_checkin_health === "watch" ? "bg-amber-500" : "bg-emerald-500"}`} />
                        )}
                        <span className={`text-[12px] ${d.sow_status === "missing" ? "text-orange-600 dark:text-orange-400" : "text-ink-3"}`}>SOW {d.sow_status}</span>
                        <span className={`text-[12px] tabular-nums ${
                          d.days_remaining != null && d.days_remaining <= 7 ? "text-red-600 dark:text-red-400 font-semibold"
                          : d.days_remaining != null && d.days_remaining <= 30 ? "text-amber-600 dark:text-amber-400" : "text-ink-2"}`}>
                          {d.days_remaining != null ? `${d.days_remaining}d left` : "dates missing"}
                        </span>
                      </a>
                    ))}
                  </div>
                ),
            },
            {
              key: "requirements",
              label: `Requirements${openReqs.length ? ` ${openReqs.length}` : ""}`,
              children: (reqs.data || []).length === 0
                ? <div className="text-[13px] text-ink-3">No requirements shared by this client yet — <a href="/admin/jds">create one ›</a></div>
                : (
                  <div className="space-y-1.5 max-w-2xl">
                    {(reqs.data || []).map((j) => (
                      <a key={j.id} href={`/admin/jds?id=${j.id}`}
                        className="flex items-center gap-2 border border-line rounded-lg px-3 py-1.5 hover:border-indigo-300 dark:hover:border-indigo-700 !text-ink text-[13px]">
                        <span className="font-medium">{j.code}</span>
                        <span className="text-ink-2 truncate flex-1">{j.title}</span>
                        {(j.positions ?? 1) > 1 && <span className="text-[11px] text-ink-3">{j.positions} positions</span>}
                        <StatusChip status={j.status} domain="generic" />
                      </a>
                    ))}
                  </div>
                ),
            },
            {
              key: "activity",
              label: "Activity",
              children: companyId ? (
                <div className="space-y-5 max-w-2xl">
                  <ActivityTab entityType="company" entityId={companyId} />
                  <div>
                    <div className="text-[11px] uppercase tracking-wide text-ink-3 font-semibold mb-2">Emails</div>
                    <EmailsTab entityType="company" entityId={companyId} primaryEmail={company?.primary_email} />
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wide text-ink-3 font-semibold mb-2">Meetings</div>
                    <MeetingsTab entityType="company" entityId={companyId} />
                  </div>
                </div>
              ) : null,
            },
            {
              key: "documents",
              label: "Documents",
              children: companyId ? <DocumentsTab entityType="company" entityId={companyId} /> : null,
            },
          ]} />
        </div>
      ) : (
        <Tabs items={[
          {
            key: "details",
            label: "Details",
            children: (
              <Form form={form} layout="vertical" onValuesChange={onValuesChange} disabled={!isNew && !canEdit}>
                <div className="grid grid-cols-2 gap-x-3">
                  <Form.Item name="name" label="Name" rules={[{ required: true }]}><Input /></Form.Item>
                  <Form.Item name="status" label="Status">
                    <Select options={STATUS_OPTIONS.map((s) => ({ value: s, label: s }))} />
                  </Form.Item>
                  <Form.Item name="website" label="Website"><Input /></Form.Item>
                  <Form.Item name="primary_email" label="Email"><Input /></Form.Item>
                  <Form.Item name="primary_phone" label="Phone"><Input /></Form.Item>
                  <Form.Item name="address" label="Address"><Input /></Form.Item>
                </div>
                <div className="grid grid-cols-3 gap-x-3">
                  <Form.Item name="city" label="City"><Input /></Form.Item>
                  <Form.Item name="state" label="State"><Input /></Form.Item>
                  <Form.Item name="country" label="Country"><Input /></Form.Item>
                </div>

                <Divider orientation="left">Account profile</Divider>
                <div className="grid grid-cols-2 gap-3">
                  <Form.Item name="industry" label="Industry"><Input /></Form.Item>
                  <Form.Item name="segment" label="Segment">
                    <Select allowClear options={SEGMENT_OPTIONS.map((s) => ({ value: s, label: s }))} />
                  </Form.Item>
                  <Form.Item name="hq_location" label="HQ location"><Input /></Form.Item>
                </div>

                <Form.Item name="notes" label="Notes"><Input.TextArea rows={3} /></Form.Item>

                {ct === "client" && (
                  <>
                    <Divider orientation="left">Resume analyser</Divider>
                    <Form.Item
                      name="resume_template_code"
                      label="Resume template"
                      extra="Auto-selected in the analyser when a requirement for this client is linked. Leave empty to use the house template."
                    >
                      <Select
                        allowClear showSearch optionFilterProp="label"
                        placeholder="House template"
                        options={(htmlTemplates || []).map((t) => ({ value: t.code, label: t.name }))}
                      />
                    </Form.Item>
                  </>
                )}

                {ct === "vendor" && (
                  <>
                    <Divider orientation="left">Vendor profile</Divider>
                    <div className="grid grid-cols-2 gap-3">
                      <Form.Item name="priority" label="Priority">
                        <Select allowClear options={[
                          { value: "A", label: "A" },
                          { value: "B", label: "B" },
                          { value: "C", label: "C" },
                        ]} />
                      </Form.Item>
                      <Form.Item name="linkedin_url" label="LinkedIn"><Input placeholder="https://linkedin.com/company/…" /></Form.Item>
                      <Form.Item name="spoc_name" label="SPOC name"><Input /></Form.Item>
                      <Form.Item name="spoc_email" label="SPOC email"><Input /></Form.Item>
                      <Form.Item name="spoc_phone" label="SPOC phone"><Input /></Form.Item>
                    </div>

                    <Divider orientation="left">Escalation matrix (L1–L3)</Divider>
                    <Form.Item name="contacts" noStyle>
                      <VendorContacts />
                    </Form.Item>
                  </>
                )}

                {active.map((def) => <FieldFor key={def.id} def={def} />)}
              </Form>
            ),
          },
          {
            key: "contacts", label: "Contacts", disabled: isNew,
            children: companyId && !isNew ? <ContactsTab companyId={companyId} /> : null,
          },
          {
            key: "tasks", label: "Tasks", disabled: isNew,
            children: companyId && !isNew ? <TasksTab entityType="company" entityId={companyId} /> : null,
          },
          {
            key: "emails", label: "Emails", disabled: isNew,
            children: companyId && !isNew ? <EmailsTab entityType="company" entityId={companyId} primaryEmail={company?.primary_email} /> : null,
          },
          {
            key: "meetings", label: "Meetings", disabled: isNew,
            children: companyId && !isNew ? <MeetingsTab entityType="company" entityId={companyId} /> : null,
          },
          {
            key: "documents", label: "Documents", disabled: isNew,
            children: companyId && !isNew ? <DocumentsTab entityType="company" entityId={companyId} /> : null,
          },
          {
            key: "activity", label: "Activity", disabled: isNew,
            children: companyId && !isNew ? <ActivityTab entityType="company" entityId={companyId} /> : null,
          },
        ]} />
      )}
    </Drawer>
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

function toFormValues(c: Company, defs: CustomFieldDefinition[]): Record<string, unknown> {
  const v: Record<string, unknown> = {
    name: c.name, website: c.website, primary_email: c.primary_email,
    primary_phone: c.primary_phone, address: c.address, city: c.city,
    state: c.state, country: c.country, status: c.status, notes: c.notes,
    spoc_name: c.spoc_name, spoc_email: c.spoc_email, spoc_phone: c.spoc_phone,
    linkedin_url: c.linkedin_url, priority: c.priority,
    resume_template_code: c.resume_template_code,
    industry: c.industry, segment: c.segment, hq_location: c.hq_location,
    contacts: c.contacts || [],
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

function fromFormValues(values: Record<string, unknown>, defs: CustomFieldDefinition[]) {
  const { custom, ...core } = values as { custom?: Record<string, unknown> } & Record<string, unknown>;
  const cfPatch: Record<string, unknown> = {};
  for (const def of defs) {
    const v = (custom as Record<string, unknown> | undefined)?.[def.id];
    if (v === undefined) continue;
    if (def.type === "date") cfPatch[def.id] = v ? (v as dayjs.Dayjs).format("YYYY-MM-DD") : null;
    else if (def.type === "datetime") cfPatch[def.id] = v ? (v as dayjs.Dayjs).toISOString() : null;
    else cfPatch[def.id] = v;
  }
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(core)) cleaned[k] = v === "" ? null : v;
  return { ...cleaned, custom_fields: cfPatch };
}

const CONTACT_LEVELS: ContactLevel[] = ["L1", "L2", "L3"];

/** Fixed L1–L3 escalation editor. Acts as an antd form control: reads/writes a
 * CompanyContact[] via value/onChange. */
function VendorContacts({
  value, onChange,
}: { value?: CompanyContact[]; onChange?: (v: CompanyContact[]) => void }) {
  const byLevel = new Map((value || []).map((c) => [c.level, c]));

  function update(level: ContactLevel, field: keyof CompanyContact, v: string) {
    const next = CONTACT_LEVELS.map((lvl) => {
      const existing = byLevel.get(lvl) || { level: lvl };
      return lvl === level ? { ...existing, level: lvl, [field]: v } : { ...existing, level: lvl };
    }).filter((c) => c.name || c.email || c.phone || c.title);
    onChange?.(next);
  }

  return (
    <div className="space-y-2">
      {CONTACT_LEVELS.map((lvl) => {
        const c = byLevel.get(lvl) || ({ level: lvl } as CompanyContact);
        return (
          <div key={lvl} className="grid grid-cols-[40px_1fr_1fr_1fr] gap-2 items-center">
            <span className="text-xs font-medium text-ink-2">{lvl}</span>
            <Input size="small" placeholder="Name" value={c.name ?? ""} onChange={(e) => update(lvl, "name", e.target.value)} />
            <Input size="small" placeholder="Email" value={c.email ?? ""} onChange={(e) => update(lvl, "email", e.target.value)} />
            <Input size="small" placeholder="Phone" value={c.phone ?? ""} onChange={(e) => update(lvl, "phone", e.target.value)} />
          </div>
        );
      })}
    </div>
  );
}
