"use client";

import { useMemo, useState } from "react";
import { ProgressBar, PAGE_SHELL } from "@/components/ui";
import { Button, Segmented, App, Popconfirm, Tooltip, Tabs } from "antd";
import {
  PlusOutlined, CalendarOutlined, ClockCircleOutlined, TeamOutlined,
  VideoCameraOutlined, ArrowRightOutlined, UnorderedListOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useRequirePermission, Can } from "@/lib/permissions";
import { MeetingModal } from "@/components/meetings/MeetingModal";
import { CalendarGrid } from "@/components/meetings/CalendarGrid";
import { useEntityLookup } from "@/hooks/useEntityLookup";
import { EntityLink } from "@/components/EntityLink";
import { UserAvatar } from "@/components/grid/cellRenderers";
import type { Meeting } from "@/lib/types";

type Scope = "mine" | "all";
type RangeOpt = "upcoming" | "all";
type ViewTab = "calendar" | "list";

type ModalState =
  | { kind: "closed" }
  | { kind: "create"; range?: [dayjs.Dayjs, dayjs.Dayjs] }
  | { kind: "view"; meeting: Meeting }
  | { kind: "edit"; meeting: Meeting };

export default function MeetingsPage() {
  useRequirePermission("meetings", "view");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [scope, setScope] = useState<Scope>("mine");
  const [rangeOpt, setRangeOpt] = useState<RangeOpt>("upcoming");
  const [view, setView] = useState<ViewTab>("calendar");
  const [modal, setModal] = useState<ModalState>({ kind: "closed" });

  const effectiveUpcoming = rangeOpt === "upcoming";

  const { data, isLoading } = useQuery({
    queryKey: ["meetings-page", scope, effectiveUpcoming],
    queryFn: () => api.get<Meeting[]>(
      `/meetings?upcoming=${effectiveUpcoming}${scope === "mine" ? "&organizer_id=me" : ""}`,
    ),
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["meetings-page"] }); }

  const meetings = useMemo(() => (data || []).slice().sort(
    (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime(),
  ), [data]);

  const lookup = useEntityLookup(
    meetings.map((m) => ({ entity_type: m.entity_type || "", entity_id: m.entity_id || "" })),
  );

  // KPI buckets
  const stats = useMemo(() => {
    const today0 = startOfDay();
    const tomorrow = new Date(today0.getTime() + 86400000);
    const weekEnd = new Date(today0.getTime() + 7 * 86400000);
    return {
      today: meetings.filter((m) => {
        const d = new Date(m.start_at);
        return d >= today0 && d < tomorrow && m.status !== "cancelled";
      }).length,
      week: meetings.filter((m) => {
        const d = new Date(m.start_at);
        return d >= today0 && d < weekEnd && m.status !== "cancelled";
      }).length,
      external: meetings.filter((m) => m.is_external && m.status !== "cancelled").length,
      total: meetings.filter((m) => m.status !== "cancelled").length,
    };
  }, [meetings]);

  const groups = useMemo(() => groupByDay(meetings), [meetings]);

  async function cancel(m: Meeting) {
    try {
      await api.delete(`/meetings/${m.id}`);
      message.success("Cancelled");
      refetch();
    } catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  return (
    <div className={PAGE_SHELL}>
      {/* Header */}
      <div className="mb-6">
        <div className="flex flex-col xl:flex-row xl:items-end xl:justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-wider text-ink-3 font-medium">Calendar</div>
            <h1 className="text-2xl font-semibold mt-1">Meetings</h1>
            <div className="text-sm text-ink-2 mt-1">
              {summary(stats, rangeOpt)}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <Segmented
              options={[{ value: "mine", label: "Mine" }, { value: "all", label: "All" }]}
              value={scope}
              onChange={(v) => setScope(v as Scope)}
            />
            <Segmented
              options={[{ value: "upcoming", label: "Upcoming" }, { value: "all", label: "All time" }]}
              value={rangeOpt}
              onChange={(v) => setRangeOpt(v as RangeOpt)}
            />
            <Can module="meetings" action="create"><Button type="primary" icon={<PlusOutlined />} onClick={() => setModal({ kind: "create" })}>
              New meeting
            </Button></Can>
          </div>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <Stat tone="blue"   label="Today"        value={stats.today}    icon={<ClockCircleOutlined />} />
        <Stat tone="indigo" label="This week"    value={stats.week}     icon={<CalendarOutlined />} />
        <Stat tone="amber"  label="External"     value={stats.external} icon={<TeamOutlined />} />
        <Stat tone="green"  label="Total active" value={stats.total}    icon={<VideoCameraOutlined />} />
      </div>

      <Tabs
        activeKey={view}
        onChange={(k) => setView(k as ViewTab)}
        items={[
          {
            key: "calendar",
            label: <span><CalendarOutlined /> Calendar</span>,
            children: (
              <CalendarGrid
                meetings={meetings}
                onSelectSlot={(range) => setModal({ kind: "create", range })}
                onSelectMeeting={(m) => setModal({ kind: "view", meeting: m })}
              />
            ),
          },
          {
            key: "list",
            label: <span><UnorderedListOutlined /> List</span>,
            children: (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-6">
                  {isLoading ? (
                    <TimelineSkeleton />
                  ) : groups.length === 0 ? (
                    <EmptyMeetings rangeOpt={rangeOpt} onCreate={() => setModal({ kind: "create" })} />
                  ) : (
                    groups.map((g) => (
                      <DaySection
                        key={g.key} group={g} resolve={lookup.resolve}
                        onCancel={cancel}
                        onOpen={(m) => setModal({ kind: "view", meeting: m })}
                      />
                    ))
                  )}
                </div>
                <aside className="space-y-6">
                  <NextUpCard meetings={meetings} resolve={lookup.resolve} />
                  <DistributionCard meetings={meetings} />
                </aside>
              </div>
            ),
          },
        ]}
      />

      <MeetingModal
        open={modal.kind !== "closed"}
        mode={modal.kind === "closed" ? "create" : modal.kind}
        meeting={modal.kind === "view" || modal.kind === "edit" ? modal.meeting : null}
        initialRange={modal.kind === "create" ? modal.range || null : null}
        onClose={() => setModal({ kind: "closed" })}
        onSaved={refetch}
        onDeleted={refetch}
      />
    </div>
  );
}

// ── helpers ────────────────────────────────────────────────────────────────

function startOfDay(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function summary(
  s: { today: number; week: number; external: number; total: number },
  rangeOpt: RangeOpt,
) {
  if (s.total === 0) {
    return rangeOpt === "upcoming"
      ? "No meetings on the books. Schedule one."
      : "No meetings to show.";
  }
  const parts: string[] = [];
  if (s.today) parts.push(`${s.today} today`);
  else parts.push(`${s.week} this week`);
  if (s.external) parts.push(`${s.external} external`);
  return parts.join(" · ");
}

interface DayGroup {
  key: string;
  date: Date;
  label: string;
  sublabel: string;
  tone: "red" | "amber" | "blue" | "gray";
  meetings: Meeting[];
}

function groupByDay(meetings: Meeting[]): DayGroup[] {
  const today0 = startOfDay();
  const tomorrow = new Date(today0.getTime() + 86400000);
  const weekEnd = new Date(today0.getTime() + 7 * 86400000);

  const map = new Map<string, Meeting[]>();
  for (const m of meetings) {
    const d = new Date(m.start_at);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(m);
  }

  const groups: DayGroup[] = [];
  for (const [key, list] of map.entries()) {
    const d = new Date(list[0].start_at);
    const day0 = startOfDay(d);
    let label: string;
    let sublabel = d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    let tone: DayGroup["tone"] = "gray";

    if (day0.getTime() === today0.getTime()) { label = "Today"; tone = "amber"; }
    else if (day0.getTime() === tomorrow.getTime()) { label = "Tomorrow"; tone = "blue"; }
    else if (d < today0) { label = sublabel.split(",")[0]; tone = "red"; sublabel = d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: d.getFullYear() === today0.getFullYear() ? undefined : "numeric" }); }
    else if (d < weekEnd) { label = d.toLocaleDateString(undefined, { weekday: "long" }); tone = "blue"; sublabel = d.toLocaleDateString(undefined, { month: "long", day: "numeric" }); }
    else { label = sublabel; sublabel = ""; tone = "gray"; }

    groups.push({ key, date: day0, label, sublabel, tone, meetings: list });
  }
  groups.sort((a, b) => a.date.getTime() - b.date.getTime());
  return groups;
}

