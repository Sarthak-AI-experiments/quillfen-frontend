"use client";

/** Team Space — the department wall + live attendance, migrated from the
 *  retired navy RM surface into the standard shell. Content is unchanged:
 *  wall posts (ack / comments / edit / delete), recent notifications, live
 *  attendance from the leave tracker, headcount stats and new hires.
 *  People open in the app-wide person drawer. */
import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Card, Input, Modal, Popconfirm, Select, Tabs, Tag } from "antd";
import { Avatar, PageHeader, PAGE_SHELL } from "@/components/ui";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import { useDrawer } from "@/store/drawer";
import { peopleApi, type PersonListItem } from "@/lib/people";
import {
  deptWallApi, liveAttendanceApi,
  type DeptPost, type DeptComment, type LiveAttendanceRow,
} from "@/lib/rm";
import type { Me } from "@/lib/types";

interface Notif { id: string; kind: string; title: string; body?: string | null; created_at: string }

const STAGE_TAG: Record<string, { label: string; color: string }> = {
  active: { label: "Active", color: "green" },
  onboarding: { label: "Pending", color: "gold" },
  offboarding: { label: "Notice", color: "orange" },
  alumni: { label: "Resolved", color: "default" },
};

const since = (iso: string) => {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
};

const fmtDay = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—";
const dateRange = (a: string, b: string) => (a === b ? fmtDay(a) : `${fmtDay(a)} – ${fmtDay(b)}`);
const halfDayNote = (r: LiveAttendanceRow) => {
  if (!r.half_day) return null;
  const slot = r.half_day_slot === "first" ? "1st half" : r.half_day_slot === "second" ? "2nd half" : "";
  return `Half day${slot ? ` · ${slot}` : ""}`;
};

/** Color-aware tag for leave/WFH types (backend may send a hex color). */
function TypeTag({ label, color }: { label: string; color?: string | null }) {
  if (color) return <Tag style={{ color, background: `${color}1f`, borderColor: `${color}55` }}>{label}</Tag>;
  return <Tag>{label}</Tag>;
}

