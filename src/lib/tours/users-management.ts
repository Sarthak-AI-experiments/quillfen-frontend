"use client";

/**
 * Tour for /admin/people — the unified "manage everyone" surface.
 *
 * Distinct from the invite tour: this one is about the *lifecycle* + access
 * controls (profile, manager hierarchy, stage transitions), not adding new
 * people. Targets the detail view's tabs explicitly so an admin learns where
 * each part of the old Users settings page has moved to.
 */
import type { TourDef } from "./index";

export const usersManagementTour: TourDef = {
  id: "users-management",
  label: "Managing people (lifecycle, access, profiles)",
  requires: { module: "users", action: "view", minScope: "team" },
  routes: [
    {
      pathname: "/admin/people",
      steps: [
        {
          element: '[data-tour="people-list-table"]',
          popover: {
            title: "One list, every stage",
            description:
              "Candidates being onboarded, active employees, leavers, and alumni — all here. The Stage column tells you where each person is in their lifecycle.",
          },
        },
        {
          element: '[data-tour="people-stage-filters"]',
          popover: {
            title: "Filter by stage to scope the work",
            description:
              "Looking for someone exiting? Click 'Offboarding'. Reviewing candidates? Click 'Candidate' + 'Onboarding'. Default hides terminal-rejected states so the workforce surfaces first.",
          },
        },
        {
          popover: {
            title: "Click any row to open the person",
            description:
              "The detail view splits into tabs: Overview, Documents, Access, Onboarding. Most of what the old Users settings page exposed lives under Access — profile, managers, permissions.",
          },
        },
        {
          popover: {
            title: "Lifecycle transitions live in the ⋯ menu",
            description:
              "On a person's detail page, the 'Change stage' button shows the valid next transitions: Candidate → Onboarding → Active → Offboarding → Alumni. The backend enforces what's allowed.",
          },
        },
        {
          popover: {
            title: "Legacy pages still work for a release",
            description:
              "The old Onboarding, Offboarding, and Users settings pages stay reachable (look for 'legacy' in the sidebar) so you can compare. They'll go away once everyone's migrated.",
          },
        },
      ],
    },
  ],
};
