"use client";

/**
 * Team leave calendar.
 *
 * Renders FullCalendar in month view, fed by GET /leave-requests/calendar-events.
 * Pending leaves show in amber, approved in green, holidays as a yellow
 * background band. Clicking a pending leave opens an inline approve/reject
 * popover for managers — same backend endpoints as the table view.
 *
 * The point of this component: the user complained that "my colleague applied a
 * leave, it isn't visible". The backing endpoint returns pending + approved
 * by default so applied-but-not-yet-approved leaves appear immediately.
 */
import { useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";
import type {
  EventClickArg,
  EventInput,
  DatesSetArg,
} from "@fullcalendar/core";
import { Segmented, Tag, Popover, Button, App, Empty } from "antd";
import { CheckOutlined, CloseOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { leaveApi } from "@/lib/leave";
import { Loading } from "@/components/ui";

type CalendarEvent = EventInput & {
  extendedProps: {
    leave_request_id?: string;
    user_id?: string;
    user_name?: string;
    user_email?: string;
    leave_type?: string;
    leave_type_code?: string;
    leave_type_kind?: string;
    status?: "pending" | "approved" | "rejected" | "cancelled" | "withdrawn";
    half_day?: boolean;
    total_days?: number;
    note?: string;
    start_date?: string;
    end_date?: string;
    can_decide?: boolean;
    holiday_id?: string;
    holiday_name?: string;
    optional?: boolean;
    location?: string;
  };
};

type CalendarEventsResponse = {
  events: CalendarEvent[];
  user_ids_in_scope: string[];
};

type ScopeKey = "team" | "mine";

type StatusKey = "pending" | "approved" | "both";

export function TeamLeaveCalendar() {
  const { message } = App.useApp();
  const qc = useQueryClient();

  const [scope, setScope] = useState<ScopeKey>("team");
  const [statusFilter, setStatusFilter] = useState<StatusKey>("both");
  const [range, setRange] = useState<{ from: string; to: string }>(() => {
    // Default range: the visible month plus 1 week padding either side so
    // events near edges render fully.
    const start = dayjs().startOf("month").subtract(7, "day");
    const end = dayjs().endOf("month").add(7, "day");
    return { from: start.format("YYYY-MM-DD"), to: end.format("YYYY-MM-DD") };
  });

  const statusesQs = useMemo(() => {
    if (statusFilter === "pending") return "pending";
    if (statusFilter === "approved") return "approved";
    return "pending,approved";
  }, [statusFilter]);

  const query = useQuery({
    queryKey: ["calendar-events", scope, statusesQs, range.from, range.to],
    queryFn: () =>
      api.get<CalendarEventsResponse>(
        `/leave-requests/calendar-events?from=${range.from}&to=${range.to}` +
          `&scope=${scope}&statuses=${statusesQs}`,
      ),
  });

  const events = query.data?.events ?? [];

  function refresh() {
    qc.invalidateQueries({ queryKey: ["calendar-events"] });
    // Also refresh siblings on the team page so counts stay consistent.
    qc.invalidateQueries({ queryKey: ["pending-approvals"] });
    qc.invalidateQueries({ queryKey: ["team-overview"] });
  }


  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <span data-tour="team-cal-scope">
            <Segmented
              value={scope}
              onChange={(v) => setScope(v as ScopeKey)}
              options={[
                { label: "Team", value: "team" },
                { label: "Just me", value: "mine" },
              ]}
              size="small"
            />
          </span>
          <span data-tour="team-cal-status">
            <Segmented
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as StatusKey)}
              options={[
                { label: "Pending + Approved", value: "both" },
                { label: "Pending only", value: "pending" },
                { label: "Approved only", value: "approved" },
              ]}
              size="small"
            />
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <Legend swatch="#fef3c7" border="#f59e0b" label="Pending" />
          <Legend swatch="#dcfce7" border="#22c55e" label="Approved" />
          <Legend swatch="#fef9c3" border="#eab308" label="Holiday" />
        </div>
      </div>

      <div className="bg-surface border rounded-lg p-2 relative">
        {query.isLoading && (
          <div className="absolute inset-0 bg-surface/60 z-10 flex items-center justify-center">
            <Loading />
          </div>
        )}
        {!query.isLoading && events.length === 0 && (
          <div className="absolute top-16 left-0 right-0 z-10 pointer-events-none">
            <Empty
              description={
                statusFilter === "pending"
                  ? "No pending leaves in this range."
                  : "No leaves in this range."
              }
            />
          </div>
        )}
        <FullCalendar
          plugins={[dayGridPlugin, listPlugin, interactionPlugin]}
          initialView="dayGridMonth"
          headerToolbar={{
            left: "prev,next today",
            center: "title",
            right: "dayGridMonth,listMonth",
          }}
          events={events}
          height="auto"
          firstDay={1}
          datesSet={(arg: DatesSetArg) => {
            // Refetch when the visible range changes (user pages months).
            setRange({
              from: dayjs(arg.start).format("YYYY-MM-DD"),
              to: dayjs(arg.end).format("YYYY-MM-DD"),
            });
          }}
          eventClick={(arg: EventClickArg) => {
            // Holidays + non-actionable events: do nothing.
            const props = arg.event.extendedProps as CalendarEvent["extendedProps"];
            if (!props.leave_request_id) return;
            // Click handled by EventContent's popover for actionable rows;
            // here we just prevent navigation.
            arg.jsEvent.preventDefault();
          }}
          eventContent={(arg) => {
            const props = arg.event.extendedProps as CalendarEvent["extendedProps"];
            if (props.holiday_id) {
              return (
                <div className="text-xs truncate font-medium">
                  {arg.event.title}
                </div>
              );
            }
            const inner = (
              <div className="text-xs truncate cursor-pointer">
                {arg.event.title}
              </div>
            );
            if (props.can_decide) {
              return (
                <Popover
                  trigger="click"
                  destroyTooltipOnHide
                  content={<LeavePopoverContent event={props} />}
                >
                  {inner}
                </Popover>
              );
            }
            return (
              <Popover
                trigger="click"
                destroyTooltipOnHide
                content={<LeavePopoverContent event={props} />}
              >
                {inner}
              </Popover>
            );
          }}
        />
      </div>
    </div>
  );
}

