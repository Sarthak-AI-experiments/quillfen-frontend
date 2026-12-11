"use client";

import type { TourDef } from "./index";

export const assignerTour: TourDef = {
  id: "assigner",
  label: "How to delegate and track tasks",
  routes: [
    {
      pathname: "/admin/my-tasks",
      steps: [
        {
          element: '[data-tour="mytasks-new"]',
          popover: {
            title: "Create a delegated task",
            description:
              "Click New task to open the side drawer. Set a Title, then pick an Assignee — that's how you give it to someone.",
          },
        },
        {
          element: '[data-tour="mytasks-mode"]',
          popover: {
            title: "See what you've delegated",
            description:
              "Switch to \"Delegated\" to see tasks you created but assigned to other people. Use this as your quick check-in.",
          },
        },
        {
          element: '[data-tour="nav-task-reports"]',
          popover: {
            title: "Track everything in Task Reports",
            description:
              "For the full view — who's holding what, who's overdue, who completed work this week — head to Task Reports. Click Continue to go there now.",
          },
        },
      ],
    },
    {
      pathname: "/admin/task-reports",
      steps: [
        {
          element: '[data-tour="reports-people"]',
          popover: {
            title: "Your team's delegated work",
            description:
              "Each row is someone you've delegated work to, with open / overdue / done-this-week counts. Click any row to drill into their tasks.",
          },
        },
        {
          element: '[data-tour="reports-filter"]',
          popover: {
            title: "Open vs all",
            description:
              "Toggle between just-open work and the full history (including done/cancelled). Defaults to open.",
          },
        },
        {
          popover: {
            title: "Daily summary email",
            description:
              "You'll also get a daily report at 9:30 AM IST listing every open task you've delegated, grouped by person, with drill-down links. No need to check this page daily.",
          },
        },
        {
          popover: {
            title: "When a task is completed",
            description:
              "The assignee marks it done. You get an instant email + an in-app notification. The task disappears from your open list automatically.",
          },
        },
      ],
    },
  ],
};
