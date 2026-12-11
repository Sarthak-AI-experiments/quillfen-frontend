"use client";
/**
 * Monthly Reports → My reports. Every month's report for the signed-in
 * person, newest first. The API only ever returns the caller's own rows.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, DatePicker, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import { useRequirePermission } from "@/lib/permissions";
import { workReportsApi, type WRRow } from "@/lib/workReports";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader, PAGE_SHELL } from "@/components/ui";
import { ReportStatus, monthLabel } from "@/components/workReports/shared";
import { ManualActivities } from "@/components/workReports/ManualActivities";

export default function MyWorkReportsPage() {
  useRequirePermission("work_reports", "view");
  const router = useRouter();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const [actMonth, setActMonth] = useState(() => dayjs().startOf("month"));
  const am = actMonth.format("YYYY-MM");
  const actQ = useQuery({ queryKey: ["work-report-activities", am], queryFn: () => workReportsApi.activities(am) });
  const acts = actQ.data;
  const q = useQuery({ queryKey: ["work-reports", "mine"], queryFn: workReportsApi.mine });
  const s = q.data;
  const open = (r: WRRow) => r.report_id && router.push(`/admin/work-reports/report?id=${r.report_id}`);

  const generateOwn = async () => {
    if (!s) return;
    setBusy(true);
    try {
      await workReportsApi.generate(s.previous_month);
      await qc.invalidateQueries({ queryKey: ["work-reports", "mine"] });
      message.success(`Your ${monthLabel(s.previous_month)} report is ready`);
    } catch (e) { message.error((e as Error).message); } finally { setBusy(false); }
  };

  const next = (r: WRRow) => r.status === "generated" ? "Review and submit" : r.status === "rejected" ? "Fix and resubmit" : r.status === "approved" ? "Done" : "With your approver";
  const cols: ColumnsType<WRRow> = [
    { title: "Month", key: "month", width: 160, render: (_v, r) => <span className="font-medium text-ink">{monthLabel(r.month)}{r.partial ? <span className="block text-[11px] text-ink-3 font-normal">in progress</span> : null}</span> },
    { title: "Status", key: "status", width: 150, render: (_v, r) => <ReportStatus status={r.status} /> },
    { title: "Days logged", key: "days", width: 130, render: (_v, r) => <span className="tabular-nums">{r.days_logged} d <span className="text-ink-3">· {r.days_recorded}/{r.working_days} days</span></span> },
    { title: "Activities", key: "act", width: 100, align: "right", render: (_v, r) => <span className="tabular-nums">{r.activity_count}</span> },
    { title: "Gaps", key: "issues", width: 220, render: (_v, r) => r.issue_count ? <span className="text-[12px] text-amber-700 dark:text-amber-400">{r.issues.join(" ")}</span> : <span className="text-[12px] text-emerald-600 dark:text-emerald-400">✓ nothing flagged</span> },
    { title: "Feedback", key: "fb", render: (_v, r) => r.decision_note ? <span className="text-[12px] text-ink-2 line-clamp-2">“{r.decision_note}” <span className="text-ink-3">— {r.decided_by}</span></span> : <span className="text-ink-3">—</span> },
    { title: "Next", key: "next", width: 160, render: (_v, r) => <span className={`text-[12px] ${r.status === "generated" || r.status === "rejected" ? "text-indigo-600 dark:text-indigo-400 font-medium" : "text-ink-3"}`}>{next(r)}</span> },
  ];

  return (
    <>
      <PageHeader title="My monthly reports" subtitle="Built automatically from your timesheets, requirements, deployments and AI screenings. Check it, then submit it for approval." />
      <div className={PAGE_SHELL + " space-y-4"}>
        {s?.previous_month_missing && (
          <div className="rounded-md border border-line bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[13px] text-ink-2">Your <b className="text-ink">{monthLabel(s.previous_month)}</b> report hasn&apos;t been generated yet. It is created automatically each morning after the month ends.</div>
            {s.can_generate_own && <Button type="primary" loading={busy} onClick={generateOwn}>Generate it now</Button>}
          </div>
        )}
        {/* Work the modules don't capture — added by hand, all month long. */}
        <div className="rounded-md border border-line bg-surface">
          <div className="px-4 py-2.5 border-b border-line flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-medium text-ink">Activities I&apos;ve added</div>
              <div className="text-[11.5px] text-ink-3">Shown on your {monthLabel(am)} report as “Added by employee”, next to what the modules collected.</div>
            </div>
            <DatePicker picker="month" allowClear={false} value={actMonth} format="MMMM YYYY" className="!w-[160px]"
              disabledDate={(d) => d.isAfter(dayjs(), "month")} onChange={(v) => v && setActMonth(v.startOf("month"))} />
          </div>
          {acts && !acts.editable && (
            <div className="px-4 pt-2.5 text-[12px] text-amber-700 dark:text-amber-400">
              Your {monthLabel(am)} report is {acts.report_status === "approved" ? "approved" : "with your approver"} — these are read-only{acts.report_status === "approved" ? "" : " unless it's sent back"}.
            </div>
          )}
          <ManualActivities month={am} items={acts?.items ?? []} editable={!!acts?.editable}
            onChanged={() => { actQ.refetch(); qc.invalidateQueries({ queryKey: ["work-reports"] }); qc.invalidateQueries({ queryKey: ["work-report"] }); }} />
        </div>

        <div className="rounded-md border border-line bg-surface">
          {!q.isLoading && s && s.rows.length === 0 ? (
            <EmptyState title="No reports yet" description="Your first report appears here after the month ends." />
          ) : (
            <Table<WRRow> rowKey={(r) => r.report_id || r.month} size="middle" loading={q.isLoading} dataSource={s?.rows ?? []} columns={cols}
              scroll={{ x: 1000 }} pagination={false} onRow={(r) => ({ onClick: () => open(r), className: "cursor-pointer" })} />
          )}
        </div>
        {s && s.rows.some((r) => r.decided_at) && <div className="text-[11.5px] text-ink-3">Last decision {dayjs(s.rows.find((r) => r.decided_at)!.decided_at!).format("D MMM YYYY")}. Approved reports stay here as your record.</div>}
      </div>
    </>
  );
}
