"use client";

import { useMemo, useRef } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";
import type { EventInput, DateSelectArg, EventClickArg } from "@fullcalendar/core";
import dayjs from "dayjs";
import type { Meeting } from "@/lib/types";

interface Props {
  meetings: Meeting[];
  onSelectSlot: (range: [dayjs.Dayjs, dayjs.Dayjs]) => void;
  onSelectMeeting: (m: Meeting) => void;
}

const STATUS_COLOR: Record<string, string> = {
  scheduled: "#2563eb",   // blue
  completed: "#10b981",   // green
  cancelled: "#9ca3af",   // gray
};

export function CalendarGrid({ meetings, onSelectSlot, onSelectMeeting }: Props) {
  const calRef = useRef<FullCalendar | null>(null);

  const events = useMemo<EventInput[]>(() => meetings.map((m) => ({
    id: m.id,
    title: m.title,
    start: m.start_at,
    end: m.end_at,
    backgroundColor: STATUS_COLOR[m.status] || STATUS_COLOR.scheduled,
    borderColor: STATUS_COLOR[m.status] || STATUS_COLOR.scheduled,
    extendedProps: { meeting: m },
  })), [meetings]);

  function handleSelect(arg: DateSelectArg) {
    onSelectSlot([dayjs(arg.start), dayjs(arg.end)]);
    arg.view.calendar.unselect();
  }

  function handleEventClick(arg: EventClickArg) {
    const m = arg.event.extendedProps.meeting as Meeting | undefined;
    if (m) onSelectMeeting(m);
  }

  return (
    <div className="bg-surface rounded-lg border border-line p-3">
      <FullCalendar
        ref={calRef}
        plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
        initialView="timeGridWeek"
        headerToolbar={{
          left: "prev,next today",
          center: "title",
          right: "dayGridMonth,timeGridWeek,timeGridDay,listWeek",
        }}
        buttonText={{
          today: "Today",
          month: "Month",
          week: "Week",
          day: "Day",
          list: "All",
        }}
        height="auto"
        events={events}
        selectable
        selectMirror
        select={handleSelect}
        eventClick={handleEventClick}
        nowIndicator
        weekends
        slotMinTime="06:00:00"
        slotMaxTime="22:00:00"
        scrollTime="08:00:00"
        firstDay={1}
        eventTimeFormat={{ hour: "numeric", minute: "2-digit", meridiem: "short" }}
      />
    </div>
  );
}
