"use client";

/**
 * The lead file — the drawer behind every row on the sheet. The sheet stays
 * where work happens; this holds what a row can't: the full activity, the
 * follow-up trail with outcomes, documents, a notes page and the account map.
 * Edits autosave (drawer convention); Esc closes.
 */
import { useEffect, useMemo, useState } from "react";
import {
  App, Button, Drawer, Input, Popconfirm, Segmented, Select, Tabs, Tag, Tooltip, Upload,
} from "antd";
import {
  CheckOutlined, DeleteOutlined, InboxOutlined, MailOutlined, ShareAltOutlined, ShopOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { useDebouncedSave } from "@/hooks/useDebouncedSave";
import { SaveIndicator } from "@/components/SaveIndicator";
import { ChannelChips, type Lead } from "./leadKit";

interface Activity { id: string; at: string | null; by: string | null; kind: string; field: string; title: string; detail: string | null; quote: string | null }
interface Trail { raw: string; on: string | null; set_by: string | null; set_at: string | null; outcome: string; what: string | null; current: boolean }
interface Doc { id: string; name: string; doc_type: string | null; size_bytes: number | null; content_type: string | null; by: string | null; at: string | null }
interface Other { id: string; name: string | null; designation: string | null; owner: string | null; state: string; added_on: string | null }
interface FileResp {
  lead: Omit<Lead, "shared_with"> & { owner_name?: string | null; shared_with: { id: string; name: string | null; shared_by: string | null; note: string | null; at: string | null }[] };
  activity: Activity[]; followups: Trail[]; documents: Doc[]; others: Other[]; days_in_book: number | null;
}

const KIND_DOT: Record<string, string> = {
  touch: "bg-amber-400", email: "bg-indigo-400", remark: "bg-sky-400", share: "bg-violet-400",
  convert: "bg-emerald-500", followup: "bg-ink-3", edit: "bg-ink-3", created: "bg-ink-3",
};
const OUTCOME_TAG: Record<string, { color: string; label: string }> = {
  upcoming: { color: "gold", label: "upcoming" }, done: { color: "green", label: "done" },
  moved: { color: "default", label: "moved" }, missed: { color: "red", label: "missed" }, overdue: { color: "red", label: "overdue" },
};
const DOC_TYPES = [["deck", "Deck"], ["proposal", "Proposal"], ["nda", "NDA"], ["rfp", "RFP"], ["call_notes", "Call notes"], ["other", "Other"]] as const;
const HIGHLIGHT_LABEL: Record<string, string> = { yellow: "Warm — showed interest", green: "Worked — batch done", blue: "Priority — chase this week" };

function fmtSize(b: number | null) {
  if (!b) return "";
  return b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`;
}

export default function LeadFileDrawer({ leadId, meId, highlightBg, onClose, onEmail, onShare, onConvert, onChanged }: {
  leadId: string; meId?: string; highlightBg: Record<string, string>;
  onClose: () => void; onEmail: (id: string) => void; onShare: (id: string) => void; onConvert: (id: string) => void; onChanged: () => void;
}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { data, refetch } = useQuery({ queryKey: ["bd-lead-file", leadId], queryFn: () => api.get<FileResp>(`/bd-leads/${leadId}/file`) });
  const lead = data?.lead;
  const [tab, setTab] = useState("followups");
  const [remark, setRemark] = useState("");
  const [fuText, setFuText] = useState("");
  const [doneNote, setDoneNote] = useState("");
  const [filter, setFilter] = useState("all");
  const [docType, setDocType] = useState<string>("other");

  async function patch(field: string, value: string | null) {
    await api.patch(`/bd-leads/${leadId}`, { field, value });
    await refetch();
    onChanged();
  }

  // Notes autosave: a page, not a touch — debounced, indicator in the header.
  const [notes, setNotes] = useState<string>("");
  const [seeded, setSeeded] = useState<string | null>(null);
  useEffect(() => { if (lead && seeded !== lead.id) { setNotes(lead.notes || ""); setSeeded(lead.id); } }, [lead, seeded]);
  const notesSave = useDebouncedSave<{ notes: string }>(async (p) => { await api.patch(`/bd-leads/${leadId}`, { field: "notes", value: p.notes || null }); });

  const today = dayjs().format("YYYY-MM-DD");
  const lastTouch = useMemo(() => (data?.activity || []).find((a) => ["touch", "email", "remark"].includes(a.kind)), [data]);
  const reached = !!lead && (["call_status", "email_status", "linkedin_status", "whatsapp_status"] as const).some((c) => lead[c] === "Connected");
  const activity = useMemo(() => {
    const all = data?.activity || [];
    const map: Record<string, string[]> = { touches: ["touch"], emails: ["email"], remarks: ["remark"], followups: ["followup"], edits: ["edit", "share", "convert", "created"] };
    return filter === "all" ? all : all.filter((a) => map[filter]?.includes(a.kind));
  }, [data, filter]);
  // Consecutive field edits by the same person within two minutes read as one
  // line — "Updated Company, Designation" — instead of a stutter of arrows.
  const folded = useMemo(() => {
    const out: (Activity & { fields?: string[] })[] = [];
    for (const a of activity) {
      const prev = out[out.length - 1];
      if (a.kind === "edit" && prev && prev.kind === "edit" && prev.by === a.by && prev.at && a.at &&
          Math.abs(dayjs(prev.at).diff(dayjs(a.at), "minute")) <= 2) {
        const f = a.title.split(" → ")[0];
        prev.fields = [...(prev.fields || [prev.title.split(" → ")[0]]), f];
        prev.title = `Updated ${Array.from(new Set(prev.fields)).join(", ")}`;
        prev.detail = null;
        continue;
      }
      out.push({ ...a });
    }
    return out;
  }, [activity]);
  const byDay = useMemo(() => {
    const groups: { day: string; items: (Activity & { fields?: string[] })[] }[] = [];
    const t = dayjs().startOf("day");
    for (const a of folded) {
      const d = a.at ? dayjs(a.at) : null;
      const day = !d ? "—" : d.isSame(t, "day") ? "Today" : d.isSame(t.subtract(1, "day"), "day") ? "Yesterday" : d.format("ddd D MMM");
      const g = groups[groups.length - 1];
      if (g && g.day === day) g.items.push(a); else groups.push({ day, items: [a] });
    }
    return groups;
  }, [folded]);
  async function addRemark() {
    const text = remark.trim();
    if (!text) return;
    const stamp = `[${dayjs().format("MMM D")}] ${text}`;
    await patch("remarks", lead?.remarks ? `${lead.remarks} · ${stamp}` : stamp);
    setRemark("");
  }
  async function setFollowUp(raw: string) {
    const v = raw.trim();
    if (!v) return;
    await patch("follow_up_raw", v);
    setFuText("");
    message.success(`Follow-up set — ${v}`);
  }

  async function openDoc(d: Doc) {
    const r = await api.get<{ url: string }>(`/bd-leads/${leadId}/documents/${d.id}/url`);
    window.open(r.url, "_blank", "noopener");
  }
  async function deleteDoc(d: Doc) {
    await api.delete(`/bd-leads/${leadId}/documents/${d.id}`);
    refetch();
  }
  async function markDone() {
    await api.post(`/bd-leads/${leadId}/followup-done`, { note: doneNote.trim() || undefined });
    setDoneNote("");
    await refetch(); onChanged();
    message.success("Follow-up done — stamped in the remarks");
  }

  const nextFu = lead?.follow_up_on ? dayjs(lead.follow_up_on) : null;
  const fuRel = nextFu ? (lead!.follow_up_on! < today ? `${dayjs(today).diff(nextFu, "day")}d overdue` : lead!.follow_up_on === today ? "today" : `in ${nextFu.diff(dayjs(today), "day")}d`) : null;

  const Field = ({ label, field, value, placeholder }: { label: string; field: string; value: string | null | undefined; placeholder?: string }) => {
    const [v, setV] = useState(value || "");
    useEffect(() => { setV(value || ""); }, [value]);
    return (
      <div className="py-1.5 border-b border-line">
        <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">{label}</div>
        <Input variant="borderless" className="!px-0 !py-0.5 text-[13.5px]" value={v} placeholder={placeholder || "—"}
          onChange={(e) => setV(e.target.value)} onBlur={() => { if ((v || "") !== (value || "")) void patch(field, v || null); }}
          onPressEnter={(e) => (e.target as HTMLInputElement).blur()} />
      </div>
    );
  };

  return (
    <Drawer
      open width={Math.min(760, typeof window !== "undefined" ? window.innerWidth - 32 : 760)}
      onClose={async () => { await notesSave.flush(); onClose(); }}
      closable={false}
      styles={{ body: { padding: 0 }, header: { display: "none" } }}
    >
      {!lead ? <div className="p-6 text-sm text-ink-3">Opening the file…</div> : (
        <div className="flex flex-col h-full">
          {/* header */}
          <div className="px-5 pt-4 pb-3 border-b border-line">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {lead.highlight && (
                    <Tooltip title={HIGHLIGHT_LABEL[lead.highlight] || lead.highlight}>
                      <span className="w-2.5 h-2.5 rounded-full border border-black/10 dark:border-white/10 inline-block" style={{ background: highlightBg[lead.highlight] }} />
                    </Tooltip>
                  )}
                  <h2 className="m-0 text-[17px] font-semibold text-ink truncate">{lead.name || "Unnamed lead"}</h2>
                  {lead.shared_with.map((s) => (
                    <Tooltip key={s.id} title={`${s.shared_by ? `by ${s.shared_by} · ` : ""}${s.at ? dayjs(s.at).format("MMM D") : ""}${s.note ? ` — “${s.note}”` : ""}`}>
                      <Tag color="geekblue" className="!m-0">{s.id === meId ? "shared with you" : `shared with ${s.name?.split(" ")[0] || "a colleague"}`}</Tag>
                    </Tooltip>
                  ))}
                  {lead.converted_company_id && <Tag color="green" className="!m-0">client</Tag>}
                </div>
                <div className="text-[13px] text-ink-2 mt-0.5 truncate">
                  {[lead.designation, lead.company && <b key="c" className="text-ink font-medium">{lead.company}</b>, lead.location].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && " · "}{x}</span>)}
                  {" · "}owner {lead.owner_name || "—"}{data?.days_in_book != null && <> · in the book {data.days_in_book}d</>}
                </div>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <div className="flex items-center gap-1.5">
                  <Tooltip title={lead.email ? "Email this lead" : "Add an email address first (Details)"}>
                    <Button size="small" icon={<MailOutlined />} disabled={!lead.email} onClick={() => onEmail(lead.id)}>Email</Button>
                  </Tooltip>
                  <Button size="small" icon={<ShareAltOutlined />} onClick={() => onShare(lead.id)}>Share</Button>
                  {!lead.converted_company_id && (
                    <Tooltip title={reached ? "Connected — convert to client" : "Convert unlocks once a channel is Connected"}>
                      <Button size="small" icon={<ShopOutlined />} disabled={!reached}
                        className={reached ? "!text-green-700 dark:!text-green-400 !border-green-300 dark:!border-green-700" : ""}
                        onClick={() => onConvert(lead.id)}>Convert</Button>
                    </Tooltip>
                  )}
                  <Button size="small" type="text" onClick={async () => { await notesSave.flush(); onClose(); }}>✕</Button>
                </div>
                <SaveIndicator variant="subtle" status={notesSave.status} error={notesSave.error} lastSavedAt={notesSave.lastSavedAt} />
              </div>
            </div>
          </div>

          {/* facts */}
          <div className="grid grid-cols-2 md:grid-cols-4 border-b border-line">
            <div className="px-5 py-2.5 border-r border-line">
              <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">Channels</div>
              <div className="mt-1"><ChannelChips lead={lead} size="md" onSet={(f, v) => void patch(f, v)} /></div>
            </div>
            <div className="px-5 py-2.5 md:border-r border-line cursor-pointer hover:bg-surface-2" onClick={() => setTab("followups")}>
              <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">Next follow-up</div>
              <div className="mt-1 text-[13.5px] font-medium text-ink flex items-center gap-2">
                {nextFu ? <>{nextFu.format("ddd D MMM")} <Tag color={lead.follow_up_on! < today ? "red" : lead.follow_up_on === today ? "gold" : "default"} className="!m-0">{fuRel}</Tag></> : <span className="text-ink-3 font-normal">{lead.follow_up_raw || "none"}</span>}
              </div>
            </div>
            <div className="px-5 py-2.5 border-r border-line cursor-pointer hover:bg-surface-2" onClick={() => { setTab("activity"); setFilter("touches"); }}>
              <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">Last touch</div>
              <div className="mt-1 text-[13.5px] text-ink">{lastTouch ? <>{dayjs(lastTouch.at!).format("MMM D")} <span className="text-ink-2 text-xs">· {lastTouch.title.replace(/^Email sent — .*/, "email").toLowerCase()}{lastTouch.by ? ` · ${lastTouch.by.split(" ")[0]}` : ""}</span></> : <span className="text-ink-3">none yet</span>}</div>
            </div>
            <div className="px-5 py-2.5">
              <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">Source</div>
              <div className="mt-1 text-[13.5px] text-ink">{lead.source || <span className="text-ink-3">—</span>} <span className="text-ink-2 text-xs">· added {lead.added_on ? dayjs(lead.added_on).format("MMM D") : "—"}</span></div>
            </div>
          </div>

          <Tabs
            activeKey={tab} onChange={setTab} className="px-3 [&_.ant-tabs-nav]:!mb-0"
            items={[
              { key: "activity", label: <>Activity <span className="text-ink-3 text-xs">{data?.activity.length}</span></> },
              { key: "followups", label: <>Follow-ups <span className="text-ink-3 text-xs">{data?.followups.length}</span></> },
              { key: "docs", label: <>Documents <span className="text-ink-3 text-xs">{data?.documents.length}</span></> },
              { key: "notes", label: "Notes" },
              { key: "details", label: "Details" },
            ]}
          />

          <div className="flex-1 overflow-auto px-5 py-4">
            {tab === "activity" && (
              <div>
                <div className="flex gap-2 mb-3">
                  <Input placeholder="Add a remark — what happened, what's next… (Enter)" value={remark}
                    onChange={(e) => setRemark(e.target.value)} onPressEnter={() => void addRemark()} />
                  <Button type="primary" disabled={!remark.trim()} onClick={() => void addRemark()}>Add</Button>
                </div>
                <Segmented size="small" value={filter} onChange={(v) => setFilter(v as string)} className="mb-3"
                  options={[{ value: "all", label: "All" }, { value: "touches", label: "Touches" }, { value: "emails", label: "Emails" }, { value: "remarks", label: "Remarks" }, { value: "followups", label: "Follow-ups" }, { value: "edits", label: "Edits" }]} />
                {byDay.length === 0 && <div className="text-sm text-ink-3">Nothing here yet.</div>}
                <div className="relative pl-5 before:content-[''] before:absolute before:left-[6px] before:top-2 before:bottom-2 before:w-px before:bg-line">
                  {byDay.map((g) => (
                    <div key={g.day}>
                      <div className="text-[11px] uppercase tracking-wider text-ink-3 mt-2 mb-1">{g.day}</div>
                      {g.items.map((a) => (
                        <div key={a.id} className="relative py-1.5">
                          <span className={`absolute -left-[17px] top-[10px] w-[7px] h-[7px] rounded-full ring-2 ring-surface ${KIND_DOT[a.kind] || "bg-ink-3"}`} />
                          <div className="flex justify-between gap-3 text-[13px]"><span className="font-medium text-ink">{a.title}</span><span className="text-ink-3 text-xs whitespace-nowrap">{a.by ? `${a.by.split(" ")[0]} · ` : ""}{a.at ? dayjs(a.at).format("HH:mm") : ""}</span></div>
                          {a.detail && <div className="text-xs text-ink-2">{a.detail}</div>}
                          {a.quote && <div className="mt-1 px-2.5 py-1.5 text-xs text-ink-2 bg-surface-2 border-l-2 border-line rounded-r">{a.quote}</div>}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === "followups" && (
              <div>
                <div className={`p-3 rounded-lg border mb-4 ${nextFu && lead.follow_up_on! < today ? "border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-900/20" : "border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/25"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-sm">
                      <div className="text-[10.5px] uppercase tracking-wider text-amber-700 dark:text-amber-300 font-semibold">Next</div>
                      {nextFu
                        ? <><b className="text-[15px]">{nextFu.format("ddd D MMM")}</b> <Tag className="!m-0 !ml-1" color={lead.follow_up_on! < today ? "red" : lead.follow_up_on === today ? "gold" : "default"}>{fuRel}</Tag><div className="text-ink-2 text-xs mt-0.5">“{lead.follow_up_raw}”</div></>
                        : <span className="text-ink-2">{lead.follow_up_raw ? <>“{lead.follow_up_raw}” — <span className="text-amber-700 dark:text-amber-300">no date understood, sorts last</span></> : "No follow-up set — pick one below"}</span>}
                    </div>
                    {lead.follow_up_raw && (
                      <div className="flex items-center gap-1.5">
                        <Input size="small" className="!w-44" placeholder="note (optional)" value={doneNote} onChange={(e) => setDoneNote(e.target.value)} onPressEnter={markDone} />
                        <Button size="small" type="primary" icon={<CheckOutlined />} onClick={markDone}>Done</Button>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-3">
                    <Input size="small" className="!w-56" placeholder="tomorrow · next week · 12 Sep · TBD" value={fuText}
                      onChange={(e) => setFuText(e.target.value)} onPressEnter={() => void setFollowUp(fuText)} />
                    <Button size="small" disabled={!fuText.trim()} onClick={() => void setFollowUp(fuText)}>{lead.follow_up_raw ? "Move" : "Set"}</Button>
                    <span className="text-ink-3 text-xs mx-1">or</span>
                    {["tomorrow", "in 2 days", "next week", "in 2 weeks"].map((k) => (
                      <Tag key={k} className="!m-0 cursor-pointer hover:!border-indigo-400" onClick={() => void setFollowUp(k)}>{k}</Tag>
                    ))}
                  </div>
                </div>
                <table className="w-full text-[13px]">
                  <thead><tr className="text-[11px] uppercase tracking-wider text-ink-3 text-left"><th className="py-1.5 pr-2 font-semibold">Date</th><th className="py-1.5 pr-2 font-semibold">As typed</th><th className="py-1.5 pr-2 font-semibold">Set by</th><th className="py-1.5 font-semibold">Outcome</th></tr></thead>
                  <tbody>
                    {(data?.followups || []).map((t, i) => (
                      <tr key={i} className="border-t border-line">
                        <td className={`py-2 pr-2 ${t.current ? "font-medium text-ink" : "text-ink-3 line-through"}`}>{t.on ? dayjs(t.on).format("ddd D MMM") : "—"}</td>
                        <td className="py-2 pr-2 text-ink-2">{t.raw}</td>
                        <td className="py-2 pr-2 text-ink-2">{t.set_by?.split(" ")[0] || "—"}{t.set_at ? ` · ${dayjs(t.set_at).format("MMM D")}` : ""}</td>
                        <td className="py-2"><Tag color={OUTCOME_TAG[t.outcome]?.color || "default"} className="!m-0">{OUTCOME_TAG[t.outcome]?.label || t.outcome}{t.what ? ` · ${t.what}` : ""}</Tag></td>
                      </tr>
                    ))}
                    {(data?.followups || []).length === 0 && <tr><td colSpan={4} className="py-4 text-ink-3 text-center">No follow-ups yet.</td></tr>}
                  </tbody>
                </table>
                <div className="text-xs text-ink-3 mt-3">A follow-up is done when a touch lands on or after its date, or when you press Done. Moving one keeps the old date in the trail.</div>
              </div>
            )}

            {tab === "docs" && (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs text-ink-2">Filing as</span>
                  <Select size="small" className="w-36" value={docType} onChange={setDocType} options={DOC_TYPES.map(([v, l]) => ({ value: v, label: l }))} />
                </div>
                <Upload.Dragger
                  multiple showUploadList={false} className="!mb-3"
                  customRequest={async ({ file, onSuccess, onError }) => {
                    try {
                      const form = new FormData(); form.append("file", file as File); form.append("doc_type", docType);
                      await api.postForm(`/bd-leads/${leadId}/documents`, form);
                      onSuccess?.({}); refetch(); message.success(`Filed ${(file as File).name}`);
                    } catch (e) { onError?.(e as Error); message.error((e as Error).message); }
                  }}
                >
                  <p className="ant-upload-drag-icon !mb-1"><InboxOutlined /></p>
                  <p className="text-sm text-ink">Drop files here or click to browse</p>
                  <p className="text-xs text-ink-3">Decks you sent, NDAs, their RFP, call notes. Up to 25 MB each.</p>
                </Upload.Dragger>
                {(data?.documents || []).map((d) => (
                  <div key={d.id} className="flex items-center gap-3 py-2 border-b border-line">
                    <span className="w-8 h-9 rounded border border-line flex items-center justify-center text-[10px] font-bold text-ink-2 bg-surface shrink-0">{(d.name.split(".").pop() || "").toUpperCase().slice(0, 4)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-ink truncate">{d.name} {d.doc_type && <Tag className="!m-0 !ml-1" color={d.doc_type === "deck" ? "blue" : d.doc_type === "nda" ? "purple" : "default"}>{DOC_TYPES.find(([v]) => v === d.doc_type)?.[1] || d.doc_type}</Tag>}</div>
                      <div className="text-xs text-ink-2">{[fmtSize(d.size_bytes), d.at ? `uploaded ${dayjs(d.at).format("MMM D")}` : null, d.by].filter(Boolean).join(" · ")}</div>
                    </div>
                    <Button size="small" type="text" onClick={() => void openDoc(d)}>Open</Button>
                    <Popconfirm title="Remove this file?" onConfirm={() => void deleteDoc(d)}><Button size="small" type="text" icon={<DeleteOutlined />} /></Popconfirm>
                  </div>
                ))}
                {(data?.documents || []).length === 0 && <div className="text-xs text-ink-3">Nothing filed yet. On convert to client, files move with the lead.</div>}
              </div>
            )}

            {tab === "notes" && (
              <div>
                <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold mb-1">Working notes — longer than a remark, visible to whoever can see this lead</div>
                <Input.TextArea
                  autoSize={{ minRows: 10 }} value={notes}
                  placeholder="Context from calls and threads, who decides, budget windows, what to propose next…"
                  onChange={(e) => { setNotes(e.target.value); notesSave.schedule({ notes: e.target.value }); }}
                />
                <div className="text-xs text-ink-3 mt-2">Autosaves as you type. Remarks stay the one-line stamps on the sheet; this is the page behind them.</div>
              </div>
            )}

            {tab === "details" && (
              <div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
                  <Field label="Name" field="name" value={lead.name} />
                  <Field label="Designation" field="designation" value={lead.designation} />
                  <Field label="Company" field="company" value={lead.company} />
                  <Field label="Location" field="location" value={lead.location} />
                  <Field label="Phone" field="phone" value={lead.phone} placeholder="+91 …" />
                  <Field label="Email" field="email" value={lead.email} placeholder="name@company.com" />
                  <Field label="LinkedIn" field="linkedin_url" value={lead.linkedin_url} placeholder="linkedin.com/in/…" />
                  <Field label="Source" field="source" value={lead.source} placeholder="LinkedIn search, referral, event…" />
                  <div className="py-1.5 border-b border-line">
                    <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">Highlight</div>
                    <Select variant="borderless" className="w-full !px-0" size="small" value={lead.highlight || ""} onChange={(v) => void patch("highlight", v || null)}
                      options={[{ value: "", label: <span className="text-ink-3">none</span> }, ...Object.entries(HIGHLIGHT_LABEL).map(([k, l]) => ({ value: k, label: <span className="inline-flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full inline-block border border-black/10" style={{ background: highlightBg[k] }} />{l}</span> }))]} />
                  </div>
                  <div className="py-1.5 border-b border-line">
                    <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">Owner</div>
                    <div className="text-[13.5px] py-0.5">{lead.owner_name || "—"}{lead.shared_with.length > 0 && <span className="text-ink-2 text-xs"> · shared with {lead.shared_with.map((s) => s.name?.split(" ")[0]).filter(Boolean).join(", ")}</span>}</div>
                  </div>
                  <div className="py-1.5 border-b border-line">
                    <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">Added</div>
                    <div className="text-[13.5px] py-0.5">{lead.added_on ? dayjs(lead.added_on).format("MMM D, YYYY") : "—"}{data?.days_in_book != null && <span className="text-ink-2 text-xs"> · {data.days_in_book} days ago</span>}</div>
                  </div>
                  <div className="py-1.5 border-b border-line">
                    <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold">Client</div>
                    <div className="text-[13.5px] py-0.5">{lead.converted_company_id ? <a href="/admin/companies/clients" className="text-blue-600 dark:text-blue-400">converted ↗</a> : <span className="text-ink-3">not converted</span>}</div>
                  </div>
                </div>
                <div className="mt-5">
                  <div className="text-[10.5px] uppercase tracking-wider text-ink-3 font-semibold mb-1">Others at {lead.company || "this company"} on the sheet</div>
                  {(data?.others || []).length === 0 && <div className="text-xs text-ink-3">No one else yet.</div>}
                  {(data?.others || []).map((o) => (
                    <div key={o.id} className="flex justify-between gap-3 py-1.5 border-b border-line text-[13px]">
                      <span><b className="font-medium text-ink">{o.name || "—"}</b>{o.designation && <span className="text-ink-2"> · {o.designation}</span>}</span>
                      <span className="text-xs text-ink-2 whitespace-nowrap">{[o.owner?.split(" ")[0], o.state, o.added_on ? dayjs(o.added_on).format("MMM D") : null].filter(Boolean).join(" · ")}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
