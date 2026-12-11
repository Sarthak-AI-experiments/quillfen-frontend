"use client";

import type { TourDef } from "./index";

export const attendanceEmployeeTour: TourDef = {
  id: "attendance-employee",
  label: "How to apply for leave",
  requires: { module: "leaves", action: "view" },
  routes: [
    {
      pathname: "/admin/attendance",
      steps: [
        {
          element: '[data-tour="attendance-balances"]',
          popover: {
            title: "Your leave balances",
            description:
              "Each card shows how many days you have available, how many you've used, and how many requests are still pending for that leave type.",
          },
        },
        {
          element: '[data-tour="attendance-apply"]',
          popover: {
            title: "Apply for leave",
            description:
              "Click here to open the form. Pick a leave type, choose dates (or a half-day slot), add a note for your approver, and attach docs if needed.",
          },
        },
        {
          element: '[data-tour="attendance-requests"]',
          popover: {
            title: "Track your requests",
            description:
              "All your leave requests show up here with status (pending / approved / rejected). For multi-step approvals you'll see which step it's at.",
          },
        },
        {
          popover: {
            title: "Withdrawing or cancelling",
            description:
              "A pending request can be withdrawn; an approved future request can be cancelled. Use the button on the request row. Once you act, your balance updates automatically.",
          },
        },
      ],
    },
  ],
};
