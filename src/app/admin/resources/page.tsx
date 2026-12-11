"use client";

/** The Resources roster — the Notion board, replaced (Bench-to-Billing step 3).
 *  Four states, one Segmented: Training and Bench are human judgments,
 *  Client Interview and Deployed derive from live Talent events. The stat
 *  strip's "ready, no submission" is the sellable-but-idle number BD hunts
 *  for. Submit is the only row action — everything else lives in the
 *  profile drawer. */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  App, Button, Drawer, Empty, Form, Input, Modal, Segmented, Select,
  Table, Tabs, Tag, Timeline,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";

import { useRequirePermission, Can } from "@/lib/permissions";
import { resourcesApi, type PoolRow, type ResourceProfile, type ResourceRow, type ResourceState } from "@/lib/resources";
import { SubmitResourceModal } from "@/components/resources/SubmitResourceModal";
import { api } from "@/lib/api";
import { Avatar, StatusChip, SkeletonRows } from "@/components/ui";

const STATE_LABEL: Record<ResourceState, string> = {
  training: "Training", bench: "Bench", client_interview: "Client Interview",
  deployed: "Deployed", excluded: "Excluded",
};
const STATE_TONE: Record<ResourceState, string> = {
  training: "gold", bench: "green", client_interview: "blue",
  deployed: "purple", excluded: "default",
};
const MOCK_TONE: Record<string, string> = {
  qualified: "green", completed: "blue", pending: "default",
  needs_improvement: "orange", rejected: "red",
};

