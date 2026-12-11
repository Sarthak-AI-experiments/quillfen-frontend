"use client";

/** Float a requirement to vendors (Phase 1).
 *
 *  Pick vendors → edit what goes out → set the rate THEY see → preview the real
 *  email → send. The sent text is a snapshot, so later edits to the requirement
 *  never rewrite what a vendor was told, and different vendors can be shown
 *  different rates.
 *
 *  Margin (budget − shared rate) is shown to the recruiter only, and only when a
 *  budget is set. It never appears in the email or the WhatsApp text. */
import { useEffect, useMemo, useState } from "react";
import {
  Alert, App, Button, Card, Checkbox, Empty, Input, InputNumber, Modal,
  Popconfirm, Segmented, Select, Table, Tag, Tooltip,
} from "antd";
import {
  SendOutlined, EyeOutlined, WhatsAppOutlined, MailOutlined, CopyOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { jdApi, type VendorOption, type VendorShare } from "@/lib/jds";
import type { JobDescription } from "@/lib/types";
import { SkeletonRows } from "@/components/ui";
import { downloadDocument } from "@/lib/candidates";
import { EmptyState } from "@/components/EmptyState";

const STATUS_TONE: Record<VendorShare["status"], string | undefined> = {
  sent: undefined,
  viewed: "blue",
  responded: "green",
  declined: "red",
};

function money(n?: number | null, cur?: string | null): string {
  if (n == null) return "—";
  const sym = ({ INR: "₹", USD: "$", GBP: "£", EUR: "€" } as Record<string, string>)[(cur || "INR").toUpperCase()] || "";
  return `${sym}${n.toLocaleString()}`;
}

export function VendorShareBlock({ jd }: { jd: JobDescription }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [composing, setComposing] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["jd-vendor-shares", jd.id],
    queryFn: () => jdApi.listVendorShares(jd.id),
  });
  const shares = data?.rows || [];

  const responded = shares.filter((s) => s.status === "responded").length;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm font-semibold text-ink">Vendors</span>
        {shares.length > 0 && (
          <span className="text-xs text-ink-2 tabular-nums">
            {shares.length} sent{responded > 0 ? ` · ${responded} replied` : ""}
          </span>
        )}
        <span className="flex-1" />
        <Button size="small" icon={<SendOutlined />} onClick={() => setComposing(true)}>
          Float to vendors
        </Button>
      </div>

      {isLoading ? (
        <SkeletonRows rows={2} cols={3} />
      ) : shares.length === 0 ? (
        <EmptyState
          title="Not shared with any vendor yet"
          description="Send this requirement to your vendors by email or WhatsApp, each with the rate you want them to see."
          primaryAction={{ label: "Float to vendors", onClick: () => setComposing(true) }}
        />
      ) : (
        <Table<VendorShare>
          rowKey="id"
          size="small"
          dataSource={shares}
          pagination={false}
          // The rows carry their own layout; a Vendor/Actions header line
          // would just label the obvious.
          showHeader={false}
          columns={[
            { key: "share", render: (_, s) => <ShareSummary share={s} /> },
            {
              key: "actions", align: "right" as const, width: 1,
              render: (_, s) => <ShareActions share={s} jdId={jd.id} />,
            },
          ]}
          expandable={{
            // Only rows with something to read get the expander — a share
            // that was merely sent has no reply or profiles to show.
            rowExpandable: (s) =>
              s.status === "responded" || (s.profiles_received || 0) > 0,
            // Mounted only when expanded, so the detail fetch stays lazy.
            expandedRowRender: (s) => <ShareDetail share={s} />,
          }}
        />
      )}

      <ComposeModal
        open={composing}
        jd={jd}
        budget={data?.budget_monthly ?? null}
        budgetCurrency={data?.budget_currency ?? null}
        onClose={() => setComposing(false)}
        onSent={(n) => {
          message.success(`Sent to ${n} vendor${n === 1 ? "" : "s"}`);
          qc.invalidateQueries({ queryKey: ["jd-vendor-shares", jd.id] });
          qc.invalidateQueries({ queryKey: ["jds"] });
          setComposing(false);
        }}
      />
    </div>
  );
}

