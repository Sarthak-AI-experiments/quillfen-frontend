"use client";

/** Float requirements FROM a vendor (Step 2).
 *
 *  The requirement-side flow answers "who should get this JD?". This one runs
 *  the other way, matching the call a recruiter actually gets: a vendor rings
 *  up and asks what's open.
 *
 *  Two things follow from that inversion and shape the whole screen:
 *
 *  1. The text can't be edited here. On the JD side one description is sent to
 *     N vendors, so editing it once makes sense. Here it's N descriptions to
 *     one vendor — there is no single body to edit, so each requirement sends
 *     its own and the recruiter gets one shared note line instead.
 *  2. The rate is per row. Rates are negotiated per requirement, so a single
 *     rate box would be wrong; the bulk-fill control is a convenience, not the
 *     model.
 *
 *  One modal, no nested layers.
 */
import { useEffect, useMemo, useState } from "react";
import {
  Alert, App, Button, Checkbox, Empty, Input, InputNumber, Modal, Select, Space, Tag, Tooltip,
} from "antd";
import { EyeOutlined, SearchOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { jdApi, type VendorOpenRequirement } from "@/lib/jds";
import type { Company } from "@/lib/types";
import { SkeletonRows } from "@/components/ui";
import { PreviewModal } from "@/app/admin/jds/_VendorShare";

const CUR_SYM: Record<string, string> = { INR: "₹", USD: "$", GBP: "£", EUR: "€" };
const sym = (c?: string | null) => CUR_SYM[(c || "INR").toUpperCase()] || "";

/** Every email address we know for this vendor, best first. */
function contactOptions(vendor: Company): { value: string; label: string; name?: string }[] {
  const out: { value: string; label: string; name?: string }[] = [];
  const seen = new Set<string>();
  const push = (email?: string | null, name?: string | null) => {
    const e = (email || "").trim();
    if (!e || seen.has(e.toLowerCase())) return;
    seen.add(e.toLowerCase());
    out.push({ value: e, label: name ? `${name} · ${e}` : e, name: name || undefined });
  };
  push(vendor.spoc_email, vendor.spoc_name);
  (vendor.contacts || []).forEach((c) => push(c.email, c.name));
  return out;
}

export function FloatToVendorModal({
  vendor, open, onClose,
}: {
  vendor: Company | null;
  open: boolean;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [rates, setRates] = useState<Record<string, number | null>>({});
  const [q, setQ] = useState("");
  const [note, setNote] = useState("");
  const [contact, setContact] = useState<string | undefined>();
  const [bulkRate, setBulkRate] = useState<number | null>(null);
  const [hideSent, setHideSent] = useState(false);
  const [currency, setCurrency] = useState("INR");
  // The JD-side float previews the real rendered email; this one could not,
  // so a recruiter had to trust it. Preview is per requirement here because
  // each one sends its own email.
  const [preview, setPreview] = useState<VendorOpenRequirement | null>(null);

  // /companies/list returns rows WITHOUT contacts, so the row we were handed
  // only knows the SPOC. Fetch the full record or the address list is wrong.
  const { data: full } = useQuery({
    queryKey: ["company", vendor?.id],
    queryFn: () => api.get<Company>(`/companies/${vendor!.id}`),
    enabled: open && !!vendor?.id,
  });
  const contacts = useMemo(
    () => contactOptions(full || vendor || ({} as Company)),
    [full, vendor],
  );

  // Reset per opening — a modal that remembers the last vendor's picks is the
  // same bug class as the drawer showing the last fetched record. Keyed on the
  // vendor, NOT on `contacts`: that array gets a new identity when the full
  // company record arrives, which would re-run this and wipe picks and rates
  // mid-edit.
  useEffect(() => {
    if (!open) return;
    setPicked(new Set());
    setRates({});
    setQ("");
    setNote("");
    setBulkRate(null);
    setHideSent(false);
    setCurrency("INR");
    setContact(undefined);
  }, [open, vendor?.id]);

  // Default to the first address once we know them, without stomping on a
  // choice the recruiter has already made.
  useEffect(() => {
    setContact((prev) => prev ?? contacts[0]?.value);
  }, [contacts]);

  const { data, isLoading } = useQuery({
    queryKey: ["vendor-open-reqs", vendor?.id],
    queryFn: () => jdApi.vendorOpenRequirements(vendor!.id),
    enabled: open && !!vendor?.id,
  });
  const all = useMemo(() => data || [], [data]);

  const visible = useMemo(() => {
    let out = all;
    if (hideSent) out = out.filter((r) => !r.already_shared);
    const s = q.trim().toLowerCase();
    if (s) {
      out = out.filter((r) =>
        `${r.code} ${r.title} ${r.client_name || ""} ${r.location || ""}`.toLowerCase().includes(s));
    }
    return out;
  }, [all, q, hideSent]);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allVisiblePicked = visible.length > 0 && visible.every((r) => picked.has(r.jd_id));
  const toggleAllVisible = () =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (allVisiblePicked) visible.forEach((r) => next.delete(r.jd_id));
      else visible.forEach((r) => next.add(r.jd_id));
      return next;
    });

  const applyBulkRate = () => {
    if (bulkRate == null) return;
    setRates((prev) => {
      const next = { ...prev };
      picked.forEach((id) => { next[id] = bulkRate; });
      return next;
    });
  };

  const pickedRows = useMemo(
    () => all.filter((r) => picked.has(r.jd_id)),
    [all, picked],
  );
  const missingRate = pickedRows.filter((r) => rates[r.jd_id] == null).length;
  const overBudget = pickedRows.filter(
    (r) => r.budget_monthly != null && (rates[r.jd_id] ?? 0) > r.budget_monthly,
  );
  const resending = pickedRows.filter((r) => r.already_shared).length;
  // Picks hidden by the search or the "hide already sent" toggle would
  // otherwise be sent with no sign they were in the batch.
  const hiddenPicked = pickedRows.filter(
    (r) => !visible.some((v) => v.jd_id === r.jd_id),
  ).length;

  const send = useMutation({
    mutationFn: () =>
      jdApi.bulkShareToVendor(vendor!.id, {
        contact_email: contact!,
        contact_name: contacts.find((c) => c.value === contact)?.name,
        rate_currency: currency,
        note: note.trim() || undefined,
        items: pickedRows.map((r) => ({ jd_id: r.jd_id, monthly_rate: rates[r.jd_id] ?? null })),
      }),
    onSuccess: (created) => {
      message.success(
        `Sent ${created.length} requirement${created.length === 1 ? "" : "s"} to ${vendor?.name}`,
      );
      qc.invalidateQueries({ queryKey: ["vendor-activity"] });
      qc.invalidateQueries({ queryKey: ["vendor-scorecard"] });
      qc.invalidateQueries({ queryKey: ["vendor-open-reqs", vendor?.id] });
      onClose();
    },
    onError: (e: unknown) =>
      message.error(e instanceof Error ? e.message : "Could not send those requirements"),
  });

  return (
    <>
    <Modal
      open={open}
      onCancel={onClose}
      title={vendor ? `Float requirements to ${vendor.name}` : "Float requirements"}
      width={860}
      destroyOnHidden
      okText={picked.size ? `Send ${picked.size} requirement${picked.size === 1 ? "" : "s"}` : "Send"}
      okButtonProps={{ disabled: !picked.size || !contact, loading: send.isPending }}
      onOk={() => send.mutate()}
      styles={{ body: { maxHeight: "62vh", overflowY: "auto", paddingTop: 8 } }}
    >
      {contacts.length === 0 ? (
        <Alert
          type="warning"
          showIcon
          message="This vendor has no email address yet"
          description="Add a contact email on the vendor record, then float requirements to them."
        />
      ) : (
        <div className="space-y-3">
          <div className="flex items-end gap-2 flex-wrap">
            <div className="min-w-[260px] flex-1">
              <label className="text-xs text-ink-2 block mb-1">Send to</label>
              <Select
                value={contact}
                onChange={setContact}
                options={contacts}
                className="w-full"
                showSearch
                optionFilterProp="label"
              />
            </div>
            <div>
              <label className="text-xs text-ink-2 block mb-1">
                Rate for all selected
              </label>
              <Space.Compact>
                <Select
                  value={currency}
                  onChange={setCurrency}
                  style={{ width: 92 }}
                  options={[{ value: "INR", label: "₹ INR" }, { value: "USD", label: "$ USD" }]}
                  aria-label="Rate currency"
                />
                <InputNumber
                  value={bulkRate}
                  onChange={setBulkRate}
                  placeholder="Monthly"
                  min={0}
                  step={5000}
                  style={{ width: 140 }}
                  formatter={(v) => (v ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : "")}
                  parser={(v) => Number((v || "").replace(/[^\d]/g, "")) || 0}
                />
                <Tooltip title={picked.size ? "Fill this rate into every selected row" : "Select requirements first"}>
                  <Button onClick={applyBulkRate} disabled={!picked.size || bulkRate == null}>
                    Apply
                  </Button>
                </Tooltip>
              </Space.Compact>
            </div>
          </div>

          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional line added to the top of each email — e.g. “As discussed on the call”"
            maxLength={200}
            showCount
          />

          <div className="flex items-center gap-2 flex-wrap border-t border-line pt-3">
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              prefix={<SearchOutlined className="text-ink-3" />}
              placeholder="Search open requirements"
              allowClear
              style={{ width: 260 }}
            />
            <Button size="small" onClick={toggleAllVisible} disabled={!visible.length}>
              {allVisiblePicked ? `Clear all (${visible.length})` : `Select all (${visible.length})`}
            </Button>
            <Checkbox checked={hideSent} onChange={(e) => setHideSent(e.target.checked)}>
              <span className="text-sm">Hide ones they already have</span>
            </Checkbox>
            <span className="text-xs text-ink-3 ml-auto">
              {picked.size} selected
              {hiddenPicked > 0 && (
                <Tooltip title="Selected, but filtered out of the list below. They will still be sent.">
                  <span className="text-amber-600 dark:text-amber-400"> · {hiddenPicked} not shown</span>
                </Tooltip>
              )}
            </span>
          </div>

          {isLoading ? (
            <SkeletonRows rows={4} cols={3} />
          ) : visible.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={all.length ? "Nothing matches that search." : "No open requirements to float."}
            />
          ) : (
            <div className="rounded-lg border border-line divide-y divide-line">
              {visible.map((r) => (
                <RequirementRow
                  key={r.jd_id}
                  req={r}
                  checked={picked.has(r.jd_id)}
                  rate={rates[r.jd_id] ?? null}
                  onToggle={() => toggle(r.jd_id)}
                  onRate={(v) => setRates((p) => ({ ...p, [r.jd_id]: v }))}
                  onPreview={() => setPreview(r)}
                />
              ))}
            </div>
          )}

          {picked.size > 0 && (
            <div className="space-y-2">
              {missingRate > 0 && (
                <Alert
                  type="info"
                  showIcon
                  message={`${missingRate} selected requirement${missingRate === 1 ? " has" : "s have"} no rate`}
                  description="They'll be sent without a rate, and the vendor will quote their own."
                />
              )}
              {overBudget.length > 0 && (
                <Alert
                  type="warning"
                  showIcon
                  message={`${overBudget.length} rate${overBudget.length === 1 ? " is" : "s are"} above your budget`}
                  description={overBudget.map((r) => r.code).join(", ") + " — that leaves no margin."}
                />
              )}
              {resending > 0 && (
                <p className="text-xs text-ink-2">
                  {resending} of these {resending === 1 ? "has" : "have"} been sent to {vendor?.name} before.
                  Sending again is fine — it starts a fresh negotiation with a new reply link.
                </p>
              )}
            </div>
          )}


          <p className="text-xs text-ink-3">
            Each requirement goes out as its own email with its own reply link, priced in{" "}
            {currency}. Your budget is never shown — vendors only see the rate you set here.
          </p>
        </div>
      )}
    </Modal>
    {/* Sibling, not a child of the Modal body — same ruling as the JD-side
        composer: never a modal inside a modal (Satish, 2026-08-28). */}
          <PreviewModal
            open={!!preview}
            jdId={preview?.jd_id || ""}
            title={preview?.title || ""}
            desc={
              // Must match what bulk_share_to_vendor composes, or the preview
              // is a lie: note prepended to the requirement's description.
              [note.trim(), preview?.description || ""].filter(Boolean).join("\n\n")
            }
            rate={preview ? rates[preview.jd_id] ?? null : null}
            currency={currency}
            channel="email"
            onClose={() => setPreview(null)}
          />
    </>
  );
}

