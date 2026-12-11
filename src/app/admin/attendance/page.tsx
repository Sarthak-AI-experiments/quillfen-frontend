"use client";

/** Employee leave dashboard: balances, my requests, apply form. Mobile-friendly. */
import { useMemo, useState } from "react";
import { Popover,
  App, Button, Card, Empty, Input, Progress, Spin, Tabs, Tag, Timeline, Tooltip,
} from "antd";
import { LeftOutlined, RightOutlined,
  PlusOutlined, CalendarOutlined,
  InfoCircleOutlined, DownOutlined, UpOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import dayjs, { Dayjs } from "dayjs";
import { api } from "@/lib/api";
import { useRequirePermission, Can } from "@/lib/permissions";
import { leaveApi } from "@/lib/leave";
import { attendanceApi, attendanceTooltip, ATTENDANCE_GLYPH } from "@/lib/attendance";
import { ApplyLeaveModal } from "@/components/leave/ApplyLeaveModal";
import { startTour } from "@/lib/tours";
import { attendanceEmployeeTour } from "@/lib/tours/attendance-employee";
import type { LeaveBalance, LeaveRequest, LeaveType, LeaveRequestStep } from "@/lib/types";
import { Loading, ProgressBar, StatusChip, SkeletonRows, PAGE_SHELL, HUB_TABS } from "@/components/ui";
import { LeavePageHeader } from "@/components/leave/LeavePageHeader";

const STATUS_COLORS: Record<string, string> = {
  pending: "gold",
  approved: "green",
  rejected: "red",
  cancelled: "default",
  withdrawn: "default",
};

export default function AttendancePage() {
  useRequirePermission("leaves", "view");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname() || "/admin/attendance";
  const year = new Date().getFullYear();
  const [applyOpen, setApplyOpen] = useState(false);
  const [search, setSearch] = useState("");

  const { data: types } = useQuery({
    queryKey: ["leave-types"],
    queryFn: () => leaveApi.listTypes(),
  });
  const { data: balances } = useQuery({
    queryKey: ["my-balances", year],
    queryFn: () => leaveApi.myBalances(year),
  });
  const { data: requests, isLoading } = useQuery({
    queryKey: ["my-requests"],
    queryFn: () => leaveApi.list({ user_id: "me", limit: 100 }),
  });

  const typeById = useMemo(() => {
    const m = new Map<string, LeaveType>();
    (types || []).forEach((t) => m.set(t.id, t));
    return m;
  }, [types]);

  function refetchAll() {
    qc.invalidateQueries({ queryKey: ["my-requests"] });
    qc.invalidateQueries({ queryKey: ["my-balances", year] });
  }

  async function withdraw(r: LeaveRequest) {
    try {
      await leaveApi.withdraw(r.id);
      message.success("Withdrawn");
      refetchAll();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  return (
    <div>
      <div className={PAGE_SHELL}>
        <div className="flex items-center justify-end gap-2 mb-3">
          <Tooltip title="Show walkthrough">
            <button
              type="button"
              onClick={() => startTour(attendanceEmployeeTour, {
                pathname,
                push: (h) => router.push(h),
              })}
              className="text-ink-3 hover:text-blue-500 transition-colors"
              aria-label="Show walkthrough"
            >
              <InfoCircleOutlined style={{ fontSize: 16 }} />
            </button>
          </Tooltip>
          <Can module="leaves" action="create">
            <Button data-tour="attendance-apply" icon={<PlusOutlined />} onClick={() => setApplyOpen(true)}>
              Apply for leave
            </Button>
          </Can>
        </div>


      {/* Balances: one card per type with a quota; types without a quota (unpaid, WFH, comp-off)
          collapse into one quiet line — "0 / 0 days" told nobody anything (audit 2026-09-19). */}
      {(() => {
        const rows = (balances || []).map((b) => ({ b, t: typeById.get(b.leave_type_id) })).filter((x) => !!x.t) as { b: LeaveBalance; t: LeaveType }[];
        const withQuota = rows.filter(({ t, b }) => (t.default_annual_quota || 0) > 0 || b.entitled + b.carried_forward > 0);
        const without = rows.filter((x) => !withQuota.includes(x));
        return (
          <>
            <div data-tour="attendance-balances" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 mb-3">
              {withQuota.map(({ b, t }) => {
                const accrued = b.entitled + b.carried_forward;
                const accrues = t.accrual !== "upfront" && (t.default_annual_quota || 0) > 0;
                const total = accrues ? t.default_annual_quota + b.carried_forward : accrued;
                const perMonth = t.accrual === "monthly" ? t.default_annual_quota / 12 : t.accrual === "quarterly" ? t.default_annual_quota / 4 : 0;
                const usedPct = accrued > 0 ? Math.min(100, Math.round((b.used / accrued) * 100)) : 0;
                return (
                  <div key={b.id} className="relative overflow-hidden rounded-xl border border-line bg-surface p-4 hover:shadow-sm transition">
                    <div className="absolute top-0 left-0 right-0 h-1" style={{ background: t.color || "rgb(var(--color-text-faint))" }} />
                    <div className="flex items-center justify-between mb-2">
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink truncate"><span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: t.color || "rgb(var(--color-text-faint))" }} />{t.name}</span>
                      {b.pending > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400 font-medium whitespace-nowrap">{b.pending} pending</span>}
                    </div>
                    <div className="flex items-baseline gap-1"><span className="text-3xl font-bold text-ink tabular-nums">{b.available}</span><span className="text-xs text-ink-2">of {total} days left</span></div>
                    <ProgressBar className="!mt-2" pct={usedPct} tone={usedPct >= 90 ? "critical" : usedPct >= 70 ? "attention" : "complete"} ariaLabel={`${t.name} used`} />
                    <div className="mt-1 text-[11px] text-ink-3">used {b.used}{accrues && <> · {accrued} accrued so far{perMonth > 0 && ` · ${perMonth % 1 === 0 ? perMonth : perMonth.toFixed(1)} a ${t.accrual === "monthly" ? "month" : "quarter"}`}</>}</div>
                  </div>
                );
              })}
              {rows.length === 0 && <Card size="small" className="col-span-full"><Empty description="No leave types configured yet." image={Empty.PRESENTED_IMAGE_SIMPLE} /></Card>}
            </div>
            {without.length > 0 && (
              <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-2">
                <span className="text-ink-3">Also available:</span>
                {without.map(({ b, t }) => <span key={b.id} className="inline-flex items-center gap-1.5"><span className="inline-block w-2 h-2 rounded-full" style={{ background: t.color || "rgb(var(--color-text-faint))" }} />{t.name}<span className="text-ink-3"> · {t.kind === "wfh" ? "no limit" : t.kind === "comp_off" ? "earned, not granted" : "no quota"}{b.used ? ` · used ${b.used}` : ""}</span></span>)}
              </div>
            )}
          </>
        );
      })()}

      {/* My month — derived attendance strip (read-only) */}
      <MyMonthStrip />

      <LeavePageHeader
        search={search}
        searchPlaceholder="Search my requests — type / status / dates / note"
        onSearchChange={setSearch}
      />
      <div data-tour="attendance-requests">
        <Tabs className={HUB_TABS}
          items={[
            {
              key: "requests",
              label: "My Requests",
              children: (
                <RequestList
                  requests={(() => {
                    const sq = search.trim().toLowerCase();
                    if (!sq) return requests || [];
                    return (requests || []).filter((r) => {
                      const tName = typeById.get(r.leave_type_id)?.name?.toLowerCase() ?? "";
                      return (
                        tName.includes(sq) ||
                        (r.note ?? "").toLowerCase().includes(sq) ||
                        r.status.toLowerCase().includes(sq) ||
                        r.start_date.includes(sq) ||
                        r.end_date.includes(sq)
                      );
                    });
                  })()}
                  loading={isLoading}
                  typeById={typeById}
                  onWithdraw={withdraw}
                  onChanged={refetchAll}
                />
              ),
            },
            {
              key: "statement",
              label: "Statement",
              children: <LedgerStatement year={year} />,
            },
          ]}
        />
      </div>

      <ApplyLeaveModal
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        onApplied={() => { setApplyOpen(false); refetchAll(); }}
       
      />
      </div>
    </div>
  );
}

function RequestList({
  requests, loading, typeById, onWithdraw, onChanged,
}: {
  requests: LeaveRequest[];
  loading: boolean;
  typeById: Map<string, LeaveType>;
  onWithdraw: (r: LeaveRequest) => void;
  onChanged: () => void;
}) {
  if (loading) return <SkeletonRows rows={5} cols={4} />;
  if (!requests.length) return <Empty description="No leave history yet." />;
  return (
    <div className="space-y-2">
      {requests.map((r) => (
        <RequestRow
          key={r.id}
          request={r}
          type={typeById.get(r.leave_type_id)}
          onWithdraw={onWithdraw}
          onChanged={onChanged}
        />
      ))}
    </div>
  );
}

const STEP_LABELS: Record<string, string> = {
  applied: "Applied",
  l1_approved: "L1 approved",
  l1_rejected: "L1 rejected",
  clarification_requested: "Clarification requested",
  applicant_replied: "You replied",
  note_added: "Note added",
  cancelled: "Cancelled",
  withdrawn: "Withdrawn",
};

function RequestRow({
  request: r, type: t, onWithdraw, onChanged,
}: {
  request: LeaveRequest;
  type: LeaveType | undefined;
  onWithdraw: (r: LeaveRequest) => void;
  onChanged: () => void;
}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  // Pending requests always pre-fetch steps so we can detect an unanswered
  // clarification and surface a banner without the user opening Details.
  const { data: steps } = useQuery({
    queryKey: ["my-request-steps", r.id],
    queryFn: () => leaveApi.steps(r.id),
    enabled: expanded || r.status === "pending",
  });

  const lastClarificationAt = useMemo(() => {
    const c = (steps || []).filter((s) => s.step === "clarification_requested").pop();
    if (!c) return null;
    const reply = (steps || []).filter(
      (s) => s.step === "applicant_replied" && dayjs(s.created_at).isAfter(dayjs(c.created_at)),
    );
    return reply.length ? null : c;
  }, [steps]);

  async function submitReply() {
    if (!reply.trim()) return;
    setBusy(true);
    try {
      await leaveApi.reply(r.id, reply.trim());
      setReply("");
      message.success("Reply sent");
      qc.invalidateQueries({ queryKey: ["my-request-steps", r.id] });
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3 hover:shadow-sm transition">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white"
              style={{ background: t?.color || "#6366f1" }}
            >
              {t?.code || "?"}
            </span>
            <StatusChip status={r.status} domain="leave" />
            
          </div>
          <div className="text-sm">
            <CalendarOutlined className="mr-1 text-ink-3" />
            {dayjs(r.start_date).format("MMM D")} – {dayjs(r.end_date).format("MMM D, YYYY")}
            {r.half_day && <span className="ml-1 text-ink-2">(half-day)</span>}
            <span className="ml-2 text-ink-2">{r.total_days} day(s)</span>
          </div>
          {r.note && <div className="text-sm text-ink-2 mt-1">"{r.note}"</div>}
          {(r.attachments || []).length > 0 && (
            <div className="text-xs text-ink-2 mt-1 flex flex-wrap gap-x-3">
              {r.attachments.map((a, i) => <a key={i} className="text-indigo-600 dark:text-indigo-400 hover:underline" href="#" onClick={async (e) => { e.preventDefault(); const { url } = await leaveApi.attachmentUrl(r.id, i); window.open(url, "_blank", "noopener"); }}>{a.filename}</a>)}
            </div>
          )}
        </div>
        <div className="flex gap-2 items-center">
          {(r.status === "pending" || r.status === "approved") && (
            <Button size="small" onClick={() => onWithdraw(r)}>
              {r.status === "pending" ? "Withdraw" : "Cancel"}
            </Button>
          )}
          <Button
            size="small"
            type="text"
            icon={expanded ? <UpOutlined /> : <DownOutlined />}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "Hide" : "Details"}
          </Button>
        </div>
      </div>

      {lastClarificationAt && !expanded && (
        <div className="mt-2 rounded border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/25 px-3 py-2 text-sm">
          <span className="font-medium text-amber-800 dark:text-amber-200">Clarification needed:</span>{" "}
          <span className="text-amber-900 dark:text-amber-200">{lastClarificationAt.note || "Your approver needs more info."}</span>
          <Button type="link" size="small" className="!px-1" onClick={() => setExpanded(true)}>
            Reply
          </Button>
        </div>
      )}

      {expanded && (
        <div className="mt-3 border-t pt-3">
          <div className="text-xs text-ink-2 mb-2">Timeline</div>
          <div className="max-h-60 overflow-y-auto rounded border bg-surface-2 p-3">
            {!steps ? <SkeletonRows rows={2} cols={2} /> : steps.length === 0 ? (
              <div className="text-sm text-ink-3">No activity yet.</div>
            ) : (
              <Timeline
                className="!mb-0"
                items={steps.map((s: LeaveRequestStep) => ({
                  key: s.id,
                  children: (
                    <div className="text-sm">
                      <span className="font-medium">{STEP_LABELS[s.step] || s.step}</span>
                      <span className="text-ink-2 ml-2">{dayjs(s.created_at).format("MMM D, HH:mm")}</span>
                      {s.note && <div className="text-ink whitespace-pre-wrap">{s.note}</div>}
                    </div>
                  ),
                }))}
              />
            )}
          </div>

          {r.status === "pending" && (
            <div className="mt-3">
              <div className="text-xs text-ink-2 mb-1">Reply to your approver</div>
              <Input.TextArea
                rows={2}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder={lastClarificationAt ? "Answer the clarification…" : "Add a note for your approver"}
              />
              <div className="mt-2 flex justify-end">
                <Button type="primary" size="small" loading={busy} disabled={!reply.trim()} onClick={submitReply}>
                  Send reply
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Read-only strip of this month's derived attendance verdicts. */
function MyMonthStrip() {
  const [month, setMonth] = useState<Dayjs>(dayjs().startOf("month"));
  const monthIso = month.format("YYYY-MM");
  const isCurrent = monthIso === dayjs().format("YYYY-MM");
  const { data, isLoading } = useQuery({ queryKey: ["my-attendance", monthIso], queryFn: () => attendanceApi.myMonth(monthIso) });
  const cells = data?.cells || {};
  const hasCells = Object.keys(cells).length > 0;
  const untracked = hasCells && Object.values(cells).every((c) => ["not_tracked", "weekend", "holiday"].includes(c.s));
  const header = (
    <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
      <div className="flex items-center gap-1">
        <Button size="small" type="text" icon={<LeftOutlined />} onClick={() => setMonth((m) => m.subtract(1, "month"))} aria-label="Previous month" />
        <div className="text-[13px] font-semibold text-ink min-w-[140px] text-center">{isCurrent ? "This month — " : ""}{month.format("MMMM YYYY")}</div>
        <Button size="small" type="text" icon={<RightOutlined />} disabled={isCurrent} onClick={() => setMonth((m) => m.add(1, "month"))} aria-label="Next month" />
      </div>
      <div className="text-[11px] text-ink-3">Derived nightly from your daily updates, approved leave and the holiday calendar · tap a day to see why</div>
    </div>
  );
  return (
    <div className="mb-6 rounded-xl border border-line bg-surface p-4">
      {header}
      {isLoading ? <Loading className="!py-4" /> : !data || !hasCells ? (
        <div className="text-[12.5px] text-ink-3 py-2">Nothing derived for {month.format("MMMM")} yet — the nightly job fills this in after the first working day.</div>
      ) : untracked ? (
        <div className="text-[12.5px] text-ink-2 py-2">Attendance is not tracked for your role, so nothing is expected here. Leave still works as usual.</div>
      ) : (
        <>
          <PayrollPreviewLine data={data} />
          <div className="flex flex-wrap gap-1">
            {data.days.map((d) => {
              const cell = cells[d.date];
              const dayNum = d.date.slice(8).replace(/^0/, "");
              if (!cell) return <span key={d.date} className="inline-flex h-7 w-7 items-center justify-center rounded border border-dashed border-line text-[10px] text-ink-3">{dayNum}</span>;
              const v = ATTENDANCE_GLYPH[cell.s] || { glyph: "?", label: cell.s, cls: "bg-surface-2 text-ink-3 border-line" };
              const fixable = cell.p && cell.s === "absent";
              const chip = <button type="button" className={`inline-flex h-7 w-7 items-center justify-center rounded border text-[11px] font-semibold ${v.cls} ${cell.p ? "ring-1 ring-amber-400" : ""}`} aria-label={`${dayNum} ${d.weekday}: ${v.label}`}>{v.glyph}</button>;
              return (
                <Popover key={d.date} trigger="click" content={
                  <div className="max-w-[240px] text-[12.5px]">
                    <div className="font-medium text-ink">{dayjs(d.date).format("ddd D MMM")}</div>
                    <div className="text-ink-2 mt-0.5">{attendanceTooltip(cell, d)}</div>
                    {fixable && <a href={`/admin/timesheets?date=${d.date}&view=today`} className="inline-block mt-2 text-indigo-600 dark:text-indigo-400 hover:underline">Write the update for this day →</a>}
                  </div>
                }>{chip}</Popover>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-3 text-[11px] text-ink-3 mt-2">{["present", "half_day", "leave_paid", "leave_unpaid", "holiday", "absent"].map((k) => <span key={k} className="inline-flex items-center gap-1"><i className={`inline-block w-2.5 h-2.5 rounded-sm border ${ATTENDANCE_GLYPH[k].cls}`} />{ATTENDANCE_GLYPH[k].label}</span>)}<span>ring = still fixable</span></div>
        </>
      )}
    </div>
  );
}

/** Balance as events: every grant and consumption, with a running balance —
 *  "why is my balance 3 and not 4" answered without a mail to HR. */
function LedgerStatement({ year }: { year: number }) {
  const { data, isLoading } = useQuery({
    queryKey: ["my-ledger", year],
    queryFn: () => leaveApi.myLedger(year),
  });
  if (isLoading) return <SkeletonRows rows={6} cols={4} />;
  const entries = data?.entries || [];
  if (entries.length === 0) {
    return <Empty description="No ledger events yet — the first monthly grant starts the statement." image={Empty.PRESENTED_IMAGE_SIMPLE} />;
  }
  const KIND_TONE: Record<string, string> = {
    accrual: "text-emerald-700 dark:text-emerald-400", consumption: "text-ink",
    adjustment: "text-sky-700 dark:text-sky-400", reversal: "text-emerald-700 dark:text-emerald-400", encashment: "text-violet-700 dark:text-violet-400",
  };
  return (
    <div className="rounded-xl border border-line bg-surface overflow-hidden">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wide text-ink-3 border-b border-line">
            <th className="px-4 py-2">Date</th>
            <th className="px-4 py-2">Event</th>
            <th className="px-4 py-2 text-right">Days</th>
            <th className="px-4 py-2 text-right">Balance</th>
            <th className="px-4 py-2">Note</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id} className="border-b border-line last:border-0">
              <td className="px-4 py-2 whitespace-nowrap text-ink-2">{dayjs(e.date).format("MMM D")}</td>
              <td className={`px-4 py-2 capitalize font-medium ${KIND_TONE[e.kind] || ""}`}>{e.kind}</td>
              <td className={`px-4 py-2 text-right tabular-nums font-medium ${e.days >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-ink"}`}>
                {e.days >= 0 ? "+" : ""}{e.days}
              </td>
              <td className="px-4 py-2 text-right tabular-nums">{e.balance}</td>
              <td className="px-4 py-2 text-ink-2">{e.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="px-4 py-2 text-[12px] text-ink-2 bg-surface-2 border-t border-line">
        Balance <b className="tabular-nums text-ink">{data?.balance}</b> — unused days accumulate and pay out in the January payroll.
      </div>
    </div>
  );
}

/** What payroll will see about me this month, before it's final — the
 *  highest-trust line in the module: disputes die here, not on payday. */
function PayrollPreviewLine({ data }: { data: { days: { date: string; kind: string }[]; cells: Record<string, { s: string; p: boolean }> } }) {
  const c = { present: 0, half: 0, paid: 0, unpaid: 0, absent: 0, provisional: 0 };
  for (const d of data.days) {
    const cell = data.cells[d.date];
    if (!cell) continue;
    if (cell.s === "present") c.present += 1;
    else if (cell.s === "half_day") { c.half += 1; c.present += 0.5; }
    else if (cell.s === "leave_paid") c.paid += 1;
    else if (cell.s === "leave_unpaid") c.unpaid += 1;
    else if (cell.s === "absent") { c.absent += 1; if (cell.p) c.provisional += 1; }
  }
  const working = data.days.filter((d) => d.kind === "working").length;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-2">
      <span className="font-medium text-ink">Payroll preview:</span>
      <span>{c.present}/{working} present</span>
      {c.half > 0 && <span>{c.half} half</span>}
      {c.paid > 0 && <span>{c.paid} paid leave</span>}
      {c.unpaid > 0 && <span className="text-violet-600 dark:text-violet-400">{c.unpaid} unpaid</span>}
      {c.absent > 0 && (
        <span className={c.provisional ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400"}>
          {c.absent} absent{c.provisional ? ` (${c.provisional} still fixable)` : ""}
        </span>
      )}
      <span className="text-ink-3">·</span>
      <span>updates through yesterday, final at month-close</span>
    </div>
  );
}
