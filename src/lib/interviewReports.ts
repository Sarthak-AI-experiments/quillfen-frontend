/** Typed API helpers for Interview Reports (recruiter-authored, admin-approved). */
import { api } from "./api";

export type InterviewReportStatus = "pending" | "approved" | "rejected" | "needs_revision";
export type ReportDecision = "approve" | "reject" | "request_revision";

export interface InterviewReport {
  id: string;
  interview_id: string;
  candidate_id: string;
  jd_id?: string | null;
  company_id?: string | null;
  summary?: string | null;
  recommendation?: string | null;
  rating?: number | null;
  status: InterviewReportStatus;
  submitted_by_id?: string | null;
  submitted_at: string;
  approver_id?: string | null;
  approver_feedback?: string | null;
  reviewed_at?: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface InterviewReportStep {
  id: string;
  report_id: string;
  step: string;
  actor_id?: string | null;
  note?: string | null;
  created_at: string;
}

export const interviewReportsApi = {
  submit: (body: {
    interview_id: string;
    summary?: string;
    recommendation?: string;
    rating?: number;
  }) => api.post<InterviewReport>("/interview-reports", body),

  list: (body: {
    status?: InterviewReportStatus[];
    candidate_id?: string;
    jd_id?: string;
    company_id?: string;
    mine?: boolean;
    limit?: number;
    offset?: number;
  } = {}) => api.post<InterviewReport[]>("/interview-reports/list", body),

  get: (id: string) => api.get<InterviewReport>(`/interview-reports/${id}`),

  steps: (id: string) => api.get<InterviewReportStep[]>(`/interview-reports/${id}/steps`),

  edit: (id: string, body: { summary?: string; recommendation?: string; rating?: number }) =>
    api.patch<InterviewReport>(`/interview-reports/${id}`, body),

  decide: (id: string, body: { action: ReportDecision; feedback?: string }) =>
    api.post<InterviewReport>(`/interview-reports/${id}/decide`, body),
};
