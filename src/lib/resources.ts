/** The Resources roster — training/bench people and their pipeline. */
import { api } from "./api";

export type ResourceState = "training" | "bench" | "client_interview" | "deployed" | "excluded";

export interface ResourceRow {
  id: string;
  candidate_id: string;
  name: string;
  tech_stack: string;
  expertise?: string | null;
  location?: string | null;
  notes?: string | null;
  years_of_experience?: number | null;
  /** Derived: deployed > client_interview > stored training/bench. */
  state: ResourceState;
  stored_state: "training" | "bench";
  state_since?: string | null;
  days_in_state?: number | null;
  excluded_at?: string | null;
  excluded_reason?: string | null;
  last_mock?: { date?: string | null; status: string; score?: number | null; skill?: string | null } | null;
  active_deployment_id?: string | null;
  cv_count: number;
  active_submissions: number;
}

export interface ResourceProfile {
  resource: {
    id: string; state: string; state_since?: string | null;
    excluded_at?: string | null; excluded_reason?: string | null;
  };
  candidate: {
    id: string; name: string; tech_stack?: string | null;
    primary_email?: string | null; primary_phone?: string | null;
    expertise?: string | null; location?: string | null;
    years_of_experience?: number | null; resume_document_id?: string | null;
  } | null;
  mocks: { id: string; date?: string | null; skill?: string | null; status: string; score?: number | null }[];
  cv_runs: { id: string; created_at: string; score_pct?: number | null; template_id?: string | null }[];
  submissions: { id: string; jd_id: string; jd_code: string; jd_title: string; status: string; resume_run_id?: string | null; created_at: string }[];
  deployments: { id: string; status: string; origin: string; billing_start?: string | null; billing_end?: string | null }[];
  events: { event: string; reason?: string | null; created_at: string }[];
}

export interface PoolRow {
  candidate_id: string;
  name: string;
  tech_stack: string;
  expertise?: string | null;
  location?: string | null;
  notes?: string | null;
  years_of_experience?: number | null;
  email?: string | null;
  has_cv: boolean;
  created_at: string;
}

export interface PersonCreate {
  full_name: string;
  primary_email?: string;
  primary_phone?: string;
  tech_stack?: string;
  expertise?: string;
  location?: string;
  notes?: string;
  years_of_experience?: number;
  start_training?: boolean;
  /** "bench" lands the person straight on the bench (Bench Sheet door). */
  state?: "training" | "bench";
}

/** The cells the Bench Sheet edits — all real person fields. */
export interface PersonPatch {
  full_name?: string;
  primary_email?: string | null;
  primary_phone?: string | null;
  tech_stack?: string[];
  expertise?: string | null;
  location?: string | null;
  notes?: string | null;
  years_of_experience?: number | null;
}

export const resourcesApi = {
  roster: (includeExcluded = false) =>
    api.get<ResourceRow[]>(`/resources${includeExcluded ? "?include_excluded=true" : ""}`),
  /** People nobody manages yet — same entity, no roster row. */
  pool: () => api.get<PoolRow[]>("/resources/pool"),
  createPerson: (data: PersonCreate) =>
    api.post<{ candidate_id: string; resource_id: string | null }>("/resources/people", data),
  createPeopleBulk: (rows: PersonCreate[]) =>
    api.post<{ created: number }>("/resources/people/bulk", { rows }),
  patchPerson: (candidateId: string, patch: PersonPatch) =>
    api.patch(`/candidates/${candidateId}`, patch),
  add: (candidate_id: string) => api.post<{ id: string }>("/resources", { candidate_id }),
  move: (id: string, state: "training" | "bench", reason?: string) =>
    api.patch(`/resources/${id}`, { state, reason }),
  exclude: (id: string, reason: string) => api.post(`/resources/${id}/exclude`, { reason }),
  restore: (id: string) => api.post(`/resources/${id}/restore`),
  profile: (id: string) => api.get<ResourceProfile>(`/resources/${id}/profile`),
};
