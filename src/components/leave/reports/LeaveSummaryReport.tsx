"use client";

/**
 * Payroll-leaning leave summary for one month.
 *
 * Status breakdown matters here — payroll wants approved Paid + Comp-Off
 * separated from approved Unpaid (LOP) and informed about anything still
 * Pending that's blocking finalisation.
 *
 * No edits are made from this screen; it's a report. CSV download mirrors
 * the JSON one-to-one so finance can pivot in a spreadsheet.
 */
import { useMemo, useState } from "react";
import { Button, Input, Table, Tag, Tooltip, Empty } from "antd";
import { DownloadOutlined, SearchOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { api, downloadAuthed } from "@/lib/api";
import { KPITile } from "@/components/ui";

type StatusCounts = {
  approved: number;
  pending: number;
  rejected: number;
};

type LeaveRequestSummary = {
  id: string;
  start: string;          // ISO date
  end: string;            // ISO date
  days_in_window: number; // clipped to the requested month
  half_day: boolean;
  half_day_slot: "first" | "second" | null;
  note: string | null;
};

type TypeBreakdown = StatusCounts & {
  code: string;
  kind: string;
  classification: "payable" | "informational";
  // Per-status list of the underlying leave-request date ranges that make
  // up each count. Populated by the API so the chip tooltip can show
  // "these are the dates" without an extra round-trip.
  requests: Record<keyof StatusCounts, LeaveRequestSummary[]>;
};

type LeaveSummaryRow = {
  user_id: string;
  name: string;
  email: string;
  department: string;
  by_type: Record<string, TypeBreakdown>;
  totals: StatusCounts;
  payable_days: number;
  deductible_days: number;
  wfh_days: number;
};

type LeaveSummaryResponse = {
  month: string;
  month_iso: string;
  rows: LeaveSummaryRow[];
};

const NUM = (n: number) => (n === 0 ? "—" : Number.isInteger(n) ? n.toString() : n.toFixed(1));

export function LeaveSummaryReport({ month: monthIso, qs }: { month: string; qs: string }) {
  const [search, setSearch] = useState("");

  const query = useQuery({
    queryKey: ["leave-reports", "leave-summary", monthIso, qs],
    queryFn: () =>
      api.get<LeaveSummaryResponse>(`/leave-reports/leave-summary?month=${monthIso}${qs}`),
  });

  // Apply the in-page search filter once, then derive everything from it
  // so KPIs and the table stay in lock-step.
  const filteredRows = useMemo(() => {
    const rows = query.data?.rows ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      r.name.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      (r.department ?? "").toLowerCase().includes(q),
    );
  }, [query.data, search]);

  // Aggregate KPIs across all rows for the strip at the top.
  const kpis = useMemo(() => {
    const rows = filteredRows;
    const sum = (sel: (r: LeaveSummaryRow) => number) =>
      rows.reduce((a, r) => a + sel(r), 0);
    return {
      employees: rows.length,
      payable: sum((r) => r.payable_days),
      deductible: sum((r) => r.deductible_days),
      wfh: sum((r) => r.wfh_days),
      pending: sum((r) => r.totals.pending),
      approved: sum((r) => r.totals.approved),
    };
  }, [filteredRows]);

  // Discover the set of leave types that appear at least once, so the table
  // can pivot one column per type rather than a fixed list.
  const typeNames = useMemo(() => {
    const set = new Set<string>();
    for (const row of query.data?.rows ?? []) {
      for (const tn of Object.keys(row.by_type)) set.add(tn);
    }
    return Array.from(set).sort();
  }, [query.data]);

  const tableColumns = useMemo(() => {
    const cols: any[] = [
      {
        title: "Employee",
        key: "name",
        fixed: "left" as const,
        width: 240,
        render: (_: unknown, r: LeaveSummaryRow) => (
          <div>
            <div className="font-medium">{r.name}</div>
            <div className="text-xs text-ink-2">{r.email}</div>
          </div>
        ),
      },
      {
        title: "Department",
        dataIndex: "department",
        width: 140,
        render: (d: string) => d || <span className="text-ink-3">—</span>,
      },
    ];
    for (const tn of typeNames) {
      cols.push({
        title: tn,
        key: `type-${tn}`,
        width: 200,
        render: (_: unknown, r: LeaveSummaryRow) => {
          const b = r.by_type[tn];
          if (!b) return <span className="text-ink-3">—</span>;
          return (
            <div className="flex gap-2 items-center text-xs">
              {b.approved > 0 && (
                <ChipWithDates
                  count={b.approved}
                  status="approved"
                  requests={b.requests?.approved}
                  color="green"
                  icon="✓"
                />
              )}
              {b.pending > 0 && (
                <ChipWithDates
                  count={b.pending}
                  status="pending"
                  requests={b.requests?.pending}
                  color="orange"
                  icon="⌛"
                />
              )}
              {b.rejected > 0 && (
                <ChipWithDates
                  count={b.rejected}
                  status="rejected"
                  requests={b.requests?.rejected}
                  color="red"
                  icon="✗"
                />
              )}
              {b.approved === 0 && b.pending === 0 && b.rejected === 0 && (
                <span className="text-ink-3">—</span>
              )}
            </div>
          );
        },
      });
    }
    cols.push(
      {
        title: "Payable",
        dataIndex: "payable_days",
        width: 90,
        align: "right" as const,
        render: (n: number) => (
          <span className="font-medium text-green-700 dark:text-green-400">{NUM(n)}</span>
        ),
      },
      {
        title: "Deductible",
        dataIndex: "deductible_days",
        width: 100,
        align: "right" as const,
        render: (n: number) => (
          <span className="font-medium text-red-700 dark:text-red-400">{NUM(n)}</span>
        ),
      },
      {
        title: "WFH",
        dataIndex: "wfh_days",
        width: 80,
        align: "right" as const,
        render: (n: number) => NUM(n),
      },
      {
        title: "Pending",
        key: "pending",
        width: 100,
        align: "right" as const,
        render: (_: unknown, r: LeaveSummaryRow) =>
          r.totals.pending > 0 ? (
            <span className="text-orange-700 dark:text-orange-400">{NUM(r.totals.pending)}</span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
      },
    );
    return cols;
  }, [typeNames]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input allowClear size="small" prefix={<SearchOutlined className="text-ink-3" />} placeholder="Search employee / department" className="!w-[260px]" value={search} onChange={(e) => setSearch(e.target.value)} />
        <span className="text-[12px] text-ink-3">Days are clipped to the month; hover a chip for the dates behind it.</span>
        <Button size="small" className="ml-auto" icon={<DownloadOutlined />} disabled={query.isLoading || !query.data?.rows.length}
          onClick={() => downloadAuthed(`/leave-reports/leave-summary?month=${monthIso}${qs}&format=csv`, `leave-summary-${monthIso}.csv`)}>CSV</Button>
      </div>

      {/* KPI strip */}
      <div data-tour="leaves-kpis" className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <KpiCard label="Employees" value={kpis.employees.toString()} />
        <KpiCard label="Payable days" value={NUM(kpis.payable)} tone="positive" />
        <KpiCard label="Deductible days" value={NUM(kpis.deductible)} tone="negative" />
        <KpiCard label="WFH days" value={NUM(kpis.wfh)} />
        <KpiCard label="Approved (total)" value={NUM(kpis.approved)} />
        <KpiCard
          label="Pending"
          value={NUM(kpis.pending)}
          tone={kpis.pending > 0 ? "warn" : undefined}
          hint={kpis.pending > 0 ? "blocking finalisation" : undefined}
        />
      </div>

      <div data-tour="leaves-table" className="border rounded-lg bg-surface">
        <Table
          rowKey="user_id"
          loading={query.isLoading}
          dataSource={filteredRows}
          columns={tableColumns}
          pagination={false}
          scroll={{ x: "max-content" }}
          size="middle"
          locale={{
            emptyText: (
              <Empty
                description={
                  query.isLoading
                    ? "Loading…"
                    : `No leaves recorded in ${monthIso}.`
                }
              />
            ),
          }}
        />
      </div>

      <div className="text-xs text-ink-2 space-y-1 max-w-3xl">
        <p>
          <strong>Payable</strong> = approved Paid Leave + Comp-Off days that fell inside
          the month. <strong>Deductible</strong> = approved Unpaid Leave (LOP).
          <strong> WFH</strong> is tracked but doesn&apos;t affect payroll.
        </p>
        <p>
          Pending and Rejected rows are shown for visibility — finance should chase
          managers to clear Pending items before running payroll. Cancelled and
          withdrawn requests are excluded entirely.
        </p>
        <p>
          Day counts are clipped to the month — a leave that spans Apr 28 → May 3 will
          contribute 3 days to May and 3 to April.
        </p>
      </div>
    </div>
  );
}

/**
 * Status chip on the pivot table. Hover surfaces the exact date ranges that
 * make up the count — finance asks "when exactly" all the time, and the
 * backend already returns the per-request rows.
 */
function ChipWithDates({
  count,
  status,
  requests,
  color,
  icon,
}: {
  count: number;
  status: "approved" | "pending" | "rejected";
  requests: LeaveRequestSummary[] | undefined;
  color: string;
  icon: string;
}) {
  const tag = (
    <Tag color={color} style={{ marginRight: 0, cursor: requests?.length ? "help" : "default" }}>
      {NUM(count)} {icon}
    </Tag>
  );
  if (!requests || requests.length === 0) return tag;
  return (
    <Tooltip
      title={
        <div className="text-xs leading-snug">
          <div className="font-medium mb-1 capitalize">{status} ({requests.length})</div>
          <ul className="space-y-1">
            {requests.map((r) => (
              <li key={r.id}>
                {formatDateRange(r.start, r.end)}
                {" · "}
                <span className="text-ink-3">
                  {r.days_in_window} {r.days_in_window === 1 ? "day" : "days"}
                  {r.half_day ? " (½)" : ""}
                </span>
                {r.note && (
                  <div className="text-ink-3 truncate max-w-[260px]">
                    &ldquo;{r.note}&rdquo;
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      }
      overlayStyle={{ maxWidth: 320 }}
    >
      {tag}
    </Tooltip>
  );
}

function formatDateRange(start: string, end: string): string {
  if (start === end) return formatDate(start);
  return `${formatDate(start)} – ${formatDate(end)}`;
}

function formatDate(iso: string): string {
  // Dates from the API come in as 'YYYY-MM-DD'; render as 'DD MMM' for
  // readability without a year (the user picked the month already).
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = d.getDate().toString().padStart(2, "0");
  const month = d.toLocaleString("default", { month: "short" });
  return `${day} ${month}`;
}

function KpiCard({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: string;
  tone?: "positive" | "negative" | "warn";
  hint?: string;
}) {
  // Thin wrapper over the kit tile so call sites stay put; the hand-rolled
  // version used text-ink and went invisible in dark.
  const valueTone = tone === "positive" ? "green" : tone === "negative" ? "red" : tone === "warn" ? "amber" : "default";
  return <KPITile label={label} value={value} hint={hint} accent="neutral" valueTone={valueTone} />;
}