function RequirementRow({
  req, checked, rate, onToggle, onRate, onPreview,
}: {
  req: VendorOpenRequirement;
  checked: boolean;
  rate: number | null;
  onToggle: () => void;
  onRate: (v: number | null) => void;
  onPreview: () => void;
}) {
  const open = Math.max(0, (req.positions || 1) - (req.filled || 0));
  const overBudget = req.budget_monthly != null && rate != null && rate > req.budget_monthly;

  return (
    <div
      className={`flex items-start gap-3 px-3 py-2 ${checked ? "bg-blue-50/40 dark:bg-blue-900/25" : "hover:bg-surface-2"}`}
    >
      {/* The Checkbox is the real control. A role="checkbox" wrapper around an
          inert one duplicated the checkbox in the accessibility tree and put a
          second tab stop on every row. Clicking the row still toggles, without
          the row claiming to be the control. */}
      <div
        onClick={(e) => {
          if ((e.target as HTMLElement).closest(".ant-checkbox-wrapper")) return;
          onToggle();
        }}
        className="flex-1 min-w-0 flex items-start gap-3 cursor-pointer"
      >
        <Checkbox
          checked={checked}
          onChange={onToggle}
          aria-label={`${req.code} ${req.title}`}
          className="mt-0.5"
        />
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium truncate">{req.title}</span>
            <span className="text-xs text-ink-3">{req.code}</span>
            {req.priority && <Tag className="!mr-0 !text-xs">{req.priority}</Tag>}
            {req.already_shared && (
              <Tooltip title={req.last_shared_at ? `Last sent ${dayjs(req.last_shared_at).format("MMM D")}` : "Already sent"}>
                <Tag color="blue" className="!mr-0 !text-xs">already sent</Tag>
              </Tooltip>
            )}
          </div>
          <div className="text-xs text-ink-2 mt-0.5 truncate">
            {[req.client_name, req.location, `${open} open seat${open === 1 ? "" : "s"}`]
              .filter(Boolean)
              .join(" · ")}
            {req.budget_monthly != null && (
              <span className="text-ink-3">
                {" "}· budget {sym(req.budget_currency)}{req.budget_monthly.toLocaleString()}
              </span>
            )}
          </div>
        </div>
      </div>

      <Tooltip title="See the exact email this requirement will send">
        <Button
          size="small" type="text" icon={<EyeOutlined />}
          aria-label={`Preview the email for ${req.code}`}
          onClick={(e) => { e.stopPropagation(); onPreview(); }}
        />
      </Tooltip>
      <InputNumber
        value={rate}
        onChange={onRate}
        placeholder="Rate"
        min={0}
        step={5000}
        size="small"
        status={overBudget ? "warning" : undefined}
        style={{ width: 130 }}
        formatter={(v) => (v ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : "")}
        parser={(v) => Number((v || "").replace(/[^\d]/g, "")) || 0}
        aria-label={`Monthly rate for ${req.code}`}
      />
    </div>
  );
}