function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function durationMin(start: string, end?: string | null) {
  if (!end) return null;
  return Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000);
}

const TONES = {
  red:    { bar: "bg-red-400",     text: "text-red-700 dark:text-red-400",     bg: "bg-red-50 dark:bg-red-900/25" },
  amber:  { bar: "bg-amber-400",   text: "text-amber-700 dark:text-amber-400",   bg: "bg-amber-50 dark:bg-amber-900/25" },
  blue:   { bar: "bg-blue-400",    text: "text-blue-700 dark:text-blue-400",    bg: "bg-blue-50 dark:bg-blue-900/25" },
  green:  { bar: "bg-emerald-400", text: "text-emerald-700 dark:text-emerald-400", bg: "bg-emerald-50 dark:bg-emerald-900/25" },
  indigo: { bar: "bg-indigo-400",  text: "text-indigo-700 dark:text-indigo-400",  bg: "bg-indigo-50 dark:bg-indigo-900/25" },
  gray:   { bar: "bg-gray-300",    text: "text-ink-2",    bg: "bg-surface-2" },
} as const;
type Tone = keyof typeof TONES;

// ── pieces ─────────────────────────────────────────────────────────────────

function Stat({
  tone, label, value, icon,
}: { tone: Tone; label: string; value: number; icon: React.ReactNode }) {
  const t = TONES[tone];
  return (
    <div className="bg-surface border border-line rounded-xl p-3 flex items-center gap-3">
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${t.bg} ${t.text} text-base`}>
        {icon}
      </div>
      <div>
        <div className="text-[11px] uppercase tracking-wider text-ink-2 font-medium">{label}</div>
        <div className="text-xl font-semibold leading-tight">{value}</div>
      </div>
    </div>
  );
}

function DaySection({
  group, resolve, onCancel, onOpen,
}: {
  group: DayGroup;
  resolve: (et?: string | null, eid?: string | null) => { name: string; deleted: boolean } | null;
  onCancel: (m: Meeting) => void;
  onOpen?: (m: Meeting) => void;
}) {
  const t = TONES[group.tone];
  return (
    <section>
      <header className="flex items-baseline gap-2 mb-2">
        <span className={`w-1.5 h-5 rounded-full ${t.bar}`} />
        <h2 className={`text-sm font-semibold ${t.text}`}>{group.label}</h2>
        {group.sublabel && <span className="text-ink-3 text-xs">· {group.sublabel}</span>}
        <span className="text-ink-3 text-sm ml-auto">{group.meetings.length}</span>
      </header>
      <ul className="space-y-1.5">
        {group.meetings.map((m) => (
          <MeetingRow key={m.id} meeting={m} resolve={resolve} onCancel={onCancel} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  );
}

function MeetingRow({
  meeting, resolve, onCancel, onOpen,
}: {
  meeting: Meeting;
  resolve: (et?: string | null, eid?: string | null) => { name: string; deleted: boolean } | null;
  onCancel: (m: Meeting) => void;
  onOpen?: (m: Meeting) => void;
}) {
  const linked = meeting.entity_type && meeting.entity_id
    ? resolve(meeting.entity_type, meeting.entity_id) : null;
  const dur = durationMin(meeting.start_at, meeting.end_at);
  const cancelled = meeting.status === "cancelled";
  const attendees =
    (meeting.attendee_user_ids?.length || 0) +
    (meeting.attendee_emails?.length || 0);

  return (
    <li
      onClick={() => onOpen?.(meeting)}
      className={`group bg-surface border border-line rounded-lg px-4 py-3 flex items-start gap-4 hover:border-line hover:shadow-sm transition-all cursor-pointer ${cancelled ? "opacity-60" : ""}`}
    >
      <div className="flex-shrink-0 text-right pt-0.5">
        <div className={`text-base font-semibold leading-tight ${cancelled ? "line-through text-ink-3" : "text-ink"}`}>
          {timeOf(meeting.start_at)}
        </div>
        <div className="text-[11px] text-ink-3 mt-0.5">
          {dur ? `${dur}m` : ""}
        </div>
      </div>

      <div className={`w-1 self-stretch rounded-full ${cancelled ? "bg-surface-2" : meeting.is_external ? "bg-amber-300" : "bg-blue-300"}`} />

      <div className="flex-1 min-w-0">
        <div className="flex items-start gap-2">
          <h3 className={`text-sm font-medium leading-snug ${cancelled ? "line-through text-ink-2" : "text-ink"}`}>
            {meeting.title}
          </h3>
          {meeting.is_external && (
            <span className="text-[10px] uppercase tracking-wider bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 rounded font-semibold">
              External
            </span>
          )}
          {cancelled && (
            <span className="text-[10px] uppercase tracking-wider bg-surface-2 text-ink-2 px-1.5 py-0.5 rounded font-semibold">
              Cancelled
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 mt-1.5 flex-wrap text-xs text-ink-2">
          {meeting.location && (
            <span className="flex items-center gap-1">
              <VideoCameraOutlined style={{ fontSize: 11 }} />
              <span className="truncate max-w-[180px]">{meeting.location}</span>
            </span>
          )}
          {attendees > 0 && (
            <span className="flex items-center gap-1">
              <TeamOutlined style={{ fontSize: 11 }} />
              {attendees}
            </span>
          )}
          {linked && meeting.entity_type && meeting.entity_id && (
            <EntityLink
              entityType={meeting.entity_type}
              entityId={meeting.entity_id}
              label={`${meeting.entity_type}: ${linked.name}`}
              deleted={linked.deleted}
            />
          )}
        </div>
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex-shrink-0 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity"
      >
        {meeting.gcal_html_link && (
          <Tooltip title="Open in Google Calendar">
            <a
              href={meeting.gcal_html_link}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-200 dark:hover:text-blue-200 font-medium flex items-center gap-1"
            >
              Open <ArrowRightOutlined style={{ fontSize: 10 }} />
            </a>
          </Tooltip>
        )}
        {!cancelled && (
          <Popconfirm
            title="Cancel meeting?"
            description={attendees > 0 ? `Google will notify ${attendees} attendee(s).` : "This will remove the meeting."}
            okText="Cancel meeting"
            okButtonProps={{ danger: true }}
            cancelText="Keep"
            onConfirm={() => onCancel(meeting)}
          >
            <Button size="small" danger>Cancel</Button>
          </Popconfirm>
        )}
      </div>
    </li>
  );
}

function NextUpCard({
  meetings, resolve,
}: {
  meetings: Meeting[];
  resolve: (et?: string | null, eid?: string | null) => { name: string; deleted: boolean } | null;
}) {
  const now = new Date();
  const next = meetings.find((m) => new Date(m.start_at) > now && m.status !== "cancelled");

  return (
    <div className="bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-100 dark:border-blue-800 rounded-xl p-4">
      <div className="flex items-center gap-2 mb-3">
        <ClockCircleOutlined className="text-blue-600 dark:text-blue-400" />
        <h3 className="font-semibold">Up next</h3>
      </div>
      {!next ? (
        <div className="text-sm text-ink-2 italic">No upcoming meeting.</div>
      ) : (
        <div>
          <div className="text-sm font-medium text-ink">{next.title}</div>
          <div className="text-xs text-ink-2 mt-1">
            {timeUntil(next.start_at)} · {timeOf(next.start_at)}
          </div>
          {next.entity_type && next.entity_id && (() => {
            const linked = resolve(next.entity_type, next.entity_id);
            return (
              <div className="mt-2">
                <EntityLink
                  entityType={next.entity_type}
                  entityId={next.entity_id}
                  label={`${next.entity_type}: ${linked?.name || ""}`}
                  deleted={linked?.deleted}
                />
              </div>
            );
          })()}
          {next.gcal_html_link && (
            <a
              href={next.gcal_html_link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block mt-3 text-xs text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-200 dark:hover:text-blue-200 font-medium"
            >
              Open in Calendar →
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function DistributionCard({ meetings }: { meetings: Meeting[] }) {
  // Bucket counts per day-of-week for the visible window
  const counts = [0, 0, 0, 0, 0, 0, 0]; // Sun..Sat
  for (const m of meetings) {
    if (m.status === "cancelled") continue;
    counts[new Date(m.start_at).getDay()]++;
  }
  const max = Math.max(1, ...counts);
  const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  return (
    <div className="bg-surface border border-line rounded-xl p-4">
      <h3 className="font-semibold mb-3">By weekday</h3>
      <ul className="space-y-2">
        {labels.map((l, i) => (
          <li key={l} className="flex items-center gap-3 text-xs">
            <span className="w-8 text-ink-2 font-medium">{l}</span>
            <ProgressBar pct={(counts[i] / max) * 100} ariaLabel={l} />
            <span className="w-6 text-right font-semibold text-ink">{counts[i]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function timeUntil(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms < 0) return "in progress";
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "starting now";
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `in ${hours}h`;
  const days = Math.round(hours / 24);
  return `in ${days} day${days === 1 ? "" : "s"}`;
}

function TimelineSkeleton() {
  return (
    <div className="space-y-6">
      {[0, 1, 2].map((s) => (
        <div key={s}>
          <div className="h-4 w-24 bg-surface-2 rounded animate-pulse mb-2" />
          {[0, 1].map((i) => (
            <div key={i} className="bg-surface border border-line rounded-lg px-4 py-3 mb-1.5 flex gap-4">
              <div className="w-10 space-y-1">
                <div className="h-4 bg-surface-2 rounded animate-pulse" />
                <div className="h-3 w-6 bg-surface-2 rounded animate-pulse" />
              </div>
              <div className="w-1 bg-surface-2 rounded-full animate-pulse" />
              <div className="flex-1 space-y-2">
                <div className="h-4 bg-surface-2 rounded animate-pulse w-2/3" />
                <div className="h-3 bg-surface-2 rounded animate-pulse w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function EmptyMeetings({
  rangeOpt, onCreate,
}: { rangeOpt: RangeOpt; onCreate: () => void }) {
  return (
    <div className="bg-surface border-2 border-dashed border-line rounded-xl py-16 px-6 text-center">
      <CalendarOutlined style={{ fontSize: 48 }} className="text-ink-3 mb-3" />
      <h3 className="font-semibold text-ink">
        {rangeOpt === "upcoming" ? "No upcoming meetings" : "No meetings to show"}
      </h3>
      <p className="text-sm text-ink-2 mt-1 mb-4 max-w-sm mx-auto">
        {rangeOpt === "upcoming"
          ? "Switch to 'All time' to see past meetings, or schedule a new one."
          : "Schedule a meeting and we'll push it to your Google Calendar."}
      </p>
      <Button type="primary" icon={<PlusOutlined />} onClick={onCreate}>
        New meeting
      </Button>
    </div>
  );
}
