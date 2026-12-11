"use client";

/** Review — the ONE place leave is decided (audit 2026-09-19). Leave rows carry
 *  the reason, a required reason on reject, Clarify, and bulk approve/reject.
 *  Timesheet rows show the week as day credits and notes (hours have been
 *  zero since daily-first) and open Team Timesheets to review. Rows stack on
 *  a phone: title, then evidence, then actions — nothing off-screen. */
import { useState } from "react";
import { PAGE_SHELL, Loading } from "@/components/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Checkbox, Empty, Input, Segmented, Tooltip } from "antd";
import { ScheduleOutlined, ClockCircleOutlined, CheckOutlined, CloseOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import { useRequirePermission } from "@/lib/permissions";
import { approvalsApi, type ApprovalItem } from "@/lib/rm";
import { leaveApi } from "@/lib/leave";
import dayjs from "dayjs";

const waiting = (iso: string) => { const h = Math.max(0, dayjs().diff(dayjs(iso), "hour")); return h < 24 ? `${h} h` : `${Math.round(h / 24)} d`; };
const KIND_ICON: Record<string, { icon: React.ReactNode; cls: string }> = {
  leave: { icon: <ScheduleOutlined />, cls: "bg-emerald-50 dark:bg-emerald-900/25 text-emerald-600 dark:text-emerald-400" },
  timesheet: { icon: <ClockCircleOutlined />, cls: "bg-indigo-50 dark:bg-indigo-900/25 text-indigo-600 dark:text-indigo-400" },
};

function promptNote(modal: ReturnType<typeof App.useApp>["modal"], title: string, hint: string, required: boolean): Promise<string | undefined> {
  return new Promise((resolve) => {
    let value = "";
    modal.confirm({
      title, okText: required ? "Send" : "Send",
      content: <div><Input.TextArea rows={3} autoFocus onChange={(e) => { value = e.target.value; }} placeholder={hint} /><div className="text-[11px] text-ink-3 mt-1">{required ? "A reason is required — the employee reads it." : "The employee gets this as a question and can reply from My Leave."}</div></div>,
      onOk: () => { if (required && !value.trim()) return Promise.reject(); resolve(value.trim()); },
      onCancel: () => resolve(undefined),
    });
  });
}

export default function ApprovalsPage() {
  useRequirePermission("leaves", "view", "team");
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<"all" | "leave" | "timesheet">("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [q, setQ] = useState("");

  const { data, isLoading } = useQuery({ queryKey: ["rm-approvals"], queryFn: () => approvalsApi.list() });
  const items = data?.items ?? [];
  const list = (filter === "all" ? items : items.filter((i) => i.kind === filter)).filter((i) => !q.trim() || `${i.who || ""} ${i.title} ${i.detail}`.toLowerCase().includes(q.trim().toLowerCase()));
  const leaveIds = list.filter((i) => i.kind === "leave").map((i) => i.id);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["rm-approvals"] }); qc.invalidateQueries({ queryKey: ["pending-approvals"] }); qc.invalidateQueries({ queryKey: ["team-overview"] }); qc.invalidateQueries({ queryKey: ["calendar-events"] }); };

  async function decide(item: ApprovalItem, action: "approve" | "reject" | "request_clarification") {
    let note: string | undefined;
    if (action === "reject") { note = await promptNote(modal, `Reject ${item.who || "this request"}'s leave?`, "Why it cannot be approved", true); if (note === undefined) return; }
    if (action === "request_clarification") { note = await promptNote(modal, `Ask ${item.who || "the applicant"} a question`, "What do you need to know before deciding?", true); if (note === undefined) return; }
    setBusy(item.id);
    try {
      await leaveApi.decide(item.id, { action, note });
      message.success(action === "approve" ? "Approved" : action === "reject" ? "Rejected — the employee has the reason" : "Question sent");
      setSelected((s) => s.filter((x) => x !== item.id)); refresh();
    } catch (e) { message.error((e as Error).message || "Could not complete the decision"); }
    finally { setBusy(null); }
  }
  async function bulk(action: "approve" | "reject") {
    if (!selected.length) return;
    let note: string | undefined;
    if (action === "reject") { note = await promptNote(modal, `Reject ${selected.length} requests?`, "One reason, shared with everyone selected", true); if (note === undefined) return; }
    setBusy("bulk");
    try { const r = await leaveApi.bulkDecide({ request_ids: selected, action, note }); message.success(`${r.updated} ${action === "approve" ? "approved" : "rejected"}${r.skipped.length ? ` · ${r.skipped.length} skipped` : ""}`); setSelected([]); refresh(); }
    catch (e) { message.error((e as Error).message); }
    finally { setBusy(null); }
  }

  const chips = [["all", `All ${items.length}`], ["leave", `Leave ${data?.leave_count ?? 0}`], ["timesheet", `Timesheets ${data?.timesheet_count ?? 0}`]] as const;

  return (
    <div className={PAGE_SHELL}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented value={filter} onChange={(v) => setFilter(v as typeof filter)} options={chips.map(([value, label]) => ({ value, label }))} />
        <Input allowClear size="small" placeholder="Search by name" className="!w-[200px]" value={q} onChange={(e) => setQ(e.target.value)} />
        {leaveIds.length > 1 && (
          <label className="ml-1 inline-flex items-center gap-2 text-[12.5px] text-ink-2 cursor-pointer">
            <Checkbox checked={selected.length === leaveIds.length} indeterminate={selected.length > 0 && selected.length < leaveIds.length} onChange={(e) => setSelected(e.target.checked ? leaveIds : [])} />
            Select all leave
          </label>
        )}
        {selected.length > 0 && (
          <div className="flex items-center gap-2 rounded-md border border-indigo-500/30 bg-indigo-500/5 px-2 py-1 text-[12.5px]">
            <span className="font-medium">{selected.length} selected</span>
            <Button size="small" type="primary" icon={<CheckOutlined />} loading={busy === "bulk"} onClick={() => bulk("approve")}>Approve all</Button>
            <Button size="small" danger icon={<CloseOutlined />} disabled={busy === "bulk"} onClick={() => bulk("reject")}>Reject all</Button>
            <Button size="small" type="text" onClick={() => setSelected([])}>Clear</Button>
          </div>
        )}
      </div>

      <div className="rounded-md border border-line bg-surface">
        {isLoading ? <Loading /> : list.length ? list.map((a) => {
          const ic = KIND_ICON[a.kind] || KIND_ICON.leave;
          const isLeave = a.kind === "leave";
          return (
            <div key={`${a.kind}-${a.id}`} className="flex flex-wrap md:flex-nowrap items-start md:items-center gap-3 px-3 py-3 border-b border-line last:border-0">
              {isLeave ? <Checkbox className="mt-2 md:mt-0" checked={selected.includes(a.id)} onChange={(e) => setSelected((s) => e.target.checked ? [...s, a.id] : s.filter((x) => x !== a.id))} /> : <span className="w-4" />}
              <div className={`w-9 h-9 rounded-lg grid place-items-center text-base flex-none ${ic.cls}`}>{ic.icon}</div>
              <div className="min-w-0 flex-1 md:flex-none md:w-[24rem]">
                <div className="text-[13px] font-semibold truncate">{a.title}</div>
                <div className="text-xs text-ink-2 truncate">{a.detail}{a.created_at ? <span className="text-ink-3"> · waiting {waiting(a.created_at)}</span> : null}</div>
                {isLeave && a.note && <div className="text-[12px] text-ink-2 mt-0.5 line-clamp-2">“{a.note}”</div>}
              </div>
              {/* evidence: the week as day credits and notes — hours are not a thing since daily-first */}
              {!isLeave && (
                <div className="basis-full md:basis-auto md:flex-1 flex items-center gap-1.5 overflow-x-auto order-3 md:order-none">
                  {(a.days || []).map((d) => {
                    const weekend = d.weekday === "Sat" || d.weekday === "Sun";
                    const credit = d.day_type === "full" ? "1" : d.day_type === "half" ? "½" : "";
                    const empty = !d.noted && !credit;
                    return (
                      <Tooltip key={d.date} title={`${d.weekday}: ${credit ? (d.day_type === "half" ? "half day" : "full day") : "no day credit"}${d.noted ? " · update written" : " · no update"}`}>
                        <div className={`flex-none rounded-md border px-1.5 py-0.5 text-center min-w-[44px] ${weekend && empty ? "border-line bg-surface-2/60 text-ink-3" : d.noted ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-900/25 text-emerald-800 dark:text-emerald-200" : "border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400"}`}>
                          <div className="text-[9px] uppercase leading-tight">{d.weekday.slice(0, 2)}</div>
                          <div className="text-[11px] font-semibold tabular-nums leading-tight">{empty ? "·" : credit || "✓"}</div>
                        </div>
                      </Tooltip>
                    );
                  })}
                </div>
              )}
              <div className="flex gap-2 flex-none basis-full md:basis-auto order-4 md:order-none md:ml-auto justify-end">
                {!isLeave ? (
                  <Button size="small" type="primary" ghost href={`/admin/timesheets/team?open=${a.id}`}>Review week</Button>
                ) : (
                  <>
                    <Tooltip title="Ask a question before deciding"><Button size="small" icon={<QuestionCircleOutlined />} disabled={busy === a.id} onClick={() => decide(a, "request_clarification")}>Clarify</Button></Tooltip>
                    <Button size="small" danger disabled={busy === a.id} onClick={() => decide(a, "reject")}>Reject</Button>
                    <Button size="small" type="primary" loading={busy === a.id} onClick={() => decide(a, "approve")}>Approve</Button>
                  </>
                )}
              </div>
            </div>
          );
        }) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} className="!py-8"
            description={<span>Nothing waiting on you.<span className="block text-xs text-ink-3 mt-1">Leave requests and submitted timesheets land here for a decision.</span></span>} />
        )}
      </div>
      <div className="mt-2 text-[11.5px] text-ink-3">Rejecting and clarifying always send your words to the employee. Team Leave shows the overview and calendar; decisions happen here.</div>
    </div>
  );
}
