/** Typed API helpers for Interviews (per-subject + global filterable list). */
import { api } from "./api";
import type { Interview, InterviewStage, InterviewStatus, InterviewFormat } from "./types";

export interface InterviewListFilters {
  stage?: InterviewStage[];
  status?: InterviewStatus[];
  format?: InterviewFormat;
  jd_id?: string;
  company_id?: string;
  candidate_id?: string;
  interviewee_user_id?: string;
  interviewer_user_id?: string;
  subject_kind?: "candidate" | "employee";
  start_date?: string;
  end_date?: string;
  limit?: number;
  offset?: number;
}

export interface InterviewCreateBody {
  candidate_id?: string;
  interviewee_user_id?: string;
  company_id?: string | null;
  jd_id?: string | null;
  stage: InterviewStage;
  status?: InterviewStatus;
  format?: InterviewFormat | null;
  location?: string | null;
  scheduled_at?: string | null;
  interviewer_user_ids?: string[];
  score?: number | null;
  feedback?: string | null;
}

export const interviewsApi = {
  /** Global filterable list (Interviews tab). */
  list: (filters: InterviewListFilters = {}) =>
    api.post<Interview[]>("/interviews/list", filters),

  /** Per-subject list — pass candidate_id or jd_id. */
  forCandidate: (candidateId: string) =>
    api.get<Interview[]>(`/interviews?candidate_id=${candidateId}`),
  forJd: (jdId: string) => api.get<Interview[]>(`/interviews?jd_id=${jdId}`),

  create: (body: InterviewCreateBody) => api.post<Interview>("/interviews", body),
  update: (id: string, body: Partial<InterviewCreateBody>) =>
    api.patch<Interview>(`/interviews/${id}`, body),
  remove: (id: string) => api.delete(`/interviews/${id}`),
};
