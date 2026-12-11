// Phase 4 — Pipeline constants + stage-gate helpers shared by the board and
// the opportunity detail page.

import type {
  LeadState, OpportunityState, OpportunityLossReason, EngagementModel,
} from "@/lib/types";

// Column order for the Leads kanban. The board API returns its own `order`,
// but we fall back to this when the server omits a state.
export const LEAD_STATES: LeadState[] = [
  "NEW", "QUALIFIED", "CONTACTED", "IN_FOLLOW_UP", "ENGAGED",
  "MEETING_SCHEDULED", "PROPOSAL_SENT", "NEGOTIATION", "PARKED",
  "CLOSED_WON", "CLOSED_LOST", "DISQUALIFIED",
];

export const OPP_STATES: OpportunityState[] = [
  "NEW", "QUALIFIED", "PROPOSAL_SENT", "NEGOTIATION", "CLOSED_WON", "CLOSED_LOST",
];

export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AUD", "SGD"];

export const LOSS_REASONS: { value: OpportunityLossReason; label: string }[] = [
  { value: "price", label: "Price" },
  { value: "timing", label: "Timing" },
  { value: "competitor", label: "Competitor" },
  { value: "no_budget", label: "No budget" },
  { value: "no_decision", label: "No decision" },
  { value: "lost_to_internal", label: "Lost to internal" },
  { value: "other", label: "Other" },
];

export const ENGAGEMENT_MODELS: { value: EngagementModel; label: string }[] = [
  { value: "onsite", label: "Onsite" },
  { value: "remote", label: "Remote" },
  { value: "hybrid", label: "Hybrid" },
];

// Probability is auto-set server-side; we only display it. Provide a fallback
// map purely for an at-a-glance hint where the card doesn't carry probability.
export const STATE_PROBABILITY: Record<string, number> = {
  MEETING_SCHEDULED: 30,
  PROPOSAL_SENT: 50,
  NEGOTIATION: 70,
};

export function stateTagColor(t: string): string {
  if (t === "CLOSED_WON") return "green";
  if (t === "CLOSED_LOST" || t === "DISQUALIFIED") return "red";
  if (t === "QUALIFIED") return "blue";
  if (t === "PROPOSAL_SENT" || t === "NEGOTIATION") return "geekblue";
  if (t === "PARKED") return "orange";
  return "default";
}

/** Pull a human-readable message off an ApiError-like value. */
export function errMsg(e: unknown, fallback = "Failed"): string {
  if (e && typeof e === "object") {
    const anyE = e as { detail?: unknown; message?: string };
    if (typeof anyE.detail === "string") return anyE.detail;
    if (anyE.detail && typeof anyE.detail === "object") {
      const d = (anyE.detail as { detail?: unknown }).detail;
      if (typeof d === "string") return d;
    }
    if (typeof anyE.message === "string") return anyE.message;
  }
  return fallback;
}
