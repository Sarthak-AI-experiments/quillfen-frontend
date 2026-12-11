"use client";

/**
 * Tour for /admin/reports/leaves — the payroll-leaning leave summary.
 *
 * Designed for HR / finance running monthly payroll. Status breakdown matters
 * here: only APPROVED Paid + Comp-Off days are payable; APPROVED Unpaid is
 * deductible; PENDING days mean payroll is still blocked on a manager.
 */
import type { TourDef } from "./index";

export const leaveSummaryReportTour: TourDef = {
  id: "leave-summary-report",
  label: "Running the monthly leave summary for payroll",
  requires: { module: "reports", action: "view" },
  routes: [
    {
      pathname: "/admin/reports/leaves",
      steps: [
        {
          popover: {
            title: "What this report is for",
            description:
              "Payroll-ready leave numbers for one calendar month. Days are clipped to the month — a leave spanning Apr 28 → May 3 contributes 3 days to May and 3 to April.",
          },
        },
        {
          element: '[data-tour="leaves-month-picker"]',
          popover: {
            title: "Pick a month",
            description:
              "Defaults to the previous month — by the time you're running payroll, the current month isn't closed yet. Step through months with the picker; data refreshes instantly.",
          },
        },
        {
          element: '[data-tour="leaves-kpis"]',
          popover: {
            title: "The numbers payroll cares about",
            description:
              "Payable = approved Paid + Comp-Off (paid out). Deductible = approved Unpaid (LOP). WFH is tracked but doesn't affect payroll. Pending > 0 means HR should chase approvers before locking the month.",
          },
        },
        {
          element: '[data-tour="leaves-table"]',
          popover: {
            title: "Per-employee × per-type × per-status",
            description:
              "Each cell shows approved (✓ green), pending (⌛ amber), rejected (✗ red) counts for one (employee, leave type) pair. Cancelled and withdrawn requests are excluded entirely.",
          },
        },
        {
          element: '[data-tour="leaves-csv"]',
          popover: {
            title: "CSV export",
            description:
              "One row per (employee, leave type) so finance can pivot in Excel. Filename includes the month so older exports stay distinguishable.",
          },
        },
        {
          popover: {
            title: "Automated monthly email (optional)",
            description:
              "If your admin has set PAYROLL_REPORT_RECIPIENTS in the API env, the same digest gets emailed on the 1st of every month. No setup needed in the UI — this page stays the on-demand surface.",
          },
        },
      ],
    },
  ],
};
