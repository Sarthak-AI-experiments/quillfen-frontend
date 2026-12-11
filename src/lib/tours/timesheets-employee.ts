"use client";

import type { TourDef } from "./index";

export const timesheetsEmployeeTour: TourDef = {
  id: "timesheets-employee",
  label: "How to fill your timesheet",
  requires: { module: "timesheets", action: "view" },
  routes: [
    {
      pathname: "/admin/timesheets",
      steps: [
        {
          element: '[data-tour="timesheets-week"]',
          popover: {
            title: "Pick a week",
            description:
              "Use the arrows or click the date to open a week picker; \"Today\" snaps back to the current week. The strip below the header shows your recent weeks with their status — one click jumps to any of them.",
          },
        },
        {
          element: '[data-tour="timesheets-grid"]',
          popover: {
            title: "Log hours per project, per day",
            description:
              "Your projects appear as rows automatically — no setup needed. Click a cell and type hours (decimals allowed, e.g. 1.5); Enter moves down a row. The \"note\" link under a cell records what you did — a note is kept even with 0 hours, useful for blocked days.",
          },
        },
        {
          element: '[data-tour="timesheets-actions"]',
          popover: {
            title: "No Save button — it autosaves",
            description:
              "Changes save automatically a moment after you type (watch the indicator at the top right). Use \"Copy last week\" or \"Fill 8h Mon–Fri\" above the grid to speed up entry. Removed a project row? Re-add it from the dropdown here.",
          },
        },
        {
          popover: {
            title: "Submit when the week is done",
            description:
              "Submit shows a summary first — total hours, empty days, and anything unusual — then locks the week for your manager to review. If it's returned, the reason appears right above the grid: fix the entries and resubmit.",
          },
        },
      ],
    },
  ],
};
