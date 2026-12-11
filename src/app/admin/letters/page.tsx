"use client";
/** HR letters after the offer: appointment, increment, relieving, experience. Sibling of Offers in the header. */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnsType } from "antd/es/table";
import { App, Button, Dropdown, Input, Popconfirm, Segmented, Table, Tooltip } from "antd";
import { EyeOutlined, PlusOutlined, SearchOutlined, CopyOutlined, SendOutlined } from "@ant-design/icons";
import { useDrawer } from "@/store/drawer";
import dayjs from "dayjs";
import { PageHeader, PAGE_SHELL, Avatar } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { downloadAuthed, fetchBlob } from "@/lib/api";
import { useFileViewer } from "@/components/ui/FileViewer";
import { inr, rlakh } from "@/lib/offers";
import { lettersApi, KINDS, KIND_LABEL, KIND_SHORT, type Letter, type LetterKind } from "@/lib/letters";
import { LetterDrawer } from "@/components/offers/LetterDrawer";

export default function LettersPage() {
  const { message } = App.useApp();
  const viewer = useFileViewer();
  const { can, loading } = usePermissions();
  const allowed = can("offers", "view");
  const canCreate = can("offers", "create");
  const [facet, setFacet] = useState<string>("all");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState<{ kind: LetterKind; prefill?: { offer_id?: string; user_id?: string; candidate_id?: string } } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const id = sp.get("id"); const kind = sp.get("kind") as LetterKind | null;
    if (id) setOpenId(id);
    else if (kind && KINDS.includes(kind)) setCreating({ kind, prefill: { offer_id: sp.get("from_offer") || undefined, user_id: sp.get("user") || undefined, candidate_id: sp.get("candidate") || undefined } });
  }, []);

  const openDrawer = useDrawer((st) => st.openDrawer);
  const { data, isLoading, refetch } = useQuery({ queryKey: ["letters"], queryFn: () => lettersApi.list(), enabled: allowed });
  const tenure = (l: Letter) => { const a = l.payload.joining_date ? dayjs(l.payload.joining_date) : null; const b = l.payload.last_working_day ? dayjs(l.payload.last_working_day) : null; if (!a || !b) return "—"; const m = b.diff(a, "month"); return `${Math.floor(m / 12)} y ${m % 12} m`; };
  async function act(fn: () => Promise<unknown>, ok: string) { try { await fn(); message.success(ok); refetch(); } catch (e) { message.error((e as Error).message); } }
  const rows = useMemo(() => {
    let list = data || [];
    if (facet !== "all") list = list.filter((l) => l.kind === facet);
    const n = q.trim().toLowerCase();
    if (n) list = list.filter((l) => `${l.subject_name} ${l.subject_email} ${l.ref_no} ${l.headline} ${l.entity_name}`.toLowerCase().includes(n));
    return list;
  }, [data, facet, q]);
  const count = (k: string) => (data || []).filter((l) => k === "all" || l.kind === k).length;

  const cols: ColumnsType<Letter> = [
    { title: "Person", key: "who", width: 240, sorter: (a, b) => a.subject_name.localeCompare(b.subject_name), render: (_v, l) => <div className="flex items-center gap-2 min-w-0"><Avatar name={l.subject_name} size={28} /><div className="min-w-0">{(l.subject_user_id || l.subject_candidate_id) ? <button type="button" className="font-medium text-ink truncate hover:underline text-left" onClick={(e) => { e.stopPropagation(); openDrawer(l.subject_user_id ? "person" : "candidate", (l.subject_user_id || l.subject_candidate_id)!); }}>{l.subject_name}</button> : <div className="font-medium text-ink truncate">{l.subject_name}</div>}<div className="text-[11.5px] text-ink-3 truncate">{l.subject_email || l.employee_code || "—"}</div></div></div> },
    { title: "Letter", key: "kind", render: (_v, l) => <div className="min-w-0"><div className="text-ink">{KIND_LABEL[l.kind]}<span className="text-ink-3"> · {l.entity_name}</span></div><div className="text-[11.5px] text-ink-3 truncate">{l.headline.replace(/(\d{4}-\d{2}-\d{2})/g, (d) => dayjs(d).format("D MMM YYYY"))}</div></div> },
    { title: "Detail", key: "detail", width: 120, render: (_v, l) => l.total_ctc_annual ? <Tooltip title={inr(l.total_ctc_annual)}><span className="tabular-nums text-ink">{rlakh(l.total_ctc_annual)}</span></Tooltip> : <Tooltip title="Tenure"><span className="tabular-nums text-ink-2">{tenure(l)}</span></Tooltip> },
    { title: "Status", key: "status", width: 190, sorter: (a, b) => (a.generated_at || a.updated_at).localeCompare(b.generated_at || b.updated_at), render: (_v, l) => <Tooltip title={l.created_by_name ? `by ${l.created_by_name}` : undefined}><div><div className={`text-[13px] font-medium ${l.status === "generated" ? "text-indigo-600 dark:text-indigo-400" : "text-ink-2"}`}>{l.status === "generated" ? "Issued" : "Draft"}</div><div className="text-[11.5px] text-ink-3 whitespace-nowrap">{dayjs(l.status === "generated" ? l.generated_at || l.updated_at : l.updated_at).format("D MMM YYYY")}</div></div></Tooltip> },
    { title: "Ref", key: "ref", width: 170, render: (_v, l) => l.ref_no ? <span className="font-mono text-[12px] text-ink">{l.ref_no}</span> : <span className="text-ink-3">—</span> },
    { title: "", key: "act", width: 120, render: (_v, l) => <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
      {l.pdf_s3_key && <Tooltip title="View PDF"><Button size="small" type="text" icon={<EyeOutlined />} onClick={() => viewer.open({ title: l.ref_no || "Letter", filename: `${(l.ref_no || "letter").replace(/\//g, "-")}.pdf`, contentType: "application/pdf", fetchBlob: () => fetchBlob(`/letters/${l.id}/download?inline=true`), download: () => downloadAuthed(`/letters/${l.id}/download`, `${(l.ref_no || "letter").replace(/\//g, "-")}.pdf`).catch((e) => message.error((e as Error).message)) })} /></Tooltip>}
      {l.status === "generated" && l.subject_email && canCreate && <Popconfirm title={`${l.sent_at ? "Resend" : "Email"} the letter to ${l.subject_email}?`} onConfirm={() => act(() => lettersApi.send(l.id), `Emailed to ${l.subject_email}`)}><Tooltip title={l.sent_at ? `Sent ${dayjs(l.sent_at).format("D MMM")} · resend` : "Email to employee"}><Button size="small" type="text" icon={<SendOutlined />} className={l.sent_at ? "!text-ink-3" : ""} /></Tooltip></Popconfirm>}
      {canCreate && <Popconfirm title="Copy into a new draft?" onConfirm={() => act(() => lettersApi.duplicate(l.id), "Draft copied")}><Tooltip title="Duplicate"><Button size="small" type="text" icon={<CopyOutlined />} /></Tooltip></Popconfirm>}
    </div> },
  ];

  if (loading || !allowed) return null;
  return (
    <>
      <PageHeader
        actions={canCreate && <Dropdown menu={{ items: KINDS.filter((k) => k !== "appointment").map((k) => ({ key: k, label: KIND_LABEL[k] })), onClick: ({ key }) => setCreating({ kind: key as LetterKind }) }} trigger={["click"]}><Button type="primary" icon={<PlusOutlined />}>New letter</Button></Dropdown>}
        filters={<>
          <Segmented value={facet} onChange={(v) => setFacet(v as string)} options={[{ value: "all", label: <span className="inline-flex items-center gap-1.5">All<span className="tabular-nums text-xs text-ink-3">{count("all")}</span></span> }, ...KINDS.map((k) => ({ value: k, label: <span className="inline-flex items-center gap-1.5">{KIND_SHORT[k]}<span className="tabular-nums text-xs text-ink-3">{count(k)}</span></span> }))]} />
          <Input allowClear prefix={<SearchOutlined className="text-ink-3" />} placeholder="Search person, ref…" value={q} onChange={(e) => setQ(e.target.value)} className="!w-[220px]" />
        </>} />
      <div className={PAGE_SHELL}>
        <div className="bg-surface border border-line rounded-xl overflow-hidden">
          <Table<Letter> rowKey="id" size="middle" loading={isLoading} dataSource={rows} columns={cols} pagination={rows.length > 25 ? { pageSize: 25, showSizeChanger: false } : false}
            onRow={(l) => ({ onClick: () => setOpenId(l.id), className: "cursor-pointer" })}
            locale={{ emptyText: <div className="py-10 text-center text-ink-3">No letters yet. Appointment letters start from an accepted offer (open the offer, then Appointment letter); the others from the employee record.</div> }} />
        </div>
      </div>
      <LetterDrawer letterId={openId} kind={(data || []).find((l) => l.id === openId)?.kind || "appointment"} open={!!openId} onClose={() => setOpenId(null)} onChanged={() => refetch()} />
      <LetterDrawer letterId={null} kind={creating?.kind || "appointment"} prefill={creating?.prefill} open={!!creating} onClose={() => setCreating(null)} onChanged={() => refetch()} />
    </>
  );
}