export default function ResourcesPage() {
  useRequirePermission("candidates", "view");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [stateFilter, setStateFilter] = useState<string>("all");
  const [showExcluded, setShowExcluded] = useState(false);
  const [search, setSearch] = useState("");
  const [profileId, setProfileId] = useState<string | null>(null);
  const [submitFor, setSubmitFor] = useState<ResourceRow | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const query = useQuery({
    queryKey: ["resources", showExcluded],
    queryFn: () => resourcesApi.roster(showExcluded),
  });
  const rows = useMemo(() => query.data || [], [query.data]);
  const poolQuery = useQuery({ queryKey: ["resources-pool"], queryFn: resourcesApi.pool });
  const poolRows = useMemo(() => poolQuery.data || [], [poolQuery.data]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length };
    for (const r of rows) c[r.state] = (c[r.state] || 0) + 1;
    return c;
  }, [rows]);
  const readyIdle = useMemo(
    () => rows.filter((r) => r.state === "bench" && r.active_submissions === 0).length,
    [rows],
  );

  const visible = useMemo(() => {
    let out = rows;
    if (stateFilter === "ready_idle") out = out.filter((r) => r.state === "bench" && r.active_submissions === 0);
    else if (stateFilter !== "all") out = out.filter((r) => r.state === stateFilter);
    const q = search.trim().toLowerCase();
    if (q) out = out.filter((r) =>
      r.name.toLowerCase().includes(q) || (r.tech_stack || "").toLowerCase().includes(q));
    return out;
  }, [rows, stateFilter, search]);

  function refetch() {
    qc.invalidateQueries({ queryKey: ["resources"] });
    qc.invalidateQueries({ queryKey: ["resources-pool"] });
  }

  const visiblePool = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return poolRows;
    return poolRows.filter((r) =>
      r.name.toLowerCase().includes(q) || (r.tech_stack || "").toLowerCase().includes(q));
  }, [poolRows, search]);

  const poolColumns = useMemo<ColumnsType<PoolRow>>(() => [
    {
      title: "Person",
      width: 240,
      render: (_, r) => (
        <div className="flex items-center gap-2 min-w-0">
          <Avatar name={r.name} size={28} />
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-ink truncate">{r.name}</div>
            <div className="text-[11px] text-ink-3 truncate">
              {r.years_of_experience != null ? `${r.years_of_experience}y` : "—"}
              {r.email ? ` · ${r.email}` : ""}
            </div>
          </div>
        </div>
      ),
    },
    {
      title: "Skills",
      width: 240,
      render: (_, r) => {
        const skills = (r.tech_stack || "").split(",").map((s) => s.trim()).filter(Boolean);
        return skills.length === 0 ? <span className="text-ink-3">—</span> : (
          <span>
            {skills.slice(0, 3).map((s) => <Tag key={s} className="!mr-1">{s}</Tag>)}
            {skills.length > 3 && <span className="text-[11px] text-ink-3">+{skills.length - 3}</span>}
          </span>
        );
      },
    },
    {
      title: "CV",
      width: 70,
      align: "center" as const,
      render: (_, r) => r.has_cv ? <Tag color="blue">on file</Tag> : <span className="text-ink-3">—</span>,
    },
    {
      title: "Added",
      width: 100,
      render: (_, r) => <span className="text-[12px] text-ink-2">{dayjs(r.created_at).format("MMM D")}</span>,
    },
    {
      title: "",
      width: 130,
      render: (_, r) => (
        <Can module="candidates" action="edit">
          <Button size="small" type="primary" ghost onClick={async () => {
            await resourcesApi.add(r.candidate_id);
            message.success(`${r.name} is in Training`);
            refetch();
          }}>
            Start training
          </Button>
        </Can>
      ),
    },
  ], []);

  const columns = useMemo<ColumnsType<ResourceRow>>(() => [
    {
      title: "Resource",
      fixed: "left" as const,
      width: 220,
      render: (_, r) => (
        <div className="flex items-center gap-2 min-w-0">
          <Avatar name={r.name} size={28} />
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-ink truncate">{r.name}</div>
            <div className="text-[11px] text-ink-3 truncate">
              {r.years_of_experience != null ? `${r.years_of_experience}y` : "—"}
            </div>
          </div>
        </div>
      ),
    },
    {
      title: "Skills",
      width: 220,
      render: (_, r) => {
        const skills = (r.tech_stack || "").split(",").map((s) => s.trim()).filter(Boolean);
        return (
          <span>
            {skills.slice(0, 3).map((s) => <Tag key={s} className="!mr-1">{s}</Tag>)}
            {skills.length > 3 && <span className="text-[11px] text-ink-3">+{skills.length - 3}</span>}
          </span>
        );
      },
    },
    {
      title: "State",
      width: 140,
      render: (_, r) => <Tag color={STATE_TONE[r.state]}>{STATE_LABEL[r.state]}</Tag>,
    },
    {
      title: "In state",
      width: 90,
      render: (_, r) => r.days_in_state != null ? (
        <span className={`tabular-nums text-[13px] ${
          r.state === "bench" && r.days_in_state > 30 ? "text-amber-600 dark:text-amber-400 font-medium" : "text-ink-2"
        }`}>{r.days_in_state}d</span>
      ) : <span className="text-ink-3">—</span>,
    },
    {
      title: "Last mock",
      width: 170,
      render: (_, r) => r.last_mock ? (
        <span className="text-[12.5px]">
          <Tag color={MOCK_TONE[r.last_mock.status] || "default"} className="!mr-1">
            {r.last_mock.status.replace(/_/g, " ")}
          </Tag>
          {r.last_mock.score != null && <span className="tabular-nums text-ink-2">{r.last_mock.score}</span>}
          {r.last_mock.date && <span className="text-ink-3 ml-1">{dayjs(r.last_mock.date).format("MMM D")}</span>}
        </span>
      ) : <span className="text-[12px] text-ink-3">none yet</span>,
    },
    {
      title: "CVs",
      width: 60,
      align: "center" as const,
      render: (_, r) => <span className="tabular-nums text-[13px]">{r.cv_count}</span>,
    },
    {
      title: "Live subs",
      width: 90,
      align: "center" as const,
      render: (_, r) => r.active_submissions > 0
        ? <span className="tabular-nums text-[13px] text-blue-600 dark:text-blue-400 font-medium">{r.active_submissions}</span>
        : <span className="text-ink-3">—</span>,
    },
    {
      title: "",
      width: 100,
      render: (_, r) => (
        <span className="inline-flex items-center gap-1.5">
          <Can module="jds" action="edit">
            {r.state !== "excluded" && r.state !== "deployed" && (
              <Button size="small" type="primary" ghost onClick={(e) => { e.stopPropagation(); setSubmitFor(r); }}>
                Pitch…
              </Button>
            )}
          </Can>
          {r.state === "deployed" && r.active_deployment_id && (
            <a href={`/admin/deployments?open=${r.active_deployment_id}`}
              className="text-[12px]" onClick={(e) => e.stopPropagation()}>
              Deployment ›
            </a>
          )}
          {r.state === "bench" && (
            <a href="/admin/resources/bench" className="text-[12px] text-ink-3"
              onClick={(e) => e.stopPropagation()}>
              Sheet ›
            </a>
          )}
        </span>
      ),
    },
  ], []);

  return (
    <div className="max-w-full mx-auto">
      <div className="sticky top-0 z-20 bg-surface-2/95 backdrop-blur border-b border-line px-4 md:px-6 pt-3 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={stateFilter === "ready_idle" ? "bench" : stateFilter}
            onChange={(v) => setStateFilter(String(v))}
            className="!w-[210px]"
            options={[
              { label: `State: All · ${counts.all || 0}`, value: "all" },
              { label: `Training · ${counts.training || 0}`, value: "training" },
              { label: `Bench · ${counts.bench || 0}`, value: "bench" },
              { label: `Client Interview · ${counts.client_interview || 0}`, value: "client_interview" },
              { label: `Deployed · ${counts.deployed || 0}`, value: "deployed" },
              { label: `Pool · ${poolRows.length}`, value: "pool" },
            ]}
          />
          <Input.Search
            placeholder="Name / skill"
            className="max-w-[220px]"
            allowClear
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex-1" />
          <Can module="candidates" action="edit">
            <Button type="primary" onClick={() => setAddOpen(true)}>New person</Button>
          </Can>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStateFilter(stateFilter === "ready_idle" ? "all" : "ready_idle")}
            className={`inline-flex items-baseline gap-1 rounded-full px-2.5 py-0.5 border text-[12.5px] ${
              stateFilter === "ready_idle"
                ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/25 text-emerald-700 dark:text-emerald-400 font-semibold"
                : "border-transparent hover:border-line text-ink-2"
            }`}
          >
            <b className="tabular-nums">{readyIdle}</b> ready, no submission
          </button>
          <button
            type="button"
            onClick={() => setShowExcluded(!showExcluded)}
            className="text-[12px] text-ink-3 underline px-1"
          >
            {showExcluded ? "hide excluded" : "show excluded"}
          </button>
          {stateFilter === "bench" && (
            <span className="text-[12px] text-ink-2">
              This is the roster view — to edit bench profiles like a sheet, open the{" "}
              <a href="/admin/resources/bench" className="font-medium">Bench Sheet ›</a>
            </span>
          )}
          {stateFilter === "deployed" && (
            <span className="text-[12px] text-ink-2">
              Contracts, SOWs and runway live in{" "}
              <a href="/admin/deployments" className="font-medium">Deployments ›</a>
            </span>
          )}
        </div>
      </div>

      <div className="p-4 md:p-6 pt-3">
        {stateFilter === "pool" ? (
          poolQuery.isLoading ? (
            <SkeletonRows rows={6} cols={4} />
          ) : visiblePool.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <span>
                  {poolRows.length === 0 ? "Nobody is waiting in the pool." : "Nothing matches this search."}
                  <span className="block text-xs text-ink-3 mt-1">
                    The pool holds people nobody has picked up yet — “Start training” brings them onto the roster.
                  </span>
                </span>
              }
            />
          ) : (
            <div className="rounded-xl border border-line bg-surface overflow-hidden">
              <Table<PoolRow>
                size="middle"
                rowKey="candidate_id"
                columns={poolColumns}
                dataSource={visiblePool}
                pagination={visiblePool.length > 25 ? { pageSize: 25, showSizeChanger: false } : false}
                scroll={{ x: "max-content" }}
              />
            </div>
          )
        ) : query.isLoading ? (
          <SkeletonRows rows={8} cols={6} />
        ) : visible.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <span>
                {rows.length === 0 ? "The roster is empty." : "Nothing matches this filter."}
                <span className="block text-xs text-ink-3 mt-1">
                  Add a candidate to the roster — they start in Training and reach the Bench by passing a mock.
                </span>
              </span>
            }
          />
        ) : (
          <div className="rounded-xl border border-line bg-surface overflow-hidden">
            <Table<ResourceRow>
              size="middle"
              rowKey="id"
              columns={columns}
              dataSource={visible}
              pagination={visible.length > 25 ? { pageSize: 25, showSizeChanger: false } : false}
              scroll={{ x: "max-content" }}
              onRow={(r) => ({ onClick: () => setProfileId(r.id), style: { cursor: "pointer" } })}
            />
          </div>
        )}
      </div>

      <ProfileDrawer id={profileId} onClose={() => setProfileId(null)} onChanged={refetch} />
      <SubmitResourceModal resource={submitFor} open={!!submitFor} onClose={() => setSubmitFor(null)} onDone={() => { setSubmitFor(null); refetch(); }} />
      <NewPersonModal open={addOpen} onClose={() => setAddOpen(false)} onDone={() => { setAddOpen(false); refetch(); }} />
    </div>
  );
}

