"use client";

/** Onboarding reports for admins/HR. */
import { useMemo } from "react";
import { Loading, PAGE_SHELL } from "@/components/ui";
import { Card, Table, Tabs, InputNumber, Empty } from "antd";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import dayjs from "dayjs";
import { onboardingApi } from "@/lib/onboarding";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import type { Onboarding, UserRow } from "@/lib/types";

export default function OnboardingReportsPage() {
  useRequirePermission("onboarding", "view", "team");
  const [stuckDays, setStuckDays] = useState(7);
  const { data: funnel } = useQuery({ queryKey: ["onb-funnel"], queryFn: () => onboardingApi.funnel() });
  const { data: bgv } = useQuery({ queryKey: ["onb-bgv"], queryFn: () => onboardingApi.bgvReport() });
  const { data: perHr, isLoading: loadingPerHr } = useQuery({ queryKey: ["onb-per-hr"], queryFn: () => onboardingApi.perHr() });
  const { data: stuck } = useQuery({ queryKey: ["onb-stuck", stuckDays], queryFn: () => onboardingApi.stuck(stuckDays) });
  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 5 * 60_000,
  });

  const userById = useMemo(() => new Map((users || []).map((u) => [u.id, u])), [users]);

  return (
    <div className={PAGE_SHELL}>
      <Tabs items={[
        {
          key: "funnel",
          label: "Funnel",
          children: (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {(funnel || []).map((row) => (
                <Card key={row.status} size="small">
                  <div className="text-xs uppercase text-ink-2">{row.status.replace(/_/g, " ")}</div>
                  <div className="text-2xl font-semibold">{row.count}</div>
                </Card>
              ))}
              {(!funnel || funnel.length === 0) && (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No onboardings in this period." />
              )}
            </div>
          ),
        },
        {
          key: "bgv",
          label: "BGV",
          children: (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {(bgv || []).map((row) => (
                <Card key={row.bgv_status} size="small">
                  <div className="text-xs uppercase text-ink-2">{row.bgv_status.replace(/_/g, " ")}</div>
                  <div className="text-2xl font-semibold">{row.count}</div>
                </Card>
              ))}
            </div>
          ),
        },
        {
          key: "perhr",
          label: "Per HR",
          children: (
            <Card>
              <Table
                rowKey={(r) => `${r.hr_owner_id}-${r.status}`}
                loading={loadingPerHr}
                dataSource={perHr || []}
                pagination={false} size="small"
                columns={[
                  { title: "HR Owner", dataIndex: "hr_owner_id", render: (h) => h ? userById.get(h)?.name || h.slice(0, 8) : "—" },
                  { title: "Status", dataIndex: "status", render: (s) => <span className="text-ink-2">{s.replace(/_/g, " ")}</span> },
                  { title: "Count", dataIndex: "count" },
                ]}
              />
            </Card>
          ),
        },
        {
          key: "stuck",
          label: "Stuck",
          children: (
            <Card extra={
              <span className="text-sm">
                Idle for ≥ <InputNumber size="small" min={1} max={90} value={stuckDays} onChange={(v) => setStuckDays(Number(v) || 7)} /> days
              </span>
            }>
              {!stuck ? <Loading /> : (stuck.length === 0 ? <Empty description="No stuck onboardings — nice." /> : (
                <Table<Onboarding>
                  rowKey="id" pagination={false} size="small"
                  dataSource={stuck}
                  columns={[
                    { title: "Candidate", render: (_, r) => r.candidate_name || r.candidate_email },
                    { title: "Status", dataIndex: "status", render: (s) => <span className="text-ink-2">{s.replace(/_/g, " ")}</span> },
                    { title: "HR", dataIndex: "hr_owner_id", render: (h) => h ? userById.get(h)?.name || h.slice(0, 8) : "—" },
                    { title: "Last update", dataIndex: "updated_at", render: (d) => dayjs(d).format("MMM D") },
                    { title: "Due", dataIndex: "due_date", render: (d) => d ? dayjs(d).format("MMM D") : "—" },
                  ]}
                />
              ))}
            </Card>
          ),
        },
      ]}/>
    </div>
  );
}
