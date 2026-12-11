"use client";

import type { TourDef } from "./index";

export const attendanceManagerTour: TourDef = {
  id: "attendance-manager",
  label: "How to approve leave requests",
  requires: { module: "leaves", action: "view", minScope: "team" },
  routes: [
    {
      pathname: "/admin/attendance/team",
      steps: [
        {
          element: '[data-tour="attendance-team-tabs"]',
          popover: {
            title: "Two views in one place",
            description:
              "\"Pending Approval\" lists requests waiting on you. \"Team Overview\" shows who's off right now and upcoming, so you can plan around absences.",
          },
        },
        {
          element: '[data-tour="attendance-pending-table"]',
          popover: {
            title: "Pending queue",
            description:
              "Click any row to open the full request — dates, reason, attachments, approval timeline. Tick the checkbox to select rows for bulk actions.",
          },
        },
        {
          popover: {
            title: "Decide one request",
            description:
              "Inside the drawer you can Approve, Reject, or ask for clarification. Notes are shared with the requester, so be specific when you reject.",
          },
        },
        {
          popover: {
            title: "Bulk actions",
            description:
              "Select multiple rows to approve or reject in one go. A reject prompts you for a single shared reason. Use this when you've got a backlog.",
          },
        },
      ],
    },
  ],
};
