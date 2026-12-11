"use client";

/**
 * Vendors → Registrations. The review queue for self-registered vendors:
 * invited, submitted (needs review), changes requested, approved, declined.
 * A row opens the review drawer — every value editable before approval;
 * Approve creates the vendor and can send the agreement in the same press.
 */
import { useEffect, useMemo, useState } from "react";
import {
  Alert, App, Button, Drawer, Input, InputNumber, Popconfirm, Segmented, Select, Table, Tag, Tooltip,
} from "antd";
import { MailOutlined, PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { PAGE_SHELL } from "@/components/ui/PageShell";
import InviteVendorModal from "@/components/vendors/InviteVendorModal";
import { VendorDuplicateWhisper, type DupResult } from "@/components/vendors/VendorDuplicateWhisper";

interface Reg {
  id: string; status: string; expires_at: string | null; expired: boolean;
  contact_email: string; contact_name: string | null; company_hint: string | null; company_name: string | null;
  invite_note: string | null; review_note: string | null; payload: Record<string, Record<string, unknown>>;
  documents: { id: string; name: string; doc_type: string | null; size_bytes: number | null; at: string | null }[];
  missing: string[]; invited_by_name: string | null; reviewed_by_name: string | null; company_id: string | null;
  invited_at: string | null; last_saved_at: string | null; submitted_at: string | null; reviewed_at: string | null;
  duplicates?: DupResult;
}

const STATUS: Record<string, { color: string; label: string }> = {
  invited: { color: "default", label: "invited" }, submitted: { color: "gold", label: "needs review" },
  changes_requested: { color: "blue", label: "changes requested" }, approved: { color: "green", label: "approved" },
  declined: { color: "red", label: "declined" }, withdrawn: { color: "default", label: "withdrawn" },
};
const DOC_LABEL: Record<string, string> = { gst: "GST certificate", pan: "PAN", msme: "MSME / Udyam", company_profile: "Company profile", cancelled_cheque: "Cancelled cheque", other: "Other" };

const SECTIONS: { key: string; title: string; fields: [string, string][] }[] = [
  { key: "company", title: "Company", fields: [["legal_name", "Legal name"], ["brand", "Brand"], ["website", "Website"], ["linkedin", "LinkedIn"], ["address", "Registered address"], ["city", "City"], ["state", "State"], ["country", "Country"], ["founded_year", "Founded"], ["team_size", "Team size"]] },
  { key: "contacts", title: "Contacts", fields: [["spoc_name", "SPOC"], ["spoc_designation", "SPOC designation"], ["spoc_email", "SPOC email"], ["spoc_phone", "SPOC mobile"], ["signatory_name", "Signatory"], ["signatory_designation", "Signatory designation"], ["signatory_email", "Signatory email"], ["accounts_name", "Accounts contact"], ["accounts_email", "Accounts email"]] },
  { key: "capabilities", title: "Capabilities", fields: [["vendor_type", "Type"], ["bench_size", "Bench size"], ["skills", "Skills"], ["locations", "Locations"]] },
  { key: "commercials", title: "Commercials", fields: [["payment_terms_days", "Payment terms (days)"], ["markup", "Markup expectation"], ["gstin", "GSTIN"], ["pan", "PAN"], ["msme", "MSME / Udyam"]] },
];

function fmtVal(v: unknown): string {
  if (v == null || v === "") return "";
  if (Array.isArray(v)) return v.join(", ");
  return String(v);
}

export default function VendorRegistrationsPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [lens, setLens] = useState<string>("open");
  const [openId, setOpenId] = useState<string | null>(null);
  // Static export: read the deep link once on the client instead of useSearchParams (needs a Suspense boundary).
  useEffect(() => {
    if (typeof window !== "undefined") setOpenId(new URLSearchParams(window.location.search).get("open"));
  }, []);
  const [inviting, setInviting] = useState(false);

  const { data, isLoading } = useQuery({ queryKey: ["vendor-registrations"], queryFn: () => api.get<{ rows: Reg[]; counts: Record<string, number> }>("/vendor-registrations") });
  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (lens === "open") return all.filter((r) => ["invited", "submitted", "changes_requested"].includes(r.status));
    if (lens === "review") return all.filter((r) => r.status === "submitted");
    if (lens === "closed") return all.filter((r) => ["approved", "declined", "withdrawn"].includes(r.status));
    return all;
  }, [data, lens]);
  const c = data?.counts || {};
  const refresh = () => qc.invalidateQueries({ queryKey: ["vendor-registrations"] });

  return (
    <div className={PAGE_SHELL}>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Segmented value={lens} onChange={(v) => setLens(v as string)} options={[
          { value: "review", label: <span className="inline-flex items-center gap-1.5">Needs review <span className={`tabular-nums ${c.submitted ? "text-amber-600 dark:text-amber-400 font-semibold" : "text-ink-3"}`}>{c.submitted || 0}</span></span> },
          { value: "open", label: `In flight ${(c.invited || 0) + (c.submitted || 0) + (c.changes_requested || 0)}` },
          { value: "closed", label: `Closed ${(c.approved || 0) + (c.declined || 0) + (c.withdrawn || 0)}` },
          { value: "all", label: "All" },
        ]} />
        <span className="flex-1" />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setInviting(true)}>Invite vendor</Button>
      </div>

      <Table<Reg>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={false}
        onRow={(r) => ({ onClick: () => setOpenId(r.id), className: "cursor-pointer" })}
        locale={{ emptyText: lens === "review" ? "Nothing waiting for review." : "No registrations here yet — invite a vendor to start." }}
        columns={[
          { title: "Company", render: (_v, r) => <div><div className="font-medium text-ink">{r.company_name || <span className="text-ink-3">not filled yet</span>}</div><div className="text-xs text-ink-2">{r.contact_name ? `${r.contact_name} · ` : ""}{r.contact_email}</div></div> },
          { title: "Status", width: 190, render: (_v, r) => (
            <span className="inline-flex items-center gap-1.5">
              <Tag color={STATUS[r.status]?.color} className="!m-0">{STATUS[r.status]?.label || r.status}</Tag>
              {r.expired && <Tag color="red" className="!m-0">link expired</Tag>}
            </span>) },
          { title: "Progress", width: 170, render: (_v, r) => r.status === "approved" ? <span className="text-xs text-green-700 dark:text-green-400">vendor created</span>
            : r.missing.length === 0 ? <span className="text-xs text-green-700 dark:text-green-400">complete</span>
            : <Tooltip title={r.missing.join(" · ")}><span className="text-xs text-ink-2">{r.missing.length} field{r.missing.length === 1 ? "" : "s"} missing</span></Tooltip> },
          { title: "Invited by", width: 130, render: (_v, r) => <span className="text-ink-2">{r.invited_by_name || "—"}</span> },
          { title: "When", width: 150, render: (_v, r) => <span className="text-xs text-ink-2">{r.submitted_at ? `submitted ${dayjs(r.submitted_at).format("MMM D, HH:mm")}` : r.last_saved_at ? `saved ${dayjs(r.last_saved_at).format("MMM D")}` : `invited ${dayjs(r.invited_at).format("MMM D")}`}{r.expires_at && !["approved", "declined", "withdrawn"].includes(r.status) ? ` · link until ${dayjs(r.expires_at).format("MMM D")}` : ""}</span> },
        ]}
      />

      <InviteVendorModal open={inviting} onClose={() => setInviting(false)} onDone={refresh} />
      {openId && <ReviewDrawer id={openId} onClose={() => setOpenId(null)} onChanged={refresh} />}
    </div>
  );
}

function ReviewDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { message } = App.useApp();
  const { data: r, refetch } = useQuery({ queryKey: ["vendor-registration", id], queryFn: () => api.get<Reg>(`/vendor-registrations/${id}`) });
  const [note, setNote] = useState("");
  const [approve, setApprove] = useState<{ priority: string; commission_value: number | null; commission_unit: string; agreement_kind: string | null; merge_into_company_id: string | null }>({ priority: "B", commission_value: null, commission_unit: "percent", agreement_kind: "msa", merge_into_company_id: null });
  const dupVendors = r?.duplicates?.vendors || [];
  const mustMerge = (r?.duplicates?.verdict === "block") && !approve.merge_into_company_id;
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ sec: string; key: string; value: string } | null>(null);

  useEffect(() => {
    const m = r?.payload?.commercials?.markup;
    if (typeof m === "string") { const n = parseFloat(m); if (!Number.isNaN(n)) setApprove((a) => ({ ...a, commission_value: n })); }
  }, [r?.payload?.commercials?.markup]);

  async function act(path: string, body: Record<string, unknown> = {}, ok?: string) {
    setBusy(true);
    try {
      const out = await api.post<Record<string, unknown>>(`/vendor-registrations/${id}/${path}`, body);
      await refetch(); onChanged();
      if (ok) message.success(ok);
      return out;
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  async function saveField() {
    if (!editing) return;
    const v: unknown = ["skills", "locations", "vendor_type"].includes(editing.key)
      ? editing.value.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) : editing.value;
    await api.patch(`/vendor-registrations/${id}`, { payload: { [editing.sec]: { [editing.key]: v } } });
    setEditing(null); refetch(); onChanged();
  }
  async function openDoc(docId: string) {
    const out = await api.get<{ url: string }>(`/vendor-registrations/${id}/documents/${docId}/url`);
    window.open(out.url, "_blank", "noopener");
  }

  const closed = !!r && ["approved", "declined", "withdrawn"].includes(r.status);
  const approvable = !!r && !closed && r.missing.filter((m) => m !== "Declaration").length === 0 && !mustMerge;

  return (
    <Drawer open width={Math.min(820, typeof window !== "undefined" ? window.innerWidth - 32 : 820)} onClose={onClose}
      title={r ? <span className="inline-flex items-center gap-2 flex-wrap">{r.company_name || r.contact_email}<Tag color={STATUS[r.status]?.color} className="!m-0">{STATUS[r.status]?.label}</Tag>{r.expired && <Tag color="red" className="!m-0">link expired</Tag>}</span> : "Registration"}
      extra={r && !closed && (
        <Tooltip title="Fresh link, another 14 days — for a lost email or an expired link">
          <Button size="small" icon={<MailOutlined />} loading={busy} onClick={() => void act("resend", {}, "Invite resent — new link valid 14 days")}>Resend invite</Button>
        </Tooltip>
      )}
      footer={r && !closed ? (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="text-xs text-ink-2">{approvable ? "Approve creates the vendor with these values, files the documents on it" + (approve.agreement_kind ? ", and sends the agreement to the signatory." : ".") : `Still missing: ${r.missing.filter((m) => m !== "Declaration").join(", ")}`}</div>
          <div className="flex gap-2">
            <Popconfirm title="Decline this registration?" description="The vendor is told, with your note if you wrote one." onConfirm={() => void act("decline", { note }, "Declined")}>
              <Button danger loading={busy}>Decline</Button>
            </Popconfirm>
            <Button loading={busy} onClick={() => void act("changes", { note }, "Sent back with your note — link refreshed")}>Ask for changes</Button>
            <Button type="primary" loading={busy} disabled={!approvable}
              onClick={async () => { const out = await act("approve", { ...approve, notes: note || undefined }); if (out) message.success(out.merged ? `Added to ${out.company_name}${out.agreement_sent ? " · agreement sent" : ""}` : `${out.company_name} is now a vendor${out.agreement_sent ? " · agreement sent" : ""}`); }}>
              {approve.merge_into_company_id ? "Merge & approve" : "Approve"}{approve.agreement_kind ? " & send agreement" : ""}
            </Button>
          </div>
        </div>
      ) : null}
    >
      {!r ? <div className="text-sm text-ink-3">Loading…</div> : (
        <div className="space-y-5">
          <div className="text-[13px] text-ink-2">
            Invited by <b className="text-ink font-medium">{r.invited_by_name || "—"}</b> · {dayjs(r.invited_at).format("MMM D")}
            {r.submitted_at && <> · submitted {dayjs(r.submitted_at).format("MMM D, HH:mm")}</>}
            {r.expires_at && !closed && <> · link valid until <b className="text-ink font-medium">{dayjs(r.expires_at).format("MMM D")}</b></>}
            {r.reviewed_by_name && <> · reviewed by {r.reviewed_by_name}</>}
          </div>
          {r.invite_note && <div className="text-xs text-ink-2 border-l-2 border-line pl-3">Your line: “{r.invite_note}”</div>}
          {r.review_note && r.status === "changes_requested" && <Alert type="info" showIcon message="Sent back with:" description={r.review_note} />}
          {r.duplicates && r.duplicates.verdict !== "none" && <VendorDuplicateWhisper result={r.duplicates} />}
          {r.status === "invited" && <Alert type="info" showIcon message="Not submitted yet" description={r.last_saved_at ? `They started — last saved ${dayjs(r.last_saved_at).format("MMM D, HH:mm")}.` : "They haven't opened the form yet. Resend if the email may not have arrived."} />}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[["Fields", r.missing.filter((m) => !m.includes("certificate") && m !== "Declaration").length === 0 ? "complete" : `${r.missing.filter((m) => !m.includes("certificate") && m !== "Declaration").length} missing`],
              ["Documents", `${r.documents.length} filed${r.missing.some((m) => m.includes("certificate")) ? " · GST/PAN missing" : ""}`],
              ["Type", fmtVal(r.payload?.capabilities?.vendor_type) || "—"],
              ["Skills", fmtVal(r.payload?.capabilities?.skills) || "—"]].map(([k, v]) => (
              <div key={k} className="rounded-md border border-line bg-surface p-2.5"><div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">{k}</div><div className="text-[13px] text-ink mt-0.5 truncate">{v}</div></div>
            ))}
          </div>

          {SECTIONS.map((sec) => (
            <div key={sec.key}>
              <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold mb-1">{sec.title} <span className="normal-case tracking-normal font-normal">· click a value to correct it</span></div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
                {sec.fields.map(([key, label]) => {
                  const val = fmtVal(r.payload?.[sec.key]?.[key]);
                  const isEd = editing?.sec === sec.key && editing.key === key;
                  return (
                    <div key={key} className="py-1.5 border-b border-line">
                      <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">{label}</div>
                      {isEd ? (
                        <Input size="small" autoFocus value={editing!.value} onChange={(e) => setEditing({ ...editing!, value: e.target.value })}
                          onBlur={() => void saveField()} onPressEnter={() => void saveField()} />
                      ) : (
                        <div className={`text-[13.5px] py-0.5 ${closed ? "" : "cursor-text hover:bg-surface-2 rounded px-1 -mx-1"} ${val ? "text-ink" : "text-ink-3"}`}
                          onClick={() => !closed && setEditing({ sec: sec.key, key, value: val })}>{val || "—"}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          <div>
            <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold mb-1">Documents</div>
            {r.documents.length === 0 && <div className="text-xs text-ink-3">Nothing uploaded yet.</div>}
            {r.documents.map((d) => (
              <div key={d.id} className="flex items-center gap-3 py-1.5 border-b border-line text-[13px]">
                <Tag className="!m-0">{DOC_LABEL[d.doc_type || "other"] || d.doc_type}</Tag>
                <span className="text-ink truncate">{d.name}</span>
                <span className="text-xs text-ink-2 ml-auto">{d.size_bytes ? `${Math.round(d.size_bytes / 1024)} KB` : ""}</span>
                <Button size="small" type="link" onClick={() => void openDoc(d.id)}>Open</Button>
              </div>
            ))}
          </div>

          {!closed && (
            <div className="rounded-lg border border-line bg-surface-2/60 p-3 space-y-3">
              <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">On approve</div>
              {dupVendors.length > 0 && (
                <div>
                  <div className="text-xs text-ink-2 mb-1">Create a new vendor, or add these people and papers to one we already have?</div>
                  <Select className="w-full" size="small" value={approve.merge_into_company_id ?? "new"} onChange={(v) => setApprove({ ...approve, merge_into_company_id: v === "new" ? null : v })}
                    options={[{ value: "new", label: dupVendors.some((d) => d.strength === "block") ? "Create a new vendor (blocked — same GSTIN/PAN as an existing one)" : "Create a new vendor" },
                      ...dupVendors.map((d) => ({ value: d.company_id, label: `Merge into ${d.name}${d.owner_name ? ` (owner ${d.owner_name})` : ""} — ${d.reasons[0]}` }))]} />
                </div>
              )}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div><div className="text-xs text-ink-2 mb-1">Priority</div><Select className="w-full" size="small" value={approve.priority} onChange={(v) => setApprove({ ...approve, priority: v })} options={["A", "B", "C"].map((p) => ({ value: p, label: p }))} /></div>
                <div><div className="text-xs text-ink-2 mb-1">Commission</div><InputNumber className="!w-full" size="small" value={approve.commission_value} onChange={(v) => setApprove({ ...approve, commission_value: v == null ? null : Number(v) })} placeholder="15" /></div>
                <div><div className="text-xs text-ink-2 mb-1">Unit</div><Select className="w-full" size="small" value={approve.commission_unit} onChange={(v) => setApprove({ ...approve, commission_unit: v })} options={[{ value: "percent", label: "percent" }, { value: "amount", label: "flat amount" }]} /></div>
                <div><div className="text-xs text-ink-2 mb-1">Agreement</div><Select className="w-full" size="small" value={approve.agreement_kind ?? "none"} onChange={(v) => setApprove({ ...approve, agreement_kind: v === "none" ? null : v })} options={[{ value: "msa", label: "Send MSA" }, { value: "nda", label: "Send NDA" }, { value: "sow", label: "Send SOW" }, { value: "none", label: "Don't send now" }]} /></div>
              </div>
              <div>
                <div className="text-xs text-ink-2 mb-1">Note to the vendor — used by Ask for changes and Decline; kept on the vendor on Approve</div>
                <Input.TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Please upload the GST certificate as a PDF and confirm the signatory's email." />
              </div>
              <div className="text-xs text-ink-2">Owner on approve: <b className="text-ink font-medium">{r.invited_by_name || "you"}</b>. Change it later on the vendor.</div>
            </div>
          )}
          {r.status === "approved" && r.company_id && (
            <Alert type="success" showIcon message="Vendor created" description={<a href={`/admin/vendors?open=${r.company_id}`} className="text-blue-600 dark:text-blue-400">Open the vendor ↗</a>} />
          )}
        </div>
      )}
    </Drawer>
  );
}
