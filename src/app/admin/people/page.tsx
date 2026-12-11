"use client";

/**
 * Unified People list — one screen for candidates, active employees, leavers,
 * and alumni. Replaces the bouncing between /admin/onboarding,
 * /admin/offboarding, and /admin/settings/users.
 *
 * Stage column shows where each person is in the lifecycle. Default filter
 * excludes terminal-bad states (rejected/withdrawn/dropped) so the table
 * reads as "the workforce" — those are filterable in if you need them.
 */
import { useEffect, useMemo, useState } from "react";
import { timeAgo } from "@/lib/datetime";
import { Button, Empty, Table, Tag, Tooltip } from "antd";
import { SkeletonRows, PAGE_SHELL } from "@/components/ui";
import { PlusOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { peopleApi, LIFECYCLE_STAGES, type LifecycleStage, type PersonListItem } from "@/lib/people";
import { api } from "@/lib/api";
import type { UserRow } from "@/lib/types";
import { useRequirePermission } from "@/lib/permissions";
import { useDrawer } from "@/store/drawer";
import { InvitePersonDrawer } from "@/components/people/InvitePersonDrawer";
import { LeavePageHeader } from "@/components/leave/LeavePageHeader";
import { maybeResumeTour } from "@/lib/tours";
import { peopleInviteTour } from "@/lib/tours/people-invite";
import { usersManagementTour } from "@/lib/tours/users-management";

/** Deterministic avatar colour + initials — quick visual anchors in the list. */
const AVATAR_PALETTE = ["#4f46e5", "#0d7377", "#b45309", "#9d174d", "#1e7e46", "#4338ca", "#b3382c", "#0369a1"];
function avatarColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
}
function initials(name: string): string {
  return name.split(" ").map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "?";
}

const STAGE_COLOURS: Record<LifecycleStage, string> = {
  candidate:   "default",
  onboarding:  "purple",
  active:      "green",
  offboarding: "gold",
  alumni:      "default",
  rejected:    "red",
  withdrawn:   "default",
  dropped:     "default",
  terminated:  "red",
};

const STAGE_LABELS: Record<LifecycleStage, string> = {
  candidate:   "Candidate",
  onboarding:  "Onboarding",
  active:      "Active",
  offboarding: "Offboarding",
  alumni:      "Alumni",
  rejected:    "Rejected",
  withdrawn:   "Withdrawn",
  dropped:     "Dropped",
  terminated:  "Terminated",
};

// Default surface: people who matter day-to-day. Terminal-rejected states
// hide unless explicitly requested via filter or ?stage= URL param.
const DEFAULT_STAGES: LifecycleStage[] = [
  "candidate",
  "onboarding",
  "active",
  "offboarding",
];