/** Identity + state always on top; four small tabs beat one scroll-wall. */
function ProfileDrawer({ id, onClose, onChanged }: {
  id: string | null; onClose: () => void; onChanged: () => void;
}) {
  const { message, modal } = App.useApp();
  const q = useQuery({
    queryKey: ["resource-profile", id],
    queryFn: () => resourcesApi.profile(id!),
    enabled: !!id,
  });
  const p = q.data;

  async function move(state: "training" | "bench") {
    if (!p) return;
    const lastMock = p.mocks[0];
    if (state === "bench") {
      // The gate: bench entry rides a passing mock (Q6). The confirm shows
      // the evidence; RM decides.
      modal.confirm({
        title: "Move to Bench?",
        content: lastMock && lastMock.status === "qualified"
          ? `Latest mock: qualified${lastMock.score != null ? ` · score ${lastMock.score}` : ""}${lastMock.skill ? ` · ${lastMock.skill}` : ""}. Bench means client-facing and sellable.`
          : "No qualifying mock on record — the bench is meant to be mock-gated. Move anyway?",
        okText: "Move to Bench",
        onOk: async () => {
          await resourcesApi.move(p.resource.id, "bench");
          message.success("On the bench");
          q.refetch(); onChanged();
        },
      });
    } else {
      await resourcesApi.move(p.resource.id, "training");
      message.success("Back in training");
      q.refetch(); onChanged();
    }
  }

  function excludePrompt() {
    if (!p) return;
    let reason = "";
    modal.confirm({
      title: "Exclude from the roster?",
      content: (
        <div>
          <p className="text-[13px]">Archived with a reason — reversible, always in the history.</p>
          <Input.TextArea rows={2} placeholder="Why (quality bar, availability…)" onChange={(e) => { reason = e.target.value; }} />
        </div>
      ),
      okText: "Exclude",
      okButtonProps: { danger: true },
      onOk: async () => {
        if (!reason.trim()) { message.error("A reason is required"); return Promise.reject(new Error("reason")); }
        await resourcesApi.exclude(p.resource.id, reason.trim());
        message.success("Excluded");
        q.refetch(); onChanged();
      },
    });
  }

  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      width={typeof window !== "undefined" ? Math.min(620, window.innerWidth - 24) : 620}
      title={p?.candidate ? p.candidate.name : "Resource"}
    >
      {!p ? (
        <SkeletonRows rows={6} cols={2} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Tag color={STATE_TONE[(p.resource.excluded_at ? "excluded" : p.resource.state) as ResourceState]}>
              {STATE_LABEL[(p.resource.excluded_at ? "excluded" : p.resource.state) as ResourceState]}
            </Tag>
            {p.candidate?.tech_stack && (
              <span className="text-[12px] text-ink-2">{p.candidate.tech_stack}</span>
            )}
            <div className="flex-1" />
            <Can module="candidates" action="edit">
              {p.resource.excluded_at ? (
                <Button size="small" onClick={async () => {
                  await resourcesApi.restore(p.resource.id);
                  message.success("Restored — back in Training");
                  q.refetch(); onChanged();
                }}>Restore</Button>
              ) : (
                <>
                  {p.resource.state === "training"
                    ? <Button size="small" type="primary" onClick={() => move("bench")}>Move to Bench</Button>
                    : <Button size="small" onClick={() => move("training")}>Back to Training</Button>}
                  <Button size="small" danger onClick={excludePrompt}>Exclude…</Button>
                </>
              )}
            </Can>
          </div>
          {p.resource.excluded_at && (
            <div className="text-[12.5px] text-ink-2">
              Excluded {dayjs(p.resource.excluded_at).format("MMM D")}: “{p.resource.excluded_reason}”
            </div>
          )}

          <Tabs
            items={[
              {
                key: "details",
                label: "Details",
                children: <PersonDetails p={p} onSaved={() => { q.refetch(); onChanged(); }} />,
              },
              {
                key: "mocks",
                label: `Mocks ${p.mocks.length}`,
                children: p.mocks.length === 0
                  ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No mocks yet — schedule one; the bench is mock-gated." />
                  : (
                    <Timeline
                      items={p.mocks.map((m) => ({
                        key: m.id,
                        color: m.status === "qualified" ? "green" : m.status === "needs_improvement" ? "orange" : m.status === "rejected" ? "red" : "blue",
                        children: (
                          <span className="text-[13px]">
                            <b className="capitalize">{m.status.replace(/_/g, " ")}</b>
                            {m.score != null && <span className="tabular-nums"> · {m.score}</span>}
                            {m.skill && <span className="text-ink-2"> · {m.skill}</span>}
                            <span className="text-ink-3 ml-1">{m.date ? dayjs(m.date).format("MMM D") : ""}</span>
                          </span>
                        ),
                      }))}
                    />
                  ),
              },
              {
                key: "cvs",
                label: `CVs ${p.cv_runs.length + (p.candidate?.resume_document_id ? 1 : 0)}`,
                children: (
                  <div className="space-y-2">
                    {p.candidate?.resume_document_id && (
                      <div className="text-[13px] text-ink-2">Base CV on file.</div>
                    )}
                    {p.cv_runs.map((r) => (
                      <div key={r.id} className="flex items-center gap-2 text-[13px] border border-line rounded-lg px-3 py-1.5">
                        <span className="text-ink-2">{dayjs(r.created_at).format("MMM D, HH:mm")}</span>
                        {r.score_pct != null && <Tag color={r.score_pct >= 70 ? "green" : "orange"}>{r.score_pct}%</Tag>}
                        <div className="flex-1" />
                        <a href={`/admin/resume-analyzer?run=${r.id}`} className="text-[12px]">open run</a>
                      </div>
                    ))}
                    <a href={p.candidate ? `/admin/resume-analyzer?candidate=${p.candidate.id}` : "/admin/resume-analyzer"}
                      className="text-[12.5px]">
                      Run the analyser for a new tailored CV ›
                    </a>
                  </div>
                ),
              },
              {
                key: "subs",
                label: `Submissions ${p.submissions.length}`,
                children: p.submissions.length === 0
                  ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Not submitted anywhere yet." />
                  : (
                    <div className="space-y-1.5">
                      {p.submissions.map((s) => (
                        <div key={s.id} className="flex items-center gap-2 text-[13px] border border-line rounded-lg px-3 py-1.5">
                          <a href={`/admin/jds?id=${s.jd_id}`} className="font-medium">{s.jd_code}</a>
                          <span className="text-ink-2 truncate flex-1">{s.jd_title}</span>
                          <StatusChip status={s.status} domain="jd" />
                        </div>
                      ))}
                    </div>
                  ),
              },
              {
                key: "history",
                label: "History",
                children: (
                  <Timeline
                    items={[
                      ...p.deployments.map((d) => ({
                        key: d.id,
                        color: d.status === "active" ? "purple" : "gray",
                        children: (
                          <span className="text-[13px]">
                            <b className="capitalize">{d.origin}</b> deployment · {d.status}
                            <span className="text-ink-2 ml-1">{d.billing_start || "?"} → {d.billing_end || "?"}</span>
                          </span>
                        ),
                      })),
                      ...p.events.map((e, i) => ({
                        key: `e${i}`,
                        color: e.event === "excluded" ? "red" : e.event === "to_bench" ? "green" : "gray",
                        children: (
                          <span className="text-[13px]">
                            <b className="capitalize">{e.event.replace(/_/g, " ")}</b>
                            {e.reason && <span className="text-ink-2"> — “{e.reason}”</span>}
                            <span className="text-ink-3 ml-1">{dayjs(e.created_at).format("MMM D")}</span>
                          </span>
                        ),
                      })),
                    ]}
                  />
                ),
              },
            ]}
          />
        </div>
      )}
    </Drawer>
  );
}

