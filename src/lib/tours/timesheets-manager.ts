"use client";

import type { TourDef } from "./index";

export const timesheetsManagerTour: TourDef = {
  id: "timesheets-manager",
  label: "How to review timesheets",
  requires: { module: "timesheets", action: "view", minScope: "team" },
  routes: [
    {
      pathname: "/admin/timesheets/team",
      steps: [
        {
          element: '[data-tour="timesheets-team-filters"]',
          popover: {
            title: "Your review queue",
            description:
              "The default view is submitted weeks waiting on you — the red badge in the title counts them. Filter by status, employee, or month to look back at history, and export the current view as CSV.",
          },
        },
        {
          element: '[data-tour="timesheets-team-table"]',
          popover: {
            title: "One row per person, per week",
            description:
              "Hours are shown against the expected 40 — short or over weeks are flagged before you even open them. Approve, return, or reject straight from the row, or click through for the full grid with day-by-day detail and notes.",
          },
        },
        {
          popover: {
            title: "Three decisions",
            description:
              "Approve: lock it in. Return: send back for changes with a reason (required — the employee sees it right above their grid). Reject: hard stop. Approved or rejected weeks can be reopened from the drawer if something needs to change later.",
          },
        },
        {
          popover: {
            title: "Bulk decisions",
            description:
              "Tick multiple rows to approve, return, or reject them together. Return and Reject prompt for one shared reason, and if any rows can't be decided you're told exactly which ones and why.",
          },
        },
        {
          popover: {
            title: "Private feedback",
            description:
              "Inside the drawer you'll find a Reviewer Feedback section. Notes there are hidden from the employee but visible to admins. If you're a Resource Manager on a project, you also get a feedback request when a timesheet covering that project is submitted.",
          },
        },
      ],
    },
  ],
};
