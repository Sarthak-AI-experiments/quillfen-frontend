"use client";

/**
 * The living sheet — lead generation rebuilt to the shape of the team's
 * Excel tracker (see the plan artifact). One grid, their exact columns,
 * Excel-grade typing. The rule that governs everything here: the page may
 * never require anything Excel doesn't require. Power is ambient — parsing,
 * sorting, whispering — never a workflow step.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRequirePermission } from "@/lib/permissions";
import { AgGridReact } from "ag-grid-react";
import {
  AllCommunityModule, ModuleRegistry, colorSchemeDark, themeQuartz,
  type CellStyle, type CellValueChangedEvent, type ColDef,
} from "ag-grid-community";
import {
  Alert, App, Badge, Button, Dropdown, Input, Modal, Popconfirm, Segmented, Select, Skeleton, Tag, Tooltip, Upload,
} from "antd";
import {
  DeleteOutlined, MailOutlined, PlusOutlined, ShareAltOutlined, ShopOutlined, UploadOutlined, UserSwitchOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Popover } from "antd";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { useTheme } from "@/components/ThemeProvider";
import { ChannelChips, FollowUpTrail, OpenFileButton, tint, type Lead } from "@/components/leads/leadKit";
import LeadFileDrawer from "@/components/leads/LeadFileDrawer";
import { Alert as AntAlert, Drawer as AntDrawer, Input as AntInput, Tag as AntTag } from "antd";

ModuleRegistry.registerModules([AllCommunityModule]);

interface ListResp { rows: Lead[]; owners: Record<string, string>; members: { id: string; name: string }[] }

// Excel's highlighter with fixed team meanings — a picker, never a cycle:
// a cycle reads as random because what you get depends on where you started.
const DEFAULT_HIGHLIGHT_BG: Record<string, string> = {
  yellow: "#fef9c3", green: "#dcfce7", blue: "#dbeafe", pink: "#fce7f3",
};
const HIGHLIGHT_MEANING: [string, string][] = [
  ["yellow", "Warm — showed interest"],
  ["green", "Worked — batch done"],
  ["blue", "Priority — chase this week"],
];

function HighlightPicker({ value, onPick, colors }: { value: string | null; onPick: (v: string | null) => void; colors: Record<string, string> }) {
  const { effective } = useTheme();
  return (
    <Popover
      trigger="click"
      content={
        <div className="space-y-1">
          {HIGHLIGHT_MEANING.map(([c, label]) => (
            <div key={c}
              className="flex items-center gap-2 px-2 py-1 rounded cursor-pointer hover:bg-surface-2 text-xs"
              onClick={() => onPick(c)}>
              <span className="w-3.5 h-3.5 rounded-full border border-black/10 dark:border-white/10" style={{ background: tint(colors[c], effective === "dark") }} />
              {label}
            </div>
          ))}
          <div className="flex items-center gap-2 px-2 py-1 rounded cursor-pointer hover:bg-surface-2 text-xs text-ink-2"
            onClick={() => onPick(null)}>
            <span className="w-3.5 h-3.5 rounded-full border border-dashed border-line" />
            Clear
          </div>
        </div>
      }
    >
      <span className="cursor-pointer text-sm" style={{ color: value ? undefined : "rgb(var(--color-text-faint))" }}
        onClick={(e) => e.stopPropagation()}>
        {value ? "●" : "○"}
      </span>
    </Popover>
  );
}

/** Share with colleagues — ownership stays, they get the row on their sheet. */
function ShareModal({ leadIds, members, meId, onClose, onDone }: {
  leadIds: string[]; members: { id: string; name: string }[]; meId?: string; onClose: () => void; onDone: () => void;
}) {
  const { message } = App.useApp();
  const [who, setWho] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const r = await api.post<{ shared: number }>("/bd-leads/bulk-share", { ids: leadIds, user_ids: who, note });
      message.success(r.shared ? `Shared with ${who.length} colleague${who.length === 1 ? "" : "s"}` : "Already shared with them");
      onDone(); onClose();
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <Modal open title={`Share ${leadIds.length} lead${leadIds.length === 1 ? "" : "s"}`} okText="Share"
      okButtonProps={{ disabled: !who.length }} confirmLoading={busy} onOk={go} onCancel={onClose}>
      <div className="space-y-3">
        <div className="text-xs text-ink-2">They get the row on their sheet and can work it with you — ownership stays where it is. Assign moves a lead; share doesn&rsquo;t.</div>
        <Select mode="multiple" className="w-full" placeholder="Colleagues…" value={who} onChange={setWho}
          optionFilterProp="label" options={members.filter((m) => m.id !== meId).map((m) => ({ value: m.id, label: m.name }))} />
        <Input.TextArea rows={2} placeholder="A line for them — what you'd like them to take (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}

function RemarkTrail({ leadId }: { leadId: string }) {
  const { data } = useQuery({
    queryKey: ["bd-lead-trail", leadId],
    queryFn: () => api.get<{ field: string; new_value: string | null; by: string | null; at: string }[]>(
      `/bd-leads/${leadId}/history?field=remarks`),
    staleTime: 30_000,
  });
  if (!data) return <span className="text-xs text-ink-3">…</span>;
  if (!data.length) return <span className="text-xs text-ink-3">No earlier remarks.</span>;
  return (
    <div className="max-w-[340px] space-y-1.5">
      {data.slice(0, 8).map((e, i) => (
        <div key={i} className="text-xs">
          <span className="text-ink-3">{dayjs(e.at).format("MMM D")}{e.by ? ` · ${e.by.split(" ")[0]}` : ""} — </span>
          <span className="text-ink">{e.new_value || "(cleared)"}</span>
        </div>
      ))}
    </div>
  );
}

interface OutreachTemplate { id: string; family_id: string; name: string; subject: string | null; body: string; stage: "cold" | "followup" | "warm" | "dormant"; requires_opener: boolean }
const STAGE_LABEL: Record<OutreachTemplate["stage"], string> = { cold: "Cold", followup: "Follow-up", warm: "Warm", dormant: "Dormant" };
const STAGE_TONE: Record<OutreachTemplate["stage"], string> = { cold: "geekblue", followup: "gold", warm: "green", dormant: "default" };
interface OutreachPreview {
  sendable: number; remaining_today: number; cap: number;
  blocked: { lead_id: string; name: string | null; reason: string }[];
  sample: { to: string; subject: string; body: string } | null;
  items: { lead_id: string; to: string; name: string | null; company: string | null; subject: string; body: string; html: string; opener_missing: boolean }[];
  needs_opener: boolean;
  sender: { name: string; from_email: string; reply_to: string; cc: string[]; policy: "own" | "shared"; signature_complete: boolean; missing: string[] };
  default_followup_days: number;
}

/** Email from the row. A drawer, not a modal: recipients with their opener
 *  lines on the left, exactly what each one receives on the right. A template
 *  with an {{opener}} slot never sends until every line is written. */
function ComposeModal({ leadIds, onClose, onSent }: {
  leadIds: string[]; onClose: () => void; onSent: () => void;
}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [openers, setOpeners] = useState<Record<string, string>>({});
  const [debounced, setDebounced] = useState<Record<string, string>>({});
  const [focus, setFocus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sig, setSig] = useState<{ phone: string; linkedin_url: string } | null>(null);
  const single = leadIds.length === 1;
  useEffect(() => { const t = setTimeout(() => setDebounced(openers), 400); return () => clearTimeout(t); }, [openers]);

  const { data: templates } = useQuery({
    queryKey: ["bd-outreach-templates"],
    queryFn: () => api.get<OutreachTemplate[]>("/bd-leads/outreach-templates"),
  });

  const { data: preview } = useQuery({
    queryKey: ["bd-outreach-preview", leadIds, templateId, single ? subject : "", single ? body : "", debounced],
    queryFn: () => api.post<OutreachPreview>("/bd-leads/outreach/preview", {
      lead_ids: leadIds, template_id: templateId,
      subject: single && subject ? subject : undefined,
      body: single && body ? body : undefined,
      openers: debounced,
    }),
    enabled: !!templateId || (single && !!subject && !!body),
  });

  function pickTemplate(id: string) {
    setTemplateId(id);
    const t = templates?.find((x) => x.id === id);
    if (t && single) { setSubject(t.subject || ""); setBody(t.body); }
  }

  const items = preview?.items || [];
  const focused = items.find((x) => x.lead_id === focus) || items[0] || null;
  const missingOpeners = preview?.needs_opener ? items.filter((x) => !(openers[x.lead_id] || "").trim()).length : 0;
  const ready = preview ? Math.max(0, items.length - missingOpeners) : 0;
  const canSend = !!preview && ready > 0 && missingOpeners === 0;

  async function send() {
    setBusy(true);
    try {
      const r = await api.post<{ sent: number; blocked: { reason: string }[] }>("/bd-leads/outreach/send", {
        lead_ids: leadIds, template_id: templateId,
        subject: single && subject ? subject : undefined,
        body: single && body ? body : undefined,
        openers,
      });
      message.success(`Sent to ${r.sent} lead${r.sent === 1 ? "" : "s"}${r.blocked.length ? ` · ${r.blocked.length} skipped` : ""}`);
      onSent();
      onClose();
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }

  async function saveSignature() {
    if (!sig) return;
    await api.patch("/auth/me/signature", sig);
    setSig(null);
    qc.invalidateQueries({ queryKey: ["bd-outreach-preview"] });
    qc.invalidateQueries({ queryKey: ["bd-team"] });
    message.success("Signature updated");
  }

  return (
    <AntDrawer
      open width={Math.min(960, typeof window !== "undefined" ? window.innerWidth - 48 : 960)} onClose={onClose}
      title={`Email ${leadIds.length} lead${single ? "" : "s"}`}
      footer={
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="text-xs text-ink-2">
            {preview ? (
              <>
                <b className="text-ink font-medium">{ready} ready</b>
                {missingOpeners > 0 && <> · {missingOpeners} waiting for an opener</>}
                {preview.blocked.length > 0 && <> · {preview.blocked.length} skipped</>}
                {" · "}<b className="text-ink font-medium">{preview.remaining_today}</b> of {preview.cap} left today
              </>
            ) : "Pick a template to see who will receive what."}
          </div>
          <div className="flex gap-2">
            <Button onClick={onClose}>Close</Button>
            <Button type="primary" disabled={!canSend} loading={busy} onClick={send}>
              Send{preview ? ` ${ready}` : ""}
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(340px,420px)_1fr] gap-4">
        <div className="space-y-3">
          {preview?.sender && (
            <div className="text-xs text-ink-2">
              From <b className="text-ink font-medium">{preview.sender.name} &lt;{preview.sender.from_email}&gt;</b>
              {preview.sender.cc.length > 0 && <> · CC {preview.sender.cc.join(", ")}</>}
            </div>
          )}
          {preview?.sender && !preview.sender.signature_complete && (
            <AntAlert
              type="warning" showIcon
              message={`Your signature is missing ${preview.sender.missing.join(" and ")}`}
              description={
                sig ? (
                  <div className="flex flex-wrap gap-2 mt-1">
                    <AntInput size="small" className="!w-44" placeholder="Mobile, e.g. +91-98…" value={sig.phone} onChange={(e) => setSig({ ...sig, phone: e.target.value })} />
                    <AntInput size="small" className="!w-56" placeholder="linkedin.com/in/…" value={sig.linkedin_url} onChange={(e) => setSig({ ...sig, linkedin_url: e.target.value })} />
                    <Button size="small" type="primary" onClick={saveSignature}>Save</Button>
                  </div>
                ) : <span>Prospects see it under every email. <a onClick={() => setSig({ phone: "", linkedin_url: "" })}>Add it now</a> — takes ten seconds.</span>
              }
            />
          )}
          <Select
            className="w-full" placeholder="Pick a template…" value={templateId} onChange={pickTemplate}
            options={(templates || []).map((t) => ({ value: t.id, label: t.name }))}
            optionRender={(opt) => {
              const t = (templates || []).find((x) => x.id === opt.value);
              return t ? (
                <span className="inline-flex items-center gap-2">
                  <AntTag color={STAGE_TONE[t.stage]} className="!m-0">{STAGE_LABEL[t.stage]}</AntTag>
                  <span>{t.name}</span>
                  {t.requires_opener && <span className="text-[10px] text-amber-600 dark:text-amber-400">opener</span>}
                </span>
              ) : opt.label;
            }}
          />
          {single && templateId && (
            <>
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" />
              <Input.TextArea rows={7} value={body} onChange={(e) => setBody(e.target.value)} />
            </>
          )}

          {preview && (
            <div>
              <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-1">
                <span>Recipients · {items.length}</span>
                {missingOpeners > 0 && <AntTag color="gold" className="!m-0 normal-case tracking-normal">{missingOpeners} opener{missingOpeners === 1 ? "" : "s"} missing</AntTag>}
              </div>
              <div className="space-y-2 max-h-[52vh] overflow-y-auto pr-1">
                {items.map((it) => {
                  const val = openers[it.lead_id] || "";
                  const need = preview.needs_opener && !val.trim();
                  return (
                    <div
                      key={it.lead_id}
                      className={`rounded-md border p-2.5 bg-surface cursor-pointer ${focused?.lead_id === it.lead_id ? "border-indigo-400 ring-2 ring-indigo-100 dark:ring-indigo-900/40" : "border-line"}`}
                      onClick={() => setFocus(it.lead_id)}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-ink truncate">{it.name || it.to}</div>
                          <div className="text-xs text-ink-2 truncate">{[it.company, it.to].filter(Boolean).join(" · ")}</div>
                        </div>
                        {preview.needs_opener && (need
                          ? <AntTag color="gold" className="!m-0">needs opener</AntTag>
                          : <AntTag color="green" className="!m-0">opener ✓</AntTag>)}
                      </div>
                      {preview.needs_opener && (
                        <Input.TextArea
                          className="!mt-2" autoSize={{ minRows: 2, maxRows: 4 }}
                          placeholder="One or two lines only this person could receive — a launch, a hire, a post they wrote…"
                          value={val}
                          onFocus={() => setFocus(it.lead_id)}
                          onChange={(e) => setOpeners((o) => ({ ...o, [it.lead_id]: e.target.value }))}
                          status={need ? "warning" : undefined}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {preview && preview.blocked.length > 0 && (
            <AntAlert
              type="warning" showIcon
              message={`${preview.blocked.length} skipped`}
              description={preview.blocked.slice(0, 5).map((b) => `${b.name || "—"} — ${b.reason}`).join(" · ")}
            />
          )}
          <div className="text-[11px] text-ink-3">Every email carries your signature, the company footer and an unsubscribe link.</div>
        </div>

        <div className="min-w-0">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-1">
            <span>{focused ? `Exactly what ${focused.name?.split(" ")[0] || "they"} receive${focused.name ? "s" : ""}` : "Preview"}</span>
            {items.length > 1 && focused && <span className="normal-case tracking-normal font-normal">{items.indexOf(focused) + 1} of {items.length}</span>}
          </div>
          {focused ? (
            <div className="rounded-md border border-line overflow-hidden bg-white">
              <div className="px-3 py-2 text-xs border-b border-line bg-neutral-50 text-neutral-700">
                <b>{focused.subject}</b><br />
                <span className="text-neutral-500">{preview?.sender.from_email} → {focused.to}{preview?.sender.cc.length ? ` · cc ${preview.sender.cc.join(", ")}` : ""}</span>
              </div>
              <iframe title="email preview" sandbox="" srcDoc={focused.html} className="w-full h-[62vh] border-0 bg-white" />
            </div>
          ) : (
            <div className="rounded-md border border-dashed border-line text-sm text-ink-3 text-center py-16">Pick a template to see the email as it will arrive.</div>
          )}
        </div>
      </div>
    </AntDrawer>
  );
}

export default function LeadsSheet() {
  // Nav hides Leads for users without the grant; a typed URL must not show an
  // empty shell either — same page-level guard as the other list pages.
  useRequirePermission("leads", "view");
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const gridRef = useRef<AgGridReact<Lead>>(null);
  const { effective: themeMode } = useTheme();
  const isDark = themeMode === "dark";
  const [tab, setTab] = useState<string>("mine");
  const [selected, setSelected] = useState<string[]>([]);
  const [importing, setImporting] = useState<null | { tabs: any[]; total: number; skipped_samples: number; file: File }>(null);
  const [tabOwners, setTabOwners] = useState<Record<string, string>>({});
  const [composing, setComposing] = useState<string[] | null>(null);
  const [sharing, setSharing] = useState<string[] | null>(null);
  const [fileId, setFileId] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("quick") === "shared") setQuick("shared");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [quick, setQuick] = useState<string | null>(null);
  const [q, setQ] = useState("");
  // New rows live in a pinned strip above the grid: the table under them
  // never reshuffles (clearing the sort made the first record "disappear" —
  // it was re-sorted out of view). Pinned rows drop back into the sorted
  // table on the next refresh.
  const [pinnedRows, setPinnedRows] = useState<Lead[]>([]);
  const [busy, setBusy] = useState(false);

  const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => api.get<{ id: string }>("/auth/me") });
  const { data: bdSettings } = useQuery({
    queryKey: ["bd-settings"],
    queryFn: () => api.get<{ highlight_colors: Record<string, string> }>("/bd-leads/settings"),
    staleTime: 5 * 60_000,
  });
  const highlightBg = { ...DEFAULT_HIGHLIGHT_BG, ...(bdSettings?.highlight_colors || {}) };
  const [showArchived, setShowArchived] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ["bd-leads", showArchived],
    queryFn: () => api.get<ListResp>(showArchived ? "/bd-leads?archived=true" : "/bd-leads"),
  });

  // Stable identity: a fresh {} every render sat in the columns useMemo deps,
  // so ag-grid rebuilt its column model continuously — the pinned viewport
  // collapsed until a click forced a settle (Satish: "when I click on
  // checkbox its pinned").
  const ownersJson = JSON.stringify(data?.owners ?? {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const owners = useMemo(() => data?.owners ?? {}, [ownersJson]);
  const today = dayjs().format("YYYY-MM-DD");
  const rows = useMemo(() => {
    let all = data?.rows ?? [];
    const sharedWithMe = (r: Lead) => !!me?.id && (r.shared_with || []).some((x) => x.id === me.id);
    if (tab === "mine") all = all.filter((r) => r.owner_id === me?.id || sharedWithMe(r));
    else if (tab !== "all") all = all.filter((r) => r.owner_id === tab);
    if (quick === "shared") all = all.filter(sharedWithMe);
    // Quick chips answer the hourly questions; they stack with the person tab.
    const CH = ["call_status", "email_status", "linkedin_status", "whatsapp_status"] as const;
    if (quick === "due") all = all.filter((r) => r.follow_up_on && r.follow_up_on <= today);
    else if (quick === "untouched") all = all.filter((r) => CH.every((c) => !r[c]));
    else if (quick === "connected") all = all.filter((r) => CH.some((c) => r[c] === "Connected"));
    else if (quick === "nofollowup") all = all.filter((r) => !r.follow_up_on && !r.converted_company_id);
    else if (quick === "converted") all = all.filter((r) => !!r.converted_company_id);
    else if (quick && ["yellow", "green", "blue"].includes(quick)) all = all.filter((r) => r.highlight === quick);
    if (q.trim()) {
      const n = q.trim().toLowerCase();
      all = all.filter((r) =>
        [r.name, r.company, r.email, r.designation, r.remarks, r.location]
          .some((v) => (v || "").toLowerCase().includes(n)));
    }
    const pinnedIds = new Set(pinnedRows.map((r) => r.id));
    return all.filter((r) => !pinnedIds.has(r.id));
  }, [data?.rows, tab, me?.id, quick, q, today, pinnedRows]);
  // The pinned strip obeys the same tab filter as the body: a draft made
  // under My leads must not ride along onto a colleague's tab (Satish, 2026-09-05).
  const visiblePinned = useMemo(() => pinnedRows.filter((r) =>
    tab === "all" ? true : tab === "mine" ? r.owner_id === me?.id : r.owner_id === tab), [pinnedRows, tab, me?.id]);
  const dueCount = useMemo(
    () => (data?.rows ?? []).filter((r) => r.owner_id === me?.id && r.follow_up_on && r.follow_up_on <= today).length,
    [data?.rows, me?.id, today],
  );

  async function patchCell(id: string, field: string, value: string | null) {
    try {
      // A draft row lives only in this tab until it earns persistence: the
      // first real value creates it server-side; an untouched draft dies on
      // refresh, exactly as an abandoned Excel row would.
      if (id.startsWith("draft-")) {
        if (value == null || value === "") return;
        const draft = pinnedRows.find((r) => r.id === id);
        const created = await api.post<Lead>("/bd-leads", {
          owner_id: draft?.owner_id, [field]: value,
        });
        setPinnedRows((rs) => rs.map((r) => (r.id === id ? created : r)));
        return;
      }
      const updated = await api.patch<Lead>(`/bd-leads/${id}`, { field, value });
      setPinnedRows((rs) => rs.map((r) => (r.id === id ? updated : r)));
      qc.setQueryData<ListResp>(["bd-leads", false], (old) =>
        old ? { ...old, rows: old.rows.map((r) => (r.id === id ? updated : r)) } : old);
      // The whisper: informs, never blocks.
      if ((field === "email" || field === "phone") && value) {
        const dup = await api.get<{ matches: { name: string; owner: string }[] }>(
          `/bd-leads/duplicate-check?${field === "email" ? "email" : "phone"}=${encodeURIComponent(value)}&exclude=${id}`);
        if (dup.matches.length) {
          const m = dup.matches[0];
          message.warning(`Heads up — ${m.name || "a lead"} already on ${m.owner || "someone"}'s list`, 5);
        }
      }
    } catch (e) {
      message.error((e as Error).message);
      qc.invalidateQueries({ queryKey: ["bd-leads"], exact: false });
    }
  }

  const onCellChanged = useCallback((e: CellValueChangedEvent<Lead>) => {
    const field = e.colDef.field as string;
    if (!field || e.newValue === e.oldValue) return;
    void patchCell(e.data.id, field, e.newValue == null || e.newValue === "" ? null : String(e.newValue));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);

  const columns = useMemo<ColDef<Lead>[]>(() => [

    {
      colId: "hl", width: 40, pinned: "left", sortable: false, editable: false, resizable: false,
      headerName: "",
      cellStyle: { padding: "0 4px", textAlign: "center", overflow: "visible" } as CellStyle,
      cellRenderer: (p: { data?: Lead }) => p.data ? (
        <HighlightPicker value={p.data.highlight} colors={highlightBg}
          onPick={(v) => void patchCell(p.data!.id, "highlight", v)} />
      ) : null,
    },
    // Identity never scrolls away; working data (channels, follow-up,
    // remarks) fits a laptop without scrolling; reference data (contact
    // details) lives one scroll to the right for when you actually dial.
    { field: "name", headerName: "Lead Name", width: 190, editable: true,
      pinned: "left", lockPinned: true, cellStyle: { fontWeight: 600 } as CellStyle,
      cellClass: "group",
      cellRenderer: (p: { value?: string | null; data?: Lead }) => (
        <span className="flex items-center gap-1 min-w-0">
          <span className="truncate">{p.value || ""}</span>
          {p.data && !p.data.id.startsWith("draft-") && (
            <OpenFileButton onOpen={() => setFileId(p.data!.id)} />
          )}
        </span>
      ) },
    { field: "designation", headerName: "Designation", width: 140, editable: true },
    { field: "company", headerName: "Company", width: 152, editable: true,
      cellRenderer: (p: { value?: string | null; data?: Lead }) => (
        <span className="flex items-center gap-1.5">
          <span className="truncate">{p.value || ""}</span>
          {p.data?.converted_company_id && (
            <a className="text-[10px] px-1.5 rounded-full bg-green-50 text-green-700 dark:text-green-400 border border-green-200 dark:bg-green-900/40 dark:text-green-300 dark:border-green-800 shrink-0"
              href={"/admin/companies/clients"}
              onClick={(e) => e.stopPropagation()}>
              client ↗
            </a>
          )}
        </span>
      ) },
    {
      colId: "channels", headerName: "Channels", width: 138,
      sortable: false, editable: false,
      cellStyle: { display: "flex", alignItems: "center" } as CellStyle,
      cellRenderer: (p: { data?: Lead }) => p.data ? (
        <ChannelChips lead={p.data}
          onSet={(f, v) => void patchCell(p.data!.id, f, v)} />
      ) : null,
    },
    {
      field: "follow_up_raw", headerName: "Follow-up", width: 140, editable: true, sort: "asc",
      // Sort by the PARSED date; display what they typed. TBD sinks to the bottom.
      comparator: (_a, _b, na, nb) => {
        const da = na.data?.follow_up_on, db_ = nb.data?.follow_up_on;
        if (!da && !db_) return 0;
        if (!da) return 1;
        if (!db_) return -1;
        return da < db_ ? -1 : da > db_ ? 1 : 0;
      },
      cellRenderer: (p: { data?: Lead; value?: string | null }) => {
        const d = p.data?.follow_up_on;
        const overdue = d && d < today;
        const due = d === today;
        const machine = p.value && /^\d{4}-\d{2}-\d{2}/.test(p.value);
        const display = machine && d ? dayjs(d).format("MMM D") : (p.value || "");
        const cell = (
          <span style={{ color: overdue ? (isDark ? "#f0908a" : "#c0392b") : due ? (isDark ? "#e0b455" : "#8a6410") : undefined, fontWeight: overdue || due ? 600 : 400 }}>
            {display}{overdue ? " !" : ""}
          </span>
        );
        if (!p.data || p.data.id.startsWith("draft-")) return cell;
        // Hover: the trail of every date this lead has carried; the cell holds the next one.
        return (
          <Popover mouseEnterDelay={0.5} placement="bottom"
            content={<FollowUpTrail leadId={p.data.id} />}
            title={d ? <span className="text-xs text-ink-2">Next: {dayjs(d).format("ddd, MMM D")}</span> : undefined}>
            {cell}
          </Popover>
        );
      },
    },
    {
      colId: "act", headerName: "", width: 98, sortable: false, editable: false, resizable: false,
      cellStyle: { display: "flex", alignItems: "center", justifyContent: "center", padding: 0, gap: 2 } as CellStyle,
      cellRenderer: (p: { data?: Lead }) => {
        const l = p.data;
        if (!l) return null;
        const reached = (["call_status", "email_status", "linkedin_status", "whatsapp_status"] as const)
          .some((c) => l[c] === "Connected");
        return (
          <>
            {!l.id.startsWith("draft-") && (
              <Tooltip title="Share with a colleague">
                <Button size="small" type="text" icon={<ShareAltOutlined className="!text-ink-2" />}
                  onClick={(e) => { e.stopPropagation(); setSharing([l.id]); }} />
              </Tooltip>
            )}
            {l.email && (
              <Tooltip title="Email this lead">
                <Button
                  size="small" type="text"
                  icon={<MailOutlined className="!text-ink-2" />}
                  onClick={(e) => { e.stopPropagation(); setComposing([l.id]); }}
                />
              </Tooltip>
            )}
            {reached && !l.converted_company_id && (
              <Tooltip title="Connected — convert to client">
                <Button
                  size="small" type="text"
                  icon={<ShopOutlined className="!text-green-600 dark:!text-green-400" />}
                  onClick={(e) => { e.stopPropagation(); void startConvert(l.id); }}
                />
              </Tooltip>
            )}
          </>
        );
      },
    },
    { field: "remarks", headerName: "Remarks", flex: 1, minWidth: 240, editable: true,
      cellEditor: "agLargeTextCellEditor", cellEditorPopup: true,
      cellEditorParams: { maxLength: 4000, rows: 6 },
      cellRenderer: (p: { value?: string | null; data?: Lead }) => (
        <span className="flex items-center gap-1.5">
          <span className="truncate">{p.value || ""}</span>
          {p.data && !!p.value && (
            <Popover
              trigger="hover"
              mouseEnterDelay={0.4}
              content={<RemarkTrail leadId={p.data.id} />}
            >
              <span
                className="text-ink-3 hover:text-ink-2 cursor-default text-xs shrink-0"
                onClick={(e) => e.stopPropagation()}
              >🕘</span>
            </Popover>
          )}
        </span>
      ) },
    {
      colId: "owner", headerName: "Owner", width: 150, editable: false,
      valueGetter: (p: any) => owners[p.data?.owner_id] || "",
      cellRenderer: (p: { data?: Lead; value?: string }) => {
        const l = p.data; const sw = l?.shared_with || [];
        if (!l) return null;
        const withMe = !!me?.id && sw.some((x) => x.id === me.id) && l.owner_id !== me?.id;
        return (
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <span className="truncate">{p.value || <span className="text-ink-3">—</span>}</span>
            {sw.length > 0 && (
              <Tooltip title={withMe
                ? `Shared with you${l.shared_by ? ` by ${l.shared_by}` : ""}${l.share_note ? ` — “${l.share_note}”` : ""}`
                : `Shared with ${sw.map((x) => x.name).filter(Boolean).join(", ")}`}>
                <span className="text-[10px] px-1.5 rounded-full border border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300 shrink-0">
                  {withMe ? "shared with you" : `+${sw.length}`}
                </span>
              </Tooltip>
            )}
          </span>
        );
      },
    },
    { field: "source", headerName: "Source", width: 110, editable: true },
    { field: "location", headerName: "Location", width: 110, editable: true },
    { field: "phone", headerName: "Phone", width: 125, editable: true },
    { field: "email", headerName: "Email", width: 190, editable: true },
    { field: "linkedin_url", headerName: "LinkedIn", width: 100, editable: true,
      cellRenderer: (p: { value?: string | null }) =>
        p.value ? <a href={/^https?:/.test(p.value) ? p.value : `https://${p.value}`}
                     target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>profile ↗</a>
                : <span className="text-ink-3">—</span> },
    { field: "added_on", headerName: "Created", width: 132, editable: true,
      valueFormatter: (p) => (p.value ? dayjs(p.value).format("MMM D, YYYY") : "") },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [today, owners]);

  function addRow() {
    const owner = (tab !== "mine" && tab !== "all" ? tab : me?.id) || "";
    const draft: Lead = {
      id: `draft-${Date.now()}`, owner_id: owner,
      added_on: dayjs().format("YYYY-MM-DD"),
      name: null, designation: null, company: null, location: null,
      phone: null, email: null, linkedin_url: null,
      call_status: null, email_status: null, linkedin_status: null,
      whatsapp_status: null, follow_up_raw: null, follow_up_on: null,
      remarks: null, highlight: null, converted_company_id: null,
    };
    setPinnedRows((rs) => [draft, ...rs]);
    setTimeout(() => {
      gridRef.current?.api.startEditingCell({ rowIndex: 0, colKey: "name", rowPinned: "top" });
    }, 60);
  }

  async function removeSelected() {
    // Drafts only exist in this tab — removing one is a cache operation.
    const drafts = selected.filter((id) => id.startsWith("draft-"));
    if (drafts.length) {
      qc.setQueryData<ListResp>(["bd-leads", false], (old) =>
        old ? { ...old, rows: old.rows.filter((r) => !drafts.includes(r.id)) } : old);
    }
    for (const id of selected.filter((id) => !id.startsWith("draft-"))) await api.delete(`/bd-leads/${id}`);
    message.success(`${selected.length} row${selected.length === 1 ? "" : "s"} archived`);
    setSelected([]);
    qc.invalidateQueries({ queryKey: ["bd-leads"], exact: false });
  }

  async function startConvert(id: string) {
    const lead = rows.find((r) => r.id === id);
    const chk = await api.get<{ matches: { id: string; name: string }[] }>(`/bd-leads/${id}/convert-check`);
    const finish = async (companyId?: string) => {
      const r = await api.post<{ company_id: string; company_name: string; created: boolean }>(
        `/bd-leads/${id}/convert`, companyId ? { company_id: companyId } : {});
      message.success(`${r.created ? "Client created" : "Linked to"}: ${r.company_name}`);
      setSelected([]);
      qc.invalidateQueries({ queryKey: ["bd-leads"], exact: false });
    };
    if (chk.matches.length) {
      modal.confirm({
        title: `${chk.matches[0].name} already exists as a client`,
        content: "Link this lead to the existing client, or create a new one?",
        okText: "Link to existing",
        cancelText: "Create new",
        onOk: () => finish(chk.matches[0].id),
        onCancel: () => finish(),
      });
    } else {
      modal.confirm({
        title: `Convert ${lead?.name || "this lead"} to a client?`,
        content: `Creates the client "${lead?.company || lead?.name}" with ${lead?.name || "them"} as the L1 contact. The row stays here with a link.`,
        okText: "Convert",
        onOk: () => finish(),
      });
    }
  }

  async function previewImport(file: File) {
    const fd = new FormData();
    fd.append("file", file);
    try {
      const r = await api.postForm<{ tabs: any[]; total: number; skipped_samples: number }>("/bd-leads/import", fd);
      setImporting({ ...r, file });
      // Pre-fill with what matching found; unmatched tabs wait for a choice.
      const pre: Record<string, string> = {};
      for (const t of r.tabs) if (t.owner_id) pre[t.tab] = t.owner_id;
      setTabOwners(pre);
    } catch (e) { message.error((e as Error).message); }
    return false;
  }

  async function commitImport() {
    if (!importing) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", importing.file);
      fd.append("owners_json", JSON.stringify(tabOwners));
      const r = await api.postForm<{ total: number }>("/bd-leads/import?commit=true", fd);
      message.success(`${r.total} leads imported`);
      setImporting(null);
      qc.invalidateQueries({ queryKey: ["bd-leads"], exact: false });
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }

  const tabOptions = useMemo(() => {
    const others = (data?.members ?? [])
      .filter((m) => m.id !== me?.id)
      .map((m) => ({ value: m.id, label: (m.name || "?").split(" ")[0] }));
    // The API returns only members whose leads you may see. One member =
    // your own book: no colleague tabs, no Everyone — hidden means hidden.
    if (others.length === 0) {
      return [{ value: "mine", label: <Badge count={dueCount} size="small" offset={[8, -2]}>My leads</Badge> }];
    }
    return [
      { value: "mine", label: <Badge count={dueCount} size="small" offset={[8, -2]}>My leads</Badge> },
      ...others,
      { value: "all", label: "Everyone" },
    ];
  }, [data?.members, me?.id, dueCount]);

  interface MemberStats {
    owner_id?: string; member: string; total: number;
    connected: Record<string, number>;
    due_today: number; overdue: number; rejected: number; converted?: number;
  }
  const { data: summaryData } = useQuery({
    queryKey: ["bd-leads-summary"],
    queryFn: () => api.get<{ members: MemberStats[] }>("/bd-leads/summary"),
    staleTime: 60_000,
  });

  if (isLoading) return <div className="p-6"><Skeleton active paragraph={{ rows: 10 }} /></div>;

  return (
    <div className="p-4 md:p-6 h-[calc(100vh-64px)] flex flex-col">
      <div className="relative flex flex-nowrap items-center gap-3 mb-2 overflow-x-auto">
        <Segmented value={tab} onChange={(v) => setTab(v as string)} options={tabOptions} />
        <Input.Search
          allowClear size="small" placeholder="Find anywhere…"
          onChange={(e) => setQ(e.target.value)} style={{ width: 200 }}
        />
        <span className="flex-1" />
        {selected.length > 0 && (
          <div className="absolute inset-0 z-20 bg-indigo-50/95 dark:bg-indigo-950/90 backdrop-blur-sm rounded-lg px-3 flex items-center gap-2 overflow-x-auto">
            <span className="text-[13px] font-medium shrink-0">{selected.length} selected</span>
            <Button size="small" icon={<MailOutlined />} onClick={() => setComposing(selected)}>
              Email {selected.length}
            </Button>
            {selected.length === 1 && !rows.find((r) => r.id === selected[0])?.converted_company_id && (
              <Button size="small" onClick={() => void startConvert(selected[0])}>
                Convert to client
              </Button>
            )}
            {(data?.members ?? []).length > 1 && (
              <Button size="small" icon={<ShareAltOutlined />}
                onClick={() => setSharing(selected.filter((id) => !id.startsWith("draft-")))}>Share with…</Button>
            )}
            {(data?.members ?? []).length > 1 && (
            <Dropdown
              menu={{
                items: (data?.members ?? []).map((m) => ({ key: m.id, label: m.name })),
                onClick: async ({ key }) => {
                  for (const id of selected) await api.patch(`/bd-leads/${id}`, { field: "owner_id", value: key });
                  message.success(`${selected.length} moved`);
                  setSelected([]);
                  qc.invalidateQueries({ queryKey: ["bd-leads"], exact: false });
                },
              }}
            >
              <Button size="small" icon={<UserSwitchOutlined />}>Assign to</Button>
            </Dropdown>
            )}
            <Dropdown
              menu={{
                items: [
                  { key: "tomorrow", label: "Tomorrow" },
                  { key: "in 2 days", label: "In 2 days" },
                  { key: "next week", label: "Next week" },
                  { key: "in 2 weeks", label: "In 2 weeks" },
                ],
                onClick: async ({ key }) => {
                  await api.post("/bd-leads/bulk-followup", { ids: selected.filter((id) => !id.startsWith("draft-")), follow_up_raw: key });
                  message.success(`Follow-up set for ${selected.length}`);
                  setSelected([]);
                  qc.invalidateQueries({ queryKey: ["bd-leads"], exact: false });
                },
              }}
            >
              <Button size="small">Set follow-up</Button>
            </Dropdown>
            {showArchived ? (
              <>
                <Button size="small" onClick={async () => {
                  await api.post("/bd-leads/restore", { ids: selected });
                  message.success(`${selected.length} restored`);
                  setSelected([]);
                  qc.invalidateQueries({ queryKey: ["bd-leads"], exact: false });
                }}>Restore</Button>
                <Popconfirm
                  title={`Permanently delete ${selected.length} row${selected.length === 1 ? "" : "s"}?`}
                  description="Gone for good — history included. There is no undo."
                  okText="Delete forever" okButtonProps={{ danger: true }}
                  onConfirm={async () => {
                    await api.post("/bd-leads/hard-delete", { ids: selected });
                    message.success(`${selected.length} deleted permanently`);
                    setSelected([]);
                    qc.invalidateQueries({ queryKey: ["bd-leads"], exact: false });
                  }}
                >
                  <Button danger size="small" icon={<DeleteOutlined />}>Delete permanently</Button>
                </Popconfirm>
              </>
            ) : (
              <Popconfirm title={`Archive ${selected.length} row${selected.length === 1 ? "" : "s"}?`} onConfirm={removeSelected}>
                <Button danger size="small" icon={<DeleteOutlined />}>Archive</Button>
              </Popconfirm>
            )}
            <span className="flex-1" />
            <Button size="small" type="text" onClick={() => setSelected([])}>Clear</Button>
          </div>
        )}
        <Upload accept=".xlsx" showUploadList={false} beforeUpload={previewImport}>
          <Button size="small" icon={<UploadOutlined />}>Import</Button>
        </Upload>
        <Button type="primary" size="small" icon={<PlusOutlined />} onClick={addRow}>Row</Button>
      </div>

      {/* The hourly questions, one click each — stack with the person tabs. */}
      <div className="flex flex-wrap items-center gap-1.5 mb-3">
        <button
          type="button"
          onClick={() => { setShowArchived(!showArchived); setSelected([]); }}
          className={`text-[12px] px-2 py-0.5 rounded-full border ${
            showArchived ? "border-line bg-surface-2 text-ink font-medium" : "border-transparent text-ink-3 hover:border-line"
          }`}
        >
          {showArchived ? "← back to live leads" : "archived"}
        </button>
        {([
          ["due", "Due / overdue"], ["untouched", "Untouched"], ["connected", "Connected"],
          ["nofollowup", "No follow-up"], ["converted", "Clients"],
          ["shared", "Shared with me"],
        ] as [string, string][]).map(([k, label]) => (
          <Tag.CheckableTag key={k} checked={quick === k}
            onChange={(on) => setQuick(on ? k : null)}
            className={`!m-0 !px-2.5 !py-0.5 border ${quick === k ? "" : "!border-dashed !border-line !text-ink-2"}`}>
            {label}
          </Tag.CheckableTag>
        ))}
        <span className="text-ink-3 mx-1">·</span>
        {HIGHLIGHT_MEANING.map(([c, label]) => (
          <Tag.CheckableTag key={c} checked={quick === c}
            onChange={(on) => setQuick(on ? c : null)}
            className={`!m-0 !px-2 !py-0.5 border ${quick === c ? "" : "!border-dashed !border-line"}`}>
            <span className="inline-block w-2.5 h-2.5 rounded-full mr-1 align-middle border border-black/10 dark:border-white/10"
              style={{ background: tint(highlightBg[c], isDark) }} />
            {label.split(" — ")[0]}
          </Tag.CheckableTag>
        ))}
        <span className="flex-1" />
        {summaryData && (() => {
          // The workbook's Summary Dashboard, live: on Everyone the line
          // aggregates, on a person tab it's THEIR numbers — and the popover
          // is the actual member × channel table someone used to hand-count.
          const ownerId = tab === "mine" ? me?.id : tab !== "all" ? tab : null;
          const rowsIn = ownerId
            ? summaryData.members.filter((m) => m.owner_id === ownerId)
            : summaryData.members;
          if (!rowsIn.length) return null;
          const agg = (f: (m: MemberStats) => number) => rowsIn.reduce((a, m) => a + f(m), 0);
          const total = agg((m) => m.total);
          const connects = agg((m) => Object.values(m.connected).reduce((x, y) => x + y, 0));
          const converted = agg((m) => m.converted || 0);
          const due = agg((m) => m.due_today);
          const over = agg((m) => m.overdue);
          const CH: [string, string][] = [["call_status", "📞"], ["email_status", "✉️"], ["linkedin_status", "in"], ["whatsapp_status", "Ⓦ"]];
          return (
            <Popover
              placement="bottomRight"
              content={
                <table className="text-xs tabular-nums">
                  <thead>
                    <tr className="text-ink-3">
                      <th className="text-left pr-3 font-medium">Member</th>
                      <th className="px-2 font-medium">Leads</th>
                      {CH.map(([k, icon]) => <th key={k} className="px-2 font-medium">{icon}</th>)}
                      <th className="px-2 font-medium">Clients</th>
                      <th className="px-2 font-medium">Rejected</th>
                      <th className="px-2 font-medium">Overdue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaryData.members.map((m) => (
                      <tr key={m.member} className="border-t border-line">
                        <td className="pr-3 py-1 font-medium text-ink">{m.member.split(" ")[0]}</td>
                        <td className="px-2 text-center">{m.total}</td>
                        {CH.map(([k]) => <td key={k} className="px-2 text-center">{m.connected[k] || 0}</td>)}
                        <td className="px-2 text-center text-green-700 dark:text-green-400">{m.converted || 0}</td>
                        <td className="px-2 text-center">{m.rejected || 0}</td>
                        <td className={`px-2 text-center ${m.overdue ? "text-red-600 dark:text-red-400 font-semibold" : ""}`}>{m.overdue}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              }
            >
              <span className="text-xs text-ink-2 tabular-nums cursor-default whitespace-nowrap">
                <b className="text-ink">{total}</b> leads · <b className="text-ink">{connects}</b> connects
                {converted ? <> · <b className="text-green-700 dark:text-green-400">{converted}</b> clients</> : null}
                {due ? <> · <b className="text-amber-600 dark:text-amber-400">{due}</b> due</> : null}
                {over ? <> · <b className="text-red-600 dark:text-red-400">{over}</b> overdue</> : null}
                <span className="text-ink-3"> · team table ▾</span>
              </span>
            </Popover>
          );
        })()}
      </div>

      <div className="flex-1 min-h-0">
        <AgGridReact<Lead>
          ref={gridRef}
          theme={isDark ? themeQuartz.withPart(colorSchemeDark) : themeQuartz}
          rowData={rows}
          pinnedTopRowData={visiblePinned}
          columnDefs={columns}
          getRowId={(p) => p.data.id}
          onCellValueChanged={onCellChanged}
          onCellKeyDown={(e) => {
            const ke = e.event as KeyboardEvent | undefined;
            if (ke?.key === "Enter" && !e.api.getEditingCells().length && e.data && !e.data.id.startsWith("draft-") && !ke.shiftKey) {
              ke.preventDefault(); setFileId(e.data.id);
            }
          }}
          onSelectionChanged={(e) => setSelected(e.api.getSelectedRows().map((r) => r.id))}
          rowSelection={{ mode: "multiRow", enableClickSelection: false }}
          selectionColumnDef={{ width: 40, pinned: "left", suppressMovable: true, resizable: false }}
          singleClickEdit
          stopEditingWhenCellsLoseFocus
          defaultColDef={{ resizable: true, sortable: true, suppressHeaderMenuButton: true }}
          getRowStyle={(p) => p.data?.highlight
            ? { background: tint(highlightBg[p.data.highlight], isDark) } : undefined}

        />
      </div>

      {fileId && (
        <LeadFileDrawer
          leadId={fileId} meId={me?.id} highlightBg={highlightBg}
          onClose={() => setFileId(null)}
          onEmail={(id) => setComposing([id])}
          onShare={(id) => setSharing([id])}
          onConvert={(id) => void startConvert(id)}
          onChanged={() => qc.invalidateQueries({ queryKey: ["bd-leads"], exact: false })}
        />
      )}
      {sharing && sharing.length > 0 && (
        <ShareModal leadIds={sharing} members={data?.members ?? []} meId={me?.id}
          onClose={() => setSharing(null)}
          onDone={() => { setSelected([]); qc.invalidateQueries({ queryKey: ["bd-leads"], exact: false }); }} />
      )}
      {composing && (
        <ComposeModal
          leadIds={composing}
          onClose={() => setComposing(null)}
          onSent={() => qc.invalidateQueries({ queryKey: ["bd-leads"], exact: false })}
        />
      )}

      <Modal
        open={!!importing}
        title="Import preview"
        okText={`Import ${importing?.total ?? 0} leads`}
        confirmLoading={busy}
        onOk={commitImport}
        onCancel={() => setImporting(null)}
      >
        {importing && (
          <div className="text-sm space-y-2">
            {importing.tabs.map((t) => (
              <div key={t.tab} className="flex items-center gap-3">
                <b className="w-24 truncate">{t.tab}</b>
                <span className="text-ink-2 w-16">{t.rows} rows</span>
                {/* Who these rows belong to — pre-filled by matching, always
                    overridable, never silently "lands on you". */}
                <Select
                  size="small" className="min-w-[180px]"
                  placeholder="Assign owner…"
                  status={tabOwners[t.tab] ? undefined : "warning"}
                  value={tabOwners[t.tab]}
                  onChange={(v) => setTabOwners((o) => ({ ...o, [t.tab]: v }))}
                  options={(data?.members ?? []).map((m) => ({ value: m.id, label: m.name }))}
                />
                {t.duplicates_skipped > 0 && <span className="text-ink-3 text-xs">{t.duplicates_skipped} dupes skipped</span>}
              </div>
            ))}
            {importing.skipped_samples > 0 && (
              <div className="text-ink-3">{importing.skipped_samples} template sample row(s) skipped</div>
            )}
            {importing.tabs.some((t) => !tabOwners[t.tab]) && (
              <div className="text-amber-600 dark:text-amber-400 text-xs">Tabs without an owner will land on you.</div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
