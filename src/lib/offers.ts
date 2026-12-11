/** Offers, legal entities and salary templates — mirrors app/routers/offers.py. */
import { api } from "@/lib/api";

export interface ApprovalSettings { enabled: boolean; approvers: string[]; is_approver: boolean }
export interface WorkLocation { label: string; address: string | null; kind: "office" | "client" | "remote" }
export interface LegalEntity {
  id: string; code: string; legal_name: string; short_name: string;
  cin: string | null; pan: string | null; tan: string | null; gstin: string | null;
  registered_address: string | null; office_label: string | null; office_address: string | null;
  city: string | null; state: string | null; logo_asset: string | null; brand_color: string | null;
  signatory_name: string | null; signatory_title: string | null; hr_email: string | null; website: string | null;
  epf_registered: boolean; offers_enabled: boolean;
  default_probation_months: number; default_notice_probation_days: number; default_notice_days: number;
  default_validity_days: number; default_clawback_months: number; governing_city: string | null; ref_prefix: string | null;
  documents_checklist: string[]; work_locations: WorkLocation[]; active: boolean; sort: number;
}
export type ComponentKind = "earning" | "employer_contribution" | "deduction" | "one_time";
export type ComponentCalc = "fixed_annual" | "pct_ctc" | "pct_basic" | "pct_of" | "balance" | "pf_employer" | "pf_employee";
export interface SalaryComponent {
  id: string; code: string; name: string; kind: ComponentKind; calc: ComponentCalc; value: number | null; ref_code: string | null;
  part_of_ctc: boolean; variable: boolean; show_when_zero: boolean; description: string | null; active: boolean; sort: number;
  default_cadence: string | null; letter_text: string | null;
}
export interface TemplateRow {
  id?: string; component_id: string; code?: string; name?: string; kind?: ComponentKind; calc?: ComponentCalc; value?: number | null;
  calc_override: ComponentCalc | null; value_override: number | null; part_of_ctc?: boolean; variable?: boolean; sort: number;
}
export interface SalaryTemplate {
  id: string; entity_id: string; name: string; version: number; is_default: boolean; active: boolean; notes: string | null; rows: TemplateRow[];
}
export interface AnnexureLine { code: string; name: string; kind: ComponentKind; annual: number; monthly: number; part_of_ctc: boolean; variable: boolean }
export interface Annexure {
  ctc_annual: number; ctc_monthly: number; lines: AnnexureLine[]; deductions: AnnexureLine[];
  gross_monthly: number; employee_deductions_monthly: number; net_monthly_estimate: number; basic_annual: number; pf_wage_base_annual: number; warnings: string[];
}
export interface VariableComponent { code?: string | null; name: string; amount: number; cadence?: string | null; basis?: string | null; retention_months?: number | null }
export interface JoiningBonus { amount: number; schedule: "first_payroll" | "split" | "on_joining" | "custom"; installments?: number | null; payouts?: { date: string; amount: number }[] | null; clawback_months?: number | null }
export type OfferStatus = "draft" | "generated" | "accepted" | "declined" | "expired" | "withdrawn";
/** Particulars printed in the Employment Agreement (Annexure A of the offer letter); blanks print as lines to fill by hand. */
export interface AgreementParticulars { father_name?: string | null; date_of_birth?: string | null; address?: string | null; phone?: string | null; onboarding_months?: number | null; lock_in_months?: number | null }
export interface Offer {
  id: string; ref_no: string | null; version: number; supersedes_id: string | null; status: OfferStatus;
  candidate_id: string; candidate_name: string | null; candidate_email: string | null;
  jd_id: string | null; jd_code: string | null; jd_title: string | null; deployment_id: string | null;
  entity_id: string; entity_code: string | null; entity_name: string | null; template_id: string | null;
  designation: string; department: string | null; reporting_manager: string | null; place_of_posting: string | null; work_location: WorkLocation | null;
  employment_type: "permanent" | "fixed_term"; fixed_term_end: string | null; joining_date: string; validity_date: string;
  probation_months: number; notice_probation_days: number; notice_days: number; deputation: boolean;
  ctc_annual: number; epf: boolean; variable_components: VariableComponent[]; joining_bonus: JoiningBonus | null;
  annexure?: Annexure | null; letter_note: string | null; agreement?: AgreementParticulars | null; pdf_s3_key: string | null; generated_at: string | null;
  decided_at: string | null; decision_note: string | null; created_by_id: string | null; created_by_name: string | null;
  created_at: string; updated_at: string; summary: string; days_to_expiry: number | null; variable_annual: number; total_ctc_annual: number;
  sent_at: string | null; sent_to: string | null; opened_at: string | null; last_reminder_at: string | null; accept_token_expires_at: string | null;
  approval_status: "pending" | "approved" | "rejected" | null; approval_requested_at: string | null; approved_by_id: string | null; approved_by_name: string | null; approved_at: string | null; approval_note: string | null;
  response: { decision: string; typed_name: string | null; email: string | null; at: string; ip: string | null; user_agent?: string | null; otp_verified?: boolean } | null;
  bonus_payouts?: { date: string | null; amount: number; label: string }[]; entity?: LegalEntity;
  appointment_letter?: { id: string; ref_no: string | null; status: string } | null;
}
export interface OfferIn {
  candidate_id?: string | null; new_candidate?: { full_name: string; email: string; phone?: string | null } | null;
  entity_id: string; template_id?: string | null; jd_id?: string | null; deployment_id?: string | null;
  designation: string; department?: string | null; reporting_manager?: string | null; place_of_posting?: string | null; work_location?: WorkLocation | null;
  employment_type?: "permanent" | "fixed_term"; fixed_term_end?: string | null; joining_date: string; validity_date?: string | null;
  probation_months?: number | null; notice_probation_days?: number | null; notice_days?: number | null; deputation?: boolean;
  ctc_annual: number; epf?: boolean | null; variable_components?: VariableComponent[]; joining_bonus?: JoiningBonus | null; letter_note?: string | null; agreement?: AgreementParticulars | null;
}
export interface CandidateContext {
  candidate: { id: string; name: string; email: string | null; phone: string | null; location: string | null; years_of_experience: number | null };
  requirements: { jd_id: string; code: string; title: string; status: string; client_company_id: string | null }[];
  deployments: { id: string; start_date: string | null; status: string | null }[];
  offers: Offer[];
}

