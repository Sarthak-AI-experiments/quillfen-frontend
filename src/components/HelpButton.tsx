"use client";

import { useEffect, useState, useMemo } from "react";
import { Dropdown, Tooltip } from "antd";
import { QuestionOutlined } from "@ant-design/icons";
import { usePathname, useRouter } from "next/navigation";
import { usePermissions } from "@/lib/permissions";
import { assigneeTour } from "@/lib/tours/assignee";
import { assignerTour } from "@/lib/tours/assigner";
import { attendanceEmployeeTour } from "@/lib/tours/attendance-employee";
import { attendanceManagerTour } from "@/lib/tours/attendance-manager";
import { timesheetsEmployeeTour } from "@/lib/tours/timesheets-employee";
import { timesheetsManagerTour } from "@/lib/tours/timesheets-manager";
import { peopleInviteTour } from "@/lib/tours/people-invite";
import { usersManagementTour } from "@/lib/tours/users-management";
import { teamLeaveCalendarTour } from "@/lib/tours/team-leave-calendar";
import { leaveSummaryReportTour } from "@/lib/tours/leave-summary-report";
import { hasSeen, startTour, type TourDef } from "@/lib/tours";

const ALL_TOURS: TourDef[] = [
  assignerTour,
  assigneeTour,
  attendanceEmployeeTour,
  attendanceManagerTour,
  timesheetsEmployeeTour,
  timesheetsManagerTour,
  // New-feature tours (this release):
  peopleInviteTour,
  usersManagementTour,
  teamLeaveCalendarTour,
  leaveSummaryReportTour,
];

export function HelpButton() {
  const pathname = usePathname() || "";
  const router = useRouter();
  const { can } = usePermissions();

  // Filter to tours the current user actually has access to.
  const tours = useMemo(
    () => ALL_TOURS.filter((t) => {
      if (!t.requires) return true;
      return can(t.requires.module, t.requires.action, t.requires.minScope);
    }),
    [can],
  );

  // Track which tours are unseen so we can show the unread dot. Re-check on
  // mount and whenever the dropdown opens (cheap, syncs after a tour ends).
  const [unseen, setUnseen] = useState<Record<string, boolean>>({});
  const refresh = () => {
    const out: Record<string, boolean> = {};
    for (const t of tours) out[t.id] = !hasSeen(t.id);
    setUnseen(out);
  };
  useEffect(() => { refresh(); }, [tours.length]);

  const anyUnseen = Object.values(unseen).some(Boolean);

  if (tours.length === 0) return null;

  return (
    <Dropdown
      menu={{
        items: tours.map((t) => ({
          key: t.id,
          label: (
            <div className="flex items-center gap-2 py-0.5">
              <span>{t.label}</span>
              {unseen[t.id] && (
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
              )}
            </div>
          ),
          onClick: () => startTour(t, {
            pathname,
            push: (href) => router.push(href),
          }),
        })),
      }}
      placement="topRight"
      trigger={["click"]}
      onOpenChange={(open) => { if (open) refresh(); }}
    >
      <Tooltip title="Walkthroughs" placement="left">
        <button
          type="button"
          className="fixed bottom-5 right-5 z-40 w-11 h-11 rounded-full bg-blue-600 text-white shadow-lg hover:bg-blue-700 transition-colors flex items-center justify-center"
          aria-label="Open walkthroughs"
        >
          <QuestionOutlined style={{ fontSize: 18 }} />
          {anyUnseen && (
            <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-red-400 border-2 border-white" />
          )}
        </button>
      </Tooltip>
    </Dropdown>
  );
}
