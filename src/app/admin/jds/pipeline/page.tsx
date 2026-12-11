"use client";

/** Pipeline — every profile across requirements in one list.
 *
 *  Recruiters get their working queue ("what do I have in process?");
 *  managers get the team lens, a recruiter filter, and the History feed.
 *  The "Selected" chip + month picker IS the closures report — no separate
 *  page. Two states only, per the 2026-08-27 simplification.
 */
import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Card, DatePicker, Input, Popconfirm, Segmented, Select, Spin, Table, Tabs, Tag, Timeline, Tooltip } from "antd";
import dayjs from "dayjs";
import { jdApi, type PipelineRow, type ProfileEvent } from "@/lib/jds";
import { resumeApi } from "@/lib/resume";
import { api } from "@/lib/api";
import { useRequirePermission, usePermissions } from "@/lib/permissions";
import { downloadDocument } from "@/lib/candidates";
import { useDrawer } from "@/store/drawer";
import { Avatar, KPITile, SkeletonRows, PAGE_SHELL } from "@/components/ui";

const IN_PROCESS = new Set(["submitted", "interviewing", "offered"]);

const VERB: Record<string, string> = {
  attached: "attached",
  selected: "marked client selected",
  removed: "removed",
  restored: "restored",
  moved: "moved",
};

function ago(iso: string): string {
  const d = dayjs(iso);
  const days = dayjs().startOf("day").diff(d.startOf("day"), "day");
  if (days === 0) return d.format("HH:mm");
  if (days === 1) return "yesterday";
  return d.format("MMM D");
}

/** Per-profile transition trail — the row expander. */
function ProfileTrail({ assignmentId }: { assignmentId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["jd-profile-history", assignmentId],
    queryFn: () => jdApi.pipelineHistory({ assignment_id: assignmentId }),
  });
  if (isLoading) return <SkeletonRows rows={2} cols={3} />;
  const rows = data?.rows || [];
  if (!rows.length) return <span className="text-xs text-ink-3">No recorded history (predates the audit trail).</span>;
  return (
    <ul className="space-y-1">
      {[...rows].reverse().map((e) => (
        <li key={e.id} className="text-xs text-ink-2">
          <span className="text-ink-3 tabular-nums">{dayjs(e.created_at).format("MMM D, HH:mm")}</span>
          {" · "}
          <b>{e.actor_name || "System"}</b> {VERB[e.action] || e.action}
          {e.action === "attached" && e.payload.via ? ` (${e.payload.via}${e.payload.score != null ? ` · ${e.payload.score}%` : ""})` : ""}
          {e.payload.from && e.payload.to && e.action === "moved" ? ` (${e.payload.from} → ${e.payload.to})` : ""}
        </li>
      ))}
    </ul>
  );
}

/** Manager feed: what changed across the whole pipeline, newest first. */
function HistoryFeed() {
  const { data, isLoading } = useQuery({
    queryKey: ["jd-pipeline-history-feed"],
    queryFn: () => jdApi.pipelineHistory({ limit: 100 }),
  });
  if (isLoading) return <SkeletonRows rows={5} cols={4} />;
  const rows = data?.rows || [];
  if (!rows.length) return <div className="text-sm text-ink-3 py-8 text-center">No profile activity yet.</div>;
  return (
    <Card size="small" className="[&_.ant-card-body]:!pb-1">
      {/* The vendor timeline set the house shape for history feeds — same
          component here, dot colour carrying the verb. */}
      <Timeline
        items={rows.map((e: ProfileEvent) => ({
          key: e.id,
          color: e.action === "selected" ? "green" : e.action === "removed" ? "red" : "gray",
          children: (
            <div className="text-sm">
              <span className="text-xs text-ink-3 tabular-nums mr-2">
                {dayjs(e.created_at).format("MMM D, HH:mm")}
              </span>
              <b>{e.actor_name || "System"}</b>{" "}
              <span className={e.action === "selected" ? "text-emerald-600 dark:text-emerald-400 font-medium" : e.action === "removed" ? "text-red-500" : ""}>
                {VERB[e.action] || e.action}
              </span>{" "}
              <b>{e.payload.candidate_name || "a profile"}</b>
              {" on "}
              <span className="text-ink-2">{e.payload.jd_title || e.payload.jd_code}</span>
              {e.action === "attached" && e.payload.via ? (
                <span className="text-xs text-ink-3"> · {e.payload.via}{e.payload.score != null ? ` · ${e.payload.score}%` : ""}</span>
              ) : null}
            </div>
          ),
        }))}
      />
    </Card>
  );
}