export const offersApi = {
  entities: () => api.get<LegalEntity[]>("/legal-entities"),
  patchEntity: (id: string, body: Partial<LegalEntity>) => api.patch<LegalEntity>(`/legal-entities/${id}`, body),
  components: (includeInactive = false) => api.get<SalaryComponent[]>(`/salary/components${includeInactive ? "?include_inactive=true" : ""}`),
  createComponent: (body: Partial<SalaryComponent>) => api.post<SalaryComponent>("/salary/components", body),
  patchComponent: (id: string, body: Partial<SalaryComponent>) => api.patch<SalaryComponent>(`/salary/components/${id}`, body),
  templates: (entityId?: string, includeInactive = false) =>
    api.get<SalaryTemplate[]>(`/salary/templates?${entityId ? `entity_id=${entityId}&` : ""}${includeInactive ? "include_inactive=true" : ""}`),
  createTemplate: (body: { entity_id: string; name: string; is_default?: boolean; notes?: string | null; rows: TemplateRow[] }) =>
    api.post<SalaryTemplate>("/salary/templates", body),
  patchTemplate: (id: string, body: Partial<{ name: string; is_default: boolean; notes: string | null; active: boolean; rows: TemplateRow[] }>) =>
    api.patch<SalaryTemplate>(`/salary/templates/${id}`, body),
  compute: (templateId: string, ctc: number, epf = true) => api.get<Annexure>(`/salary/templates/${templateId}/compute?ctc=${ctc}&epf=${epf}`),
  computeDraft: (rows: TemplateRow[], ctc: number, epf = true) => api.post<Annexure>(`/salary/templates/compute-draft`, { rows, ctc, epf }),
  list: (params: Record<string, string | boolean | undefined> = {}) => {
    const p = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== "" && v !== false) p.set(k, String(v)); });
    return api.get<Offer[]>(`/offers${p.toString() ? `?${p}` : ""}`);
  },
  get: (id: string) => api.get<Offer>(`/offers/${id}`),
  create: (body: OfferIn) => api.post<Offer>("/offers", body),
  patch: (id: string, body: Partial<OfferIn>) => api.patch<Offer>(`/offers/${id}`, body),
  generate: (id: string) => api.post<Offer>(`/offers/${id}/generate`, {}),
  decide: (id: string, decision: "accepted" | "declined" | "withdrawn", note?: string) => api.post<Offer>(`/offers/${id}/decide`, { decision, note: note || null }),
  revise: (id: string) => api.post<Offer>(`/offers/${id}/revise`, {}),
  send: (id: string, kind: "offer" | "reminder" = "offer") => api.post<Offer>(`/offers/${id}/send`, { kind }),
  acceptLink: (id: string) => api.get<{ link: string; expires_at: string | null }>(`/offers/${id}/accept-link`),
  approvals: () => api.get<ApprovalSettings>(`/offers/approvals`),
  requestApproval: (id: string) => api.post<Offer>(`/offers/${id}/request-approval`, {}),
  approve: (id: string, decision: "approved" | "rejected", note?: string) => api.post<Offer>(`/offers/${id}/approve`, { decision, note: note || null }),
  remove: (id: string) => api.delete(`/offers/${id}`),
  candidateContext: (candidateId: string) => api.get<CandidateContext>(`/offers/candidates/${candidateId}/context`),
};

