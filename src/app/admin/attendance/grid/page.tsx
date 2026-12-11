"use client";

/** HR month grid — the Google Sheet, automated.
 *  People × days, verdicts derived nightly. The grid is the hero: a slim
 *  clickable stat strip replaces the tile wall (stats ARE the filters), the
 *  toolbar sticks while 31 columns scroll, and clicking a cell opens the
 *  workbench — the day's timelogs and any pending leave ABOVE the override
 *  form, so no state changes with the evidence unseen (review-first). */
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert, App, Button, DatePicker, Empty, Form, Input, Modal, Select, Segmented, Table, Tag, Tooltip,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs, { Dayjs } from "dayjs";

import { useRequirePermission, Can } from "@/lib/permissions";
import {
  attendanceApi, attendanceTooltip, ATTENDANCE_GLYPH,
  type AttendanceDayMeta, type GridPerson,
} from "@/lib/attendance";
import { leaveApi } from "@/lib/leave";
import { downloadAuthed } from "@/lib/api";
import { Avatar, SkeletonRows } from "@/components/ui";

type View = "all" | "issues" | "zeroproj";

export default function AttendanceGridPage() {
  return <Suspense fallback={<div className="p-6"><SkeletonRows rows={8} cols={8} /></div>}><GridInner /></Suspense>;
}

