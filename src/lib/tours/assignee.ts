"use client";

import type { TourDef } from "./index";

export const assigneeTour: TourDef = {
  id: "assignee",
  label: "How to work your tasks",
  routes: [
    {
      pathname: "/admin/my-tasks",
      steps: [
        {
          element: '[data-tour="mytasks-stats"]',
          popover: {
            title: "Your day at a glance",
            description:
              "Overdue, due today, this week, and total open. These update live as you complete work.",
          },
        },
        {
          element: '[data-tour="mytasks-quickadd"]',
          popover: {
            title: "Add a task in one line",
            description:
              "Type and press Enter. It's saved as a task assigned to you — no drawer, no friction.",
          },
        },
        {
          element: '[data-tour="mytasks-mode"]',
          popover: {
            title: "Assigned vs Delegated",
            description:
              "\"Assigned to me\" is your own work. \"Delegated\" shows tasks you've given to others.",
          },
        },
        {
          element: '[data-tour="mytasks-buckets"]',
          popover: {
            title: "Open a task to update it",
            description:
              "Click any task to open the side drawer. Tap the circle on the left to mark it done in one click.",
          },
        },
        {
          popover: {
            title: "Email reminders",
            description:
              "If a task is overdue or sitting open for more than a day, you'll get a daily nudge email at 9 AM IST. Mark them done to stop the nudge.",
          },
        },
      ],
    },
  ],
};