/** The stored values are lowercase enums; every other tag in the app is
 *  sentence case, so map rather than print raw. */
const STATUS_LABEL: Record<string, string> = {
  sent: "Sent", viewed: "Viewed", responded: "Replied", declined: "Declined",
};

/** The row's identity: who, where it stands, what was offered. */
function ShareSummary({ share }: { share: VendorShare }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2 min-w-0">
        <Tooltip title={share.vendor_name || undefined}>
          <span className="font-medium text-sm truncate">{share.vendor_name || "Vendor"}</span>
        </Tooltip>
        <Tag color={STATUS_TONE[share.status]} className="!mr-0">
          {STATUS_LABEL[share.status] || share.status}
        </Tag>
        {share.channel === "whatsapp" && (
          <Tooltip title="Shared over WhatsApp"><WhatsAppOutlined className="!text-green-600 dark:!text-green-400" /></Tooltip>
        )}
      </div>
      <div className="text-xs text-ink-3 truncate">
        {[
          share.contact_email,
          money(share.monthly_rate, share.rate_currency) + "/mo",
          share.sent_at ? dayjs(share.sent_at).format("MMM D") : null,
          share.sent_by_name,
        ].filter(Boolean).join(" · ")}
      </div>
      {share.response_note && (
        <div className="text-xs text-ink-2 mt-1 whitespace-pre-wrap">{share.response_note}</div>
      )}
    </div>
  );
}

function ShareActions({ share, jdId }: { share: VendorShare; jdId: string }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  // Which action is running — a single `busy` flag put a spinner on every
  // button at once, so clicking Resend looked like it was also marking the
  // share responded and declined.
  const [busy, setBusy] = useState<null | "resend" | "responded" | "declined" | "sent">(null);

  async function setStatus(status: "responded" | "declined" | "sent") {
    setBusy(status);
    try {
      await jdApi.updateVendorShare(share.id, { status });
      qc.invalidateQueries({ queryKey: ["jd-vendor-shares", jdId] });
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(null); }
  }

  async function resend() {
    setBusy("resend");
    try {
      await jdApi.resendVendorShare(share.id);
      message.success("Sent again with a fresh link");
      qc.invalidateQueries({ queryKey: ["jd-vendor-shares", jdId] });
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(null); }
  }

  async function remove() {
    try {
      await jdApi.deleteVendorShare(share.id);
      message.success("Removed from the list");
      qc.invalidateQueries({ queryKey: ["jd-vendor-shares", jdId] });
    } catch (e) { message.error((e as Error).message); }
  }

  return (
    <div className="flex items-center gap-1 justify-end whitespace-nowrap">
      {share.channel === "email" && (
        <Tooltip title="Sends the same requirement again with a new link. The old link stops working.">
          <Button size="small" type="text" loading={busy === "resend"} disabled={!!busy} onClick={resend}>
            Resend
          </Button>
        </Tooltip>
      )}
      {share.status !== "responded" && (
        <Button
          size="small" type="text"
          loading={busy === "responded"} disabled={!!busy}
          onClick={() => setStatus("responded")}
        >
          Mark responded
        </Button>
      )}
      {share.status !== "declined" && share.status !== "responded" && (
        <Button
          size="small" type="text" className="!text-ink-3"
          loading={busy === "declined"} disabled={!!busy}
          onClick={() => setStatus("declined")}
        >
          Mark declined
        </Button>
      )}
      {/* Both marks were one-way: a mis-click was permanent and the row then
          offered only Resend and delete. Undo returns it to where it was. */}
      {(share.status === "responded" || share.status === "declined") && !share.response_note && (
        <Tooltip title="Put this back to sent — use it if you marked the wrong row">
          <Button
            size="small" type="text" className="!text-ink-3"
            loading={busy === "sent"} disabled={!!busy}
            onClick={() => setStatus("sent")}
          >
            Undo
          </Button>
        </Tooltip>
      )}
      <Popconfirm title="Remove from this list?" description="The email already went out; this only tidies the view." onConfirm={remove} okText="Remove">
        <Button
          size="small" type="text" aria-label={`Remove ${share.vendor_name || "vendor"} from this list`}
          className="!text-ink-3 hover:!text-red-500"
        >✕</Button>
      </Popconfirm>
    </div>
  );
}

