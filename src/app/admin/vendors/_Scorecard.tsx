"use client";

/** Vendor scorecard (Phase 4) — the payoff for capturing any of this.
 *
 *  The question it answers is "who do I float the next requirement to?", so it
 *  leads with outcomes (client selections, margin) rather than activity. A
 *  vendor who receives everything and delivers nothing must not look good here.
 */
import { useState } from "react";
import { Empty, Segmented, Table, Tag, Tooltip } from "antd";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { jdApi, type VendorScorecardRow } from "@/lib/jds";
import { SkeletonRows } from "@/components/ui";
import { EmptyState } from "@/components/EmptyState";

const CUR_SYM: Record<string, string> = { INR: "₹", USD: "$", GBP: "£", EUR: "€" };

function money(n?: number | null, cur?: string | null): string {
  if (n == null) return "—";
  return `${CUR_SYM[(cur || "INR").toUpperCase()] || ""}${n.toLocaleString()}`;
}

/** "6h" / "2.3d" — a median in raw hours stops being readable past a day. */
function lag(hours?: number | null): string {
  if (hours == null) return "—";
  if (hours < 24) return `${hours.toFixed(hours < 10 ? 1 : 0)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

export function VendorScorecard({ onPickVendor }: { onPickVendor?: (id: string) => void } = {}) {
  const [days, setDays] = useState<number | undefined>(90);

  const { data, isLoading } = useQuery({
    queryKey: ["vendor-scorecard", days],
    queryFn: () => jdApi.vendorScorecard(days),
  });
  const rows = data?.rows || [];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <Segmented
          value={days ?? 0}
          onChange={(v) => setDays(Number(v) || undefined)}
          options={[
            { value: 30, label: "30 days" },
            { value: 90, label: "90 days" },
            { value: 0, label: "All time" },
          ]}
        />
        {rows.length > 0 && (
          <span className="text-xs text-ink-2">
            across {data?.total_requirements} requirement{data?.total_requirements === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {isLoading ? (
        <SkeletonRows rows={4} cols={6} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No vendor activity yet"
          description="Float a requirement to a vendor and their response rate, profiles and selections start building here. Vendors live on the Directory tab."
        />
      ) : (
        <div className="rounded-xl border border-line bg-surface overflow-hidden">
          <Table<VendorScorecardRow>
            rowKey="vendor_company_id"
            size="middle"
            dataSource={rows}
            pagination={false}
            scroll={{ x: 900 }}
            onRow={(r) => (onPickVendor ? {
              onClick: () => onPickVendor(r.vendor_company_id),
              onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault(); onPickVendor(r.vendor_company_id);
                }
              },
              tabIndex: 0,
              "aria-label": `Open ${r.vendor_name}`,
              style: { cursor: "pointer" },
            } : {})}
            columns={[
              {
                title: "Vendor", dataIndex: "vendor_name",
                render: (name: string, r) => (
                  <div className="min-w-0">
                    <div className="font-medium truncate">{name}</div>
                    <div className="text-xs text-ink-3">
                      {r.last_shared_at ? `last used ${dayjs(r.last_shared_at).format("MMM D")}` : "—"}
                    </div>
                  </div>
                ),
              },
              {
                // The outcome column — leads because it's the only one that
                // says whether a vendor is worth the next requirement.
                title: "Client selected", dataIndex: "selected", width: 130,
                render: (n: number, r) => (
                  <div>
                    <span className={`text-base font-semibold tabular-nums ${n > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-ink-3"}`}>
                      {n}
                    </span>
                    {r.selection_rate != null && r.profiles > 0 && (
                      <span className="text-xs text-ink-3"> · {r.selection_rate}%</span>
                    )}
                  </div>
                ),
                sorter: (a, b) => a.selected - b.selected,
                defaultSortOrder: "descend",
              },
              {
                title: "Profiles", dataIndex: "profiles", width: 110,
                render: (n: number, r) => (
                  <span className="tabular-nums">
                    {n || <span className="text-ink-3">0</span>}
                    {r.in_process > 0 && <span className="text-xs text-ink-3"> · {r.in_process} live</span>}
                  </span>
                ),
                sorter: (a, b) => a.profiles - b.profiles,
              },
              {
                title: "Responds", key: "responds", width: 130,
                render: (_, r) => (
                  <Tooltip title={`${r.responded} of ${r.requirements_sent} requirements answered`}>
                    <div>
                      <span className={`tabular-nums ${
                        (r.response_rate ?? 0) >= 70 ? "text-emerald-600 dark:text-emerald-400"
                          : (r.response_rate ?? 0) >= 30 ? "text-amber-600 dark:text-amber-400" : "text-red-500"
                      }`}>
                        {r.response_rate != null ? `${r.response_rate}%` : "—"}
                      </span>
                      <span className="text-xs text-ink-3"> of {r.requirements_sent}</span>
                    </div>
                  </Tooltip>
                ),
                sorter: (a, b) => (a.response_rate ?? -1) - (b.response_rate ?? -1),
              },
              {
                title: "Typical reply", key: "lag", width: 120,
                render: (_, r) => (
                  <Tooltip title="Median, so one very slow reply doesn't skew it">
                    <span className="tabular-nums text-ink">{lag(r.median_response_hours)}</span>
                  </Tooltip>
                ),
                sorter: (a, b) => (a.median_response_hours ?? 1e9) - (b.median_response_hours ?? 1e9),
              },
              {
                title: "Avg margin", dataIndex: "avg_margin", width: 130,
                render: (n: number | null, r) => (
                  <Tooltip title={`Requirement budget minus the rate shown to this vendor, averaged across ${r.requirements_sent} float(s). Internal only.`}>
                    <span className={`tabular-nums ${n != null && n < 0 ? "text-red-600 dark:text-red-400" : "text-ink"}`}>
                      {money(n)}
                    </span>
                  </Tooltip>
                ),
                sorter: (a, b) => (a.avg_margin ?? -1e9) - (b.avg_margin ?? -1e9),
              },
              {
                title: "Tier", dataIndex: "priority", width: 80,
                render: (p: string | null) => p ? <Tag className="!mr-0">{p}</Tag> : <span className="text-ink-3">—</span>,
              },
            ]}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No activity in this window." /> }}
          />
        </div>
      )}

      <p className="text-xs text-ink-3">
        Margin and rates are internal — vendors only ever see the rate you set when floating.
      </p>
    </div>
  );
}
