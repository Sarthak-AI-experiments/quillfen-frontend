"use client";

/**
 * Talent → Offers. Every offer in one line — candidate, role, entity, the
 * compensation structure in words, status and days to expiry — with the
 * drawer to prepare, preview, issue and record the outcome. Phase 1 stops at
 * download; sending and acceptance links come in Phase 2.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { App, Button, Input, Popconfirm, Segmented, Select, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { PlusOutlined, SearchOutlined, EyeOutlined, SendOutlined, FileDoneOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { Avatar, PageHeader, PAGE_SHELL } from "@/components/ui";
import { downloadAuthed, fetchBlob } from "@/lib/api";
import { useFileViewer } from "@/components/ui/FileViewer";
import { useDrawer } from "@/store/drawer";
import { useRequirePermission, usePermissions } from "@/lib/permissions";
import { offersApi, STATUS_TONE, inr, lakh, rlakh, type Offer, type OfferStatus } from "@/lib/offers";
import { TONE_TEXT, offerStatusLine } from "@/components/offers/OffersTab";
import { OfferDrawer } from "@/components/offers/OfferDrawer";

const FACETS: { key: string; label: string; statuses: OfferStatus[] | null }[] = [
  { key: "all", label: "All", statuses: null },
  { key: "open", label: "Open", statuses: ["draft", "generated"] },
  { key: "generated", label: "Issued", statuses: ["generated"] },
  { key: "accepted", label: "Accepted", statuses: ["accepted"] },
  { key: "closed", label: "Closed", statuses: ["declined", "withdrawn", "expired"] },
];

export default function OffersPage() {
  const { message } = App.useApp();
  const viewer = useFileViewer();
  const { loading, allowed } = useRequirePermission("offers", "view");
  const { can } = usePermissions();
  const canCreate = can("offers", "create", "own");
  const [facet, setFacet] = useState("all");
  const [q, setQ] = useState("");
  const [entityId, setEntityId] = useState<string | undefined>();
  const [mine, setMine] = useState(false);
  const [byUser, setByUser] = useState<string | undefined>();
  const openDrawer = useDrawer((st) => st.openDrawer);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [prefillCandidate, setPrefillCandidate] = useState<string | null>(null);
  const [prefillJd, setPrefillJd] = useState<string | null>(null);

  // deep link: /admin/offers?candidate=<id> opens Prepare offer for that candidate
  useEffect(() => {
    if (typeof window === "undefined") return;
    const cand = new URLSearchParams(window.location.search).get("candidate");
    const id = new URLSearchParams(window.location.search).get("id");
    const jd = new URLSearchParams(window.location.search).get("jd");
    if (cand) { setPrefillCandidate(cand); setPrefillJd(jd); setCreating(true); }
    if (id) setOpenId(id);
  }, []);

  const { data: entities } = useQuery({ queryKey: ["legal-entities"], queryFn: () => offersApi.entities(), enabled: allowed });
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["offers", entityId, mine],
    queryFn: () => offersApi.list({ entity_id: entityId, mine }),
    enabled: allowed, refetchInterval: 60_000,
  });

  const rows = useMemo(() => {
    const f = FACETS.find((x) => x.key === facet);
    let list = data || [];
    if (f?.statuses) list = list.filter((o) => f.statuses!.includes(o.status));
    const n = q.trim().toLowerCase();
    if (n) list = list.filter((o) => `${o.candidate_name} ${o.candidate_email} ${o.designation} ${o.jd_title} ${o.ref_no} ${o.created_by_name}`.toLowerCase().includes(n));
    if (byUser) list = list.filter((o) => o.created_by_name === byUser);
    return list;
  }, [data, facet, q, byUser]);
  const preparers = useMemo(() => Array.from(new Set((data || []).map((o) => o.created_by_name).filter(Boolean) as string[])).sort(), [data]);
  const count = (key: string) => { const f = FACETS.find((x) => x.key === key); return (data || []).filter((o) => !f?.statuses || f.statuses.includes(o.status)).length; };

  async function quickSend(o: Offer) {
    try { await offersApi.send(o.id, "offer"); message.success(`Offer emailed to ${o.candidate_email}`); refetch(); }
    catch (e) { message.error((e as Error).message); }
  }
  const compLine = (o: Offer) => [o.variable_annual ? `${lakh(o.variable_annual)} variable` : null, o.joining_bonus?.amount ? `${lakh(o.joining_bonus.amount)} joining bonus` : null, o.epf ? "EPF" : "no EPF"].filter(Boolean).join(" · ");
  async function quickGenerate(o: Offer) {
    try { const g = await offersApi.generate(o.id); message.success(`Issued ${g.ref_no}`); refetch(); }
    catch (e) { message.error((e as Error).message); }
  }
  const STATUS_ORDER: Record<string, number> = { draft: 0, generated: 1, accepted: 2, declined: 3, withdrawn: 4, expired: 5 };
  const cols: ColumnsType<Offer> = [
    { title: "Candidate", key: "cand", width: 240, sorter: (a, b) => (a.candidate_name || "").localeCompare(b.candidate_name || ""), render: (_v, o) => (
      <div className="flex items-center gap-2 min-w-0"><Avatar name={o.candidate_name || "?"} size={28} />
        <div className="min-w-0"><button type="button" className="font-medium text-ink truncate hover:underline text-left" onClick={(e) => { e.stopPropagation(); openDrawer("candidate", o.candidate_id); }}>{o.candidate_name}</button><div className="text-[11.5px] text-ink-3 truncate">{o.candidate_email}</div></div></div>) },
    { title: "Role", key: "role", render: (_v, o) => <div className="min-w-0"><div className="truncate text-ink">{o.designation}</div><div className="text-[11.5px] text-ink-3 truncate">{[o.entity_name, o.work_location ? (o.work_location.kind === "remote" ? "Remote" : o.work_location.kind === "client" ? "Client site" : o.work_location.label) : o.place_of_posting].filter(Boolean).join(" · ")}</div></div> },
    { title: "CTC", key: "ctc", width: 190, sorter: (a, b) => a.total_ctc_annual - b.total_ctc_annual, render: (_v, o) => <Tooltip title={o.variable_annual ? `${inr(o.total_ctc_annual)} total = ${inr(o.ctc_annual)} fixed + ${inr(o.variable_annual)} variable` : `${inr(o.ctc_annual)} a year`}><div><div className="tabular-nums text-ink">{rlakh(o.total_ctc_annual)}</div><div className="text-[11.5px] text-ink-3 truncate">{compLine(o)}</div></div></Tooltip> },
    { title: "Joining", dataIndex: "joining_date", width: 130, sorter: (a, b) => a.joining_date.localeCompare(b.joining_date), render: (v: string) => { const d = dayjs(v).startOf("day").diff(dayjs().startOf("day"), "day"); return <div><div className="text-ink">{dayjs(v).format("D MMM YYYY")}</div><div className="text-[11.5px] text-ink-3">{d > 0 ? `in ${d} d` : d === 0 ? "today" : `${-d} d ago`}</div></div>; } },
    { title: "Status", key: "status", width: 200, sorter: (a, b) => (STATUS_ORDER[a.status] - STATUS_ORDER[b.status]) || ((a.days_to_expiry ?? 999) - (b.days_to_expiry ?? 999)), render: (_v, o) => { const t = STATUS_TONE[o.status]; const line = offerStatusLine(o); const urgent = o.status === "generated" && o.days_to_expiry != null && o.days_to_expiry <= 2;
      return <div><div className={`text-[13px] font-medium ${TONE_TEXT[t.color] || "text-ink-2"}`}>{t.label}</div><div className={`text-[11.5px] ${urgent ? "text-rose-600 dark:text-rose-400" : "text-ink-3"}`}>{line}</div></div>; } },
    { title: "Ref", key: "ref", width: 190, render: (_v, o) => <div>{o.ref_no ? <span className="font-mono text-[12px] text-ink">{o.ref_no}{o.version > 1 && <span className="text-ink-3"> · v{o.version}</span>}</span> : <span className="text-ink-3">{o.version > 1 ? `revision v${o.version}` : "—"}</span>}{o.created_by_name && <div className="text-[11.5px] text-ink-3 truncate">by {o.created_by_name}</div>}</div> },
    { title: "", key: "act", width: 84, render: (_v, o) => (
      <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {o.pdf_s3_key && <Tooltip title="View PDF"><Button size="small" type="text" icon={<EyeOutlined />} onClick={() => viewer.open({ title: `${o.ref_no || "Offer"} · ${o.candidate_name || ""}`, filename: `offer-${(o.candidate_name || "candidate").replace(/\s+/g, "-").toLowerCase()}.pdf`, contentType: "application/pdf", fetchBlob: () => fetchBlob(`/offers/${o.id}/download?inline=true`), download: () => downloadAuthed(`/offers/${o.id}/download`, `offer-${(o.candidate_name || "candidate").replace(/\s+/g, "-").toLowerCase()}.pdf`).catch((e) => message.error((e as Error).message)) })} /></Tooltip>}
        {o.status === "draft" && canCreate && <Popconfirm title={`Issue the letter for ${o.candidate_name}?`} description="Allocates the reference number and stores the PDF." onConfirm={() => quickGenerate(o)}><Tooltip title="Generate letter"><Button size="small" type="text" icon={<FileDoneOutlined />} /></Tooltip></Popconfirm>}
        {o.status === "generated" && !o.sent_at && o.candidate_email && canCreate && <Popconfirm title={`Email the offer to ${o.candidate_email}?`} onConfirm={() => quickSend(o)}><Tooltip title="Send to candidate"><Button size="small" type="text" icon={<SendOutlined />} /></Tooltip></Popconfirm>}
      </div>) },
  ];


  if (loading || !allowed) return null;

  return (
    <>
      <PageHeader
        actions={canCreate && <Button type="primary" icon={<PlusOutlined />} onClick={() => { setPrefillCandidate(null); setCreating(true); }}>Prepare offer</Button>}
        filters={<>
          <Segmented value={facet} onChange={(v) => setFacet(v as string)} options={FACETS.map((f) => ({ value: f.key, label: <span className="inline-flex items-center gap-1.5">{f.label}<span className="tabular-nums text-xs text-ink-3">{count(f.key)}</span></span> }))} />
          <Input allowClear prefix={<SearchOutlined className="text-ink-3" />} placeholder="Search candidate, role, ref…" value={q} onChange={(e) => setQ(e.target.value)} className="!w-[200px]" />
          <Select allowClear placeholder="Entity" className="!w-[140px]" value={entityId} onChange={setEntityId} options={(entities || []).map((e) => ({ value: e.id, label: e.short_name }))} />
          <Segmented size="small" value={mine ? "mine" : "team"} onChange={(v) => setMine(v === "mine")} options={[{ label: "Team", value: "team" }, { label: "Mine", value: "mine" }]} />
          {preparers.length > 1 && <Select allowClear placeholder="Prepared by" className="!w-[150px]" value={byUser} onChange={setByUser} options={preparers.map((n) => ({ value: n, label: n }))} />}
        </>}
      />
      <div className={PAGE_SHELL}>
        <div className="bg-surface border border-line rounded-xl overflow-hidden">
          <Table<Offer> rowKey="id" size="middle" loading={isLoading} dataSource={rows} columns={cols}
            pagination={rows.length > 25 ? { pageSize: 25, showSizeChanger: false } : false}
            onRow={(o) => ({ onClick: () => setOpenId(o.id), className: "cursor-pointer" })}
            locale={{ emptyText: <div className="py-10 text-center text-ink-3">{facet === "open" ? "No open offers." : "Nothing here."}{canCreate && facet === "open" && <div className="mt-2"><Button size="small" icon={<PlusOutlined />} onClick={() => setCreating(true)}>Prepare the first offer</Button></div>}</div> }} />
        </div>
      </div>
      <OfferDrawer offerId={openId} open={!!openId} onClose={() => setOpenId(null)} onChanged={() => refetch()} />
      <OfferDrawer offerId={null} candidateId={prefillCandidate} jdId={prefillJd} open={creating} onClose={() => { setCreating(false); setPrefillCandidate(null); setPrefillJd(null); }} onChanged={() => refetch()} />
    </>
  );
}
