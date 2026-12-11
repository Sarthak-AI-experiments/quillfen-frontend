"use client";
/**
 * One monthly work report (?id=). Same page for the employee (review, refresh,
 * submit) and the approver (approve / reject with feedback). Everything shown
 * is the stored snapshot; "Refresh from modules" rebuilds it while the report
 * is still with the employee. Each section links to the module it came from.
 */
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Collapse, Dropdown, Table, Timeline, Tooltip } from "antd";
import {
  ArrowLeftOutlined, CheckCircleFilled, DownloadOutlined, ExportOutlined, InfoCircleOutlined, MinusCircleOutlined,
  ReloadOutlined, SendOutlined, ThunderboltOutlined, UndoOutlined, WarningFilled,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { usePermissions, useRequirePermission } from "@/lib/permissions";
import { workReportsApi, type WRData, type WRDetail } from "@/lib/workReports";
import { StatusChip, PAGE_SHELL, SkeletonRows } from "@/components/ui";
import { DecideButtons, ReportStatus, monthLabel, promptNote } from "@/components/workReports/shared";
import { AddedTag, ManualActivities } from "@/components/workReports/ManualActivities";

const d = (s?: string | null, f = "D MMM YYYY") => (s ? dayjs(s).format(f) : "—");
const dt = (s?: string | null) => (s ? dayjs(s).format("D MMM YYYY, HH:mm") : "—");
const EVENT_WORD: Record<string, string> = {
  generated: "Generated", refreshed: "Refreshed from modules", submitted: "Submitted for approval", resubmitted: "Resubmitted",
  approved: "Approved", rejected: "Rejected", reopened: "Reopened",
  activity_added: "Activity added", activity_edited: "Activity edited", activity_deleted: "Activity deleted",
  summarized: "Month summarised with AI",
};
const EVENT_COLOR: Record<string, string> = { approved: "green", rejected: "red", submitted: "blue", resubmitted: "blue", reopened: "orange" };
const CATEGORY: Record<string, [string, "success" | "info" | "warning" | "neutral"]> = {
  completed: ["Completed", "success"], in_progress: ["In progress", "info"], pending: ["Pending", "warning"], cancelled: ["Cancelled", "neutral"],
};

export default function WorkReportPage() {
  return <Suspense fallback={<div className={PAGE_SHELL}><SkeletonRows rows={8} cols={4} /></div>}><Inner /></Suspense>;
}

function Inner() {
  useRequirePermission("work_reports", "view");
  const id = useSearchParams()?.get("id") ?? "";
  const router = useRouter();
  const qc = useQueryClient();
  const { message, modal } = App.useApp();
  const { can } = usePermissions();
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["work-report", id], queryFn: () => workReportsApi.get(id), enabled: !!id, retry: false });
  const r = q.data;
  const back = can("work_reports", "view", "team") && !r?.is_owner ? `/admin/work-reports?month=${r?.month ?? ""}` : "/admin/work-reports/mine";
  useEffect(() => { if (q.error) message.error((q.error as Error).message); }, [q.error, message]);

  const apply = (next: WRDetail) => { qc.setQueryData(["work-report", id], next); qc.invalidateQueries({ queryKey: ["work-reports"] }); };
  const run = async (key: string, fn: () => Promise<WRDetail>, ok: string) => {
    setBusy(key);
    try { apply(await fn()); message.success(ok); } catch (e) { message.error((e as Error).message); } finally { setBusy(null); }
  };
  const submit = async () => {
    const note = await promptNote(modal, r!.status === "rejected" ? "Resubmit your report" : "Submit your report for approval",
      "Anything missing or incorrect that the modules don't show? (optional)", false, r!.status === "rejected" ? "Resubmit" : "Submit");
    if (note === undefined) return;
    run("submit", () => workReportsApi.submit(id, note || undefined), "Submitted — your approver has been notified");
  };
  const reopen = async () => {
    const note = await promptNote(modal, "Reopen this approved report?", "Why? This is logged on the report's history.", true, "Reopen");
    if (note) run("reopen", () => workReportsApi.reopen(id, note), "Reopened — it can be refreshed and resubmitted");
  };
  const summarizeMonth = async () => {
    setBusy("summarize");
    try { apply(await workReportsApi.summarizeMonth(id)); message.success("Month summarised"); }
    catch (e) { message.error((e as Error).message); } finally { setBusy(null); }
  };
  const download = (format: "xlsx" | "pdf") => workReportsApi.download(id, format, r!.name, r!.month).catch((e) => message.error(e.message));

  if (!id) return <div className={PAGE_SHELL}>No report selected.</div>;
  if (q.isLoading || !r) return <div className={PAGE_SHELL}>{q.error ? <span className="text-ink-2">This report doesn&apos;t exist or isn&apos;t yours to see. <Link href="/admin/work-reports/mine">My reports</Link></span> : <SkeletonRows rows={8} cols={4} />}</div>;
  const D: WRData = r.data;
  const ts = D.timesheet, rq = D.requirements, dp = D.deployments, sc = D.screenings, sm = D.summary;
  const warnings = D.issues.filter((i) => i.severity === "warning");

  return (
    <div className={PAGE_SHELL + " space-y-4"}>
      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={back} className="text-[12px] text-ink-3 hover:text-ink inline-flex items-center gap-1"><ArrowLeftOutlined /> {back.includes("mine") ? "My reports" : "Monthly Reports"}</Link>
          <h1 className="text-[22px] leading-7 font-semibold text-ink mt-1 flex items-center gap-3 flex-wrap">{D.employee.name} <span className="text-ink-3 font-normal">· {monthLabel(r.month)}</span> <ReportStatus status={r.status} size="md" /></h1>
          <div className="text-[13px] text-ink-2 mt-0.5">{[D.employee.employee_code && `ID ${D.employee.employee_code}`, D.employee.designation, D.employee.department, D.employee.manager && `Manager: ${D.employee.manager}`].filter(Boolean).join(" · ")}</div>
          <div className="text-[12px] text-ink-2 mt-0.5">Collected {dt(D.as_of)}{r.generated_by ? ` by ${r.generated_by}` : " automatically"} · statuses (open / filled / active) are as of then</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {r.can.refresh && <Tooltip title="Rebuild from the four modules — use after fixing a timesheet or requirement"><Button icon={<ReloadOutlined />} loading={busy === "refresh"} onClick={() => run("refresh", () => workReportsApi.refresh(id), "Refreshed from the modules")}>Refresh from modules</Button></Tooltip>}
          {r.can.export && <Dropdown menu={{ items: [{ key: "xlsx", label: "Excel (.xlsx)", onClick: () => download("xlsx") }, { key: "pdf", label: "PDF", onClick: () => download("pdf") }] }}><Button icon={<DownloadOutlined />}>Download</Button></Dropdown>}
          {r.can.summarize_month && ts.days.some((x) => x.note) && (!ts.ai_summary || ts.ai_summary.stale) && (
            <Tooltip title="Writes one AI summary of the whole month's timesheet entries, then refreshes this report">
              <Button icon={<ThunderboltOutlined />} loading={busy === "summarize"} onClick={summarizeMonth}>{ts.ai_summary ? "Regenerate month summary" : "Summarize month with AI"}</Button></Tooltip>)}
          {r.can.reopen && <Button icon={<UndoOutlined />} loading={busy === "reopen"} onClick={reopen}>Reopen</Button>}
          {r.can.submit && <Button type="primary" icon={<SendOutlined />} loading={busy === "submit"} onClick={submit}>{r.status === "rejected" ? "Resubmit" : "Submit for approval"}</Button>}
          {r.can.decide && <DecideButtons id={id} name={D.employee.name} onDone={apply} size="middle" />}
        </div>
      </div>

      {/* banners */}
      {r.is_owner && r.status === "generated" && !r.month_over && <Banner tone="info">{monthLabel(r.month)} is still running. You can submit once the month ends.</Banner>}
      {r.decision_note && (r.status === "rejected" || r.status === "resubmitted" || r.status === "approved") && (
        <Banner tone={r.status === "approved" ? "good" : r.status === "rejected" ? "bad" : "info"}>
          <b>{r.status === "resubmitted" ? "Earlier feedback" : r.status === "approved" ? "Approval note" : "Feedback"} from {r.decided_by}</b> · {dt(r.decided_at)}
          <div className="mt-0.5 whitespace-pre-wrap">{r.decision_note}</div>
          {r.status === "rejected" && r.is_owner && <div className="mt-1 text-[12px] opacity-80">Fix the source records (timesheet, requirement…), then Refresh from modules and Resubmit.</div>}
        </Banner>)}
      {r.employee_note && <Banner tone="neutral"><b>Employee note</b> · submitted {dt(r.submitted_at)}<div className="mt-0.5 whitespace-pre-wrap">{r.employee_note}</div></Banner>}

      {/* overall */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {([
          ["Days logged", ts.days_logged, `${ts.hours} h · ${ts.full} full · ${ts.half} half`],
          ["Days recorded", `${ts.days_recorded}/${ts.working_days}`, ts.missing_dates.length ? `${ts.missing_dates.length} working days missing` : "of the month's working days"],
          ["Requirements", rq.counts.handled, `${rq.counts.completed} completed · ${rq.counts.in_progress} in progress · ${rq.counts.pending} pending`],
          ["Profiles", rq.counts.submitted, `${rq.counts.placed} selected`],
          ["Screenings", sc.counts.sent, `${sc.counts.completed} completed · ${sc.counts.awaiting_decision} awaiting decision`],
          ["Deployments", dp.counts.handled, `${dp.counts.active} active · ${dp.counts.checkins} check-ins`],
          ["Pending", sm.pending, `${sm.carried_forward.length} items carried forward`],
          ["Added", D.manual?.count ?? 0, "activities added by the employee"],
        ] as [string, string | number, string][]).map(([l, v, sub]) => (
          <div key={l} className="flex flex-col rounded-lg border border-line bg-surface px-4 py-3">
            <div className="text-[11.5px] font-medium uppercase tracking-wide text-ink-2 whitespace-nowrap">{l}</div>
            <div className="mt-1 text-[26px] font-semibold tabular-nums leading-none text-ink">{v}</div>
            <div className="mt-1.5 text-[12.5px] leading-snug text-ink-2">{sub}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* checklist */}
        <Card title="Completeness" hint={warnings.length ? `${warnings.length} thing${warnings.length > 1 ? "s" : ""} to look at` : "nothing flagged"}>
          <ul className="space-y-2 text-[13px]">
            <Check ok={!ts.tracked || ts.missing_dates.length === 0} label={ts.tracked ? "Daily update on every working day" : "Attendance not tracked for this role"}
              detail={ts.missing_dates.length ? `Missing: ${ts.missing_dates.map((x) => dayjs(x).format("ddd D")).join(", ")}` : undefined} />
            <Check ok={!D.issues.some((i) => i.code === "unsubmitted_weeks")} label="Every timesheet week submitted"
              detail={D.issues.find((i) => i.code === "unsubmitted_weeks")?.weeks?.map((w) => `week of ${dayjs(w).format("D MMM")}`).join(", ")} />
            <Check ok={null} empty={!rq.counts.handled && !rq.counts.submitted} label={`Requirements: ${rq.counts.handled} handled, ${rq.counts.submitted} profiles`} />
            <Check ok={null} empty={!dp.counts.handled && !dp.own.length} label={`Deployments: ${dp.counts.handled} handled, ${dp.counts.checkins} check-ins`} />
            <Check ok={null} empty={!sc.counts.sent && !sc.counts.decisions_recorded} label={`AI Screener: ${sc.counts.sent} sent, ${sc.counts.decisions_recorded} decisions`} />
            {D.issues.filter((i) => !["missing_days", "unsubmitted_weeks", "no_timesheet"].includes(i.code)).map((i) => (
              <Check key={i.code} ok={i.severity === "warning" ? false : null} info={i.severity === "info"} label={i.message} />
            ))}
            {D.issues.some((i) => i.code === "no_timesheet") && <Check ok={false} label="No timesheet entries this month" />}
          </ul>
        </Card>
        <Card title="Highlights" hint="taken from the records — nothing is written by hand">
          {sm.highlights.length ? <ul className="list-disc pl-4 space-y-1.5 text-[13px] text-ink-2">{sm.highlights.map((h) => <li key={h}>{h}</li>)}</ul> : <Empty>No placements, filled requirements or new deployments this month.</Empty>}
        </Card>
        <Card title="History" hint="every step, with its time">
          <Timeline className="!mt-1 [&_.ant-timeline-item]:!pb-3" items={r.events.map((e) => ({
            color: EVENT_COLOR[e.event] ?? "gray",
            children: <div className="text-[12.5px]"><span className="text-ink font-medium">{EVENT_WORD[e.event] ?? e.event}</span> <span className="text-ink-2">· {dt(e.created_at)}</span>
              <div className="text-ink-2">{e.actor ?? "Scheduled job"}</div>{e.note && <div className="text-ink-2 whitespace-pre-wrap">“{e.note}”</div>}</div>,
          }))} />
        </Card>
      </div>

      <div className="rounded-lg border border-line bg-surface">
        <div className="px-4 pt-3.5 pb-2.5 border-b border-line">
          <div className="font-medium text-ink">Carried forward to next month</div>
          <div className="text-[12px] text-ink-2">Work still open when the report was collected</div>
        </div>
        {sm.carried_forward.length ? (
          <table className="w-full text-[13px]">
            <tbody className="divide-y divide-line">
              {sm.carried_forward.map((c, i) => (
                <tr key={i}>
                  <td className="px-4 py-2.5 w-[150px] align-middle text-[11.5px] font-medium uppercase tracking-wide text-ink-2 whitespace-nowrap">{c.module}</td>
                  <td className="px-4 py-2.5 align-middle text-ink">{c.label}</td>
                  <td className="px-4 py-2.5 w-[180px] align-middle text-ink-2 capitalize whitespace-nowrap">{c.status.replace(/_/g, " ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="px-4 py-3"><Empty>Nothing open at the time of collection.</Empty></div>}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-2">
        <span>Reading this report:</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-2 h-2 rounded-full bg-indigo-400" /> Fetched from the modules</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-2 h-2 rounded-full bg-violet-500" /> AI summary of the month's timesheets (the daily updates below are the originals)</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-2 h-2 rounded-full bg-teal-500" /> Added by the employee</span>
      </div>

      {/* the four modules */}
      <Collapse defaultActiveKey={["ts", "mn", "rq", "dp", "sc"]} className="bg-surface [&_.ant-collapse-content-box]:!p-0 [&_.ant-collapse-header]:!items-center [&_.ant-table-cell:first-child]:!pl-4 [&_.ant-table-cell:last-child]:!pr-4 [&_th.ant-table-cell]:!whitespace-nowrap"
        items={[
          { key: "ts", label: <Sec title="Timesheet" href="/admin/timesheets/team" stats={[[ts.days_logged, "days"], [ts.hours, "hours"], [`${ts.days_recorded}/${ts.working_days}`, "working days recorded"], ...(ts.ai_summary ? [["✓", "AI-summarised"] as [string, string]] : [])]} />, children: (
            <div>
              <MonthAISummary a={ts.ai_summary ?? null} canMake={r.can.summarize_month} />
              <div className="px-4 py-2 flex flex-wrap gap-x-6 gap-y-1 text-[12.5px] text-ink-2 border-b border-line">
                <span><b className="text-ink">Projects:</b> {ts.by_project.map((p) => `${p.name} ${p.days} d`).join(" · ") || "—"}</span>
                <span><b className="text-ink">Weeks:</b> {ts.weeks.map((w) => `${dayjs(w.period_start).format("D MMM")} ${w.status}`).join(" · ") || "—"}</span>
              </div>
              <Table size="small" rowKey="date" pagination={false} dataSource={ts.days} scroll={{ x: 820 }}
                locale={{ emptyText: <span className="text-ink-3">No timesheet entries this month</span> }}
                columns={[
                  { title: "Date", dataIndex: "date", width: 110, render: (v: string) => <span className="tabular-nums">{dayjs(v).format("ddd D MMM")}</span> },
                  { title: "Day", dataIndex: "day_type", width: 70, render: (v: string | null) => v ? <span className="capitalize">{v}</span> : "—" },
                  { title: "Hours", dataIndex: "hours", width: 70, align: "right" as const, render: (v: number) => <span className="tabular-nums">{v}</span> },
                  { title: "Project", dataIndex: "projects", width: 200, render: (v: string[]) => <span className="text-ink-2">{v.join(", ")}</span> },
                  { title: "Daily update", dataIndex: "note", render: (v: string | null) => v ? <span className="whitespace-pre-wrap text-[12.5px]">{v}</span> : <span className="text-amber-700 dark:text-amber-400 text-[12px]">no update written</span> },
                ]} />
            </div>) },
          { key: "mn", label: <Sec title="Added by employee" stats={[[D.manual?.count ?? 0, `activit${(D.manual?.count ?? 0) === 1 ? "y" : "ies"} added by hand — not from a module`]]} right={<AddedTag />} />, children: (
            <ManualActivities month={r.month} items={D.manual?.items ?? []} editable={r.can.add_activity}
              onChanged={() => q.refetch().then(() => qc.invalidateQueries({ queryKey: ["work-reports"] }))}
              empty={r.can.add_activity ? undefined : "Nothing added by the employee this month."} />) },
          { key: "rq", label: <Sec title="Requirements" href="/admin/jds" stats={[[rq.counts.handled, "handled"], [rq.counts.assigned_in_month, "assigned this month"], [rq.counts.completed, "completed"], [rq.counts.in_progress, "in progress"], [rq.counts.pending, "pending"]]} />, children: (
            <div>
              <Table size="small" rowKey="id" pagination={false} dataSource={rq.items} scroll={{ x: 900 }}
                locale={{ emptyText: <span className="text-ink-3">No requirements this month</span> }}
                columns={[
                  { title: "Requirement", key: "t", render: (_v: unknown, i: WRData["requirements"]["items"][number]) => <span><span className="text-ink font-medium">{i.code}</span> <span className="text-ink-2">{i.title}</span>{i.client && <span className="block text-[11px] text-ink-3">{i.client}</span>}</span> },
                  { title: "Role", key: "r", width: 130, render: (_v: unknown, i: WRData["requirements"]["items"][number]) => <span className="text-[12px] text-ink-2">{i.roles.join(", ")}</span> },
                  { title: "Status", key: "s", width: 150, render: (_v: unknown, i: WRData["requirements"]["items"][number]) => <span className="flex items-center gap-1.5"><StatusChip status={CATEGORY[i.category][0]} tone={CATEGORY[i.category][1]} /><span className="text-[11px] text-ink-3">{i.status.replace("_", " ")}</span></span> },
                  { title: "Assigned", dataIndex: "assigned_at", width: 110, render: (v: string | null) => <span className="text-[12px] tabular-nums">{d(v, "D MMM")}</span> },
                  { title: "Sent", dataIndex: "submitted_in_month", width: 80, align: "right" as const },
                  { title: "Selected", dataIndex: "placed_in_month", width: 90, align: "right" as const },
                ]} />
              {rq.submissions.length > 0 && <SubTable title={`Profiles submitted this month (${rq.submissions.length})`}>
                <Table size="small" rowKey="id" pagination={false} dataSource={rq.submissions} columns={[
                  { title: "Candidate", dataIndex: "candidate" },
                  { title: "Requirement", key: "j", render: (_v: unknown, s: WRData["requirements"]["submissions"][number]) => <span className="text-ink-2">{s.jd_code} {s.jd_title}</span> },
                  { title: "Status", dataIndex: "status", width: 120, render: (v: string) => <StatusChip status={v} tone={v === "placed" ? "success" : v === "rejected" || v === "withdrawn" ? "neutral" : "info"} /> },
                  { title: "Submitted", dataIndex: "submitted_at", width: 120, render: (v: string) => <span className="tabular-nums text-[12px]">{d(v, "D MMM")}</span> },
                ]} />
              </SubTable>}
            </div>) },
          { key: "dp", label: <Sec title="Deployments" href="/admin/deployments" stats={[[dp.counts.handled, "handled"], [dp.counts.active, "active"], [dp.counts.started_in_month, "started"], [dp.counts.ended_in_month, "ended"], [dp.counts.checkins, "check-ins"]]} />, children: (
            <div>
              <Table size="small" rowKey="id" pagination={false} dataSource={dp.items} scroll={{ x: 900 }}
                locale={{ emptyText: <span className="text-ink-3">No deployments this month</span> }}
                columns={[
                  { title: "Person", key: "p", render: (_v: unknown, x: WRData["deployments"]["items"][number]) => <span><span className="text-ink font-medium">{x.candidate}</span>{x.role && <span className="block text-[11px] text-ink-3">{x.role}</span>}</span> },
                  { title: "Client / vendor", key: "c", render: (_v: unknown, x: WRData["deployments"]["items"][number]) => <span className="text-ink-2 text-[12.5px]">{x.client ?? "—"}{x.vendor && <span className="block text-[11px] text-ink-3">via {x.vendor}</span>}</span> },
                  { title: "Status", dataIndex: "status", width: 100, render: (v: string) => <StatusChip status={v} tone={v === "active" ? "success" : v === "pending" ? "warning" : "neutral"} /> },
                  { title: "Billing", key: "b", width: 190, render: (_v: unknown, x: WRData["deployments"]["items"][number]) => <span className="tabular-nums text-[12px]">{d(x.billing_start, "D MMM YY")} → {x.billing_end ? d(x.billing_end, "D MMM YY") : "open"}{x.started_in_month && <span className="block text-emerald-600 dark:text-emerald-400 text-[11px]">started this month</span>}{x.ended_in_month && <span className="block text-ink-3 text-[11px]">ended this month</span>}</span> },
                  { title: "Involvement", key: "i", width: 170, render: (_v: unknown, x: WRData["deployments"]["items"][number]) => <span className="text-[12px] text-ink-2">{x.involvement.join(", ")}</span> },
                ]} />
              {dp.checkins.length > 0 && <SubTable title={`Check-ins written (${dp.checkins.length})`}>
                <Table size="small" rowKey={(c) => c.deployment_id + c.date + c.note} pagination={false} dataSource={dp.checkins} columns={[
                  { title: "Date", dataIndex: "date", width: 100, render: (v: string) => <span className="tabular-nums">{d(v, "D MMM")}</span> },
                  { title: "Person", dataIndex: "candidate", width: 180 },
                  { title: "Health", dataIndex: "health", width: 90, render: (v: string) => <StatusChip status={v} tone={v === "good" ? "success" : v === "watch" ? "warning" : "danger"} /> },
                  { title: "Note", dataIndex: "note", render: (v: string) => <span className="text-[12.5px] text-ink-2">{v}</span> },
                ]} />
              </SubTable>}
              {dp.own.length > 0 && <SubTable title="Deployed themselves">
                <ul className="px-4 py-2 text-[12.5px] text-ink-2">{dp.own.map((x) => <li key={x.id}>{x.role ?? "—"} at {x.client ?? "—"} · {x.status} · {d(x.billing_start)} → {x.billing_end ? d(x.billing_end) : "open"}</li>)}</ul>
              </SubTable>}
            </div>) },
          { key: "sc", label: <Sec title="AI Screener reports" href="/admin/screener/reports" stats={[[sc.counts.sent, "sent"], [sc.counts.completed, "completed"], [sc.counts.awaiting_decision, "awaiting decision"], [sc.counts.decided, "decided"]]} />, children: (
            <div>
              <Table size="small" rowKey="id" pagination={false} dataSource={sc.items} scroll={{ x: 900 }}
                locale={{ emptyText: <span className="text-ink-3">No screenings sent this month</span> }}
                columns={[
                  { title: "Candidate", key: "c", render: (_v: unknown, s: WRData["screenings"]["items"][number]) => <span><span className="text-ink font-medium">{s.candidate}</span>{s.attempt_no > 1 && <span className="text-[11px] text-ink-3"> · attempt {s.attempt_no}</span>}</span> },
                  { title: "Requirement", key: "j", render: (_v: unknown, s: WRData["screenings"]["items"][number]) => <span className="text-ink-2">{s.jd_code} {s.jd_title}</span> },
                  { title: "Invited", dataIndex: "invite_sent_at", width: 100, render: (v: string | null) => <span className="tabular-nums text-[12px]">{d(v, "D MMM")}</span> },
                  { title: "Status", dataIndex: "status", width: 110, render: (v: string) => <StatusChip status={v} tone={v === "completed" ? "success" : v === "invited" || v === "in_progress" ? "info" : "neutral"} /> },
                  { title: "Score", dataIndex: "score", width: 70, align: "right" as const, render: (v: number | null) => <span className="tabular-nums">{v ?? "—"}</span> },
                  { title: "AI verdict", dataIndex: "ai_verdict", width: 110, render: (v: string | null) => <span className="capitalize">{v ?? "—"}</span> },
                  { title: "Decision", key: "dec", width: 130, render: (_v: unknown, s: WRData["screenings"]["items"][number]) => s.decision ? <span className="capitalize">{s.decision}</span> : s.awaiting ? <span className="text-amber-700 dark:text-amber-400 text-[12px]">awaiting decision</span> : "—" },
                ]} />
              {sc.decisions.length > 0 && <SubTable title={`Screening decisions they recorded (${sc.decisions.length})`}>
                <Table size="small" rowKey="session_id" pagination={false} dataSource={sc.decisions} columns={[
                  { title: "Candidate", dataIndex: "candidate" }, { title: "Requirement", dataIndex: "jd_code", width: 140 },
                  { title: "Decision", dataIndex: "decision", width: 110, render: (v: string | null) => <span className="capitalize">{v ?? "—"}</span> },
                  { title: "Decided", dataIndex: "decided_at", width: 120, render: (v: string) => <span className="tabular-nums text-[12px]">{d(v, "D MMM")}</span> },
                ]} />
              </SubTable>}
            </div>) },
        ]} />
      <div className="text-[11.5px] text-ink-3">Generated {r.generation_count} time{r.generation_count === 1 ? "" : "s"} · last {dt(r.generated_at)}. A submitted or approved report is frozen; only an administrator can reopen an approved one, and that is logged.
        {!r.is_owner && <> <button type="button" className="underline decoration-dotted" onClick={() => router.push(back)}>Back to the list</button></>}</div>
    </div>
  );
}

function Banner({ tone, children }: { tone: "good" | "bad" | "info" | "neutral"; children: React.ReactNode }) {
  const cls = { good: "border-emerald-300/60 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-900 dark:text-emerald-300",
    bad: "border-rose-300/60 bg-rose-50 dark:bg-rose-900/20 text-rose-900 dark:text-rose-300",
    info: "border-sky-300/60 bg-sky-50 dark:bg-sky-900/20 text-sky-900 dark:text-sky-300",
    neutral: "border-line bg-surface text-ink-2" }[tone];
  return <div className={`rounded-md border px-3 py-2 text-[13px] ${cls}`}>{children}</div>;
}

function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return <div className="rounded-lg border border-line bg-surface p-4"><div className="font-medium text-ink">{title}</div>{hint && <div className="text-[12px] text-ink-2 mb-3">{hint}</div>}{children}</div>;
}

function Check({ ok, label, detail, empty, info }: { ok: boolean | null; label: string; detail?: string; empty?: boolean; info?: boolean }) {
  const icon = ok === true ? <CheckCircleFilled className="!text-emerald-500" /> : ok === false ? <WarningFilled className="!text-amber-500" />
    : info ? <InfoCircleOutlined className="!text-sky-500" /> : empty ? <MinusCircleOutlined className="!text-ink-2" /> : <CheckCircleFilled className="!text-indigo-400" />;
  return <li className="flex gap-2"><span className="pt-0.5">{icon}</span><span className="min-w-0"><span className={empty ? "text-ink-2" : "text-ink"}>{label}{empty ? " — nothing recorded" : ""}</span>{detail && <span className="block text-[12px] text-amber-700 dark:text-amber-400">{detail}</span>}</span></li>;
}

function Sec({ title, stats, href, right }: { title: string; stats: [string | number, string][]; href?: string; right?: React.ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 w-full">
      <span className="text-[15px] font-semibold text-ink">{title}</span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 flex-1 min-w-0 text-[13px] text-ink-2">
        {stats.map(([v, l], i) => (
          <span key={i} className="whitespace-nowrap"><b className="font-semibold text-ink tabular-nums">{v}</b> {l}</span>
        ))}
      </span>
      {right}
      {href && <Link href={href} onClick={(e) => e.stopPropagation()} className="text-[13px] inline-flex items-center gap-1 whitespace-nowrap">Open module <ExportOutlined /></Link>}
    </span>
  );
}

function SubTable({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="border-t border-line"><div className="px-4 pt-3 pb-1.5 text-[13px] font-medium text-ink">{title}</div>{children}</div>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="text-[13px] text-ink-2">{children}</div>;
}

function MonthAISummary({ a, canMake }: { a: WRData["timesheet"]["ai_summary"] | null; canMake: boolean }) {
  if (!a) return (
    <div className="px-4 py-2.5 border-b border-line text-[12.5px] text-ink-3 flex items-center gap-1.5">
      <ThunderboltOutlined /> No AI summary of this month yet{canMake ? " — use Summarize month with AI above." : "."}
    </div>
  );
  return (
    <div className="px-4 py-3 border-b border-line bg-violet-50/40 dark:bg-violet-500/5">
      <div className="flex flex-wrap items-center gap-2 text-[12px] font-semibold text-violet-700 dark:text-violet-300">
        <ThunderboltOutlined /> {a.provider === "dev_stub" ? "Month summary — local stand-in, not AI" : "AI summary of the month"}
        <span className="font-normal text-ink-3">· generated {dayjs(a.generated_at).format("D MMM, HH:mm")} from {a.days_covered} days of updates</span>
      </div>
      <p className="mt-1.5 mb-0 text-[13px] leading-relaxed text-ink">{a.summary}</p>
      {a.points.length > 0 && <ul className="mt-1.5 mb-0 pl-4 list-disc text-[12.5px] text-ink-2 space-y-0.5">{a.points.map((p, i) => <li key={i}>{p}</li>)}</ul>}
      {a.stale && <div className="mt-1.5 text-[11.5px] text-amber-700 dark:text-amber-400">Timesheet entries changed after this summary was written — regenerate for the latest.</div>}
    </div>
  );
}