function PipelineInner() {
  useRequirePermission("jds", "view");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { can } = usePermissions();
  const openDrawer = useDrawer((s) => s.openDrawer);
  const isTeam = can("jds", "view", "team");

  const { data: me } = useQuery({
    queryKey: ["me"], queryFn: () => api.get<{ id: string }>("/auth/me"), staleTime: 5 * 60_000,
  });

  const [tab, setTab] = useState<"pipeline" | "history">("pipeline");
  const [lens, setLens] = useState<"mine" | "team">(isTeam ? "team" : "mine");
  const [state, setState] = useState<"in_process" | "selected" | "all">("in_process");
  const [month, setMonth] = useState<dayjs.Dayjs | null>(null);
  const [recruiter, setRecruiter] = useState<string | undefined>();
  const [search, setSearch] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["jd-pipeline"],
    queryFn: () => jdApi.pipeline({ state: "all", limit: 500 }),
  });
  const all = useMemo(() => data?.rows || [], [data]);

  // One fetch, client-side lenses — counts on the chips always agree with
  // what the table shows.
  const mineOf = (r: PipelineRow) =>
    !!me && (r.submitted_by_id === me.id || r.recruiter_id === me.id);
  const lensRows = useMemo(
    () => (lens === "mine" && isTeam ? all.filter(mineOf) : all),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, lens, me, isTeam],
  );
  const recruiterRows = useMemo(
    () => (recruiter ? lensRows.filter((r) => r.recruiter_id === recruiter || r.submitted_by_id === recruiter) : lensRows),
    [lensRows, recruiter],
  );
  const inProcessRows = recruiterRows.filter((r) => IN_PROCESS.has(r.status));
  const selectedRows = recruiterRows.filter((r) => r.status === "placed");
  const monthSelected = month
    ? selectedRows.filter((r) => r.decided_at && dayjs(r.decided_at).isSame(month, "month"))
    : selectedRows;
  const stateRows =
    state === "in_process" ? inProcessRows :
    state === "selected" ? monthSelected :
    recruiterRows;
  // "Where is Priya's profile for Initrode?" — the daily question the chips and
  // selects could not answer. Rows are already in memory, so this is local.
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stateRows;
    return stateRows.filter((r) =>
      [r.candidate_name, r.jd_title, r.jd_code, r.client_name, r.recruiter_name]
        .some((f) => (f || "").toLowerCase().includes(q)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateRows, search]);

  const thisMonthSelected = recruiterRows.filter(
    (r) => r.status === "placed" && r.decided_at && dayjs(r.decided_at).isSame(dayjs(), "month"),
  ).length;
  const rate = recruiterRows.length ? Math.round((selectedRows.length / recruiterRows.length) * 100) : 0;

  const recruiterOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of all) {
      if (r.recruiter_id && r.recruiter_name) m.set(r.recruiter_id, r.recruiter_name);
      if (r.submitted_by_id && r.submitted_by_name) m.set(r.submitted_by_id, r.submitted_by_name);
    }
    return [...m.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [all]);

  async function setStatus(id: string, status: "placed" | "submitted") {
    try {
      await jdApi.updateSubmission(id, { status });
      qc.invalidateQueries({ queryKey: ["jd-pipeline"] });
      qc.invalidateQueries({ queryKey: ["jds"] });
      message.success(status === "placed" ? "Marked client selected" : "Back in process");
    } catch (e) { message.error((e as Error).message); }
  }

  async function downloadCv(runId: string) {
    try {
      const r = await resumeApi.downloadRun(runId);
      window.open(r.url, "_blank");
    } catch (e) { message.error((e as Error).message); }
  }

  return (
    <div>
      {/* No PageHeader (Satish, 2026-08-27): the header pill names the page and
          the KPI strip says what it holds — the H1 + tagline were duplication. */}
      <div className={PAGE_SHELL + " space-y-4"}>
        {/* KPI strip — the shared kit tile, so these numbers match the ones on
            the dashboard and every other module (2026-08-27 sweep). */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KPITile label="In process now" value={inProcessRows.length} accent="indigo" loading={isLoading} />
          <KPITile label="Client selected this month" value={thisMonthSelected} accent="green" valueTone="green" loading={isLoading} />
          <KPITile label="Client selected all-time" value={selectedRows.length} accent="green" loading={isLoading} />
          <KPITile label="Selection rate" value={`${rate}%`} accent="neutral" loading={isLoading} />
        </div>

        {/* The tab row had a full width of dead space (Satish, 2026-08-27) —
            the recruiter filter and the closures month picker ride its right
            edge instead of taking a row of their own. */}
        {isTeam && (
          <Tabs
            activeKey={tab}
            onChange={(k) => setTab(k as typeof tab)}
            className="!mb-0 [&_.ant-tabs-nav]:!mb-0"
            items={[{ key: "pipeline", label: "Pipeline" }, { key: "history", label: "History" }]}
            tabBarExtraContent={{
              right: tab === "pipeline" ? (
                <div className="flex items-center gap-2">
                  {state === "selected" && (
                    <DatePicker picker="month" size="small" placeholder="All months" value={month} onChange={setMonth} />
                  )}
                  <Select
                    allowClear showSearch optionFilterProp="label" size="small"
                    placeholder="Recruiter" className="min-w-[170px]"
                    value={recruiter} onChange={setRecruiter} options={recruiterOptions}
                  />
                </div>
              ) : null,
            }}
          />
        )}

        {tab === "history" && isTeam ? (
          <HistoryFeed />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Input.Search
                allowClear
                placeholder="Search profile, requirement, client"
                className="!w-[260px]"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {isTeam && (
                <>
                  <Segmented
                    size="small"
                    value={lens}
                    onChange={(v) => setLens(v as typeof lens)}
                    options={[{ label: "Mine", value: "mine" }, { label: "Team", value: "team" }]}
                  />
                  <span className="w-px h-4 bg-surface-2" />
                </>
              )}
              {/* Same triage control as Requirements and My Runs — Segmented,
                  with the severity colour on the count, greyed at zero. */}
              <Segmented
                size="small"
                value={state}
                onChange={(v) => setState(v as typeof state)}
                options={([
                  ["in_process", "In process", inProcessRows.length, "text-amber-600 dark:text-amber-400"],
                  ["selected", "Client selected", selectedRows.length, "text-emerald-600 dark:text-emerald-400"],
                  ["all", "All", recruiterRows.length, "text-ink-2"],
                ] as const).map(([value, label, n, tone]) => ({
                  value,
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      {label}
                      <span className={`tabular-nums ${n ? tone : "text-ink-3"}`}>{n}</span>
                    </span>
                  ),
                }))}
              />
              {/* Recruiters have no tab bar to host these — they stay inline. */}
              {!isTeam && state === "selected" && (
                <>
                  <span className="flex-1" />
                  <DatePicker picker="month" size="small" placeholder="All months" value={month} onChange={setMonth} />
                </>
              )}
            </div>

            <Card size="small" styles={{ body: { padding: 0 } }}>
              <Table<PipelineRow>
                rowKey="id"
                loading={isLoading}
                dataSource={visible}
                size="small"
                pagination={{ pageSize: 50, showSizeChanger: true, hideOnSinglePage: true, showTotal: (t, r) => `${r[0]}–${r[1]} of ${t}` }}
                onRow={(r) => ({ onClick: () => openDrawer("candidate", r.candidate_id), style: { cursor: "pointer" } })}
                locale={{ emptyText: state === "selected" ? "No selections yet — they'll appear the moment a client picks a profile." : "Nothing in process — attach profiles from the Resume Analyser or a requirement." }}
                expandable={{
                  expandedRowRender: (r) => (
                    <div className="pl-2 py-1"><ProfileTrail assignmentId={r.id} /></div>
                  ),
                  expandRowByClick: false,
                }}
                columns={[
                  {
                    title: "Profile", key: "profile",
                    render: (_, r) => (
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar name={r.candidate_name} size={30} />
                        <div className="min-w-0">
                          <Tooltip title={r.candidate_name || undefined}><div className="text-[13px] font-medium truncate">{r.candidate_name || "—"}</div></Tooltip>
                          <div className="text-xs text-ink-3">{r.candidate_yoe != null ? `${r.candidate_yoe}y` : ""}</div>
                        </div>
                      </div>
                    ),
                  },
                  {
                    title: "Requirement", key: "jd",
                    render: (_, r) => (
                      <Link href={`/admin/jds?id=${r.jd_id}`} onClick={(e) => e.stopPropagation()} className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-400">
                        <div className="text-[13px] font-medium truncate">{r.jd_title}</div>
                        <div className="text-[11px] text-ink-3">{r.jd_code}</div>
                      </Link>
                    ),
                  },
                  {
                    title: "Client", dataIndex: "client_name", width: 130,
                    render: (v) => v || "—",
                    sorter: (a, b) => (a.client_name || "").localeCompare(b.client_name || ""),
                  },
                  {
                    title: "Score", key: "score", width: 80,
                    // The score is the reason it's on this table — being able
                    // to lead with the best matches is the point.
                    sorter: (a, b) => (a.score_pct ?? -1) - (b.score_pct ?? -1),
                    render: (_, r) => r.resume_run_id ? (
                      <Button type="link" size="small" className="!px-0" onClick={(e) => { e.stopPropagation(); downloadCv(r.resume_run_id!); }}>
                        {r.score_pct != null ? `${r.score_pct}%` : "CV"}
                      </Button>
                    ) : r.candidate_resume_document_id ? (
                      <Button type="link" size="small" className="!px-0" onClick={(e) => { e.stopPropagation(); void downloadDocument(r.candidate_resume_document_id!); }}>
                        CV
                      </Button>
                    ) : <span className="text-xs text-ink-3">—</span>,
                  },
                  {
                    // A separate column from Score on purpose: Score is the
                    // resume match (%), this is the interview verdict (/10).
                    // Blank for the many rows never screened — no "—" noise.
                    title: "AI screen", key: "ai", width: 96,
                    sorter: (a, b) => (a.screening_score ?? -1) - (b.screening_score ?? -1),
                    render: (_, r) => r.screening_id && r.screening_score != null ? (
                      <Tooltip title={`AI screening${r.screening_recommendation ? ` · ${r.screening_recommendation}` : ""} — advisory, a human decides`}>
                        <Link
                          href={`/admin/screener/view?id=${r.screening_id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="text-[13px] text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          {r.screening_score.toFixed(1)}/10
                        </Link>
                      </Tooltip>
                    ) : null,
                  },
                  {
                    // State reads as a label; the action reads as a verb and
                    // stays visually quieter than the state (the Requirements
                    // "✓ active" lesson, applied here from day one… almost).
                    title: "State", key: "state", width: 250,
                    render: (_, r) => r.status === "placed" ? (
                      <span className="inline-flex items-center gap-2">
                        <Tag color="green">Client selected</Tag>
                        <Tooltip title="Marked by mistake? Moves back to In process.">
                          <Button size="small" type="text" className="!text-ink-3" onClick={(e) => { e.stopPropagation(); setStatus(r.id, "submitted"); }}>Undo</Button>
                        </Tooltip>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        <Tag>In process</Tag>
                        <Popconfirm
                          title="Did the client confirm this candidate?"
                          description="This fills a position on the requirement."
                          okText="Yes — client selected"
                          cancelText="Not yet"
                          onConfirm={() => setStatus(r.id, "placed")}
                        >
                          <Button size="small" onClick={(e) => e.stopPropagation()}>Mark client selected</Button>
                        </Popconfirm>
                      </span>
                    ),
                  },
                  {
                    title: "Added", key: "added", width: 140,
                    sorter: (a, b) => (a.submitted_at || "").localeCompare(b.submitted_at || ""),
                    defaultSortOrder: "descend" as const,
                    render: (_, r) => (
                      <Tooltip title={r.decided_at ? `Decided ${dayjs(r.decided_at).format("MMM D, HH:mm")}` : undefined}>
                        <div className="text-xs text-ink-2">
                          {ago(r.submitted_at)}
                          {r.submitted_by_name && <div className="text-[11px] text-ink-3 truncate">by {r.submitted_by_name}</div>}
                        </div>
                      </Tooltip>
                    ),
                  },
                ]}
              />
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

export default function PipelinePage() {
  return (
    <Suspense fallback={<SkeletonRows rows={5} cols={4} />}>
      <PipelineInner />
    </Suspense>
  );
}
