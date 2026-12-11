"use client";

/** Vendor drawer — built directly on antd, not on CompanyDrawer.
 *
 *  The shared company drawer carries client machinery a vendor never needs —
 *  Segment/Industry, sales contacts, Account 360, Leads/Opportunities — behind
 *  company_type conditionals. Every vendor change meant adding another branch,
 *  and two bugs already escaped that way (Satish, 2026-08-28). Vendors get
 *  their own surface: identity, who to reach, and the escalation ladder.
 *
 *  Vendors still live in the `companies` table (company_type='vendor'), so the
 *  API is unchanged — this is a UI split, not a data split. */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  App, Button, Drawer, Form, Input, InputNumber, Popconfirm, Select, Space, Tabs, Tag,
  Tooltip,
} from "antd";
import { DeleteOutlined, MailOutlined, PhoneOutlined, SendOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { SkeletonRows } from "@/components/ui";
import { Can } from "@/lib/permissions";
import { useDebouncedSave } from "@/hooks/useDebouncedSave";
import { VendorDuplicateWhisper, useVendorDuplicates } from "@/components/vendors/VendorDuplicateWhisper";
import { SaveIndicator } from "@/components/SaveIndicator";
import { DocumentsTab } from "@/components/drawer/DocumentsTab";
import { VendorTimeline } from "./_VendorTimeline";
import { VendorAgreements } from "./_VendorAgreements";
import type { InputRef } from "antd";
import type { Company, CompanyContact, ContactLevel } from "@/lib/types";

export const VENDOR_NEW = "__new_vendor__";

const LEVELS: ContactLevel[] = ["L1", "L2", "L3"];
const LEVEL_HINT: Record<ContactLevel, string> = {
  L1: "Day-to-day — requirements go here by default",
  L2: "First escalation",
  L3: "Final escalation",
};

interface Props {
  vendorId: string | null;
  onClose: () => void;
  onSaved?: () => void;
  /** Opened from "Add an email" — put the cursor where the work is. */
  focusEmail?: boolean;
  /** Float requirements to this vendor without closing and re-finding them. */
  onFloat?: (v: Company) => void;
}

export function VendorDrawer({ vendorId, onClose, onSaved, focusEmail, onFloat }: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const emailRef = useRef<InputRef>(null);
  const isNew = vendorId === VENDOR_NEW;
  const open = !!vendorId;

  const { data: fetched, isLoading } = useQuery({
    queryKey: ["vendor", vendorId],
    queryFn: () => api.get<Company>(`/companies/${vendorId}`),
    enabled: open && !isNew,
  });
  // Creating is never "the last vendor I looked at" — drop the cached record
  // outright rather than relying on every downstream reader to check isNew.
  const vendor = isNew ? undefined : fetched;

  // Seed once per open. Re-seeding on every `vendor` identity change would
  // fight autosave — each save's response would overwrite the field the user
  // is still typing in.
  const seededFor = useRef<string | null>(null);
  useEffect(() => {
    if (!open) { seededFor.current = null; return; }
    if (isNew) {
      if (seededFor.current === VENDOR_NEW) return;
      seededFor.current = VENDOR_NEW;
      // resetFields FIRST: the query cache still holds the last vendor opened,
      // and without this a blank "New vendor" form shows that record's values.
      form.resetFields();
      form.setFieldsValue({
        status: "active", contacts: [],
        vendor_type: "staffing", payment_terms_days: 45,
      });
      return;
    }
    if (vendor && seededFor.current !== vendor.id) {
      seededFor.current = vendor.id;
      form.setFieldsValue({
        name: vendor.name,
        status: vendor.status,
        priority: vendor.priority,
        website: vendor.website,
        city: vendor.city,
        country: vendor.country,
        spoc_name: vendor.spoc_name,
        spoc_email: vendor.spoc_email,
        spoc_phone: vendor.spoc_phone,
        linkedin_url: vendor.linkedin_url,
        notes: vendor.notes,
        vendor_type: vendor.vendor_type,
        payment_terms_days: vendor.payment_terms_days,
        commission_value: vendor.commission_value,
        commission_unit: vendor.commission_unit,
        contacts: vendor.contacts || [],
      });
    }
  }, [open, isNew, vendor, form]);

  useEffect(() => {
    if (!open || !focusEmail) return;
    // After the open animation, or the input isn't mounted yet.
    const id = setTimeout(() => emailRef.current?.focus(), 350);
    return () => clearTimeout(id);
  }, [open, focusEmail, vendor]);

  // Edits autosave, like every sibling drawer (Satish, 2026-08-28) — a Save
  // button here meant vendors behaved differently from clients and leads.
  const doSave = useCallback(async (payload: Record<string, unknown>) => {
    if (!vendorId || isNew) return;
    await api.patch(`/companies/${vendorId}`, payload);
    onSaved?.();
  }, [vendorId, isNew, onSaved]);

  const { status, error, lastSavedAt, schedule, flush } =
    useDebouncedSave<Record<string, unknown>>(doSave);

  function onValuesChange() {
    if (isNew) return;
    // Only push once the required field is valid, so a half-typed name never
    // becomes a PATCH. Anything invalid just stays dirty until it isn't.
    form.validateFields(["name"])
      .then(() => schedule(form.getFieldsValue(true) as Record<string, unknown>))
      .catch(() => { /* keep dirty */ });
  }

  // Flush before closing so an edit made in the last 800ms still lands.
  function handleClose() { if (!isNew) void flush(); onClose(); }

  async function create() {
    try {
      const v = await form.validateFields();
      setSaving(true);
      // company_type is create-only — CompanyUpdate has no such field.
      await api.post<Company>("/companies", { ...v, company_type: "vendor" as const });
      message.success("Vendor added");
      onSaved?.();
      onClose();
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed to add vendor");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    try {
      await api.delete(`/companies/${vendorId}`);
      message.success("Vendor removed");
      onSaved?.();
      onClose();
    } catch (e) { message.error((e as Error).message); }
  }

  // Watch the live form, not the fetched row: typing an email should clear the
  // warning immediately, not after a save round-trip.
  const liveSpoc = Form.useWatch("spoc_email", form);
  const liveContacts = Form.useWatch<CompanyContact[]>("contacts", form);
  const liveName = Form.useWatch("name", form);
  const liveSite = Form.useWatch("website", form);
  // Who already has this domain or a similar name — shown while typing, before a twin is saved.
  const dup = useVendorDuplicates({ email: liveSpoc, website: liveSite, name: liveName, exclude: isNew ? undefined : vendorId || undefined }, open);
  const reachable = !!(liveSpoc || (liveContacts || []).some((c) => c?.email));

  const detailsTab = (
    <Form form={form} layout="vertical" onValuesChange={onValuesChange} className="[&_.ant-form-item]:mb-3">
      {/* Top half is two balanced columns — who they are on the left, how to
          reach them on the right. The ladder then spans the full width below,
          because its rows carry three fields each and were cramped at half. */}
      {/* Full-width name, then the six attributes as two rows of three
          (Satish, 2026-08-29). The old two-column split squeezed six fields
          into half the drawer while the right half held four contact fields —
          neither side read well at 50%. */}
      <Form.Item name="name" label="Vendor name" rules={[{ required: true }]}>
        <Input placeholder="TalentBridge Staffing" />
      </Form.Item>
      <div className="mb-3 empty:hidden"><VendorDuplicateWhisper result={dup} email={liveSpoc} compact /></div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4">
        <Form.Item name="status" label="Status">
          <Select options={[
            { value: "active", label: "Active" },
            { value: "inactive", label: "Inactive" },
            { value: "prospect", label: "Prospect" },
          ]} />
        </Form.Item>
        <Form.Item
          name="priority" label="Tier"
          tooltip="Your own ranking — A vendors are the ones you float to first."
        >
          <Select allowClear options={[
            { value: "A", label: "A — first call" },
            { value: "B", label: "B" },
            { value: "C", label: "C" },
          ]} />
        </Form.Item>
        <Form.Item
          name="vendor_type" label="Vendor type"
          tooltip="Staffing vendors supply their own people as contractors, billed monthly against a SOW. Recruitment vendors place candidates onto Acme payroll for a one-time commission."
        >
          <Select allowClear options={[
            { value: "staffing", label: "Staffing — contractors" },
            { value: "recruitment", label: "Recruitment — for our payroll" },
            { value: "both", label: "Both" },
          ]} />
        </Form.Item>

        <Form.Item name="city" label="City"><Input placeholder="Pune" /></Form.Item>
        <Form.Item name="country" label="Country"><Input placeholder="India" /></Form.Item>
        <Form.Item
          name="website" label="Website"
          normalize={(v?: string) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v)}
          rules={[{ type: "url", message: "That doesn't look like a web address" }]}
        >
          <Input placeholder="vendor.com" />
        </Form.Item>
      </div>

      <Form.Item
        name="linkedin_url" label="LinkedIn"
        normalize={(v?: string) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v)}
        rules={[{ type: "url", message: "That doesn't look like a web address" }]}
      >
        <Input placeholder="linkedin.com/company/…" />
      </Form.Item>

      {/* Commercial terms — what you owe them and when. Payment terms drive
          every monthly invoice for a staffing vendor and the single commission
          invoice for a recruitment one, so they belong on the record, not in
          the notes box where they used to live. */}
      <div className="text-[11px] uppercase tracking-wide font-semibold text-ink-2 mb-1 mt-1">
        Commercial terms
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4">
        <Form.Item
          name="payment_terms_days" label="Payment terms"
          tooltip="Days from invoice to payment. 45 is our standing term."
        >
          <InputNumber
            min={0} max={180} step={15} className="!w-full"
            placeholder="45"
            addonAfter="days"
          />
        </Form.Item>
        <Form.Item
          name="commission_value" label="Commission"
          tooltip="For recruitment vendors: what they charge for a placement. A percentage of annual CTC, or a flat amount — pick which on the right."
        >
          <InputNumber min={0} className="!w-full" placeholder="8.33" />
        </Form.Item>
        <Form.Item name="commission_unit" label="Commission as">
          <Select
            allowClear
            options={[
              { value: "percent", label: "% of annual CTC" },
              { value: "amount", label: "Flat amount (₹)" },
            ]}
          />
        </Form.Item>
      </div>

      {/* Main contact on one row, like an escalation level — the three fields
          are short and were stacked down a narrow column before. */}
      <div className="text-[11px] uppercase tracking-wide font-semibold text-ink-2 mb-1 mt-1">
        Main contact
      </div>
      <p className="text-xs text-ink-2 mb-2">
        Requirements are sent here unless you pick a different contact when floating.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4">
        <Form.Item name="spoc_name" label="Name"><Input placeholder="Ravi Kumar" /></Form.Item>
        <Form.Item
          name="spoc_email" label="Email"
          rules={[{ type: "email", message: "That doesn't look like an email" }]}
        >
          <Input ref={emailRef} prefix={<MailOutlined className="!text-ink-3" />} placeholder="ravi@vendor.com" />
        </Form.Item>
        <Form.Item name="spoc_phone" label="Phone">
          <Input prefix={<PhoneOutlined className="!text-ink-3" />} placeholder="+91 …" />
        </Form.Item>
      </div>

      <Form.Item name="notes" label="Notes">
        <Input.TextArea rows={3} placeholder="Rate expectations, specialisms, anything worth remembering…" />
      </Form.Item>

      {/* Agreements sit above the ladder: whether this vendor is papered is a
          precondition for working with them at all, not a detail. Hidden on
          the create form — there is no vendor to attach a file to yet. */}
      {!isNew && vendorId && (
        <>
          <div className="text-[11px] uppercase tracking-wide font-semibold text-ink-2 mb-1 mt-2">
            Agreements
          </div>
          <p className="text-xs text-ink-2 mb-2">
            Every vendor signs an NDA before requirements are shared, and an MSA before the first placement.
          </p>
          <VendorAgreements vendorId={vendorId} />
        </>
      )}

      {/* Full width: three fields per row need the room. */}
      <div className="text-[11px] uppercase tracking-wide font-semibold text-ink-2 mb-1 mt-2">
        Escalation ladder
      </div>
      <p className="text-xs text-ink-2 mb-2">
        Who to chase when a requirement goes unanswered. Optional — the main contact is enough to start.
      </p>
      <Form.Item name="contacts" noStyle>
        <EscalationLadder
          onContactCleared={(lvl) =>
            message.info(`${lvl} contact removed — retype a name or email to add it back.`)
          }
        />
      </Form.Item>
    </Form>
  );

  return (
    <Drawer
      open={open}
      onClose={handleClose}
      // Half the window (Satish, 2026-08-28), clamped: min keeps the two-up
      // fields workable, max stops inputs stretching to unreadable widths.
      width="50%"
      styles={{ wrapper: { minWidth: 560, maxWidth: 1100 } }}
      destroyOnHidden
      title={
        <div className="flex items-center gap-2 min-w-0 pr-2">
          <span className="truncate flex-1 min-w-0">
            {isNew ? "New vendor" : vendor?.name || "Vendor"}
          </span>
          {!isNew && vendor && (
            <Tag
              color={vendor.status === "active" ? "green" : undefined}
              className="!mr-0 flex-none"
            >
              {vendor.status ? vendor.status[0].toUpperCase() + vendor.status.slice(1) : ""}
            </Tag>
          )}
          {!isNew && !reachable && (
            <Tooltip title="Add a main-contact email so requirements can be floated to this vendor">
              <Tag
                color="warning"
                className="!mr-0 flex-none cursor-pointer"
                role="button"
                tabIndex={0}
                onClick={() => emailRef.current?.focus()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault(); emailRef.current?.focus();
                  }
                }}
              >
                No email
              </Tag>
            </Tooltip>
          )}
        </div>
      }
      extra={
        <Space>
          {!isNew && (
            <Can module="vendors" action="delete">
              <Popconfirm
                title="Remove this vendor?"
                description="Requirements already floated to them stay in their history."
                okText="Remove" okButtonProps={{ danger: true }}
                onConfirm={remove}
              >
                <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Remove vendor" />
              </Popconfirm>
            </Can>
          )}
          {isNew ? (
            <>
              <Button onClick={onClose}>Cancel</Button>
              <Button type="primary" loading={saving} onClick={create}>Add vendor</Button>
            </>
          ) : (
            <>
              <SaveIndicator status={status} error={error} lastSavedAt={lastSavedAt} />
              {onFloat && vendor && (
                <Tooltip title={reachable ? undefined : "Add a contact email first"}>
                  <Button
                    size="small" type="primary" icon={<SendOutlined />}
                    disabled={!reachable}
                    onClick={() => onFloat(vendor)}
                  >
                    Float requirements
                  </Button>
                </Tooltip>
              )}
            </>
          )}
        </Space>
      }
    >
      {isLoading && !isNew ? (
        <SkeletonRows rows={5} cols={2} />
      ) : isNew ? (
        detailsTab
      ) : (
        <Tabs
          items={[
            { key: "details", label: "Details", children: detailsTab },
            {
              key: "documents", label: "Documents",
              children: vendorId ? <DocumentsTab entityType="company" entityId={vendorId} /> : null,
            },
            {
              // Vendor history, not the generic audit feed: every real vendor
              // event is logged against the JOB DESCRIPTION, so ActivityTab
              // could only ever show "created / updated / deleted" here.
              key: "activity", label: "Activity",
              children: vendorId ? <VendorTimeline vendorId={vendorId} /> : null,
            },
          ]}
        />
      )}
    </Drawer>
  );
}

