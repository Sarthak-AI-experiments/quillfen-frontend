"use client";

/**
 * Tour for the unified Invite Person flow on /admin/people.
 *
 * The People list is the primary surface for HR work; the tour starts there
 * and walks through the topbar CTA, the stage filters, and what gets captured
 * inside the Invite drawer (designation, identity, education slots).
 */
import type { TourDef } from "./index";

export const peopleInviteTour: TourDef = {
  id: "people-invite",
  label: "Adding a new person (with identity + education)",
  requires: { module: "onboarding", action: "create" },
  routes: [
    {
      pathname: "/admin/people",
      steps: [
        {
          element: '[data-tour="people-list-table"]',
          popover: {
            title: "Everyone in one place",
            description:
              "Candidates, active employees, leavers, and alumni — all on this list. Click any row to open their record.",
          },
        },
        {
          element: '[data-tour="people-stage-filters"]',
          popover: {
            title: "Filter by lifecycle stage",
            description:
              "Click a chip to show / hide that stage. Default view excludes rejected and withdrawn so the table reads as your live workforce.",
          },
        },
        {
          element: '[data-tour="people-invite-cta"]',
          popover: {
            title: "Invite person — the unified flow",
            description:
              "One click captures everything HR needs: contact, employment, identity, education. The new hire still gets the same welcome email and onboarding checklist.",
          },
        },
        {
          popover: {
            title: "Click Invite person to open the drawer",
            description:
              "The next steps walk you through what each field captures and why payroll / compliance asked for it.",
          },
        },
        {
          element: '[data-tour="invite-identity"]',
          popover: {
            title: "Identity — encrypted at rest",
            description:
              "Aadhaar and PAN are encrypted before saving and only the last 4 digits show up by default. Admins can reveal the full number from the Person record; every reveal is audit-logged.",
          },
        },
        {
          element: '[data-tour="invite-education"]',
          popover: {
            title: "Four education slots",
            description:
              "10th, 12th, Undergraduate, Postgraduate. Each is optional. Fill what you have at invite time — the rest can be added on the person's record later.",
          },
        },
        {
          element: '[data-tour="invite-skip"]',
          popover: {
            title: "Already an employee?",
            description:
              "Toggle 'Skip onboarding flow' if you're adding someone whose onboarding happened off-platform — a backfill or a transfer. They'll be marked Active immediately instead of going through the candidate checklist.",
          },
        },
        {
          popover: {
            title: "That's it",
            description:
              "Click Send invite. The person gets a welcome email and lands in your People list with stage 'Onboarding'.",
          },
        },
      ],
    },
  ],
};
