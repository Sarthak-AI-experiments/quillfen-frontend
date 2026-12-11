"use client";

import { useMemo, useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { Segmented, Table, Tag, Empty, Tooltip } from "antd";
import { SkeletonRows, PAGE_SHELL } from "@/components/ui";
import { ArrowLeftOutlined, InfoCircleOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import { TaskDrawer } from "@/components/drawer/TaskDrawer";
import { StatusPill, PriorityPill, UserAvatar } from "@/components/grid/cellRenderers";
const IST_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

function formatDueIst(value: string | number | Date): string {
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  return `${IST_FORMATTER.format(d)} IST`;
}
import { maybeResumeTour, startTour } from "@/lib/tours";
import { assignerTour } from "@/lib/tours/assigner";
import type { CustomFieldDefinitionList, ListResponse, Task, UserRow } from "@/lib/types";

type Filter = "open" | "all";

export default function TaskReportsPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={5} cols={4} />}>
      <TaskReportsInner />
    </Suspense>
  );
}

function TaskReportsInner() {
  useRequirePermission("tasks", "view");
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname() || "/admin/task-reports";
  const params = useSearchParams();
  const assigneeParam = params.get("assignee");
  const taskParam = params.get("task");

  const [filter, setFilter] = useState<Filter>("open");
  const [openId, setOpenId] = useState<string | null>(taskParam);

  useEffect(() => { if (taskParam) setOpenId(taskParam); }, [taskParam]);

  // Resume the assigner tour if landed via ?tour=assigner&step=N.
  useEffect(() => {
    maybeResumeTour(assignerTour, {
      pathname,
      push: (h) => router.push(h),
      searchParams: new URLSearchParams(params.toString()),
      clearQuery: () => {
        const next = new URLSearchParams(params.toString());
        next.delete("tour");
        next.delete("step");
        const qs = next.toString();
        router.replace(`${pathname}${qs ? `?${qs}` : ""}`);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: ["task-reports", filter],
    queryFn: () => api.post<ListResponse<Task>>("/tasks/list", {
      start_row: 0, end_row: 1000,
      delegated: true,
      only_open: filter === "open",
      sort_model: [{ colId: "due_at", sort: "asc" }],
    }),
  });

  const { data: users } = useQuery({
    queryKey: ["users"], queryFn: () => api.get<UserRow[]>("/users"),
  });
  const usersById = useMemo(
    () => new Map((users || []).map((u) => [u.id, u] as const)),
    [users],
  );

  const { data: defsData } = useQuery({
    queryKey: ["task-defs"],
    queryFn: () => api.get<CustomFieldDefinitionList>("/task-custom-fields"),
  });

  const tasks = data?.rows || [];
  const summary = useMemo(() => buildSummary(tasks), [tasks]);
  const focusedTasks = useMemo(
    () => assigneeParam ? tasks.filter((t) => t.assignee_id === assigneeParam) : [],
    [tasks, assigneeParam],
  );

  return (
    <div className={PAGE_SHELL}>
      <div className="mb-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-wider text-ink-3 font-medium">
            Delegated work
          </div>
          <h1 className="text-2xl font-semibold mt-1 flex items-center gap-2">
            {assigneeParam
              ? usersById.get(assigneeParam)?.name || "Person"
              : "Task reports"}
            <Tooltip title="Show walkthrough">
              <button
                type="button"
                onClick={() => startTour(assignerTour, {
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
            {assigneeParam
              ? `Tasks you've delegated to ${usersById.get(assigneeParam)?.name || "this person"}.`
              : "Open tasks you've delegated, grouped by assignee."}
          </div>
        </div>
        <div className="flex gap-2">
          {assigneeParam && (
            <Link
              href="/admin/task-reports"
              className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink"
            >
              <ArrowLeftOutlined /> All people
            </Link>
          )}
          <div data-tour="reports-filter">
            <Segmented
              size="middle"
              options={[{ value: "open", label: "Open" }, { value: "all", label: "All" }]}
              value={filter}
              onChange={(v) => setFilter(v as Filter)}
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : assigneeParam ? (
        <div data-tour="reports-person">
          <PersonView
            tasks={focusedTasks}
            onOpen={setOpenId}
          />
        </div>
      ) : summary.length === 0 ? (
        <Empty description="You haven't delegated any tasks." />
      ) : (
        <div data-tour="reports-people">
          <PeopleSummary
            rows={summary}
            tasks={tasks}
            usersById={usersById}
            onOpenTask={setOpenId}
            onOpenPerson={(uid) => router.push(`/admin/task-reports?assignee=${uid}`)}
          />
        </div>
      )}

      <TaskDrawer
        taskId={openId}
        defs={defsData?.definitions || []}
        onClose={() => {
          setOpenId(null);
          qc.invalidateQueries({ queryKey: ["task-reports"] });
          if (taskParam) {
            const next = new URLSearchParams(params.toString());
            next.delete("task");
            const qs = next.toString();
            router.replace(`/admin/task-reports${qs ? `?${qs}` : ""}`);
          }
        }}
      />
    </div>
  );
}

interface AssigneeSummary {
  assignee_id: string;
  open: number;
  overdue: number;
  done_recent: number;
}

function buildSummary(tasks: Task[]): AssigneeSummary[] {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86400000);
  const byId = new Map<string, AssigneeSummary>();
  for (const t of tasks) {
    if (!t.assignee_id) continue;
    const row = byId.get(t.assignee_id) || {
      assignee_id: t.assignee_id, open: 0, overdue: 0, done_recent: 0,
    };
    if (t.status === "done") {
      if (t.completed_at && new Date(t.completed_at) >= weekAgo) row.done_recent += 1;
    } else if (t.status !== "cancelled") {
      row.open += 1;
      if (t.due_at && new Date(t.due_at) < now) row.overdue += 1;
    }
    byId.set(t.assignee_id, row);
  }
  return Array.from(byId.values()).sort((a, b) => b.overdue - a.overdue || b.open - a.open);
}

function PeopleSummary({
  rows, tasks, usersById, onOpenTask, onOpenPerson,
}: {
  rows: AssigneeSummary[];
  tasks: Task[];
  usersById: Map<string, UserRow>;
  onOpenTask: (taskId: string) => void;
  onOpenPerson: (assigneeId: string) => void;
}) {
  const tasksByAssignee = useMemo(() => {
    const m = new Map<string, Task[]>();
    for (const t of tasks) {
      if (!t.assignee_id) continue;
      const arr = m.get(t.assignee_id) || [];
      arr.push(t);
      m.set(t.assignee_id, arr);
    }
    return m;
  }, [tasks]);

  const columns = [
    {
      title: "Person",
      key: "person",
      render: (_: unknown, r: AssigneeSummary) => {
        const u = usersById.get(r.assignee_id);
        const name = u?.name || r.assignee_id.slice(0, 8);
        return (
          <div className="flex items-center gap-3">
            <UserAvatar name={name} size={32} />
            <div>
              <div className="font-medium text-ink">{name}</div>
              {u?.email && <div className="text-xs text-ink-2">{u.email}</div>}
            </div>
          </div>
        );
      },
    },
    {
      title: "Open",
      dataIndex: "open",
      key: "open",
      width: 100,
      render: (n: number) => <span className="font-semibold">{n}</span>,
    },
    {
      title: "Overdue",
      dataIndex: "overdue",
      key: "overdue",
      width: 110,
      render: (n: number) => n > 0
        ? <Tag color="red">{n}</Tag>
        : <span className="text-ink-3">—</span>,
    },
    {
      title: "Done this week",
      dataIndex: "done_recent",
      key: "done_recent",
      width: 150,
      render: (n: number) => n > 0
        ? <Tag color="green">{n}</Tag>
        : <span className="text-ink-3">—</span>,
    },
  ];

  return (
    <Table<AssigneeSummary>
      rowKey="assignee_id"
      dataSource={rows}
      columns={columns}
      pagination={false}
      expandable={{
        expandRowByClick: true,
        rowExpandable: (r) => (tasksByAssignee.get(r.assignee_id)?.length ?? 0) > 0,
        expandedRowRender: (r) => (
          <ExpandedPersonTasks
            tasks={tasksByAssignee.get(r.assignee_id) || []}
            onOpenTask={onOpenTask}
            onOpenPerson={() => onOpenPerson(r.assignee_id)}
          />
        ),
      }}
    />
  );
}

function ExpandedPersonTasks({
  tasks, onOpenTask, onOpenPerson,
}: {
  tasks: Task[];
  onOpenTask: (taskId: string) => void;
  onOpenPerson: () => void;
}) {
  const columns = [
    {
      title: "Title", dataIndex: "title", key: "title",
      render: (v: string) => <span className="font-medium text-ink">{v}</span>,
    },
    {
      title: "Status", dataIndex: "status", key: "status", width: 130,
      render: (v: string) => <StatusPill value={v} />,
    },
    {
      title: "Priority", dataIndex: "priority", key: "priority", width: 110,
      render: (v: string) => <PriorityPill value={v} />,
    },
    {
      title: "Due", dataIndex: "due_at", key: "due_at", width: 210,
      render: (v: string | null | undefined, t: Task) => {
        if (!v) return <span className="text-ink-3">—</span>;
        const overdue = new Date(v) < new Date() && t.status !== "done";
        return (
          <span
            className={overdue ? "text-red-600 dark:text-red-400 font-medium" : "text-ink"}
            style={{ whiteSpace: "nowrap" }}
          >
            {formatDueIst(v)}
          </span>
        );
      },
    },
  ];
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <Table<Task>
        rowKey="id"
        dataSource={tasks}
        columns={columns}
        pagination={false}
        size="small"
        onRow={(t) => ({
          onClick: () => onOpenTask(t.id),
          style: { cursor: "pointer" },
        })}
      />
      <div className="mt-2 text-right">
        <button
          type="button"
          onClick={onOpenPerson}
          className="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-400"
        >
          Open full view →
        </button>
      </div>
    </div>
  );
}

function PersonView({
  tasks, onOpen,
}: {
  tasks: Task[];
  onOpen: (id: string) => void;
}) {
  if (tasks.length === 0) {
    return <Empty description="No tasks for this person in the current filter." />;
  }

  const columns = [
    {
      title: "Title", dataIndex: "title", key: "title",
      render: (v: string) => <span className="font-medium text-ink">{v}</span>,
    },
    {
      title: "Status", dataIndex: "status", key: "status", width: 130,
      render: (v: string) => <StatusPill value={v} />,
    },
    {
      title: "Priority", dataIndex: "priority", key: "priority", width: 110,
      render: (v: string) => <PriorityPill value={v} />,
    },
    {
      title: "Due", dataIndex: "due_at", key: "due_at", width: 210,
      render: (v: string | null | undefined, t: Task) => {
        if (!v) return <span className="text-ink-3">—</span>;
        const overdue = new Date(v) < new Date() && t.status !== "done";
        return (
          <span
            className={overdue ? "text-red-600 dark:text-red-400 font-medium" : "text-ink"}
            style={{ whiteSpace: "nowrap" }}
          >
            {formatDueIst(v)}
          </span>
        );
      },
    },
  ];

  return (
    <Table<Task>
      rowKey="id"
      dataSource={tasks}
      columns={columns}
      pagination={false}
      onRow={(t) => ({
        onClick: () => onOpen(t.id),
        style: { cursor: "pointer" },
      })}
    />
  );
}