function Legend({
  swatch,
  border,
  label,
}: {
  swatch: string;
  border: string;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span
        className="inline-block w-3 h-3 rounded-sm"
        style={{ background: swatch, border: `1px solid ${border}` }}
      />
      <span className="text-ink-2">{label}</span>
    </div>
  );
}

function LeavePopoverContent({ event }: { event: CalendarEvent["extendedProps"] }) {
  const statusTag = (() => {
    const colour =
      event.status === "approved"
        ? "green"
        : event.status === "pending"
          ? "gold"
          : event.status === "rejected"
            ? "red"
            : "default";
    return (
      <Tag color={colour} style={{ marginRight: 0 }}>
        {event.status}
      </Tag>
    );
  })();
  return (
    <div className="w-72 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="font-medium">{event.user_name}</div>
        {statusTag}
      </div>
      <div className="text-xs text-ink-2">{event.user_email}</div>
      <div className="text-sm">
        <span className="font-medium">{event.leave_type}</span>
        {event.half_day && (
          <span className="text-ink-2"> · ½ day</span>
        )}
        {!event.half_day && event.total_days != null && (
          <span className="text-ink-2"> · {event.total_days} days</span>
        )}
      </div>
      <div className="text-xs text-ink-2">
        {event.start_date}
        {event.start_date !== event.end_date && <> → {event.end_date}</>}
      </div>
      {event.note && (
        <div className="text-xs italic text-ink border-l-2 border-line pl-2">
          &ldquo;{event.note}&rdquo;
        </div>
      )}
      {event.status === "pending" && (
        <div className="pt-2 border-t">
          <a className="text-[12px] text-indigo-600 dark:text-indigo-400 hover:underline" href="/admin/approvals">Decide in Review →</a>
        </div>
      )}
    </div>
  );
}