export const inr = (n: number | null | undefined) => n == null ? "—" : "₹" + Math.round(n).toLocaleString("en-IN");
export const lakh = (n: number) => n >= 100000 ? `${(n / 100000).toFixed(n % 100000 ? 2 : 1).replace(/\.?0+$/, "")} L` : `${Math.round(n / 1000)} k`;
/** "₹9.5 L" — the table form of a rupee amount */
export const rlakh = (n: number | null | undefined) => (n == null ? "—" : `₹${lakh(n)}`);
/** InputNumber props that show Indian grouping (9,00,000) while typing */
export const INR_INPUT = {
  formatter: (v: string | number | undefined) => { const d = `${v ?? ""}`.replace(/[^\d]/g, ""); return d ? Number(d).toLocaleString("en-IN") : ""; },
  parser: (v: string | undefined) => Number((v || "").replace(/[^\d]/g, "")) as unknown as 0,
};
/** one date format for every picker and list: 4 Oct 2026 */
export const DATE_FMT = "D MMM YYYY";
export const STATUS_TONE: Record<OfferStatus, { label: string; color: string }> = {
  draft: { label: "Draft", color: "default" }, generated: { label: "Issued", color: "blue" }, accepted: { label: "Accepted", color: "green" },
  declined: { label: "Declined", color: "red" }, expired: { label: "Expired", color: "orange" }, withdrawn: { label: "Withdrawn", color: "default" },
};
export const CALC_LABEL: Record<ComponentCalc, string> = {
  fixed_annual: "Fixed amount per year", pct_ctc: "% of CTC", pct_basic: "% of Basic", pct_of: "% of another component",
  balance: "Balance (closes the CTC)", pf_employer: "Employer PF (12% of Basic, ₹15,000 ceiling)", pf_employee: "Employee PF (12% of Basic, ceiling)",
};
export const KIND_LABEL: Record<ComponentKind, string> = {
  earning: "Earning", employer_contribution: "Employer contribution", deduction: "Deduction", one_time: "One-time",
};
