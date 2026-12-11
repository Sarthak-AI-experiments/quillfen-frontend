"use client";

import { useMemo, useState, useRef, useEffect } from "react";
import {
  App, Button, Input, Progress, Segmented, Tooltip,
} from "antd";
import { ProgressBar, PAGE_SHELL } from "@/components/ui";
import {
  CheckCircleFilled, CalendarOutlined, ClockCircleOutlined,
  PlusOutlined, FireFilled, InfoCircleOutlined,
} from "@ant-design/icons";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { maybeResumeTour, startTour } from "@/lib/tours";
import { assigneeTour } from "@/lib/tours/assignee";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import { TaskDrawer, TASK_NEW } from "@/components/drawer/TaskDrawer";
import { useEntityLookup } from "@/hooks/useEntityLookup";
import { EntityLink } from "@/components/EntityLink";
import { StatusPill, PriorityPill, UserAvatar } from "@/components/grid/cellRenderers";
import { formatDateTime } from "@/lib/datetime";
import type { CustomFieldDefinitionList, ListResponse, Task, UserRow, Meeting } from "@/lib/types";

type Mode = "mine" | "delegated";
type Filter = "open" | "all";

export default function MyTasksPage() {
  useRequirePermission("tasks", "view");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname() || "/admin/my-tasks";
  const searchParams = useSearchParams();
  const [filter, setFilter] = useState<Filter>("open");
  const [mode, setMode] = useState<Mode>("mine");
  const [openId, setOpenId] = useState<string | null>(null);
  const [taskSearch, setTaskSearch] = useState("");

  // Resume a cross-page tour if landed via ?tour=&step=.
  useEffect(() => {
    maybeResumeTour(assigneeTour, {
      pathname,
      push: (h) => router.push(h),
      searchParams: new URLSearchParams(searchParams.toString()),
      clearQuery: () => router.replace(pathname),
    });
    // assignerTour also has steps on this page — try resuming it too.
    import("@/lib/tours/assigner").then(({ assignerTour }) => {
      maybeResumeTour(assignerTour, {
        pathname,
        push: (h) => router.push(h),
        searchParams: new URLSearchParams(searchParams.toString()),
        clearQuery: () => router.replace(pathname),
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: ["my-tasks", filter, mode],
    queryFn: () => api.post<ListResponse<Task>>("/tasks/list", {
      start_row: 0, end_row: 500,
      ...(mode === "mine" ? { assignee_id: "me" } : { delegated: true }),
      only_open: filter === "open",
      sort_model: [{ colId: "due_at", sort: "asc" }],
    }),
  });

  const { data: defsData } = useQuery({
    queryKey: ["task-defs"],
    queryFn: () => api.get<CustomFieldDefinitionList>("/task-custom-fields"),
  });

  const { data: users } = useQuery({
    queryKey: ["users"], queryFn: () => api.get<UserRow[]>("/users"),
  });
  const usersById = useMemo(
    () => new Map((users || []).map((u) => [u.id, u.name] as const)),
    [users],
  );

  const { data: meetings } = useQuery({
    queryKey: ["my-meetings-today"],
    queryFn: () => api.get<Meeting[]>("/meetings?upcoming=true&organizer_id=me"),
  });

  // Buckets collapse after 6 rows, so anything far out — or with no due date —
  // was effectively unreachable without a search (2026-08-27).
  const tasks = useMemo(() => {
    const all = data?.rows || [];
    const q = taskSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter((t) =>
      (t.title || "").toLowerCase().includes(q)
      || (t.description || "").toLowerCase().includes(q),
    );
  }, [data, taskSearch]);
  const buckets = useMemo(() => bucketize(tasks), [tasks]);
  const stats = useMemo(() => {
    const allTasks = data?.rows || [];
    const today0 = startOfDay();
    const tomorrow = new Date(today0.getTime() + 86400000);
    const week = new Date(today0.getTime() + 7 * 86400000);
    return {
      overdue: allTasks.filter((t) => t.due_at && new Date(t.due_at) < today0 && t.status !== "done").length,
      today: allTasks.filter((t) => t.due_at && new Date(t.due_at) >= today0 && new Date(t.due_at) < tomorrow).length,
      week: allTasks.filter((t) => t.due_at && new Date(t.due_at) < week && t.status !== "done").length,
      open: allTasks.filter((t) => t.status !== "done" && t.status !== "cancelled").length,
    };
  }, [data]);

  const lookup = useEntityLookup(
    tasks.map((t) => ({ entity_type: t.entity_type || "", entity_id: t.entity_id || "" })),
  );

  const todaysMeetings = useMemo(() => {
    const today0 = startOfDay();
    const tomorrow = new Date(today0.getTime() + 86400000);
    return (meetings || [])
      .filter((m) => {
        const d = new Date(m.start_at);
        return d >= today0 && d < tomorrow;
      })
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
  }, [meetings]);

  // E: brief pop animation on the row that just went done.
  const [justCompletedId, setJustCompletedId] = useState<string | null>(null);
  const popTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function toggle(t: Task) {
    try {
      const goingDone = t.status !== "done";
      const next = goingDone ? "done" : "todo";
      await api.patch(`/tasks/${t.id}`, { status: next });
      qc.invalidateQueries({ queryKey: ["my-tasks"] });
      if (goingDone) {
        message.success("Nice — task complete 🎉");
        setJustCompletedId(t.id);
        if (popTimer.current) clearTimeout(popTimer.current);
        popTimer.current = setTimeout(() => setJustCompletedId(null), 700);
      }
    } catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  async function quickCreate(title: string) {
    const t = title.trim();
    if (!t) return;
    try {
      await api.post("/tasks", { title: t, status: "todo", priority: "normal" });
      qc.invalidateQueries({ queryKey: ["my-tasks"] });
    } catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  const greetings = greeting();

  return (
    <div className={PAGE_SHELL}>
      {/* Header */}
      <div className="mb-6">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-wider text-ink-3 font-medium">{prettyDate()}</div>
            <h1 className="text-2xl font-semibold mt-1 flex items-center gap-2">
              {greetings}
              <Tooltip title="Show walkthrough">
                <button
                  type="button"
                  onClick={() => startTour(assigneeTour, {
                    pathname,
                    push: (h) => router.push(h),
                  })}
                  className="text-ink-3 hover:text-blue-500 transition-colors"
                  aria-label="Show walkthrough"
                >
                  <InfoCircleOutlined style={{ fontSize: 18 }} />
                </button>
              </Tooltip>
            </h1>
            <div className="text-sm text-ink-2 mt-1">
              {summary(stats, todaysMeetings.length)}
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <div data-tour="mytasks-mode">
              <Segmented
                size="middle"
                options={[
                  { value: "mine", label: "Assigned to me" },
                  { value: "delegated", label: "Delegated" },
                ]}
                value={mode}
                onChange={(v) => setMode(v as Mode)}
              />
            </div>
            <Segmented
              size="middle"
              options={[{ value: "open", label: "Open" }, { value: "all", label: "All" }]}
              value={filter}
              onChange={(v) => setFilter(v as Filter)}
            />
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setOpenId(TASK_NEW)}
              data-tour="mytasks-new"
            >
              New task
            </Button>
          </div>
        </div>
      </div>

      {/* Stats strip */}
      <div data-tour="mytasks-stats" className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <StatChip tone="red"   label="Overdue"     value={stats.overdue} icon={<FireFilled />} />
        <StatChip tone="amber" label="Due today"   value={stats.today}   icon={<ClockCircleOutlined />} />
        <StatChip tone="blue"  label="This week"   value={stats.week}    icon={<CalendarOutlined />} />
        <StatChip tone="green" label="Open total"  value={stats.open}    icon={<CheckCircleFilled />} />
      </div>

      {/* Two-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Tasks (2/3) */}
        <div className="lg:col-span-2 space-y-6">
          {/* F: quick-add input */}
          <div data-tour="mytasks-quickadd">
            <QuickAdd onCreate={quickCreate} />
          </div>

          <Input.Search
            allowClear
            placeholder="Search your tasks"
            value={taskSearch}
            onChange={(e) => setTaskSearch(e.target.value)}
          />

          {isLoading ? (
            <SkeletonList />
          ) : (
            <div data-tour="mytasks-buckets">
              <Bucket
                title="Overdue" tone="red"
                tasks={buckets.overdue}
                emptyText="Nothing overdue. Nice."
                onToggle={toggle} onOpen={setOpenId}
                resolve={lookup.resolve} usersById={usersById}
                justCompletedId={justCompletedId}
              />
              <Bucket
                title="Today" tone="amber"
                tasks={buckets.today}
                emptyText="No tasks due today."
                onToggle={toggle} onOpen={setOpenId}
                resolve={lookup.resolve} usersById={usersById}
                justCompletedId={justCompletedId}
              />
              <Bucket
                title="Upcoming" tone="blue"
                tasks={buckets.upcoming}
                emptyText="Nothing on the horizon."
                onToggle={toggle} onOpen={setOpenId}
                resolve={lookup.resolve} usersById={usersById}
                collapsedAfter={6}
                justCompletedId={justCompletedId}
              />
              {buckets.no_due.length > 0 && (
                <Bucket
                  title="No due date" tone="gray"
                  tasks={buckets.no_due}
                  emptyText=""
                  onToggle={toggle} onOpen={setOpenId}
                  resolve={lookup.resolve} usersById={usersById}
                  collapsedAfter={6}
                  justCompletedId={justCompletedId}
                />
              )}
            </div>
          )}
        </div>

        {/* Right rail (1/3) */}
        <aside className="space-y-6">
          <AgendaCard meetings={todaysMeetings} />
          <FocusCard buckets={buckets} stats={stats} />
        </aside>
      </div>

      <TaskDrawer
        taskId={openId}
        defs={defsData?.definitions || []}
        onClose={() => { setOpenId(null); qc.invalidateQueries({ queryKey: ["my-tasks"] }); }}
        onCreated={() => qc.invalidateQueries({ queryKey: ["my-tasks"] })}
      />
    </div>
  );
}

// ── helpers ────────────────────────────────────────────────────────────────

function startOfDay(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function bucketize(tasks: Task[]) {
  const today0 = startOfDay();
  const tomorrow = new Date(today0.getTime() + 86400000);
  const out = { overdue: [] as Task[], today: [] as Task[], upcoming: [] as Task[], no_due: [] as Task[] };
  for (const t of tasks) {
    if (!t.due_at) { out.no_due.push(t); continue; }
    const d = new Date(t.due_at);
    if (d < today0 && t.status !== "done") out.overdue.push(t);
    else if (d < tomorrow) out.today.push(t);
    else out.upcoming.push(t);
  }
  return out;
}

function greeting() {
  const h = new Date().getHours();
  if (h < 5)  return "Working late";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  if (h < 21) return "Good evening";
  return "Working late";
}

function prettyDate() {
  return new Date().toLocaleDateString(undefined, {
    weekday: "long", month: "long", day: "numeric",
  });
}

function summary(
  s: { overdue: number; today: number; week: number; open: number },
  meetingCount: number,
) {
  const parts: string[] = [];
  if (s.today)   parts.push(`${s.today} task${s.today === 1 ? "" : "s"} due today`);
  if (s.overdue) parts.push(`${s.overdue} overdue`);
  if (meetingCount) parts.push(`${meetingCount} meeting${meetingCount === 1 ? "" : "s"}`);
  if (parts.length === 0) return "You're all caught up. Time to plan something new.";
  return parts.join(" · ");
}

function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function relDue(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const today0 = startOfDay();
  const diffDays = Math.round((d.getTime() - today0.getTime()) / 86400000);
  if (d < now) return "overdue";
  if (diffDays === 0) return timeOf(iso);
  if (diffDays === 1) return "tomorrow";
  if (diffDays < 7) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// ── pieces ─────────────────────────────────────────────────────────────────

const TONES = {
  red:   { bar: "bg-red-400",     text: "text-red-700 dark:text-red-400",     bg: "bg-red-50 dark:bg-red-900/25" },
  amber: { bar: "bg-amber-400",   text: "text-amber-700 dark:text-amber-400",   bg: "bg-amber-50 dark:bg-amber-900/25" },
  blue:  { bar: "bg-blue-400",    text: "text-blue-700 dark:text-blue-400",    bg: "bg-blue-50 dark:bg-blue-900/25" },
  green: { bar: "bg-emerald-400", text: "text-emerald-700 dark:text-emerald-400", bg: "bg-emerald-50 dark:bg-emerald-900/25" },
  gray:  { bar: "bg-gray-300",    text: "text-ink-2",    bg: "bg-surface-2" },
} as const;
type Tone = keyof typeof TONES;

function StatChip({
  tone, label, value, icon,
}: { tone: Tone; label: string; value: number; icon: React.ReactNode }) {
  const t = TONES[tone];
  return (
    <div className="bg-surface border border-line rounded-xl p-3 flex items-center gap-3">
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${t.bg} ${t.text} text-base`}>
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-[11px] uppercase tracking-wider text-ink-2 font-medium">{label}</div>
        <div className="text-xl font-semibold leading-tight">{value}</div>
      </div>
    </div>
  );
}

function Bucket({
  title, tone, tasks, emptyText, onToggle, onOpen, resolve, usersById, collapsedAfter,
  justCompletedId,
}: {
  title: string; tone: Tone; tasks: Task[]; emptyText: string;
  onToggle: (t: Task) => void; onOpen: (id: string) => void;
  resolve: (et?: string | null, eid?: string | null) => { name: string; deleted: boolean } | null;
  usersById: Map<string, string>;
  collapsedAfter?: number;
  justCompletedId?: string | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const t = TONES[tone];
  const visible = collapsedAfter && !expanded ? tasks.slice(0, collapsedAfter) : tasks;
  const hidden = collapsedAfter ? Math.max(0, tasks.length - collapsedAfter) : 0;

  if (tasks.length === 0) {
    if (!emptyText) return null;
    return (
      <section>
        <header className="flex items-center gap-2 mb-2">
          <span className={`w-1.5 h-5 rounded-full ${t.bar}`} />
          <h2 className={`text-sm font-semibold ${t.text}`}>{title}</h2>
          <span className="text-ink-3 text-sm">0</span>
        </header>
        <div className="text-sm text-ink-3 italic pl-3.5">{emptyText}</div>
      </section>
    );
  }

  return (
    <section>
      <header className="flex items-center gap-2 mb-2">
        <span className={`w-1.5 h-5 rounded-full ${t.bar}`} />
        <h2 className={`text-sm font-semibold ${t.text}`}>{title}</h2>
        <span className="text-ink-3 text-sm">{tasks.length}</span>
      </header>
      <ul className="space-y-1.5">
        {visible.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            onToggle={onToggle}
            onOpen={onOpen}
            resolve={resolve}
            usersById={usersById}
            justCompleted={justCompletedId === task.id}
          />
        ))}
      </ul>
      {hidden > 0 && (
        <button
          onClick={() => setExpanded(true)}
          className="mt-2 text-xs text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-200 dark:hover:text-blue-200 font-medium pl-3.5"
        >
          Show {hidden} more
        </button>
      )}
    </section>
  );
}

function TaskRow({
  task, onToggle, onOpen, resolve, usersById, justCompleted,
}: {
  task: Task;
  onToggle: (t: Task) => void;
  onOpen: (id: string) => void;
  resolve: (et?: string | null, eid?: string | null) => { name: string; deleted: boolean } | null;
  usersById: Map<string, string>;
  justCompleted?: boolean;
}) {
  const done = task.status === "done";
  const assigneeName = task.assignee_id ? usersById.get(task.assignee_id) || "" : "";
  const linked = task.entity_type && task.entity_id ? resolve(task.entity_type, task.entity_id) : null;

  // E: brief flash + scale on completion.
  const popClass = justCompleted
    ? "ring-2 ring-emerald-300 dark:ring-emerald-700 scale-[1.01]"
    : "";

  return (
    <li
      className={`group bg-surface border border-line rounded-lg px-3 py-2.5 flex items-start gap-3 cursor-pointer hover:border-line hover:shadow-sm transition-all duration-300 ${popClass}`}
      onClick={() => onOpen(task.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter") { e.preventDefault(); onOpen(task.id); }
      }}
      tabIndex={0}
      role="button"
    >
      <button
        onClick={(e) => { e.stopPropagation(); onToggle(task); }}
        className={`mt-0.5 flex-shrink-0 w-4 h-4 rounded-full border-2 flex items-center justify-center transition-colors ${
          done ? "bg-emerald-500 border-emerald-500 text-white" : "border-line hover:border-emerald-400"
        }`}
        aria-label={done ? "Mark incomplete" : "Mark complete"}
      >
        {done && <CheckCircleFilled style={{ fontSize: 10, color: "white" }} />}
      </button>

      <div className="flex-1 min-w-0">
        <div className={`text-sm leading-snug ${done ? "line-through text-ink-3" : "text-ink"}`}>
          {task.title}
        </div>
        <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
          <StatusPill value={task.status} />
          <PriorityPill value={task.priority} />
          {task.due_at && (
            <Tooltip title={formatDateTime(task.due_at)}>
              <span className={`text-xs flex items-center gap-1 ${
                isOverdue(task.due_at) && !done ? "text-red-600 dark:text-red-400 font-medium" : "text-ink-2"
              }`}>
                <ClockCircleOutlined style={{ fontSize: 10 }} />
                {relDue(task.due_at)}
              </span>
            </Tooltip>
          )}
          {linked && task.entity_type && task.entity_id && (
            <EntityLink
              entityType={task.entity_type}
              entityId={task.entity_id}
              label={linked.name || task.entity_id.slice(0, 8)}
              deleted={linked.deleted}
            />
          )}
        </div>
      </div>

      {assigneeName && (
        <Tooltip title={assigneeName}>
          <div className="flex-shrink-0">
            <UserAvatar name={assigneeName} size={24} />
          </div>
        </Tooltip>
      )}
    </li>
  );
}

function isOverdue(iso: string) {
  return new Date(iso) < new Date();
}

// F: one-line quick-add. Enter to create with assignee=me (BE default), todo.
function QuickAdd({ onCreate }: { onCreate: (title: string) => Promise<void> | void }) {
  const [val, setVal] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!val.trim() || busy) return;
    setBusy(true);
    try {
      await onCreate(val);
      setVal("");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="bg-surface border border-line rounded-lg px-3 py-2 flex items-center gap-3 hover:border-line focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100 transition-all">
      <PlusOutlined className="text-ink-3" />
      <Input
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onPressEnter={submit}
        placeholder="Add a task… (Enter to save)"
        variant="borderless"
        className="flex-1"
        disabled={busy}
      />
      {val.trim() && (
        <Button type="primary" size="small" loading={busy} onClick={submit}>
          Add
        </Button>
      )}
    </div>
  );
}

function AgendaCard({ meetings }: { meetings: Meeting[] }) {
  return (
    <div className="bg-surface border border-line rounded-xl p-4">
      <div className="flex items-center gap-2 mb-3">
        <CalendarOutlined className="text-blue-600 dark:text-blue-400" />
        <h3 className="font-semibold">Today's agenda</h3>
      </div>
      {meetings.length === 0 ? (
        <div className="text-sm text-ink-3 italic">No meetings today.</div>
      ) : (
        <ol className="space-y-3">
          {meetings.map((m) => (
            <li key={m.id} className="flex gap-3">
              <div className="flex-shrink-0 w-12 text-xs">
                <div className="font-semibold text-ink">{timeOf(m.start_at)}</div>
                <div className="text-ink-3">{Math.round((new Date(m.end_at).getTime() - new Date(m.start_at).getTime()) / 60000)}m</div>
              </div>
              <div className="flex-1 min-w-0 border-l-2 border-blue-100 dark:border-blue-800 pl-3">
                <div className="text-sm font-medium text-ink truncate">{m.title}</div>
                {m.location && <div className="text-xs text-ink-2 truncate">{m.location}</div>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function FocusCard({
  buckets, stats,
}: {
  buckets: { overdue: Task[]; today: Task[]; upcoming: Task[]; no_due: Task[] };
  stats: { overdue: number; today: number; week: number; open: number };
}) {
  const total = buckets.today.length + buckets.overdue.length;
  const done = buckets.today.filter((t) => t.status === "done").length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);

  return (
    <div className="bg-gradient-to-br from-indigo-50 to-blue-50 border border-blue-100 dark:border-blue-800 rounded-xl p-4">
      <h3 className="font-semibold mb-3">Today's focus</h3>
      <div className="text-sm text-ink-2 mb-1">{done} of {total} done</div>
      <ProgressBar className="!mb-4" pct={pct}
        tone={total > 0 && pct >= 100 ? "complete" : "progress"} ariaLabel="Today's tasks done" />

      <ul className="text-sm space-y-2 text-ink">
        <li className="flex items-center justify-between">
          <span>Overdue</span>
          <span className={`font-semibold ${stats.overdue ? "text-red-600 dark:text-red-400" : "text-ink-3"}`}>{stats.overdue}</span>
        </li>
        <li className="flex items-center justify-between">
          <span>Due today</span>
          <span className={`font-semibold ${stats.today ? "text-amber-600 dark:text-amber-400" : "text-ink-3"}`}>{stats.today}</span>
        </li>
        <li className="flex items-center justify-between">
          <span>This week</span>
          <span className="font-semibold text-ink">{stats.week}</span>
        </li>
      </ul>
    </div>
  );
}

function SkeletonList() {
  return (
    <div className="space-y-4">
      {[0, 1, 2].map((s) => (
        <div key={s}>
          <div className="h-4 w-24 bg-surface-2 rounded animate-pulse mb-2" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="bg-surface border border-line rounded-lg px-3 py-3 mb-1.5 flex gap-3">
              <div className="w-4 h-4 rounded-full bg-surface-2 animate-pulse mt-1" />
              <div className="flex-1 space-y-2">
                <div className="h-4 bg-surface-2 rounded animate-pulse w-3/4" />
                <div className="h-3 bg-surface-2 rounded animate-pulse w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