/** Lazily-loaded comment thread for a single wall post. */
function PostComments({ postId, nameFor }: { postId: string; nameFor: (id?: string | null, fallback?: string | null) => string }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: comments = [], isLoading } = useQuery<DeptComment[]>({
    queryKey: ["dept-wall-comments", postId],
    queryFn: () => deptWallApi.comments(postId),
  });

  async function add() {
    const body = draft.trim();
    if (!body) return;
    setBusy(true);
    try {
      await deptWallApi.addComment(postId, body);
      setDraft("");
      qc.invalidateQueries({ queryKey: ["dept-wall-comments", postId] });
      qc.invalidateQueries({ queryKey: ["dept-wall"] });
    } catch (e) {
      message.error((e as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-2.5 border-t border-dashed border-line pt-2.5">
      {isLoading ? (
        <div className="text-xs text-ink-3">Loading comments…</div>
      ) : comments.length ? (
        comments.map((c) => (
          <div key={c.id} className="flex gap-2 py-1.5">
            <Avatar name={nameFor(c.author_id, c.author_name)} size={26} />
            <div>
              <div className="text-xs"><b>{nameFor(c.author_id, c.author_name)}</b> <span className="text-ink-3">· {since(c.created_at)}</span></div>
              <div className="text-xs text-ink-2 mt-0.5">{c.body}</div>
            </div>
          </div>
        ))
      ) : (
        <div className="text-xs text-ink-3">No comments yet.</div>
      )}
      <div className="flex gap-2 mt-2">
        <Input size="small" value={draft} onChange={(e) => setDraft(e.target.value)} onPressEnter={add} placeholder="Write a comment…" />
        <Button size="small" type="primary" loading={busy} onClick={add}>Send</Button>
      </div>
    </div>
  );
}

function LiveGroup({ title, rows, emptyText, onOpen }: {
  title: string; rows: LiveAttendanceRow[]; emptyText: string; onOpen: (id: string) => void;
}) {
  return (
    <div className="mt-2">
      <div className="text-xs uppercase font-semibold text-ink-2 px-1 pb-1">{title} · {rows.length}</div>
      {rows.length ? rows.map((r) => (
        <button
          key={r.request_id}
          type="button"
          className="w-full text-left flex gap-3 items-start rounded-lg px-2 py-2 hover:bg-surface-2"
          onClick={() => onOpen(r.user_id)}
        >
          <Avatar name={r.user_name} size={36} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-semibold">{r.user_name}</div>
                {r.department && <div className="text-xs text-ink-3">{r.department}</div>}
              </div>
              <TypeTag label={r.type_name} color={r.color} />
            </div>
            <div className="text-xs text-ink-2 mt-1">
              {dateRange(r.start_date, r.end_date)}{halfDayNote(r) ? ` · ${halfDayNote(r)}` : ""}
            </div>
          </div>
        </button>
      )) : (
        <div className="text-sm text-ink-3 px-2 py-4">{emptyText}</div>
      )}
    </div>
  );
}

export default function TeamSpacePage() {
  useRequirePermission("bench", "view", "team");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const openDrawer = useDrawer((s) => s.openDrawer);

  const [tab, setTab] = useState<"wall" | "notif" | "live">("wall");
  const [draft, setDraft] = useState("");
  const [postDept, setPostDept] = useState("");        // "" = everyone
  const [tagged, setTagged] = useState<string[]>([]);
  const [posting, setPosting] = useState(false);
  const [ackBusy, setAckBusy] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<DeptPost | null>(null);
  const [editBody, setEditBody] = useState("");
  const [editTags, setEditTags] = useState<string[]>([]);
  const [editDept, setEditDept] = useState("");
  const [totalOpen, setTotalOpen] = useState(false);
  const [breakdownDept, setBreakdownDept] = useState("All");

  const { data: me } = useQuery<Me>({ queryKey: ["me"], queryFn: () => api.get<Me>("/auth/me"), staleTime: 5 * 60_000 });
  const { data: peopleData } = useQuery({
    queryKey: ["rm-people"],
    queryFn: () => peopleApi.list({ stage: "active,onboarding", limit: 500 }),
  });
  const people = useMemo(() => peopleData?.rows ?? [], [peopleData]);
  const { data: posts = [] } = useQuery<DeptPost[]>({ queryKey: ["dept-wall"], queryFn: () => deptWallApi.list() });
  const { data: notifs = [] } = useQuery<Notif[]>({ queryKey: ["rm-notifs"], queryFn: () => api.get<Notif[]>("/notifications?limit=8") });
  const { data: live } = useQuery({ queryKey: ["rm-live-attendance"], queryFn: () => liveAttendanceApi.get(), enabled: tab === "live" });

  const nameById = useMemo(() => {
    const m = new Map<string, string>();
    people.forEach((p) => m.set(p.id, p.name));
    return m;
  }, [people]);
  const nameFor = (id?: string | null, fallback?: string | null) =>
    fallback || (id ? nameById.get(id) : undefined) || "Someone";
  const peopleOpts = useMemo(() => people.map((p) => ({ value: p.id, label: p.name })), [people]);

  const total = people.length;
  const active = people.filter((p) => p.lifecycle_stage === "active").length;
  const onboarding = people.filter((p) => p.lifecycle_stage === "onboarding").length;
  const byDept: Record<string, number> = {};
  people.forEach((p) => { const k = p.department || "Unassigned"; byDept[k] = (byDept[k] || 0) + 1; });
  const deptRows = Object.entries(byDept).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const deptNames = Object.keys(byDept).sort();
  const breakdownList = breakdownDept === "All" ? people : people.filter((p) => (p.department || "Unassigned") === breakdownDept);
  const newHires = [...people]
    .filter((p) => p.hire_date)
    .sort((a, b) => new Date(b.hire_date as string).getTime() - new Date(a.hire_date as string).getTime())
    .slice(0, 3);

  function openPerson(id: string) { openDrawer("person", id); }

  async function post() {
    const body = draft.trim();
    if (!body) return;
    setPosting(true);
    try {
      await deptWallApi.create(body, postDept || null, tagged);
      setDraft(""); setTagged([]);
      qc.invalidateQueries({ queryKey: ["dept-wall"] });
    } catch (e) { message.error((e as Error).message); }
    finally { setPosting(false); }
  }

  async function toggleAck(p: DeptPost) {
    setAckBusy(p.id);
    try {
      if (p.acked_by_me) await deptWallApi.unack(p.id); else await deptWallApi.ack(p.id);
      qc.invalidateQueries({ queryKey: ["dept-wall"] });
    } catch (e) { message.error((e as Error).message); }
    finally { setAckBusy(null); }
  }

  function toggleComments(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function openEdit(p: DeptPost) {
    setEditing(p); setEditBody(p.body);
    setEditTags(p.tags.map((t) => t.user_id));
    setEditDept(p.department || "");
  }

  async function saveEdit() {
    if (!editing) return;
    const body = editBody.trim();
    if (!body) return;
    try {
      await deptWallApi.update(editing.id, { body, department: editDept || null, tagged_user_ids: editTags });
      message.success("Post updated");
      qc.invalidateQueries({ queryKey: ["dept-wall"] });
      setEditing(null);
    } catch (e) { message.error((e as Error).message); }
  }

  async function remove(p: DeptPost) {
    try {
      await deptWallApi.remove(p.id);
      message.success("Post deleted");
      qc.invalidateQueries({ queryKey: ["dept-wall"] });
    } catch (e) { message.error((e as Error).message); }
  }

  const deptOptions = [{ value: "", label: "Everyone" }, ...deptNames.map((d) => ({ value: d, label: d }))];

  return (
    <div>
      <PageHeader title="Team Space" subtitle="Department wall, notifications and who's in today." />
      <div className={PAGE_SHELL}>
        <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr_240px] gap-4 items-start">
          {/* Left: headcount stats */}
          <div className="space-y-4">
            <Card size="small" title="Headcount">
              <button
                type="button"
                className="w-full flex items-center justify-between py-1 text-sm text-indigo-600 dark:text-indigo-400 font-medium hover:text-indigo-700 dark:hover:text-indigo-400"
                onClick={() => { setBreakdownDept("All"); setTotalOpen(true); }}
                title="Break down by department"
              >
                <span>Total members ›</span><b className="tabular-nums">{total}</b>
              </button>
              <div className="flex items-center justify-between py-1 text-sm text-ink-2"><span>Active</span><b className="tabular-nums">{active}</b></div>
              <div className="flex items-center justify-between py-1 text-sm text-ink-2"><span>Onboarding</span><b className="tabular-nums">{onboarding}</b></div>
            </Card>
            <Card size="small" title="By department">
              {deptRows.map(([k, v]) => (
                <div key={k} className="flex items-center justify-between py-1 text-sm text-ink-2">
                  <span className="truncate">{k}</span><b className="tabular-nums">{v}</b>
                </div>
              ))}
            </Card>
          </div>

          {/* Center: wall / notifications / live attendance */}
          <Card size="small" styles={{ body: { paddingTop: 4 } }}>
            <Tabs
              activeKey={tab}
              onChange={(k) => setTab(k as typeof tab)}
              items={[
                { key: "wall", label: "Department Wall" },
                { key: "notif", label: "Recent Notifications" },
                { key: "live", label: "Live Attendance" },
              ]}
            />
            {tab === "wall" && (
              <>
                <div className="flex gap-3 items-start pb-3 border-b border-line">
                  <Avatar name={me?.name || "Me"} size={36} />
                  <div className="flex-1 space-y-2">
                    <Input.TextArea
                      rows={2} value={draft} onChange={(e) => setDraft(e.target.value)}
                      placeholder="Post a message to your department"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Select
                        className="min-w-[160px]" size="small" value={postDept}
                        onChange={setPostDept} options={deptOptions}
                        title="Send to a specific department (or everyone)"
                      />
                      <Select
                        mode="multiple" allowClear size="small" className="flex-1 min-w-[180px]"
                        value={tagged} onChange={setTagged} options={peopleOpts}
                        optionFilterProp="label" placeholder="Tag people (optional)" maxTagCount="responsive"
                      />
                      <Button type="primary" size="small" loading={posting} onClick={post}>Post</Button>
                    </div>
                  </div>
                </div>
                {posts.length ? posts.map((p) => {
                  const mine = !!me && p.author_id === me.id;
                  const open = expanded.has(p.id);
                  return (
                    <div key={p.id} className="flex gap-3 items-start py-3 border-b border-line last:border-0">
                      <Avatar name={p.author_name || nameFor(p.author_id)} size={36} />
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px]">
                          <b>{p.author_name || nameFor(p.author_id)}</b>
                          <span className="text-ink-3"> · {since(p.created_at)}</span>
                          {p.edited_at && <span className="text-xs text-ink-3 ml-1.5">(edited)</span>}
                          {p.department && <Tag className="!ml-2">{p.department}</Tag>}
                        </div>
                        <div className="text-sm mt-0.5 whitespace-pre-wrap">{p.body}</div>
                        {p.tags.length > 0 && (
                          <div className="text-xs text-ink-3 mt-1">Tagged: {p.tags.map((t) => nameFor(t.user_id, t.name)).join(", ")}</div>
                        )}
                        <div className="flex flex-wrap items-center gap-4 mt-2 text-xs font-semibold">
                          <button
                            type="button" disabled={ackBusy === p.id}
                            className={p.acked_by_me ? "text-emerald-600 dark:text-emerald-400" : "text-ink-2 hover:text-ink"}
                            onClick={() => toggleAck(p)}
                          >
                            {p.acked_by_me ? "✓ Acknowledged" : "Acknowledge"}{p.ack_count ? ` (${p.ack_count})` : ""}
                          </button>
                          <button type="button" className="text-ink-2 hover:text-ink" onClick={() => toggleComments(p.id)}>
                            💬 {open ? "Hide comments" : `Comments${p.comment_count ? ` (${p.comment_count})` : ""}`}
                          </button>
                          {mine && (
                            <>
                              <button type="button" className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-400" onClick={() => openEdit(p)}>Edit</button>
                              {/* Deleting a wall post is irreversible and takes
                                  its comments with it — one beat of friction. */}
                              <Popconfirm
                                title="Delete this post?"
                                description="It disappears for everyone, along with its comments."
                                okText="Delete"
                                okButtonProps={{ danger: true }}
                                onConfirm={() => remove(p)}
                              >
                                <button type="button" className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-400">Delete</button>
                              </Popconfirm>
                            </>
                          )}
                        </div>
                        {open && <PostComments postId={p.id} nameFor={nameFor} />}
                      </div>
                    </div>
                  );
                }) : (
                  <div className="text-sm text-ink-3 text-center py-10">No posts yet — start the conversation.</div>
                )}
              </>
            )}
            {tab === "notif" && (
              notifs.length ? notifs.map((n) => (
                <div key={n.id} className="flex gap-3 items-start py-3 border-b border-line last:border-0">
                  <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-900/25 grid place-items-center text-base flex-none">🔔</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between gap-2">
                      <b className="text-[13px]">{n.title}</b>
                      <span className="text-xs text-ink-3 flex-none">{since(n.created_at)}</span>
                    </div>
                    {n.body && <div className="text-xs text-ink-2 mt-0.5">{n.body}</div>}
                  </div>
                </div>
              )) : (
                <div className="text-sm text-ink-3 text-center py-10">No notifications.</div>
              )
            )}
            {tab === "live" && (
              <div className="pt-1">
                <div className="text-xs text-ink-3 px-1 pb-2">
                  Fetched from the leave tracker · <Link href="/admin/attendance/team" className="text-indigo-600 dark:text-indigo-400 font-semibold">Open Team Leave ›</Link>
                </div>
                <LiveGroup title="On leave" rows={live?.on_leave ?? []} emptyText="🌴 Everyone is in today." onOpen={openPerson} />
                <LiveGroup title="Working from home" rows={live?.wfh ?? []} emptyText="🏠 No one is WFH today." onOpen={openPerson} />
              </div>
            )}
          </Card>

          {/* Right: new hires */}
          <Card size="small" title="New hires">
            {newHires.length ? newHires.map((p) => (
              <button
                key={p.id} type="button"
                className="w-full text-left flex gap-2.5 items-center rounded-lg px-1 py-1.5 hover:bg-surface-2"
                onClick={() => openPerson(p.id)}
              >
                <Avatar name={p.name} size={36} />
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold truncate">{p.name}</div>
                  <div className="text-xs text-ink-3 truncate">{p.designation || "—"}{p.department ? ` · ${p.department}` : ""}</div>
                </div>
              </button>
            )) : <div className="text-sm text-ink-3">No recent joiners.</div>}
          </Card>
        </div>
      </div>

      {/* Total members breakdown */}
      <Modal
        open={totalOpen} onCancel={() => setTotalOpen(false)} footer={null}
        title="Total members" destroyOnHidden
      >
        <Select
          className="w-full mb-3" value={breakdownDept} onChange={setBreakdownDept}
          options={[
            { value: "All", label: `All departments (${total})` },
            ...deptNames.map((d) => ({ value: d, label: `${d} (${byDept[d]})` })),
          ]}
        />
        <div className="max-h-[50vh] overflow-y-auto divide-y divide-line">
          {breakdownList.map((r) => {
            const st = STAGE_TAG[r.lifecycle_stage] || { label: r.lifecycle_stage, color: "default" };
            return (
              <button
                key={r.id} type="button"
                className="w-full text-left flex gap-3 items-center py-2.5 hover:bg-surface-2 rounded"
                onClick={() => { openPerson(r.id); setTotalOpen(false); }}
              >
                <Avatar name={r.name} size={36} />
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-semibold">{r.name}</div>
                  <div className="text-xs text-ink-3">{r.designation || "—"} · {r.department || "Unassigned"}</div>
                </div>
                <Tag color={st.color}>{st.label}</Tag>
              </button>
            );
          })}
        </div>
      </Modal>

      {/* Edit post (author only) */}
      <Modal
        open={!!editing} onCancel={() => setEditing(null)} onOk={saveEdit}
        okText="Save changes" title="Edit post" destroyOnHidden
      >
        <div className="space-y-3">
          <div>
            <div className="text-xs uppercase text-ink-2 mb-1.5">Message</div>
            <Input.TextArea rows={4} value={editBody} onChange={(e) => setEditBody(e.target.value)} />
          </div>
          <div>
            <div className="text-xs uppercase text-ink-2 mb-1.5">Department</div>
            <Select className="w-full" value={editDept} onChange={setEditDept} options={deptOptions} />
          </div>
          <div>
            <div className="text-xs uppercase text-ink-2 mb-1.5">Tagged people</div>
            <Select
              mode="multiple" allowClear className="w-full" value={editTags} onChange={setEditTags}
              options={peopleOpts} optionFilterProp="label" placeholder="Tag people" maxTagCount="responsive"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