/** One entity: a person created here IS a resource. Training is the default
 *  door; unticking it parks them in the Pool until someone picks them up. */
/** The missing edit surface (Satish, 2026-09-01): every person field —
 *  email included — edits here and autosaves. Same PATCH the Bench Sheet
 *  uses, so the sheet, the roster and Talent all see the change at once. */
function PersonDetails({ p, onSaved }: { p: ResourceProfile; onSaved: () => void }) {
  const { message } = App.useApp();
  const c = p.candidate;
  if (!c) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No person record" />;

  const save = async (patch: Record<string, unknown>) => {
    try {
      await resourcesApi.patchPerson(c.id, patch);
      message.success("Saved");
      onSaved();
    } catch (e) { message.error((e as Error).message); }
  };
  const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-ink-3 font-semibold mb-1">{label}</div>
      {children}
    </div>
  );
  return (
    <Can module="candidates" action="edit" fallback={
      <div className="text-[13px] text-ink-2 space-y-1">
        <div>Email: {c.primary_email || "—"}</div>
        <div>Phone: {c.primary_phone || "—"}</div>
        <div>Location: {c.location || "—"}</div>
      </div>
    }>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Email">
          <Input defaultValue={c.primary_email || ""} placeholder="needed for screener & interview invites"
            onBlur={(e) => { const v = e.target.value.trim(); if (v !== (c.primary_email || "")) void save({ primary_email: v || null }); }} />
        </Field>
        <Field label="Phone">
          <Input defaultValue={c.primary_phone || ""}
            onBlur={(e) => { const v = e.target.value.trim(); if (v !== (c.primary_phone || "")) void save({ primary_phone: v || null }); }} />
        </Field>
        <Field label="Track">
          <Input defaultValue={c.expertise || ""} placeholder="Python & AI/ML"
            onBlur={(e) => { const v = e.target.value.trim(); if (v !== (c.expertise || "")) void save({ expertise: v || null }); }} />
        </Field>
        <Field label="Experience (yrs)">
          <Input type="number" min={0} defaultValue={c.years_of_experience ?? undefined}
            onBlur={(e) => { const v = e.target.value.trim(); void save({ years_of_experience: v === "" ? null : Number(v) }); }} />
        </Field>
        <Field label="Location">
          <Input defaultValue={c.location || ""}
            onBlur={(e) => { const v = e.target.value.trim(); if (v !== (c.location || "")) void save({ location: v || null }); }} />
        </Field>
        <div className="col-span-2">
          <Field label="Skills (comma-separated)">
            <Input defaultValue={c.tech_stack || ""}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (c.tech_stack || "")) void save({ tech_stack: v.split(",").map((t) => t.trim()).filter(Boolean) });
              }} />
          </Field>
        </div>
      </div>
      {!c.primary_email && (
        <div className="mt-3 text-[12px] text-amber-600 dark:text-amber-400">
          No email — AI-screener invites and interview calendar invites can&apos;t reach this person until one is added.
        </div>
      )}
    </Can>
  );
}

