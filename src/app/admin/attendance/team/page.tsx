"use client";

/** Manager view: team overview + pending approval queue with bulk approve. */
import { useEffect, useMemo, useState } from "react";
import {
  App, Button, Card, Drawer, Empty, Input, Modal, Table, Tabs, Tag, Timeline, Tooltip,
} from "antd";
import { ProgressBar, SkeletonRows, PAGE_SHELL, HUB_TABS } from "@/components/ui";
import { CheckOutlined, CloseOutlined, TeamOutlined, InfoCircleOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import dayjs from "dayjs";
import { leaveApi } from "@/lib/leave";
import { useRequirePermission } from "@/lib/permissions";
import { maybeResumeTour, startTour } from "@/lib/tours";
import { attendanceManagerTour } from "@/lib/tours/attendance-manager";
import { teamLeaveCalendarTour } from "@/lib/tours/team-leave-calendar";
import type { LeaveRequest, LeaveType, LeaveRequestStep } from "@/lib/types";
import { TeamLeaveCalendar } from "@/components/leave/TeamLeaveCalendar";
import { LeavePageHeader } from "@/components/leave/LeavePageHeader";

const STATUS_COLORS: Record<string, string> = {
  pending: "gold", approved: "green", rejected: "red", cancelled: "default", withdrawn: "default",
};

const STEP_LABELS: Record<string, string> = {
  applied: "Applied",
  l1_approved: "L1 approved",
  l1_rejected: "L1 rejected",
  clarification_requested: "Clarification requested",
  applicant_replied: "Applicant replied",
  note_added: "Note added",
  cancelled: "Cancelled",
  withdrawn: "Withdrawn",
};

export default function TeamAttendancePage() {
  useRequirePermission("leaves", "view", "team");
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname() || "/admin/attendance/team";
  const searchParams = useSearchParams();

  // Resume the team-leave-calendar tour if landed via ?tour=&step=.
  useEffect(() => {
    maybeResumeTour(teamLeaveCalendarTour, {
      pathname,
      push: (h) => router.push(h),
      searchParams: new URLSearchParams(searchParams?.toString() ?? ""),
      clearQuery: () => router.replace(pathname),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: types } = useQuery({ queryKey: ["leave-types"], queryFn: () => leaveApi.listTypes() });
  const { data: pending, isLoading: loadingPending } = useQuery({
    queryKey: ["pending-approvals"],
    queryFn: () => leaveApi.list({ approver_id: "me", limit: 200 }),
  });
  const { data: team, isLoading: loadingTeam } = useQuery({
    queryKey: ["team-overview"],
    queryFn: () => leaveApi.teamOverview(),
  });
  // Approved leaves, scoped by the viewer's role: members see their own,
  // managers see own + reports, admin/HR see everyone. The backend resolves
  // this from the caller's `leaves:view` permission scope (scoped=true).
  const { data: approved, isLoading: loadingApproved } = useQuery({
    queryKey: ["approved-leaves-scoped"],
    queryFn: () => leaveApi.list({ scoped: true, status: ["approved"], limit: 300 }),
  });

  const typeById = useMemo(() => {
    const m = new Map<string, LeaveType>();
    (types || []).forEach((t) => m.set(t.id, t));
    return m;
  }, [types]);

  const [selected, setSelected] = useState<string[]>([]);
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  // Filter pending + team-overview by the topbar search. Pending only has
  // user_id (names are looked up lazily by <UserName />), so we match against
  // user_id, the leave-type name, and the request note — enough to cover
  // "where is the PL request from user X" without an extra fetch.
  const sq = search.trim().toLowerCase();
  const filteredPending = useMemo(() => {
    if (!sq) return pending ?? [];
    return (pending ?? []).filter((r) => {
      const tName = typeById.get(r.leave_type_id)?.name?.toLowerCase() ?? "";
      return (
        r.user_id.toLowerCase().includes(sq) ||
        tName.includes(sq) ||
        (r.note ?? "").toLowerCase().includes(sq)
      );
    });
  }, [pending, sq, typeById]);
  const filteredTeam = useMemo(() => {
    if (!sq) return team ?? [];
    return (team ?? []).filter((m) =>
      (m.user_name ?? "").toLowerCase().includes(sq) ||
      (m.user_email ?? "").toLowerCase().includes(sq),
    );
  }, [team, sq]);
  const filteredApproved = useMemo(() => {
    if (!sq) return approved ?? [];
    return (approved ?? []).filter((r) => {
      const tName = typeById.get(r.leave_type_id)?.name?.toLowerCase() ?? "";
      return r.user_id.toLowerCase().includes(sq) || tName.includes(sq) || (r.note ?? "").toLowerCase().includes(sq);
    });
  }, [approved, sq, typeById]);

  function refetch() {
    qc.invalidateQueries({ queryKey: ["pending-approvals"] });
    qc.invalidateQueries({ queryKey: ["team-overview"] });
  }

  async function bulk(action: "approve" | "reject") {
    if (!selected.length) return;
    let note: string | undefined;
    if (action === "reject") {
      note = await promptNote(modal, "Reject reason (shared)", { required: true });
      if (note === undefined) return;
    }
    try {
      const r = await leaveApi.bulkDecide({ request_ids: selected, action, note });
      message.success(`${r.updated} updated${r.skipped.length ? `, ${r.skipped.length} skipped` : ""}`);
      setSelected([]);
      refetch();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  return (
    <div className={PAGE_SHELL}>
      <div className="mb-4">
        <LeavePageHeader
          extraActions={
            <Tooltip title="Show walkthrough">
              <button
                type="button"
                onClick={() => startTour(attendanceManagerTour, {
                  pathname,
                  push: (h) => router.push(h),
                })}
                className="text-ink-3 hover:text-blue-500 transition-colors"
                aria-label="Show walkthrough"
              >
                <InfoCircleOutlined style={{ fontSize: 14 }} />
              </button>
            </Tooltip>
          }
          search={search}
          searchPlaceholder="Search name / email / type"
          onSearchChange={setSearch}
        />
      </div>

      {(pending?.length ?? 0) > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[12.5px]">
          <span className="font-medium text-ink">{pending!.length} leave request{pending!.length === 1 ? "" : "s"} waiting for your decision.</span>
          <span className="text-ink-2">Decisions happen in Review — one place for leave and timesheets.</span>
          <a className="ml-auto text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap" href="/admin/approvals">Open Review →</a>
        </div>
      )}
      <div data-tour="attendance-team-tabs">
        <Tabs className={HUB_TABS}
          items={[
            {
              key: "team",
              label: "Team Overview",
              children: <TeamOverview rows={filteredTeam} loading={loadingTeam} typeById={typeById} />,
            },
            {
              key: "calendar",
              label: "Calendar",
              children: <TeamLeaveCalendar />,
            },
          ]}
        />
      </div>

      <RequestDrawer
        requestId={drawerId}
        onClose={() => setDrawerId(null)}
        typeById={typeById}
        onChanged={refetch}
      />
    </div>
  );
}

function TeamOverview({
  rows, loading, typeById,
}: {
  rows: import("@/lib/types").TeamMemberOverview[];
  loading: boolean;
  typeById: Map<string, LeaveType>;
}) {
  if (loading) return <SkeletonRows rows={4} cols={4} />;
  if (!rows.length) return <Empty description="No direct reports." />;
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
      {rows.map((row) => (
        <Card key={row.user_id} size="small">
          <div className="flex items-center justify-between mb-2">
            <div>
              <div className="font-medium">{row.user_name}</div>
              <div className="text-xs text-ink-2">{row.user_email}</div>
            </div>
            {row.on_leave_today && <Tag color="red">On leave today</Tag>}
          </div>
          <div className="text-xs text-ink-2 mb-2">
            {row.pending_requests} pending • {row.upcoming_leaves} upcoming
          </div>
          <div className="flex flex-col gap-1">
            {/* Show consumption (taken / entitled) per leave type, not just the
                remaining balance — managers want to see how much each person
                has used at a glance. Hide types with no entitlement and no
                usage so the card isn't a wall of zeros. */}
            {row.balances
              .filter((b) => b.entitled > 0 || b.used > 0 || b.pending > 0)
              .map((b) => {
                const t = typeById.get(b.leave_type_id);
                const entitled = b.entitled + b.carried_forward;
                const pct = entitled > 0 ? Math.min(100, Math.round((b.used / entitled) * 100)) : 0;
                return (
                  <Tooltip
                    key={b.id}
                    title={`${t?.name}: ${b.used} taken · ${b.pending} pending · ${b.available} available of ${entitled}`}
                  >
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className="inline-block w-2 h-2 rounded-full shrink-0"
                        style={{ background: t?.color || "#999" }}
                      />
                      <span className="font-medium w-16 shrink-0">{t?.code || "?"}</span>
                      <span className="text-ink tabular-nums">
                        {b.used}
                        <span className="text-ink-3">/{entitled}</span>
                        <span className="text-ink-3"> taken</span>
                      </span>
                      {b.pending > 0 && (
                        <span className="text-amber-600 dark:text-amber-400 tabular-nums">+{b.pending} pending</span>
                      )}
                      {entitled > 0 && (
                        <ProgressBar pct={pct} size="sm" width={48} color={t?.color || "rgb(var(--color-text-faint))"} className="ml-auto shrink-0" ariaLabel="Used" />
                      )}
                    </div>
                  </Tooltip>
                );
              })}
            {row.balances.every((b) => b.entitled === 0 && b.used === 0 && b.pending === 0) && (
              <span className="text-xs text-ink-3">No leave allocation.</span>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}

function RequestDrawer({
  requestId, onClose, typeById, onChanged,
}: {
  requestId: string | null;
  onClose: () => void;
  typeById: Map<string, LeaveType>;
  onChanged: () => void;
}) {
  const { message, modal } = App.useApp();
  const open = !!requestId;
  const { data: req } = useQuery({
    queryKey: ["leave-request", requestId],
    queryFn: () => leaveApi.get(requestId!),
    enabled: open,
  });
  const { data: steps } = useQuery({
    queryKey: ["leave-steps", requestId],
    queryFn: () => leaveApi.steps(requestId!),
    enabled: open,
  });

  const t = req ? typeById.get(req.leave_type_id) : null;

  async function decide(action: "approve" | "reject" | "request_clarification") {
    if (!req) return;
    let note: string | undefined;
    if (action !== "approve") {
      note = await promptNote(modal, action === "reject" ? "Reject reason" : "Clarification needed", { required: action === "reject" });
      if (note === undefined) return;
    }
    try {
      await leaveApi.decide(req.id, { action, note });
      message.success("Done");
      onChanged();
      onClose();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={req?.user_name ? `Leave request — ${req.user_name}` : "Leave request"}
      width={520}
    >
      {!req ? <SkeletonRows rows={5} cols={2} /> : (
        <div className="space-y-3">
          {req.user_name && (
            <div>
              <div className="text-xs text-ink-2">Employee</div>
              <div className="font-medium">{req.user_name}</div>
            </div>
          )}
          <div className="flex items-center gap-2">
            <Tag color={t?.color ? undefined : "blue"} style={t?.color ? { background: t.color, color: "white", border: 0 } : undefined}>{t?.code || "?"}</Tag>
            <Tag color={STATUS_COLORS[req.status]}>{req.status.toUpperCase()}</Tag>
          </div>
          <div>
            <div className="text-xs text-ink-2">Dates</div>
            <div>{dayjs(req.start_date).format("MMM D")} – {dayjs(req.end_date).format("MMM D, YYYY")} ({req.total_days} day{req.total_days === 1 ? "" : "s"})</div>
            {Number(req.sandwich_days || 0) > 0 && (
              <div className="text-[12px] text-amber-700 dark:text-amber-400 mt-0.5">
                incl. {req.sandwich_days} weekend/holiday day(s) sandwiched — bracketed by full-day leave on both sides
              </div>
            )}
            {Number(req.lop_days || 0) > 0 && (
              <div className="text-[12px] text-red-600 dark:text-red-400 mt-0.5">
                {req.lop_days} day(s) beyond balance — unpaid (LOP)
              </div>
            )}
          </div>
          {req.note && (
            <div>
              <div className="text-xs text-ink-2">Note</div>
              <div className="bg-surface-2 p-2 rounded">{req.note}</div>
            </div>
          )}
          {(req.attachments || []).length > 0 && (
            <div>
              <div className="text-xs text-ink-2 mb-1">Attachments</div>
              <ul className="list-disc list-inside text-sm">
                {req.attachments.map((a, i) => <li key={i}><a className="text-indigo-600 dark:text-indigo-400 hover:underline" href="#" onClick={async (e) => { e.preventDefault(); const { url } = await leaveApi.attachmentUrl(req.id, i); window.open(url, "_blank", "noopener"); }}>{a.filename}</a></li>)}
              </ul>
            </div>
          )}
          <div>
            <div className="text-xs text-ink-2 mb-2">Timeline</div>
            <div className="max-h-60 overflow-y-auto border rounded p-3 bg-surface-2">
              <Timeline
                className="!mb-0"
                items={(steps || []).map((s: LeaveRequestStep) => ({
                  key: s.id,
                  children: (
                    <div className="text-sm">
                      <span className="font-medium">{STEP_LABELS[s.step] || s.step}</span>
                      {s.actor_name && <span className="text-ink-2 ml-2">by {s.actor_name}</span>}
                      <span className="text-ink-2 ml-2">{dayjs(s.created_at).format("MMM D, HH:mm")}</span>
                      {s.note && <div className="text-ink whitespace-pre-wrap">{s.note}</div>}
                    </div>
                  ),
                }))}
              />
            </div>
          </div>

          {req.status === "pending" && (
            <div className="flex flex-nowrap gap-2 pt-2 whitespace-nowrap">
              <Button type="primary" icon={<CheckOutlined />} onClick={() => decide("approve")}>Approve</Button>
              <Button danger icon={<CloseOutlined />} onClick={() => decide("reject")}>Reject</Button>
              <Button onClick={() => decide("request_clarification")}>Clarify</Button>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}

/** Day count with the sandwich/LOP breakdown the approver is actually
 *  deciding on — the true cost, before they click. */
function DaysCell({ r }: { r: LeaveRequest }) {
  const sandwich = Number(r.sandwich_days || 0);
  const lop = Number(r.lop_days || 0);
  if (!sandwich && !lop) return <span>{r.total_days}</span>;
  const parts: string[] = [];
  if (sandwich) parts.push(`${sandwich} weekend/holiday day(s) sandwiched — bracketed by leave on both sides`);
  if (lop) parts.push(`${lop} day(s) beyond balance — unpaid (LOP)`);
  return (
    <Tooltip title={parts.join(" · ")}>
      <span className="font-medium text-amber-700 dark:text-amber-400">
        {r.total_days}
        <span className="ml-0.5 text-[10px] align-super">▲</span>
      </span>
    </Tooltip>
  );
}

function promptNote(
  modal: ReturnType<typeof App.useApp>["modal"], title: string,
  { required = false }: { required?: boolean } = {},
): Promise<string | undefined> {
  return new Promise((resolve) => {
    let value = "";
    modal.confirm({
      title,
      content: (
        <div>
          <Input.TextArea rows={3} onChange={(e) => { value = e.target.value; }} />
          {required && <div className="text-[11px] text-ink-3 mt-1">A reason is required — the employee reads it.</div>}
        </div>
      ),
      onOk: () => {
        if (required && !value.trim()) {
          // keep the dialog open until a reason is typed
          return Promise.reject(new Error("reason required"));
        }
        resolve(value.trim() || undefined);
      },
      onCancel: () => resolve(undefined),
    });
  });
}
