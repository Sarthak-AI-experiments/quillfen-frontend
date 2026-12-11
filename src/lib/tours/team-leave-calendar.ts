"use client";

/**
 * Tour for the new Calendar tab on /admin/attendance/team.
 *
 * This solves the long-running "my colleague applied a leave but I can't see it"
 * problem — the legacy table view only surfaced approved leaves. The new
 * calendar shows pending ones in amber and approved ones in green, so a
 * manager spots everything in one glance and can approve inline.
 */
import type { TourDef } from "./index";

export const teamLeaveCalendarTour: TourDef = {
  id: "team-leave-calendar",
  label: "Seeing your team's leaves at a glance (calendar view)",
  requires: { module: "leaves", action: "view", minScope: "team" },
  routes: [
    {
      pathname: "/admin/attendance/team",
      steps: [
        {
          element: '[data-tour="attendance-team-tabs"]',
          popover: {
            title: "New tab: Calendar",
            description:
              "Alongside Pending Approval and Team Overview there's now a Calendar tab. It plots every team member's leaves on a month grid — including the ones still waiting for your sign-off.",
          },
        },
        {
          element: '[data-tour="team-cal-scope"]',
          popover: {
            title: "Whose leaves you're seeing",
            description:
              "Default is 'Team' — your direct reports + yourself. Switch to 'Just me' to filter down to your own leaves and holidays.",
          },
        },
        {
          element: '[data-tour="team-cal-status"]',
          popover: {
            title: "Pending vs Approved",
            description:
              "By default the calendar shows pending AND approved leaves. Pending blocks are amber, approved are green, holidays are a faint yellow band. Switch to 'Pending only' when you sit down to approve.",
          },
        },
        {
          popover: {
            title: "Click a block to act on it",
            description:
              "Click any leave block to see who, what type, how many days, and the reason. If you're the approver and it's still pending, Approve and Reject buttons appear right there — no need to open a separate drawer.",
          },
        },
        {
          popover: {
            title: "Reject with a reason",
            description:
              "Rejections require a short reason which the requester sees. Be specific; they'll often re-apply with adjusted dates.",
          },
        },
      ],
    },
  ],
};