function GridInner() {
  useRequirePermission("leaves", "view", "team");
  const sp = useSearchParams();
  const wantedMonth = sp.get("month");
  const wantClose = sp.get("close") === "1";
  const [month, setMonth] = useState<Dayjs>(() => (wantedMonth && dayjs(wantedMonth + "-01").isValid() ? dayjs(wantedMonth + "-01") : dayjs().startOf("month")));
  const autoClosed = useRef(false);
  const [view, setView] = useState<View>("all");
  const [scope, setScope] = useState<"all" | "reports">("all");
  const monthIso = month.format("YYYY-MM");

  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [workbench, setWorkbench] = useState<{ person: GridPerson; day: string } | null>(null);
  const query = useQuery({
    queryKey: ["attendance-grid", monthIso, scope],
    queryFn: () => attendanceApi.grid(monthIso, scope === "reports" ? "reports" : undefined),
  });
  const closeState = useQuery({
    queryKey: ["attendance-close-state", monthIso],
    queryFn: () => attendanceApi.closeState(monthIso),
  });
  const grid = query.data;
  const closed = closeState.data?.status === "closed";

  function refetch() {
    qc.invalidateQueries({ queryKey: ["attendance-grid", monthIso] });
    qc.invalidateQueries({ queryKey: ["attendance-close-state", monthIso] });
  }
  // "Month ready" mail → guided close: land on the month with the preview already open (once)
  useEffect(() => {
    if (!wantClose || autoClosed.current || !closeState.data || !grid) return;
    if (closeState.data.status === "closed" || !month.endOf("month").isBefore(dayjs(), "day")) return;
    autoClosed.current = true;
    void confirmClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantClose, closeState.data, grid]);

  async function confirmClose() {
    // The preview is the point: payroll consequences before the freeze,
    // not in the emailed CSV after.
    let prev = null;
    try {
      prev = await attendanceApi.closePreview(monthIso);
    } catch { /* preview is best-effort; Close still confirms without it */ }
    modal.confirm({
      title: `Close ${month.format("MMMM YYYY")}?`,
      width: 520,
      content: (
        <div className="text-[13px] space-y-2">
          {prev && (
            <div className="rounded-lg bg-surface-2 border border-line p-3">
              <div className="font-medium text-ink mb-1">What this close writes:</div>
              <div className="text-ink-2">
                {prev.absent_lop_days} absent day(s) → LOP
                {prev.ladder_half_pl > 0 && <> · {prev.ladder_half_pl} half-day(s) from PL</>}
                {prev.ladder_half_lop > 0 && <> · {prev.ladder_half_lop} half-day(s) → LOP</>}
                {prev.flagged_days > 0 && <> · {prev.flagged_days} under-3h day(s) flagged for review</>}
              </div>
              {prev.people.length > 0 && (
                <div className="mt-1.5 text-[12px] text-ink-2 max-h-28 overflow-y-auto">
                  {prev.people.map((p) => (
                    <div key={p.name}>
                      {p.name}: {p.absent > 0 && `${p.absent} absent `}
                      {(p.half_pl > 0 || p.half_lop > 0) && `${p.half_pl + p.half_lop} half `}
                      {p.flagged > 0 && `${p.flagged} flagged`}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <p>Closing freezes every verdict and emails the payroll CSV. Re-open stays possible until payroll runs on the 7th.</p>
        </div>
      ),
      okText: "Close the month",
      onOk: async () => {
        try {
          const r = await attendanceApi.close(monthIso);
          message.success(`Closed — CSV v${r.version} · ${r.people} people`);
          refetch();
        } catch (e) {
          message.error((e as Error).message);
        }
      },
    });
  }

  function confirmReopen() {
    let reason = "";
    modal.confirm({
      title: "Re-open the month?",
      content: (
        <div>
          <p className="text-[13px]">Allowed until payroll runs on the 7th. Closing again sends a superseding export.</p>
          <Input.TextArea rows={2} placeholder="Why? Payroll reads this." onChange={(e) => { reason = e.target.value; }} />
        </div>
      ),
      okText: "Re-open",
      onOk: async () => {
        if (!reason.trim()) { message.error("A reason is required"); return Promise.reject(new Error("reason")); }
        try {
          await attendanceApi.reopen(monthIso, reason.trim());
          message.success("Re-opened");
          refetch();
        } catch (e) {
          message.error((e as Error).message);
          return Promise.reject(e);
        }
      },
    });
  }

  const zeroProjectPeople = useMemo(
    () => (grid?.people || []).filter((p) => p.zero_project),
    [grid?.people],
  );

  const unresolvedOf = (p: GridPerson) =>
    Object.values(p.cells).filter((c) => c.p).length;

  const people = useMemo(() => {
    const all = grid?.people || [];
    if (view === "zeroproj") return all.filter((p) => p.zero_project);
    if (view === "issues") {
      // triage order: worst first
      return all
        .filter((p) => p.zero_project || unresolvedOf(p) > 0)
        .sort((a, b) => unresolvedOf(b) - unresolvedOf(a));
    }
    return all;
  }, [grid?.people, view]);

  const columns = useMemo<ColumnsType<GridPerson>>(() => {
    const days: AttendanceDayMeta[] = grid?.days || [];
    return [
      {
        title: "Employee",
        key: "employee",
        fixed: "left" as const,
        width: 230,
        render: (_: unknown, p: GridPerson) => {
          const unresolved = unresolvedOf(p);
          return (
            <div className="flex items-center gap-2 min-w-0">
              <Avatar name={p.name} email={p.email} size={28} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-ink truncate">{p.name}</div>
                <div className="text-[11px] text-ink-3 truncate">
                  {p.department || p.email}
                  {p.zero_project && <span className="ml-1 text-amber-600 dark:text-amber-400">· no project</span>}
                </div>
              </div>
              {unresolved > 0 && !closed && (
                <Tooltip title={`${unresolved} provisional absent day(s) — still fixable`}>
                  <span className="flex-none text-[11px] font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/25 border border-red-200 dark:border-red-800 rounded-full px-1.5">
                    {unresolved}
                  </span>
                </Tooltip>
              )}
            </div>
          );
        },
      },
      ...days.map((d) => {
        const dayNum = d.date.slice(8).replace(/^0/, "");
        const off = d.kind !== "working";
        return {
          title: (
            <Tooltip title={d.holiday_name || undefined}>
              <div className={`text-center leading-tight ${off ? "opacity-40" : ""}`}>
                <div className="text-[11px] font-semibold">{dayNum}</div>
                <div className="text-[9px] font-normal">{d.weekday.slice(0, 2)}</div>
              </div>
            </Tooltip>
          ),
          key: d.date,
          width: 34,
          align: "center" as const,
          render: (_: unknown, p: GridPerson) => {
            const cell = p.cells[d.date];
            if (!cell) return <span className="text-ink-3">—</span>;
            const v = ATTENDANCE_GLYPH[cell.s] || { glyph: "?", label: cell.s, cls: "bg-surface-2 text-ink-3 border-line" };
            return (
              <Tooltip title={attendanceTooltip(cell, d) + (closed ? "" : " — click to review")}>
                <button
                  type="button"
                  disabled={closed}
                  onClick={() => !closed && setWorkbench({ person: p, day: d.date })}
                  className={`inline-flex h-6 w-6 items-center justify-center rounded border text-[11px] font-semibold ${v.cls} ${
                    cell.p ? "ring-1 ring-amber-400" : ""
                  } ${cell.d === "override" ? "ring-1 ring-sky-400" : ""} ${closed ? "cursor-default" : "cursor-pointer hover:shadow"}`}
                >
                  {v.glyph}
                </button>
              </Tooltip>
            );
          },
        };
      }),
    ];
  }, [grid?.days, closed]);

  const k = grid?.kpis;
  const statBtn = (active: boolean, tone: string) =>
    `inline-flex items-baseline gap-1 rounded-full px-2.5 py-0.5 border text-[12.5px] transition-colors ${
      active ? `${tone} font-semibold` : "border-transparent hover:border-line text-ink-2"
    }`;

  return (
    <div className="max-w-full mx-auto">
      {/* Sticky toolbar + stat strip — month and Close never scroll away */}
      <div className="sticky top-0 z-20 bg-surface-2/95 backdrop-blur border-b border-line px-4 md:px-6 pt-3 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={scope}
            onChange={(v) => setScope(v as "all" | "reports")}
            options={[
              { label: "Everyone", value: "all" },
              { label: "My reports", value: "reports" },
            ]}
          />
          <DatePicker
            picker="month"
            value={month}
            onChange={(d) => d && setMonth(d.startOf("month"))}
            allowClear={false}
          />
          <div className="flex-1" />
          <Can module="leaves" action="edit" minScope="team">
            {closed ? (
              <>
                <Button onClick={() => downloadAuthed(`/attendance-days/export?month=${monthIso}`, `attendance-${monthIso}.csv`)}>
                  CSV
                </Button>
                <Button onClick={confirmReopen}>Re-open</Button>
              </>
            ) : (
              <Button type="primary" onClick={confirmClose} disabled={month.endOf("month").isAfter(dayjs(), "day")}>
                Close month
              </Button>
            )}
          </Can>
        </div>
        {/* Stats are the filters: click provisional / no-project to focus the
            grid on exactly those people; click again to clear. */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-1">
          <button
            type="button"
            onClick={() => setView(view === "issues" ? "all" : "issues")}
            className={statBtn(view === "issues", "border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/25 text-red-700 dark:text-red-400")}
          >
            <b className="tabular-nums">{k?.provisional_absent ?? "—"}</b> provisional absents
          </button>
          <button
            type="button"
            onClick={() => setView(view === "zeroproj" ? "all" : "zeroproj")}
            className={statBtn(view === "zeroproj", "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400")}
          >
            <b className="tabular-nums">{k?.zero_project_users ?? "—"}</b> no project
          </button>
          <span className="inline-flex items-baseline gap-1 px-2.5 py-0.5 text-[12.5px] text-ink-2">
            <b className="tabular-nums">{k?.pending_leaves ?? "—"}</b> pending leaves
          </span>
          <span className="inline-flex items-baseline gap-1 px-2.5 py-0.5 text-[12.5px] text-ink-2">
            <b className="tabular-nums">{k?.encashment_liability_days ?? "—"}d</b> encashment liability
          </span>
          <span className="inline-flex items-baseline gap-1 px-2.5 py-0.5 text-[12.5px] text-ink-2">
            adoption <b className="tabular-nums">{k?.adoption_pct != null ? `${k.adoption_pct}%` : "—"}</b>
            {k && <span className="text-ink-3">({k.adoption_noted}/{k.adoption_owed})</span>}
          </span>
          {view !== "all" && (
            <button type="button" className="text-[12px] text-ink-3 underline px-1" onClick={() => setView("all")}>
              clear filter
            </button>
          )}
        </div>
      </div>

      <div className="p-4 md:p-6 pt-3">
        {closed && (
          <Alert
            type="success"
            showIcon
            className="mb-3"
            message={
              <span>
                {month.format("MMMM YYYY")} is closed — export v{closeState.data?.export_version}
                {closeState.data?.closed_at && <span className="text-ink-2"> · {dayjs(closeState.data.closed_at).format("MMM D, HH:mm")}</span>}
                <Tag className="ml-2">frozen</Tag>
              </span>
            }
            description="Late timesheet edits never rewrite this month — they ride the next export as carried adjustments. Re-open is possible until payroll runs on the 7th."
          />
        )}
        {!closed && closeState.data?.reopened_at && (
          <Alert type="warning" showIcon className="mb-3"
            message={`Re-opened: ${closeState.data.reopen_reason || ""}`}
            description="Closing again sends a superseding export." />
        )}

        {view === "zeroproj" && zeroProjectPeople.length > 0 && (
          <Alert
            type="warning"
            showIcon
            className="mb-3"
            message="These people can't write daily updates, so every working day derives absent."
            description="Assign each a project (Projects page) — attendance derives automatically from the next update."
          />
        )}

        {query.isLoading ? (
          <SkeletonRows rows={10} cols={8} />
        ) : !grid || people.length === 0 ? (
          <Empty description={view === "all"
            ? "No attendance derived for this month yet. The nightly job fills this in."
            : "Nothing matches this filter — clear it to see everyone."} />
        ) : (
          <div className="rounded-xl border border-line bg-surface overflow-hidden">
            <Table<GridPerson>
              size="small"
              rowKey="user_id"
              columns={columns}
              dataSource={people}
              pagination={false}
              scroll={{ x: "max-content" }}
            />
          </div>
        )}

        {(grid?.personnel?.length ?? 0) > 0 && (
          <div className="mt-4 rounded-xl border border-line bg-surface p-4">
            <div className="text-[13px] font-semibold text-ink mb-2">Joiners &amp; leavers this month — the accrual rule applied</div>
            <div className="space-y-1">
              {grid!.personnel!.map((p) => (
                <div key={`${p.user_id}-${p.event}`} className="flex flex-wrap items-baseline gap-2 text-[13px]">
                  <span className="font-medium text-ink">{p.name}</span>
                  <span className={p.event === "joined" ? "text-emerald-600 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}>{p.event}</span>
                  <span className="text-ink-3 tabular-nums">{p.date}</span>
                  <span className="text-ink-2">— {p.rule}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-ink-2">
          {Object.entries(ATTENDANCE_GLYPH).map(([key, v]) => (
            <span key={key} className="inline-flex items-center gap-1">
              <span className={`inline-flex h-5 w-5 items-center justify-center rounded border text-[10px] font-semibold ${v.cls}`}>
                {v.glyph}
              </span>
              {v.label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded border text-[10px] font-semibold bg-red-50 dark:bg-red-900/25 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800 ring-1 ring-amber-400">A</span>
            Provisional — still fixable
          </span>
        </div>
      </div>

      <WorkbenchModal
        target={workbench}
        onClose={() => setWorkbench(null)}
        onDone={() => { setWorkbench(null); refetch(); }}
      />
    </div>
  );
}

/** The cell workbench: evidence above action. The day's timelogs and any
 *  pending leave render BEFORE the override form — a state change with the
 *  timelog unseen is impossible by construction. */
function WorkbenchModal({ target, onClose, onDone }: {
  target: { person: GridPerson; day: string } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const detail = useQuery({
    queryKey: ["attendance-day-detail", target?.person.user_id, target?.day],
    queryFn: () => attendanceApi.dayDetail(target!.person.user_id, target!.day),
    enabled: !!target,
  });
  const cell = target ? target.person.cells[target.day] : undefined;
  const d = detail.data;


  return (
    <Modal
      open={!!target}
      centered
      width={560}
      title={target ? `${target.person.name} — ${dayjs(target.day).format("dddd, MMM D")}` : ""}
      okText="Override"
      onCancel={onClose}
      destroyOnHidden
      onOk={async () => {
        try {
          const v = await form.validateFields();
          const r = await attendanceApi.override({
            user_id: target!.person.user_id,
            day: target!.day,
            end_day: v.end_day ? (v.end_day as Dayjs).format("YYYY-MM-DD") : undefined,
            status: v.status,
            reason: v.reason.trim(),
          });
          message.success(r.days.length > 1 ? `Overridden — ${r.days.length} working days` : "Overridden");
          onDone();
        } catch (e) {
          const err = e as { errorFields?: unknown; message?: string };
          if (!err.errorFields) message.error(err.message || "Failed");
        }
      }}
    >
      {/* Evidence — what actually happened that day */}
      {detail.isLoading ? (
        <SkeletonRows rows={2} cols={3} />
      ) : (
        <div className="space-y-2 mb-3">
          <div className="rounded-lg border border-line bg-surface-2 p-3">
            <div className="text-[11px] uppercase tracking-wide text-ink-3 font-semibold mb-1">
              The day&apos;s timelog {d && d.entries.length > 0 && <span className="normal-case font-normal">· {d.total_hours}h total</span>}
            </div>
            {d && d.entries.length > 0 ? (
              d.entries.map((e, i) => (
                <div key={i} className="text-[13px] py-0.5">
                  <span className="text-ink-3">{e.project} · {e.hours}h</span>
                  <div className="text-ink whitespace-pre-wrap">{e.note || <i className="text-ink-3">no note</i>}</div>
                </div>
              ))
            ) : (
              <div className="text-[13px] text-ink-3">Nothing logged this day.</div>
            )}
          </div>
          {d?.pending_request && (
            <Alert
              type="info"
              showIcon
              message={
                <span className="text-[13px]">
                  Pending {d.pending_request.type}: {dayjs(d.pending_request.start_date).format("MMM D")}
                  {d.pending_request.end_date !== d.pending_request.start_date && <> – {dayjs(d.pending_request.end_date).format("MMM D")}</>}
                  {" "}({d.pending_request.total_days}d{d.pending_request.half_day ? ", half-day" : ""})
                  {d.pending_request.note && <span className="text-ink-2"> — “{d.pending_request.note}”</span>}
                </span>
              }
              action={
                <Button size="small" type="primary" ghost href="/admin/approvals">
                  Decide in Review
                </Button>
              }
            />
          )}
          {d?.verdict?.override_reason && (
            <div className="text-[12px] text-sky-700 dark:text-sky-400">
              Previously overridden: “{d.verdict.override_reason}”
            </div>
          )}
        </div>
      )}

      {/* Action — only after the evidence */}
      <Form form={form} layout="vertical" preserve={false} initialValues={{ status: cell?.s }}>
        <Form.Item name="status" label="Verdict" rules={[{ required: true }]}>
          <Select options={["present", "half_day", "leave_paid", "leave_unpaid", "absent"].map((v) => ({
            value: v, label: ATTENDANCE_GLYPH[v]?.label || v,
          }))} />
        </Form.Item>
        <Form.Item
          name="end_day"
          label="Also apply through (optional)"
          extra="Same verdict and reason for each working day up to this date — weekends and holidays are skipped."
        >
          <DatePicker
            className="w-full"
            minDate={target ? dayjs(target.day).add(1, "day") : undefined}
            maxDate={target ? dayjs(target.day).endOf("month") : undefined}
          />
        </Form.Item>
        <Form.Item name="reason" label="Reason" rules={[{ required: true, whitespace: true, message: "Required — the trail depends on it" }]}>
          <Input.TextArea rows={2} placeholder="Why the derived verdict is wrong" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
