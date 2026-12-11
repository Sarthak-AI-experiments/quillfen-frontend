/** Typed API helpers for the unified People module.
 *
 * Backed by the new `/people` router on crm-api. See PEOPLE-MODULE-SPEC.md
 * for the full vision; this file covers the v1 endpoints that exist today.
 */
import { api } from "./api";

export type LifecycleStage =
  | "candidate"
  | "onboarding"
  | "active"
  | "offboarding"
  | "alumni"
  | "rejected"
  | "withdrawn"
  | "dropped"
  | "terminated";

export type ExitReason =
  | "voluntary"
  | "involuntary"
  | "retirement"
  | "end_of_contract";

export type EducationSlot = "ssc" | "hsc" | "ug" | "pg";

export interface EducationIn {
  institution?: string | null;
  board_or_university?: string | null;
  degree?: string | null;
  field_of_study?: string | null;
  start_year?: number | null;
  end_year?: number | null;
  grade?: string | null;
  document_id?: string | null;
}

export interface EducationOut extends EducationIn {
  id: string;
  user_id: string;
  slot: EducationSlot;
  created_at: string;
  updated_at: string;
}

export interface PersonCreate {
  /** Projects the person is placed on at creation, so the first timesheet is not empty. */
  project_ids?: string[];
  department_id?: string | null;
  designation_id?: string | null;
  email: string;
  name: string;
  designation?: string | null;
  department?: string | null;
  location?: string | null;
  is_on_bench?: boolean;
  phone?: string | null;
  date_of_birth?: string | null;       // ISO date
  gender?: "male" | "female" | "other" | null;
  hire_date?: string | null;
  profile_id?: string | null;
  manager_id?: string | null;
  secondary_manager_id?: string | null;
  aadhaar?: string | null;
  pan?: string | null;
  ssc?: EducationIn | null;
  hsc?: EducationIn | null;
  ug?: EducationIn | null;
  pg?: EducationIn | null;
  skip_onboarding?: boolean;
  role_title?: string | null;
  send_invite?: boolean;
}

export interface PersonPatch {
  attendance_tracked?: boolean;
  department_id?: string | null;
  designation_id?: string | null;
  name?: string;
  designation?: string | null;
  department?: string | null;
  location?: string | null;
  is_on_bench?: boolean;
  phone?: string | null;
  date_of_birth?: string | null;
  gender?: "male" | "female" | "other" | null;
  hire_date?: string | null;
  profile_id?: string | null;
  manager_id?: string | null;
  secondary_manager_id?: string | null;
  aadhaar?: string | null;
  pan?: string | null;
  exit_reason?: ExitReason | null;
  exit_date?: string | null;
}

export interface StageTransition {
  to: LifecycleStage;
  reason?: string;
  exit_date?: string;
  exit_reason?: ExitReason;
}

export interface PersonOut {
  attendance_tracked?: boolean;
  id: string;
  email: string;
  name: string;
  active: boolean;
  lifecycle_stage: LifecycleStage;
  stage_changed_at?: string | null;
  designation?: string | null;
  department?: string | null;
  location?: string | null;
  is_on_bench: boolean;
  current_projects: string[];
  phone?: string | null;
  date_of_birth?: string | null;
  gender?: string | null;
  hire_date?: string | null;
  onboarding_completed_at?: string | null;
  exit_date?: string | null;
  exit_reason?: string | null;
  profile_id?: string | null;
  manager_id?: string | null;
  secondary_manager_id?: string | null;
  /** Masked by default; full value only when fetched from /identity. */
  aadhaar?: string | null;
  pan?: string | null;
  aadhaar_present: boolean;
  pan_present: boolean;
  education: Record<EducationSlot, EducationOut | null>;
  created_at: string;
  updated_at: string;
}

export interface PersonListItem {
  id: string;
  email: string;
  name: string;
  active: boolean;
  lifecycle_stage: LifecycleStage;
  designation?: string | null;
  department?: string | null;
  location?: string | null;
  is_on_bench: boolean;
  manager_id?: string | null;
  secondary_manager_id?: string | null;
  hire_date?: string | null;
  last_seen_at?: string | null;
}

export interface PersonList {
  rows: PersonListItem[];
  total: number;
}

export interface PersonOnboardingRef {
  onboarding_id: string;
  status: string;
  created: boolean;
}

export interface PeopleListFilters {
  q?: string;
  stage?: string;                  // comma-separated
  department?: string;
  manager_id?: string;
  limit?: number;
  offset?: number;
}

function qs(params: object): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v == null || v === "") continue;
    u.set(k, String(v));
  }
  const s = u.toString();
  return s ? `?${s}` : "";
}

export const peopleApi = {
  list: (filters: PeopleListFilters = {}) =>
    api.get<PersonList>(`/people${qs(filters)}`),

  get: (userId: string) => api.get<PersonOut>(`/people/${userId}`),

  /** Look up an existing person by work email. Throws ApiError 404 if none. */
  lookup: (email: string) =>
    api.get<PersonOut>(`/people/lookup?email=${encodeURIComponent(email)}`),

  /** Returns unmasked Aadhaar + PAN. Admin-only. Audit-logged server-side. */
  revealIdentity: (userId: string) =>
    api.get<PersonOut>(`/people/${userId}/identity`),

  create: (data: PersonCreate) => api.post<PersonOut>("/people", data),

  patch: (userId: string, data: PersonPatch) =>
    api.patch<PersonOut>(`/people/${userId}`, data),

  transition: (userId: string, data: StageTransition) =>
    api.post<PersonOut>(`/people/${userId}/stage`, data),

  /** Get-or-create this person's onboarding row (the document container).
   * Idempotent — returns the existing row, or creates a bare one (no invite)
   * so pre-existing employees can still have documents tracked against them. */
  ensureOnboarding: (userId: string) =>
    api.post<PersonOnboardingRef>(`/people/${userId}/onboarding`, {}),

  upsertEducation: (userId: string, slot: EducationSlot, data: EducationIn) =>
    api.put<EducationOut>(`/people/${userId}/education/${slot}`, data),

  deleteEducation: (userId: string, slot: EducationSlot) =>
    api.delete<{ deleted: boolean }>(`/people/${userId}/education/${slot}`),
};

// ---------------------------------------------------------------------------
// Constants for forms
// ---------------------------------------------------------------------------

export const LIFECYCLE_STAGES: { value: LifecycleStage; label: string }[] = [
  { value: "candidate", label: "Candidate" },
  { value: "onboarding", label: "Onboarding" },
  { value: "active", label: "Active" },
  { value: "offboarding", label: "Offboarding" },
  { value: "alumni", label: "Alumni" },
  { value: "rejected", label: "Rejected" },
  { value: "withdrawn", label: "Withdrawn" },
  { value: "dropped", label: "Dropped" },
  { value: "terminated", label: "Terminated" },
];

export const EDUCATION_SLOT_LABELS: Record<EducationSlot, string> = {
  ssc: "10th (SSC)",
  hsc: "12th (HSC)",
  ug: "Undergraduate",
  pg: "Postgraduate",
};
