import { api } from "./api";
import type { Annexure, VariableComponent, WorkLocation } from "./offers";

export type LetterKind = "appointment" | "increment" | "relieving" | "experience" | "relocation_consent";
export const KINDS: LetterKind[] = ["appointment", "increment", "relieving", "experience", "relocation_consent"];
export const KIND_LABEL: Record<LetterKind, string> = { appointment: "Appointment letter", increment: "Increment letter", relieving: "Relieving letter", experience: "Experience letter", relocation_consent: "PAN India relocation consent" };
export const KIND_SHORT: Record<LetterKind, string> = { appointment: "Appointment", increment: "Increment", relieving: "Relieving", experience: "Experience", relocation_consent: "PAN India consent" };

export interface LetterPayload {
  designation?: string | null; current_designation?: string | null; new_designation?: string | null; department?: string | null;
  reporting_manager?: string | null; work_location?: WorkLocation | null; place_of_posting?: string | null;
  employment_type?: "permanent" | "fixed_term"; fixed_term_end?: string | null; joining_date?: string | null;
  probation_months?: number | null; notice_probation_days?: number | null; notice_days?: number | null;
  ctc_annual?: number | null; new_ctc_annual?: number | null; old_ctc_annual?: number | null; epf?: boolean;
  variable_components?: VariableComponent[]; template_id?: string | null; letter_note?: string | null;
  reason?: "annual_review" | "promotion" | "retention"; effective_date?: string | null;
  resignation_date?: string | null; last_working_day?: string | null; notice?: "served" | "pay_in_lieu" | "waived";
  fnf?: "within_30_days" | "processed_on"; fnf_date?: string | null;
  designations?: { title: string; from?: string | null; to?: string | null }[]; role_summary?: string | null; conduct?: "satisfactory" | "omit";
  /** appointment only: particulars printed in the Employment Agreement (Annexure A); blanks print as lines to fill by hand */
  father_name?: string | null; date_of_birth?: string | null; address?: string | null; phone?: string | null; onboarding_months?: number | null; lock_in_months?: number | null;
}
export interface Letter {
  id: string; kind: LetterKind; ref_no: string | null; status: "draft" | "generated"; entity_id: string; entity_code: string | null; entity_name: string | null;
  subject_user_id: string | null; subject_candidate_id: string | null; subject_name: string; subject_email: string | null; employee_code: string | null;
  offer_id: string | null; letter_date: string | null; payload: LetterPayload; annexure: Annexure | null; pdf_s3_key: string | null;
  generated_at: string | null; created_by_id: string | null; created_by_name: string | null; created_at: string; updated_at: string;
  headline: string; variable_annual: number; total_ctc_annual: number | null; offer_ref: string | null; sent_at: string | null; sent_to: string | null;
  opened_at: string | null; acknowledged_at: string | null; ack_response: { typed_name: string | null; email: string | null; at: string; ip: string | null } | null; ack_token_expires_at: string | null;
  approval_status: "pending" | "approved" | "rejected" | null; approval_requested_at: string | null; approved_by_id: string | null; approved_by_name: string | null; approved_at: string | null; approval_note: string | null;
}
export interface SubjectIn { user_id?: string | null; candidate_id?: string | null; name?: string | null; email?: string | null }
export interface LetterIn { kind: LetterKind; entity_id: string; subject: SubjectIn; employee_code?: string | null; offer_id?: string | null; letter_date?: string | null; payload: LetterPayload }
export interface LetterPatch { entity_id?: string; subject?: SubjectIn; employee_code?: string | null; letter_date?: string | null; payload?: LetterPayload }
export interface Employee { id: string; name: string; email: string; designation: string | null; department: string | null; hire_date: string | null; exit_date: string | null; active: boolean }
export interface Prefill { kind: LetterKind; entity_id: string | null; offer_id?: string; subject: SubjectIn; payload: LetterPayload; template_snapshot?: unknown;
  employee_code?: string | null;
  offer?: { id: string; ref_no: string | null; status: string; decided_at: string | null; candidate_name: string | null } | null;
  compensation?: { effective_date: string; ctc_annual: number; variable_annual: number; designation: string | null; source_kind: string } }

export const lettersApi = {
  list: (params: Record<string, string | undefined> = {}) => { const q = Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&"); return api.get<Letter[]>(`/letters${q ? `?${q}` : ""}`); },
  get: (id: string) => api.get<Letter>(`/letters/${id}`),
  create: (body: LetterIn) => api.post<Letter>(`/letters`, body),
  patch: (id: string, body: LetterPatch) => api.patch<Letter>(`/letters/${id}`, body),
  generate: (id: string) => api.post<Letter>(`/letters/${id}/generate`, {}),
  duplicate: (id: string) => api.post<Letter>(`/letters/${id}/duplicate`, {}),
  remove: (id: string) => api.delete<void>(`/letters/${id}`),
  send: (id: string) => api.post<Letter>(`/letters/${id}/send`, {}),
  ackLink: (id: string) => api.get<{ link: string; expires_at: string | null }>(`/letters/${id}/ack-link`),
  requestApproval: (id: string) => api.post<Letter>(`/letters/${id}/request-approval`, {}),
  approve: (id: string, decision: "approved" | "rejected", note?: string) => api.post<Letter>(`/letters/${id}/approve`, { decision, note: note || null }),
  prefill: (kind: LetterKind, p: { offer_id?: string; user_id?: string; candidate_id?: string }) => { const q = Object.entries(p).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&"); return api.get<Prefill>(`/letters/prefill?kind=${kind}${q ? `&${q}` : ""}`); },
  employees: (q: string) => api.get<Employee[]>(`/letters/employees?q=${encodeURIComponent(q)}`),
  nextEmployeeCode: () => api.get<{ code: string }>(`/letters/next-employee-code`),
};