function NewPersonModal({ open, onClose, onDone }: {
  open: boolean; onClose: () => void; onDone: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneQ, setCloneQ] = useState("");
  const people = useQuery({
    queryKey: ["cand-clone", cloneQ],
    queryFn: () => api.post<{ rows: { id: string; full_name: string }[] }>(
      "/candidates/list", { q: cloneQ || undefined, start_row: 0, end_row: 20 }),
    enabled: open && cloneOpen,
  });

  async function cloneFrom(id: string) {
    // Market profiles are often VARIANTS of one person (the Notion board had
    // Ritesh ×3) — clone prefills everything except identity contacts, and
    // the name stays editable for the variant.
    const c = await api.get<{
      full_name: string; tech_stack?: string[] | string | null; expertise?: string | null;
      location?: string | null; years_of_experience?: number | null; notes?: string | null;
    }>(`/candidates/${id}`);
    const skills = Array.isArray(c.tech_stack) ? c.tech_stack.join(", ") : (c.tech_stack || "");
    form.setFieldsValue({
      full_name: c.full_name,
      tech_stack: skills,
      expertise: c.expertise || undefined,
      location: c.location || undefined,
      years_of_experience: c.years_of_experience ?? undefined,
    });
    setCloneOpen(false);
    message.success("Prefilled — adjust the variant and create");
  }

  return (
    <Modal
      open={open}
      centered
      title="New person"
      okText="Create"
      onCancel={onClose}
      destroyOnHidden
      onOk={async () => {
        try {
          const v = await form.validateFields();
          const state: "training" | "bench" | undefined =
            v.state === "pool" ? undefined : v.state;
          await resourcesApi.createPerson({
            full_name: v.full_name,
            primary_email: v.primary_email || undefined,
            primary_phone: v.primary_phone || undefined,
            tech_stack: v.tech_stack || undefined,
            expertise: v.expertise || undefined,
            location: v.location || undefined,
            years_of_experience: v.years_of_experience != null && v.years_of_experience !== ""
              ? Number(v.years_of_experience) : undefined,
            start_training: v.state === "training",
            state,
          });
          message.success(
            v.state === "bench" ? "Created — on the Bench"
              : v.state === "training" ? "Created — in Training"
              : "Created — waiting in the Pool");
          onDone();
        } catch (e) {
          const err = e as { errorFields?: unknown; message?: string };
          if (!err.errorFields) message.error(err.message || "Failed");
        }
      }}
    >
      <Form form={form} layout="vertical" preserve={false} initialValues={{ state: "training" }}>
        <div className="flex items-start gap-2">
          <Form.Item name="full_name" label="Name" rules={[{ required: true, whitespace: true }]} className="flex-1">
            <Input placeholder="Full name" />
          </Form.Item>
          <Form.Item label=" " className="shrink-0">
            {cloneOpen ? (
              <Select
                autoFocus showSearch filterOption={false} className="!w-[220px]"
                placeholder="Copy fields from…"
                onSearch={setCloneQ}
                onChange={(id) => void cloneFrom(id as string)}
                onBlur={() => setCloneOpen(false)}
                options={(people.data?.rows || []).map((c) => ({ value: c.id, label: c.full_name }))}
              />
            ) : (
              <Button onClick={() => setCloneOpen(true)}>Clone a person…</Button>
            )}
          </Form.Item>
        </div>
        <div className="grid grid-cols-2 gap-x-3">
          <Form.Item name="primary_email" label="Email" rules={[{ type: "email" }]}>
            <Input placeholder="optional" />
          </Form.Item>
          <Form.Item name="primary_phone" label="Phone">
            <Input placeholder="optional" />
          </Form.Item>
        </div>
        <div className="grid grid-cols-[1fr_140px] gap-x-3">
          <Form.Item name="tech_stack" label="Skills">
            <Input placeholder="React, Node, AWS" />
          </Form.Item>
          <Form.Item name="expertise" label="Track">
            <Input placeholder="Python & AI/ML" />
          </Form.Item>
        </div>
        <div className="grid grid-cols-2 gap-x-3">
          <Form.Item name="location" label="Location">
            <Input placeholder="Remote / Noida…" />
          </Form.Item>
          <Form.Item name="years_of_experience" label="Experience">
            <Input type="number" min={0} suffix="yrs" />
          </Form.Item>
        </div>
        <Form.Item name="state" label="Starts in" className="!mb-0"
          extra="Bench is normally earned through a mock — pick it only for a market-ready profile.">
          <Segmented options={[
            { label: "Training", value: "training" },
            { label: "Bench", value: "bench" },
            { label: "Pool (unassigned)", value: "pool" },
          ]} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
