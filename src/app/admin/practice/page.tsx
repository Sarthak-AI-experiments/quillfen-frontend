"use client";

/**
 * Call Practice — its own list. Practice calls share the screener engine
 * (invite link, voice, recording, transcript) but never its list: this page
 * asks for mode=practice and the screener asks for everything else.
 * Drafts and live calls open in the shared ScreeningDrawer (scene editing,
 * send, cancel); finished calls open the coaching report.
 */
import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Input, Segmented, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { PlusOutlined, ReloadOutlined, SearchOutlined, CloseOutlined, FileTextOutlined, LinkOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import { Avatar, PageHeader, PAGE_SHELL } from "@/components/ui";
import { EmptyState } from "@/components/EmptyState";
import { timeAgo } from "@/lib/datetime";
import { Pill, STATUS_PILL, type Tone } from "@/components/screener/pills";
import { ScreeningDrawer } from "@/components/screener/ScreeningDrawer";
import { NewPracticeDrawer } from "@/components/practice/NewPracticeDrawer";
import { PracticeLinksDrawer } from "@/components/practice/PracticeLinksDrawer";
import { READINESS, REC_TO_READINESS } from "@/components/practice/readiness";

interface Row {
  id: string; candidate_name: string | null; candidate_email: string | null; jd_title: string | null;
  status: string; attempt_no: number; created_at: string; started_at: string | null; ended_at: string | null;
  duration_sec: number | null; overall_score: number | null; recommendation: string | null;
  scheduled_at: string | null; invite_opened_at: string | null; created_by_name?: string | null;
  practice_link_id?: string | null;
  report?: { coaching?: { readiness?: string; facts_covered?: number; facts_total?: number; objections_handled?: number; objections_raised?: number } } | null;
}


export default function PracticePage() {
  return <Suspense fallback={null}><Inner /></Suspense>;
}

function Inner() {
  useRequirePermission("interviews");
  const router = useRouter();
  const params = useSearchParams();
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<"all" | "waiting" | "done">("all");
  const [q, setQ] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const openId = params.get("open");

  const { data, isLoading } = useQuery({
    queryKey: ["practice-sessions"],
    queryFn: () => api.get<Row[]>("/screenings?mode=practice"),
    refetchInterval: 20_000,
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["practice-sessions"] });

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data || []).filter((r) => {
      if (filter === "waiting" && !["draft", "invited", "in_progress"].includes(r.status)) return false;
      if (filter === "done" && !["completed", "inconclusive"].includes(r.status)) return false;
      if (!needle) return true;
      return [r.candidate_name, r.candidate_email, r.jd_title].filter(Boolean).join(" ").toLowerCase().includes(needle);
    });
  }, [data, filter, q]);

  const counts = useMemo(() => ({
    all: (data || []).length,
    waiting: (data || []).filter((r) => ["draft", "invited", "in_progress"].includes(r.status)).length,
    done: (data || []).filter((r) => ["completed", "inconclusive"].includes(r.status)).length,
  }), [data]);

  function open(r: Row) {
    if (["completed", "inconclusive"].includes(r.status)) router.push(`/admin/practice/view?id=${r.id}`);
    else router.push(`/admin/practice?open=${r.id}`);
  }
  async function resend(id: string) {
    try { await api.post(`/screenings/${id}/resend`, {}); message.success("Invite resent"); invalidate(); }
    catch (e) { message.error((e as Error).message); }
  }
  async function cancel(id: string) {
    try { await api.post(`/screenings/${id}/cancel`, {}); message.success("Practice call cancelled"); invalidate(); }
    catch (e) { message.error((e as Error).message); }
  }

  const columns: ColumnsType<Row> = [
    {
      title: "Caller", key: "who", render: (_, r) => (
        <div className="flex items-center gap-3 min-w-0">
          <Avatar name={r.candidate_name || "?"} size={32} />
          <div className="min-w-0">
            <div className="font-medium text-ink truncate">{r.candidate_name || r.candidate_email}</div>
            <div className="text-[12px] text-ink-3 truncate">{r.jd_title || "—"}{r.attempt_no > 1 ? ` · attempt ${r.attempt_no}` : ""}</div>
          </div>
        </div>
      ),
    },
    {
      title: "Stage", key: "stage", width: 170, render: (_, r) => {
        const sp = STATUS_PILL[r.status] || { label: r.status, tone: "neutral" as Tone };
        return (
          <div className="leading-tight">
            <Pill tone={sp.tone}>{sp.label}</Pill>
            <div className="text-[11.5px] text-ink-3 mt-1">
              {r.status === "invited" && (r.practice_link_id ? "joined via link" : r.invite_opened_at ? "link opened" : "not opened yet")}
              {r.status === "in_progress" && "on the call"}
              {r.status === "draft" && "scenes to review"}
              {r.scheduled_at && ["invited", "draft"].includes(r.status) && ` · ${dayjs(r.scheduled_at).format("ddd D MMM, HH:mm")}`}
            </div>
          </div>
        );
      },
    },
    {
      title: "Coaching verdict", key: "verdict", width: 300, render: (_, r) => {
        if (!["completed", "inconclusive"].includes(r.status)) return <span className="text-ink-3">—</span>;
        const c = r.report?.coaching;
        const key = c?.readiness || (r.recommendation ? REC_TO_READINESS[r.recommendation] : null);
        const rd = key ? READINESS[key] : null;
        return (
          <div className="leading-tight">
            <div className="flex items-center gap-2">
              {rd && <Pill tone={rd.tone}>{rd.label}</Pill>}
              {r.overall_score != null && <span className="text-[13px] font-semibold">{r.overall_score.toFixed(1)}<span className="text-ink-3 font-normal">/10</span></span>}
            </div>
            {c && (
              <div className="text-[11.5px] text-ink-3 mt-1">
                facts {c.facts_covered ?? 0}/{c.facts_total ?? 0} · objections {c.objections_handled ?? 0}/{c.objections_raised ?? 0} handled
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: "When", key: "when", width: 150, render: (_, r) => (
        <div className="leading-tight text-[12.5px]">
          <div className="text-ink-2">{timeAgo(r.ended_at || r.started_at || r.created_at)}{r.duration_sec ? ` · ${Math.round(r.duration_sec / 60)}m` : ""}</div>
          {r.created_by_name && <div className="text-ink-3 text-[11.5px]">by {r.created_by_name}</div>}
        </div>
      ),
    },
    {
      key: "actions", width: 120, render: (_, r) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {["completed", "inconclusive"].includes(r.status) && (
            <Tooltip title="Coaching report"><Button size="small" type="text" icon={<FileTextOutlined />} onClick={() => router.push(`/admin/practice/view?id=${r.id}`)} /></Tooltip>
          )}
          {["invited", "expired"].includes(r.status) && !r.practice_link_id && (
            <Tooltip title="Resend the invite"><Button size="small" type="text" icon={<ReloadOutlined />} onClick={() => resend(r.id)} /></Tooltip>
          )}
          {["draft", "invited", "in_progress"].includes(r.status) && (
            <Tooltip title="Cancel">
              <Button size="small" type="text" danger icon={<CloseOutlined />}
                      onClick={() => modal.confirm({ title: "Cancel this practice call?", okText: "Cancel it", okButtonProps: { danger: true }, onOk: () => cancel(r.id) })} />
            </Tooltip>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className={PAGE_SHELL}>
      <PageHeader
        title="Call Practice"
        subtitle="BDRs, recruiters and volunteers rehearse the real call. The AI plays the person they're calling — a prospect, a hiring manager, a trustee — and the report coaches them on what they covered, missed, and how they handled each objection."
        actions={<>
          <Button icon={<LinkOutlined />} onClick={() => setLinksOpen(true)}>Share link</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setNewOpen(true)}>New practice call</Button>
        </>}
      />
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Segmented value={filter} onChange={(v) => setFilter(v as typeof filter)}
                   options={[{ label: `All ${counts.all}`, value: "all" }, { label: `Waiting ${counts.waiting}`, value: "waiting" }, { label: `Done ${counts.done}`, value: "done" }]} />
        <Input allowClear value={q} onChange={(e) => setQ(e.target.value)} prefix={<SearchOutlined className="text-ink-3" />}
               placeholder="Search caller or brief" className="!w-[260px]" />
      </div>
      {!isLoading && (data || []).length === 0 ? (
        <EmptyState
          title="No practice calls yet"
          description="Write the brief as a requirement: who they're calling, the facts to convey, the asks, the objections they'll meet. Then invite the caller to practise it — a BDR before a discovery call, a volunteer before an outreach drive."
          primaryAction={{ label: "New practice call", onClick: () => setNewOpen(true) }}
        />
      ) : (
        <Table<Row> rowKey="id" size="middle" loading={isLoading} columns={columns} dataSource={rows} pagination={{ pageSize: 25, hideOnSinglePage: true }}
                    onRow={(r) => ({ onClick: () => open(r), className: "cursor-pointer" })} />
      )}
      <PracticeLinksDrawer open={linksOpen} onClose={() => { setLinksOpen(false); invalidate(); }} />
      <NewPracticeDrawer open={newOpen} onClose={() => setNewOpen(false)}
                         onDone={(c) => { setNewOpen(false); invalidate(); if (c.review) router.push(`/admin/practice?open=${c.id}`); }} />
      <ScreeningDrawer id={openId} onClose={() => { router.push("/admin/practice"); invalidate(); }} />
    </div>
  );
}