/** The reply and its profiles. Rendered only while the row is expanded, so
 *  the fetch stays lazy — a requirement can carry many shares. */
function ShareDetail({ share }: { share: VendorShare }) {
  const { data: detail, isLoading: loadingDetail } = useQuery({
    queryKey: ["vendor-share-detail", share.id],
    queryFn: () => jdApi.vendorShareDetail(share.id),
  });

  return (
    <div className="px-1 py-0.5">
        {loadingDetail || !detail ? (
          <SkeletonRows rows={2} cols={3} />
        ) : (
          <>
            {detail.share.response_note && (
              <div className="mb-3">
                <div className="text-[11px] uppercase tracking-wide text-ink-3 mb-1">
                  What they said
                </div>
                <div className="text-sm text-ink whitespace-pre-wrap">
                  {detail.share.response_note}
                </div>
              </div>
            )}

            <div className="text-[11px] uppercase tracking-wide text-ink-3 mb-1.5">
              Profiles from this vendor
              {detail.margin != null && (
                <span className="ml-2 normal-case tracking-normal text-ink-3">
                  · your margin {money(detail.margin, detail.share.rate_currency)}/mo
                </span>
              )}
            </div>

            {detail.profiles.length === 0 ? (
              <p className="text-sm text-ink-3">
                No profiles yet — they replied without attaching any.
              </p>
            ) : (
              <div className="space-y-1.5">
                {detail.profiles.map((p) => {
                  // Over the rate we offered is the thing a recruiter needs to
                  // spot instantly.
                  const over = p.quoted_monthly_rate != null
                    && share.monthly_rate != null
                    && p.quoted_monthly_rate > share.monthly_rate;
                  return (
                    <div key={p.assignment_id} className="flex items-center gap-2 text-sm bg-surface rounded-md border border-line px-2.5 py-1.5">
                      <span className="font-medium truncate min-w-0">{p.candidate_name || "Unnamed"}</span>
                      <Tag className="!mr-0">{p.status}</Tag>
                      {p.quoted_monthly_rate != null && (
                        <Tooltip title={over ? `Above the ${money(share.monthly_rate, share.rate_currency)} you offered` : "At or below the rate you offered"}>
                          <span className={`text-xs tabular-nums ${over ? "text-amber-600 dark:text-amber-400 font-medium" : "text-ink-2"}`}>
                            {money(p.quoted_monthly_rate, p.quoted_currency)}/mo
                          </span>
                        </Tooltip>
                      )}
                      <span className="text-xs text-ink-3 truncate">
                        {p.source === "vendor_email" ? "emailed" : p.source === "vendor_portal" ? "portal" : "added"}
                      </span>
                      <span className="flex-1" />
                      {p.resume_document_id && (
                        <Button
                          size="small" type="link" className="!px-1"
                          onClick={() => void downloadDocument(p.resume_document_id!)}
                        >
                          CV
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
    </div>
  );
}

/** The float flow on its own. VendorShareBlock renders it below the share
 *  list; the requirements-row expander opens it directly, so there is never a
 *  modal inside a modal (Satish, 2026-08-28). */
export function ComposeModal({
  open, jd, budget = null, budgetCurrency = null, onClose, onSent,
}: {
  open: boolean;
  jd: JobDescription;
  budget?: number | null;
  budgetCurrency?: string | null;
  onClose: () => void;
  onSent: (count: number) => void;
}) {
  const { message } = App.useApp();
  const [step, setStep] = useState<"pick" | "compose">("pick");
  const [picked, setPicked] = useState<Record<string, string>>({}); // companyId → contact email
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [rate, setRate] = useState<number | null>(null);
  const [currency, setCurrency] = useState("INR");
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [previewing, setPreviewing] = useState(false);
  const [sending, setSending] = useState(false);
  const [vendorQuery, setVendorQuery] = useState("");

  const { data: vendors, isLoading } = useQuery({
    queryKey: ["jd-vendor-options", jd.id],
    queryFn: () => jdApi.vendorOptions(jd.id),
    enabled: open,
  });

  // Seed the editable copy from the requirement each time the modal opens.
  useEffect(() => {
    if (!open) return;
    setStep("pick");
    setPicked({});
    setTitle(jd.title || "");
    setDesc(jd.description || "");
    setRate(null);
    setChannel("email");
    setVendorQuery("");
    setCurrency(budgetCurrency || "INR");
  }, [open, jd.id, jd.title, jd.description, budgetCurrency]);

  // Order by usefulness, not alphabet: vendors you can actually reach first,
  // most-recently-floated-to at the top of those. Unreachable ones sink.
  const shownVendors = useMemo(() => {
    const q = vendorQuery.trim().toLowerCase();
    const list = (vendors || []).filter((v) => !q || v.name.toLowerCase().includes(q));
    return [...list].sort((a, b) => {
      const ra = a.contacts.length > 0, rb = b.contacts.length > 0;
      if (ra !== rb) return ra ? -1 : 1;
      const ta = a.last_shared_at ? new Date(a.last_shared_at).getTime() : 0;
      const tb = b.last_shared_at ? new Date(b.last_shared_at).getTime() : 0;
      if (ta !== tb) return tb - ta;
      return a.name.localeCompare(b.name);
    });
  }, [vendors, vendorQuery]);
  const selectableShown = useMemo(
    () => shownVendors.filter((v) => v.contacts.length > 0),
    [shownVendors],
  );
  const unreachableCount = (vendors || []).filter((v) => v.contacts.length === 0).length;

  const chosen = Object.entries(picked);
  const margin = budget != null && rate != null ? budget - rate : null;

  async function send() {
    if (!chosen.length) { message.warning("Pick at least one vendor"); return; }
    if (!title.trim()) { message.warning("The requirement needs a title"); return; }
    setSending(true);
    try {
      const targets = chosen.map(([company_id, email]) => {
        const v = (vendors || []).find((x) => x.company_id === company_id);
        const c = v?.contacts.find((x) => x.email === email);
        return { vendor_company_id: company_id, contact_email: email, contact_name: c?.name || undefined };
      });
      const rows = await jdApi.createVendorShares(jd.id, {
        targets,
        sent_title: title.trim(),
        sent_description: desc.trim() || undefined,
        monthly_rate: rate,
        rate_currency: currency,
        channel,
      });
      onSent(rows.length);
    } catch (e) { message.error((e as Error).message); }
    finally { setSending(false); }
  }

  return (
    <>
      <Modal
        open={open}
        onCancel={onClose}
        width={720}
        title={step === "pick" ? "Float to vendors — pick recipients" : "Float to vendors — what goes out"}
        footer={
          step === "pick" ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-ink-2">
                {chosen.length ? `${chosen.length} selected` : "Tick the vendors to send to"}
              </span>
              <span className="flex-1" />
              <Button onClick={onClose}>Cancel</Button>
              <Button type="primary" disabled={!chosen.length} onClick={() => setStep("compose")}>
                Next — edit the message
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Button onClick={() => setStep("pick")}>Back</Button>
              <span className="flex-1" />
              <Button icon={<EyeOutlined />} onClick={() => setPreviewing(true)}>Preview</Button>
              <Button type="primary" icon={<SendOutlined />} loading={sending} onClick={send}>
                {channel === "whatsapp"
                  ? `Record ${chosen.length} WhatsApp share${chosen.length === 1 ? "" : "s"}`
                  : `Send to ${chosen.length} vendor${chosen.length === 1 ? "" : "s"}`}
              </Button>
            </div>
          )
        }
      >
        {step === "pick" ? (
          isLoading ? <SkeletonRows rows={4} cols={2} />
          : !(vendors || []).length ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="No vendor companies yet — add them under Talent → Vendors, with a SPOC email."
            />
          ) : (
            <>
            {/* At 20+ vendors an alphabetical wall of cards is unusable:
                search, select-all and a compact row (Satish, 2026-08-28). */}
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <Input.Search
                allowClear placeholder="Search vendor" style={{ width: 220 }}
                value={vendorQuery} onChange={(e) => setVendorQuery(e.target.value)}
              />
              <Button
                size="small"
                disabled={!selectableShown.length}
                onClick={() => {
                  const all = Object.fromEntries(
                    selectableShown.map((v) => [v.company_id, picked[v.company_id] || v.contacts[0].email]),
                  );
                  setPicked((p) => ({ ...p, ...all }));
                }}
              >
                Select all {selectableShown.length ? `(${selectableShown.length})` : ""}
              </Button>
              {chosen.length > 0 && (
                <Button size="small" type="text" onClick={() => setPicked({})}>Clear</Button>
              )}
              <span className="flex-1" />
              <span className="text-xs text-ink-3">
                {unreachableCount > 0 && `${unreachableCount} without an email`}
              </span>
            </div>
            <div className="space-y-1 max-h-[46vh] overflow-y-auto pr-1">
              {shownVendors.map((v) => (
                <VendorPickRow
                  key={v.company_id}
                  vendor={v}
                  selectedEmail={picked[v.company_id]}
                  onChange={(email) => setPicked((p) => {
                    const next = { ...p };
                    if (!email) delete next[v.company_id];
                    else next[v.company_id] = email;
                    return next;
                  })}
                />
              ))}
              {shownVendors.length === 0 && (
                <div className="text-sm text-ink-3 text-center py-6">No vendors match.</div>
              )}
            </div>
            </>
          )
        ) : (
          <div className="space-y-3">
            <Segmented
              value={channel}
              onChange={(v) => setChannel(v as "email" | "whatsapp")}
              options={[
                { value: "email", label: <span><MailOutlined /> Email</span> },
                { value: "whatsapp", label: <span><WhatsAppOutlined /> WhatsApp</span> },
              ]}
            />
            {channel === "whatsapp" && (
              <Alert
                type="info"
                showIcon
                message="WhatsApp opens with the message ready — you send it from your own account. Recording it here keeps the requirement's history complete."
              />
            )}

            {(() => {
              // Privacy: vendors must not learn the client from us. The title is
              // scrubbed server-side regardless; the description is the team's call.
              const client = (jd.client_company_name || "").trim();
              const first = client.split(/[\s,.\-–—(]+/)[0] || "";
              const terms = client ? [client, ...(first.length >= 4 && first.toLowerCase() !== client.toLowerCase() ? [first] : [])] : [];
              const hit = (t: string) => terms.some((x) => t.toLowerCase().includes(x.toLowerCase()));
              const strip = (t: string) => terms.reduce((acc, x) => acc.replace(new RegExp(x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), ""), t)
                .replace(/\(\s*\)/g, "").replace(/\s*[-–—|/@:]\s*$/g, "").replace(/^\s*[-–—|/@:]\s*/g, "").replace(/\s{2,}/g, " ").trim();
              if (!terms.length || (!hit(title) && !hit(desc))) return null;
              return (
                <Alert
                  type="warning" showIcon className="!mb-1"
                  message={`The client's name (${client}) appears in what you're about to send`}
                  description={
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {hit(title) && <span>Titles are always sent without it. <a onClick={() => setTitle(strip(title))}>Remove from title</a></span>}
                      {hit(desc) && <span>The requirement text is your call — <a onClick={() => setDesc(strip(desc))}>remove the mentions</a> or keep them deliberately.</span>}
                    </div>
                  }
                />
              );
            })()}
            <div>
              <div className="text-xs text-ink-2 mb-1">Title vendors see</div>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
            </div>

            <div>
              <div className="text-xs text-ink-2 mb-1">
                Requirement text — edit freely; this does not change the requirement itself
              </div>
              <Input.TextArea
                rows={8}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Skills, experience, location, engagement type… Add or remove anything before it goes out."
              />
            </div>

            <div className="flex items-end gap-3 flex-wrap">
              <div>
                <div className="text-xs text-ink-2 mb-1">Monthly rate for vendors</div>
                <div className="flex gap-1.5">
                  <Select
                    value={currency} onChange={setCurrency} style={{ width: 90 }}
                    options={[{ value: "INR", label: "₹ INR" }, { value: "USD", label: "$ USD" }]}
                  />
                  <InputNumber
                    value={rate} onChange={setRate} min={0} step={5000} style={{ width: 150 }}
                    placeholder="85000"
                    formatter={(v) => (v ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : "")}
                    parser={(v) => Number((v || "").replace(/[^\d]/g, "")) || 0}
                  />
                </div>
              </div>
              {/* Internal only — never in the email or the WhatsApp text. */}
              {budget != null && (
                <div className="text-xs">
                  <div className="text-ink-2 mb-1">Your budget {money(budget, budgetCurrency)}</div>
                  {margin != null ? (
                    <span className={margin >= 0 ? "text-emerald-600 dark:text-emerald-400 font-medium" : "text-red-600 dark:text-red-400 font-medium"}>
                      {/* A negative margin means the rate is ABOVE budget.
                          "below budget" read as the safe direction on a red
                          number, which is exactly backwards. */}
                      Margin {money(margin, currency)}/mo
                      {margin < 0 ? " — the rate is over your budget" : ""}
                    </span>
                  ) : <span className="text-ink-3">Set a rate to see margin</span>}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <PreviewModal
        open={previewing}
        jdId={jd.id}
        title={title}
        desc={desc}
        rate={rate}
        currency={currency}
        channel={channel}
        onClose={() => setPreviewing(false)}
      />
    </>
  );
}

function VendorPickRow({
  vendor, selectedEmail, onChange,
}: {
  vendor: VendorOption;
  selectedEmail?: string;
  onChange: (email: string | null) => void;
}) {
  const hasContacts = vendor.contacts.length > 0;
  const checked = !!selectedEmail;
  return (
    // One compact line per vendor: at 20+ the old card cost 132px each and
    // showed four at a time.
    // The checkbox is the real control. This used to be role="checkbox" on the
    // container with an inert Checkbox inside — but that role permits no
    // interactive descendants, and the contact Select below is one: keyboard
    // Enter/Space inside it bubbled up and deselected the vendor while you
    // were choosing which address to email. The row still toggles on click
    // for the mouse, without claiming a role it cannot honour.
    <div
      onClick={(e) => {
        if (!hasContacts) return;
        // Let the checkbox and the Select handle their own events.
        if ((e.target as HTMLElement).closest(".ant-select, .ant-checkbox-wrapper")) return;
        onChange(checked ? null : vendor.contacts[0].email);
      }}
      className={`flex items-center gap-2.5 rounded-md border px-2.5 py-1.5 ${
        checked ? "border-indigo-300 dark:border-indigo-700 bg-indigo-50/50 dark:bg-indigo-900/25" : "border-line hover:border-line"
      } ${hasContacts ? "cursor-pointer" : "opacity-60 cursor-not-allowed"}`}
    >
      <>
        <Checkbox
          checked={checked}
          disabled={!hasContacts}
          aria-label={vendor.name}
          onChange={() => onChange(checked ? null : vendor.contacts[0].email)}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-medium text-sm truncate">{vendor.name}</span>
            {vendor.priority && <Tag className="!mr-0">{vendor.priority}</Tag>}
            {vendor.already_shared && (
              <Tooltip title="This requirement has already gone to this vendor — sending again is fine (rates get renegotiated).">
                <Tag color="blue" className="!mr-0">already sent</Tag>
              </Tooltip>
            )}
          </div>
          <div className="text-[11px] text-ink-3 truncate">
            {hasContacts
              ? [
                  vendor.shares_sent ? `${vendor.shares_sent} sent` : "never used",
                  vendor.profiles_received ? `${vendor.profiles_received} back` : null,
                  vendor.last_shared_at ? dayjs(vendor.last_shared_at).format("MMM D") : null,
                  selectedEmail,
                ].filter(Boolean).join(" · ")
              : "No email on file — add one under Talent → Vendors"}
          </div>
        </div>
        {hasContacts && checked && vendor.contacts.length > 1 && (
          <Select
            size="small"
            value={selectedEmail}
            onChange={(v) => onChange(v)}
            style={{ minWidth: 190 }}
            aria-label={`Which contact at ${vendor.name}`}
            options={vendor.contacts.map((c) => ({
              value: c.email,
              label: `${c.label} · ${c.name || c.email}`,
            }))}
          />
        )}
      </>
    </div>
  );
}

export function PreviewModal({
  open, jdId, title, desc, rate, currency, channel, onClose,
}: {
  open: boolean; jdId: string; title: string; desc: string;
  rate: number | null; currency: string; channel: "email" | "whatsapp";
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { data, isLoading } = useQuery({
    queryKey: ["vendor-share-preview", jdId, title, desc, rate, currency],
    queryFn: () => jdApi.previewVendorShare(jdId, {
      sent_title: title, sent_description: desc || undefined,
      monthly_rate: rate, rate_currency: currency,
    }),
    enabled: open && !!title.trim(),
  });

  const waHref = useMemo(
    () => data ? `https://wa.me/?text=${encodeURIComponent(data.whatsapp_text)}` : "#",
    [data],
  );

  return (
    <Modal
      open={open} onCancel={onClose} width={680}
      title={channel === "whatsapp" ? "WhatsApp message preview" : "Email preview"}
      footer={
        channel === "whatsapp" ? (
          <div className="flex gap-2 justify-end">
            <Button icon={<CopyOutlined />} onClick={() => {
              if (data) { void navigator.clipboard.writeText(data.whatsapp_text); message.success("Copied"); }
            }}>Copy text</Button>
            <Button type="primary" icon={<WhatsAppOutlined />} href={waHref} target="_blank">
              Open WhatsApp
            </Button>
          </div>
        ) : <Button onClick={onClose}>Close</Button>
      }
    >
      {isLoading || !data ? <SkeletonRows rows={6} cols={2} /> : channel === "whatsapp" ? (
        <pre className="whitespace-pre-wrap text-sm bg-surface-2 border border-line rounded-lg p-3 font-sans">
          {data.whatsapp_text}
        </pre>
      ) : (
        <div>
          <div className="text-xs text-ink-2 mb-1">Subject</div>
          <div className="text-sm font-medium mb-3">{data.subject}</div>
          {/* The real rendered template — not an approximation of it. */}
          <iframe
            title="Email preview"
            srcDoc={data.html}
            className="w-full h-[420px] rounded-lg border border-line bg-surface"
          />
        </div>
      )}
    </Modal>
  );
}