export default function PeoplePage() {
  // Anyone with onboarding view can land here. Admins see everyone; non-admins
  // see what the backend permits based on permission scope.
  useRequirePermission("onboarding", "view", "team");

  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname() || "/admin/people";
  const initialStage = searchParams?.get("stage") || null;
  const openDrawer = useDrawer((s) => s.openDrawer);

  // Resume any cross-page tour landing here via ?tour=&step=.
  useEffect(() => {
    const ctx = {
      pathname,
      push: (h: string) => router.push(h),
      searchParams: new URLSearchParams(searchParams?.toString() ?? ""),
      clearQuery: () => router.replace(pathname),
    };
    maybeResumeTour(peopleInviteTour, ctx);
    maybeResumeTour(usersManagementTour, ctx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<LifecycleStage[]>(
    initialStage
      ? (initialStage.split(",") as LifecycleStage[])
      : DEFAULT_STAGES,
  );
  const [invitingPerson, setInvitingPerson] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["people", stageFilter.join(",")],
    queryFn: () =>
      peopleApi.list({
        stage: stageFilter.join(","),
        limit: 500,
      }),
  });

  const { data: managers } = useQuery({
    queryKey: ["users-for-people-invite"],
    queryFn: () => api.get<UserRow[]>("/users"),
    staleTime: 60_000,
  });

  // Apply the topbar search across the loaded rows.
  const filteredRows = useMemo(() => {
    const rows = data?.rows ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      r.name.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      (r.designation ?? "").toLowerCase().includes(q) ||
      (r.department ?? "").toLowerCase().includes(q),
    );
  }, [data, search]);

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of data?.rows ?? []) {
      counts[r.lifecycle_stage] = (counts[r.lifecycle_stage] ?? 0) + 1;
    }
    return counts;
  }, [data]);

  return (
    <div className={PAGE_SHELL}>
      <LeavePageHeader
        search={search}
        searchPlaceholder="Search name / email / designation"
        onSearchChange={setSearch}
        primaryAction={{
          label: "Invite person",
          icon: <PlusOutlined />,
          onClick: () => setInvitingPerson(true),
          dataTour: "people-invite-cta",
        }}
        stats={[
          { label: "Active", value: stageCounts.active ?? 0, tone: "positive" },
          { label: "Onboarding", value: stageCounts.onboarding ?? 0 },
          { label: "Offboarding", value: stageCounts.offboarding ?? 0, tone: "warn" },
          { label: "Total", value: filteredRows.length },
        ]}
      />

      {/* Stage filter chips */}
      <div data-tour="people-stage-filters" className="flex flex-wrap gap-1.5 mt-3 mb-3">
        {LIFECYCLE_STAGES.map((s) => {
          const active = stageFilter.includes(s.value);
          return (
            <button
              key={s.value}
              type="button"
              onClick={() => {
                setStageFilter((prev) =>
                  active
                    ? prev.filter((x) => x !== s.value)
                    : [...prev, s.value],
                );
              }}
              className={
                "px-2.5 py-1 text-xs rounded-full border transition " +
                (active
                  ? "bg-blue-50 dark:bg-blue-900/25 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-400"
                  : "bg-surface border-line text-ink-2 hover:border-line")
              }
            >
              {s.label}
            </button>
          );
        })}
        {stageFilter.length !== DEFAULT_STAGES.length && (
          <button
            type="button"
            onClick={() => setStageFilter(DEFAULT_STAGES)}
            className="px-2.5 py-1 text-xs text-ink-2 underline-offset-2 hover:underline"
          >
            Reset to default
          </button>
        )}
      </div>

      <div data-tour="people-list-table" className="bg-surface border rounded-lg">
        {isLoading ? (
          <SkeletonRows rows={5} cols={4} />
        ) : (
          <Table<PersonListItem>
            rowKey="id"
            dataSource={filteredRows}
            pagination={{ pageSize: 50, showSizeChanger: false }}
            size="middle"
            onRow={(r) => ({
              onClick: () => openDrawer("person", r.id),
              style: { cursor: "pointer" },
            })}
            locale={{ emptyText: <Empty description="No people match these filters." /> }}
            columns={[
              {
                title: "Name",
                key: "name",
                sorter: (a, b) => a.name.localeCompare(b.name),
                render: (_, r) => (
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-8 h-8 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0 text-white"
                      style={{ background: avatarColor(r.name) }}
                      aria-hidden
                    >
                      {initials(r.name)}
                    </span>
                    <div className="min-w-0">
                      {/* Truncated identity is unrecoverable without a hover. */}
                      <Tooltip title={r.name}>
                        <div className="font-medium truncate">{r.name}</div>
                      </Tooltip>
                      <Tooltip title={r.email}>
                        <div className="text-xs text-ink-2 truncate">{r.email}</div>
                      </Tooltip>
                    </div>
                  </div>
                ),
              },
              {
                title: "Stage",
                key: "stage",
                width: 130,
                // Restored per the product owner (2026-08-31): the stage tag stays on
                // every row — HR reads this column as the person's state.
                render: (_, r) => (
                  <Tag color={STAGE_COLOURS[r.lifecycle_stage] ?? "default"}>
                    {STAGE_LABELS[r.lifecycle_stage] ?? r.lifecycle_stage}
                  </Tag>
                ),
              },
              {
                title: "Role",
                key: "role",
                render: (_, r) => (r.designation || r.department) ? (
                  <div className="min-w-0">
                    <Tooltip title={r.designation || undefined}>
                      <div className="truncate">{r.designation || <span className="text-ink-3">—</span>}</div>
                    </Tooltip>
                    {r.department && (
                      <Tooltip title={r.department}>
                        <div className="text-xs text-ink-3 truncate">{r.department}</div>
                      </Tooltip>
                    )}
                  </div>
                ) : <span className="text-ink-3">—</span>,
              },
              {
                title: "Manager",
                dataIndex: "manager_id",
                render: (uid: string | null | undefined) =>
                  uid
                    ? (managers ?? []).find((m) => m.id === uid)?.name ?? <span className="text-ink-3 font-mono text-xs">{uid.slice(0, 8)}</span>
                    : <span className="text-ink-3">—</span>,
              },
              {
                title: "Hire date",
                dataIndex: "hire_date",
                sorter: (a, b) => (a.hire_date || "").localeCompare(b.hire_date || ""),
                render: (v: string | null | undefined) =>
                  v ? new Date(v).toLocaleDateString() : <span className="text-ink-3">—</span>,
                width: 130,
              },
              {
                // Who actually uses the app: green within a day, plain within
                // a week, amber beyond — never used stays an honest dash.
                title: "Last active",
                dataIndex: "last_seen_at",
                sorter: (a, b) => (a.last_seen_at || "").localeCompare(b.last_seen_at || ""),
                render: (v: string | null | undefined) => {
                  if (!v) return <span className="text-ink-3">—</span>;
                  const days = (Date.now() - new Date(v).getTime()) / 86_400_000;
                  const tone = days < 1 ? "text-green-600 dark:text-green-400" : days < 7 ? "text-ink-2" : "text-amber-600 dark:text-amber-400";
                  return (
                    <span className={`text-[13px] ${tone}`}>
                      {days < 1 && <span className="inline-block w-1.5 h-1.5 rounded-full bg-green-500 mr-1.5 align-middle" />}
                      {timeAgo(v)}
                    </span>
                  );
                },
                width: 130,
              },
            ]}
          />
        )}
      </div>

      <InvitePersonDrawer
        open={invitingPerson}
        onClose={() => setInvitingPerson(false)}
        onCreated={(id) => {
          setInvitingPerson(false);
          openDrawer("person", id);
        }}
        managers={managers}
      />
    </div>
  );
}