/** L1–L3 as an antd form control. L1 is the working contact; L2/L3 exist for
 *  when a vendor goes quiet, which is the only time anyone looks at them. */
function EscalationLadder({
  value, onChange, onContactCleared,
}: {
  value?: CompanyContact[];
  onChange?: (v: CompanyContact[]) => void;
  onContactCleared?: (level: ContactLevel) => void;
}) {
  const byLevel = new Map((value || []).map((c) => [c.level, c]));

  function update(level: ContactLevel, field: keyof CompanyContact, v: string) {
    const before = new Set(
      LEVELS.filter((lvl) => {
        const c = byLevel.get(lvl);
        return !!(c && (c.name || c.email || c.phone || c.title));
      }),
    );
    const next = LEVELS.map((lvl) => {
      const existing = byLevel.get(lvl) || { level: lvl };
      return lvl === level ? { ...existing, level: lvl, [field]: v } : { ...existing, level: lvl };
    // `title` must be in this test: a contact that has only a title (set via
    // the shared company drawer) would otherwise be deleted the moment anyone
    // types in a different level.
    }).filter((c) => c.name || c.email || c.phone || c.title);
    // Emptying the last field of a level DELETES that contact, and because
    // this drawer autosaves the delete lands immediately. The row keeps
    // rendering (it comes from LEVELS, not the data), so the removal was
    // invisible until a reload. Say it out loud.
    if (before.has(level) && !next.some((c) => c.level === level)) {
      onContactCleared?.(level);
    }
    onChange?.(next);
  }

  return (
    <div className="space-y-1.5">
      {LEVELS.map((lvl) => {
        const c = byLevel.get(lvl) || ({ level: lvl } as CompanyContact);
        return (
          // At full width the level label sits inline with its fields rather
          // than stacked above them — one row per level, not three.
          <div key={lvl} className="rounded-lg border border-line px-3 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-[130px_minmax(0,1fr)] sm:items-center gap-2">
              <div className="min-w-0">
                <span className="text-xs font-semibold text-ink">{lvl}</span>
                <div className="text-[11px] text-ink-3 leading-tight">{LEVEL_HINT[lvl]}</div>
              </div>
              {/* Email widest: it's the field that decides reachability. */}
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,0.9fr)] gap-2">
                <Input size="small" placeholder="Name" value={c.name ?? ""}
                  onChange={(e) => update(lvl, "name", e.target.value)} />
                <Input size="small" type="email" placeholder="Email" value={c.email ?? ""}
                  onChange={(e) => update(lvl, "email", e.target.value)} />
                <Input size="small" placeholder="Phone" value={c.phone ?? ""}
                  onChange={(e) => update(lvl, "phone", e.target.value)} />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
