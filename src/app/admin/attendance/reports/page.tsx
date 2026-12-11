"use client";
/** Leave → Reports (2026-09-19). One pill, five reports as a tab row: Payroll, Leave summary,
 *  Balances, Attendance, Approvals. Month, department and manager filters apply to whichever
 *  report is open (Balances is by year and keeps its own picker). Each report has its own CSV. */
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { DatePicker, Select, Tabs } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import { PageHeader, PAGE_SHELL, HUB_TABS, SkeletonRows } from "@/components/ui";
import { PayrollReport } from "@/components/leave/reports/PayrollReport";
import { LeaveSummaryReport } from "@/components/leave/reports/LeaveSummaryReport";
import { BalancesReport } from "@/components/leave/reports/BalancesReport";
import { AttendanceReport, ApprovalsReport } from "@/components/leave/reports/AttendanceAndApprovals";

type Tab = "payroll" | "summary" | "balances" | "attendance" | "approvals";
const TABS: { key: Tab; label: string }[] = [{ key: "payroll", label: "Payroll" }, { key: "summary", label: "Leave summary" }, { key: "balances", label: "Balances" }, { key: "attendance", label: "Attendance" }, { key: "approvals", label: "Approvals" }];

export default function LeaveReportsPage() {
  return <Suspense fallback={<div className={PAGE_SHELL}><SkeletonRows rows={6} cols={5} /></div>}><Inner /></Suspense>;
}

function Inner() {
  useRequirePermission("leaves", "view", "team");
  const sp = useSearchParams(); const router = useRouter();
  const initial = (sp.get("tab") as Tab) || "payroll";
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.key === initial) ? initial : "payroll");
  // payroll always lags a month: default to the previous month once the current one is young
  const [month, setMonth] = useState<Dayjs>(() => (sp.get("month") ? dayjs(sp.get("month") + "-01") : dayjs().date() <= 7 ? dayjs().subtract(1, "month").startOf("month") : dayjs().startOf("month")));
  const [deptId, setDeptId] = useState<string | undefined>();
  const [managerId, setManagerId] = useState<string | undefined>();
  const monthIso = month.format("YYYY-MM");
  const qs = useMemo(() => { const p = new URLSearchParams(); if (deptId) p.set("department_id", deptId); if (managerId) p.set("manager_id", managerId); const s = p.toString(); return s ? `&${s}` : ""; }, [deptId, managerId]);
  useEffect(() => { const p = new URLSearchParams(); p.set("tab", tab); p.set("month", monthIso); router.replace(`/admin/attendance/reports?${p}`); }, [tab, monthIso, router]);
  // options come from whichever report loaded last; payroll is cheap, so ask it once for the filter lists
  const opts = useQuery({ queryKey: ["leave-reports", "options"], queryFn: () => api.get<{ options: { departments: { id: string; name: string }[]; managers: { id: string; name: string }[] } }>(`/leave-reports/approvals?days=30`), staleTime: 5 * 60_000 });
  const showMonth = tab === "payroll" || tab === "summary";

  return (
    <>
      <PageHeader filters={<>
        {showMonth && <DatePicker picker="month" allowClear={false} value={month} onChange={(v) => v && setMonth(v.startOf("month"))} className="!w-[150px]" format="MMMM YYYY" />}
        <Select allowClear showSearch optionFilterProp="label" placeholder="Department" className="!w-[160px]" value={deptId} onChange={setDeptId} options={(opts.data?.options.departments ?? []).map((d) => ({ value: d.id, label: d.name }))} />
        <Select allowClear showSearch optionFilterProp="label" placeholder="Manager" className="!w-[160px]" value={managerId} onChange={setManagerId} options={(opts.data?.options.managers ?? []).map((m) => ({ value: m.id, label: m.name }))} />
        <span className="text-[12px] text-ink-3">{tab === "balances" ? "Balances are by year — pick it inside the report." : "Filters apply to the open report."}</span>
      </>} />
      <div className={PAGE_SHELL}>
        <Tabs className={HUB_TABS} activeKey={tab} onChange={(k) => setTab(k as Tab)} items={TABS.map((t) => ({ key: t.key, label: t.label }))} />
        {tab === "payroll" && <PayrollReport month={monthIso} qs={qs} />}
        {tab === "summary" && <LeaveSummaryReport month={monthIso} qs={qs} />}
        {tab === "balances" && <BalancesReport />}
        {tab === "attendance" && <AttendanceReport qs={qs} />}
        {tab === "approvals" && <ApprovalsReport qs={qs} />}
      </div>
    </>
  );
}
