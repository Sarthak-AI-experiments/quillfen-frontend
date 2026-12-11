/** Typed API helpers for Job Descriptions. */
import { api } from "./api";
import type {
  DuplicateMatch,
  JobDescription, JDStatus, JDSubmission, JDAssignmentStatus,
} from "./types";

/** One row of the cross-requirement pipeline (in-process + selected profiles). */
export interface PipelineRow {
  id: string;
  status: "submitted" | "interviewing" | "offered" | "placed";
  candidate_id: string;
  candidate_name?: string | null;
  candidate_yoe?: number | null;
  score_pct?: number | null;
  resume_run_id?: string | null;
  candidate_resume_document_id?: string | null;
  jd_id: string;
  jd_code: string;
  jd_title: string;
  client_name?: string | null;
  submitted_at: string;
  decided_at?: string | null;
  submitted_by_id?: string | null;
  submitted_by_name?: string | null;
  recruiter_id?: string | null;
  recruiter_name?: string | null;
  /** AI screening for this candidate on THIS requirement — advisory only.
   *  Distinct from score_pct, which is the resume match (a different
   *  instrument): this is the interview verdict out of 10. */
  screening_id?: string | null;
  screening_score?: number | null;
  screening_recommendation?: string | null;
}

/** One audit event on a profile (attached / selected / removed / restored). */
export interface ProfileEvent {
  id: string;
  action: string;
  actor_name?: string | null;
  payload: {
    jd_code?: string; jd_title?: string; candidate_name?: string;
    via?: string; score?: number | null; from?: string; to?: string;
  };
  created_at: string;
}


/** A reachable address on a vendor — SPOC plus any L1/L2/L3 contacts. */
export interface VendorContact {
  email: string;
  name?: string | null;
  label: string;
}

/** A vendor the recruiter can float a requirement to. */
export interface VendorOption {
  company_id: string;
  name: string;
  priority?: string | null;
  contacts: VendorContact[];
  shares_sent: number;
  profiles_received: number;
  last_shared_at?: string | null;
  description?: string | null;
  already_shared: boolean;
}

/** One (requirement, vendor) send — a snapshot of what they were shown. */
export interface VendorShare {
  id: string;
  jd_id: string;
  vendor_company_id: string;
  vendor_name?: string | null;
  contact_email: string;
  contact_name?: string | null;
  sent_title: string;
  sent_description?: string | null;
  monthly_rate?: number | null;
  rate_currency?: string | null;
  status: "sent" | "viewed" | "responded" | "declined";
  channel: "email" | "whatsapp";
  sent_by_id?: string | null;
  sent_by_name?: string | null;
  sent_at?: string | null;
  viewed_at?: string | null;
  responded_at?: string | null;
  response_note?: string | null;
  profiles_received: number;
  created_at: string;
}

/** Float activity for one vendor — for the Vendors list. */
export interface VendorActivity {
  vendor_company_id: string;
  shares_sent: number;
  responded: number;
  last_shared_at?: string | null;
}

/** One vendor's track record. `selected` and `avg_margin` are the columns that
 *  actually decide who to float to next. */
/** A profile that arrived from one vendor float. */
export interface VendorShareProfile {
  assignment_id: string;
  candidate_id: string;
  candidate_name?: string | null;
  candidate_email?: string | null;
  status: string;
  quoted_monthly_rate?: number | null;
  quoted_currency?: string | null;
  resume_document_id?: string | null;
  source?: string | null;
  notes?: string | null;
  submitted_at: string;
}

export interface VendorShareDetail {
  share: VendorShare;
  profiles: VendorShareProfile[];
  margin?: number | null;
}

export interface VendorScorecardRow {
  vendor_company_id: string;
  vendor_name: string;
  priority?: string | null;
  requirements_sent: number;
  viewed: number;
  responded: number;
  profiles: number;
  in_process: number;
  selected: number;
  response_rate?: number | null;
  selection_rate?: number | null;
  median_response_hours?: number | null;
  avg_shared_rate?: number | null;
  avg_margin?: number | null;
  last_shared_at?: string | null;
}

export interface VendorScorecard {
  rows: VendorScorecardRow[];
  window_days?: number | null;
  total_requirements: number;
}

export interface VendorSharePreview {
  subject: string;
  html: string;
  text: string;
  whatsapp_text: string;
}

export interface Commission {
  id: string;
  vendor_company_id: string;
  vendor_name?: string | null;
  candidate_id: string;
  contractor_name?: string | null;
  jd_id?: string | null;
  jd_code?: string | null;
  status: "due" | "invoiced" | "paid" | "waived";
  rate_value?: number | null;
  rate_unit?: string | null;
  annual_ctc?: number | null;
  amount?: number | null;
  currency?: string | null;
  invoice_ref?: string | null;
  invoiced_on?: string | null;
  paid_on?: string | null;
  due_on?: string | null;
  notes?: string | null;
  days_to_due?: number | null;
  created_at: string;
}

export interface Deployment {
  id: string;
  vendor_company_id: string;
  vendor_name?: string | null;
  candidate_id: string;
  contractor_name?: string | null;
  jd_id?: string | null;
  jd_code?: string | null;
  status: "pending" | "active" | "ended";
  origin: "new" | "extension" | "redeployment" | "replacement";
  previous_deployment_id?: string | null;
  monthly_rate?: number | null;
  rate_currency?: string | null;
  role?: string | null;
  work_location?: string | null;
  onboarding_date?: string | null;
  billing_start?: string | null;
  billing_end?: string | null;
  notes?: string | null;
  sow_status: "missing" | "draft" | "sent" | "signed";
  sow_document_id?: string | null;
  days_remaining?: number | null;
  created_at: string;
}

export interface VendorTemplateStatus {
  kind: "nda" | "msa" | "sow";
  using: "custom" | "default" | "none";
  name?: string | null;
  filename?: string | null;
  updated_at?: string | null;
  lost_placeholders: string[];
}

export interface AgreementTemplateRow {
  id: string;
  kind: "nda" | "msa" | "sow";
  name: string;
  description?: string | null;
  filename: string;
  version: number;
  active: boolean;
  uploaded_by_name?: string | null;
  created_at: string;
  /** Placeholders this template asks for that the app cannot fill. */
  unknown_placeholders: string[];
  /** Placeholders the standard template has that this one dropped — they
   *  would render blank. Only meaningful on a custom template. */
  lost_placeholders: string[];
  vendor_company_id?: string | null;
}

export interface VendorAgreement {
  kind: "nda" | "msa";
  status: "missing" | "sent" | "pending_review" | "signed" | "rejected";
  document_id?: string | null;
  name?: string | null;
  sent_at?: string | null;
  signed_at?: string | null;
  uploaded_by_name?: string | null;
  /** Returned by the vendor but not yet confirmed by a human. Carried
   *  separately so a second reply shows even when a signed copy exists. */
  pending_document_id?: string | null;
  pending_name?: string | null;
  pending_received_at?: string | null;
}

export interface VendorAgreementsOut {
  nda: VendorAgreement;
  msa: VendorAgreement;
  warnings: string[];
}

export interface VendorTimelineEvent {
  at: string;
  kind: "floated" | "viewed" | "replied" | "profiles" | "declined" | "record";
  title: string;
  detail?: string | null;
  jd_id?: string | null;
  jd_code?: string | null;
  actor_name?: string | null;
}

export interface VendorOpenRequirement {
  jd_id: string;
  code: string;
  title: string;
  client_name?: string | null;
  location?: string | null;
  priority?: string | null;
  positions: number;
  filled: number;
  budget_monthly?: number | null;
  budget_currency?: string | null;
  description?: string | null;
  already_shared: boolean;
  last_shared_at?: string | null;
  updated_at?: string | null;
}

export const jdApi = {
  search: (body: {
    q?: string;
    status?: JDStatus[];
    assigned_to_user_id?: string;  // "me" | "unassigned" | <user_id>
    client_company_id?: string;
    skills_any?: string[];
    limit?: number;
    offset?: number;
  }) => api.post<JobDescription[]>("/jds/search", body),
  create: (body: Partial<JobDescription> & { title: string }) =>
    api.post<JobDescription>("/jds", body),
  get: (id: string) => api.get<JobDescription>(`/jds/${id}`),
  update: (id: string, body: Partial<JobDescription>) =>
    api.patch<JobDescription>(`/jds/${id}`, body),
  remove: (id: string) => api.delete(`/jds/${id}`),

  assign: (id: string, user_id: string, note?: string) =>
    api.post<JobDescription>(`/jds/${id}/assign`, { user_id, note }),
  unassign: (id: string) => api.post<JobDescription>(`/jds/${id}/unassign`, {}),
  /** Replace the additional recruiters (primary stays assigned_to). */
  setRecruiters: (id: string, user_ids: string[]) =>
    api.put<JobDescription>(`/jds/${id}/recruiters`, { user_ids }),
  /** "Confirm active" — bumps freshness without editing anything. */
  touch: (id: string) => api.post<JobDescription>(`/jds/${id}/touch`, {}),

  setPublished: (id: string, published: boolean) =>
    api.post<JobDescription>(`/jds/${id}/publish?published=${published}`, {}),

  // Submissions
  listSubmissions: (jdId: string) =>
    api.get<JDSubmission[]>(`/jds/${jdId}/submissions`),
  createSubmission: (jdId: string, body: { candidate_id: string; notes?: string; resume_run_id?: string }) =>
    api.post<JDSubmission>(`/jds/${jdId}/submissions`, body),
  /** Who else looks like this person. Reports only — the recruiter decides. */
  checkDuplicates: (jdId: string, body: { candidate_id?: string; email?: string; phone?: string; name?: string }) =>
    api.post<DuplicateMatch[]>(`/jds/${jdId}/duplicate-check`, body),
  /** "Not the same person" — remembered, so the warning stops recurring. */
  dismissDuplicate: (body: { candidate_id: string; other_candidate_id: string; note?: string }) =>
    api.post<{ ok: boolean }>("/jds/duplicate-dismiss", body),
  /** Attach a succeeded analyser run to a requirement — server dedupes/creates
   *  the candidate row from the parsed resume. Idempotent. */
  attachRun: (jdId: string, run_id: string) =>
    api.post<JDSubmission>(`/jds/${jdId}/attach-run`, { run_id }),
  /** Telemetry: the recruiter replaced the client-derived resume template.
   *  A recurring override means that client's template needs fixing. */
  logTemplateOverride: (jdId: string, body: { from_code: string; to_code: string; client?: string }) =>
    api.post<{ ok: boolean }>(`/jds/${jdId}/template-override`, body),
  pipeline: (params?: { state?: "all" | "in_process" | "selected"; limit?: number }) => {
    const u = new URLSearchParams();
    if (params?.state) u.set("state", params.state);
    if (params?.limit) u.set("limit", String(params.limit));
    const qs = u.toString();
    return api.get<{ rows: PipelineRow[] }>(`/jds/pipeline/list${qs ? `?${qs}` : ""}`);
  },
  pipelineHistory: (params?: { assignment_id?: string; limit?: number }) => {
    const u = new URLSearchParams();
    if (params?.assignment_id) u.set("assignment_id", params.assignment_id);
    if (params?.limit) u.set("limit", String(params.limit));
    const qs = u.toString();
    return api.get<{ rows: ProfileEvent[] }>(`/jds/pipeline/history${qs ? `?${qs}` : ""}`);
  },
  updateSubmission: (assignmentId: string, body: { status?: JDAssignmentStatus; notes?: string; resume_run_id?: string }) =>
    api.patch<JDSubmission>(`/jds/submissions/${assignmentId}`, body),
  deleteSubmission: (assignmentId: string) =>
    api.delete(`/jds/submissions/${assignmentId}`),

  // ─── Vendor floating (Phase 1) ────────────────────────────────────────
  /** Per-vendor float activity, keyed by vendor id. */
  vendorActivity: () =>
    api.get<VendorActivity[]>("/jds/vendor-activity/summary"),
  /** Vendor track records. `days` windows it; omit for all-time. */
  vendorScorecard: (days?: number) =>
    api.get<VendorScorecard>(`/jds/vendor-activity/scorecard${days ? `?days=${days}` : ""}`),
  vendorOptions: (jdId: string) =>
    api.get<VendorOption[]>(`/jds/${jdId}/vendor-options`),
  /** Renders the REAL email so the preview is not an approximation. */
  previewVendorShare: (jdId: string, body: {
    sent_title: string; sent_description?: string;
    monthly_rate?: number | null; rate_currency?: string; contact_name?: string;
  }) => api.post<VendorSharePreview>(`/jds/${jdId}/vendor-shares/preview`, body),
  listVendorShares: (jdId: string) =>
    api.get<{ rows: VendorShare[]; budget_monthly?: number | null; budget_currency?: string | null }>(
      `/jds/${jdId}/vendor-shares`),
  createVendorShares: (jdId: string, body: {
    targets: { vendor_company_id: string; contact_email: string; contact_name?: string }[];
    sent_title: string; sent_description?: string;
    monthly_rate?: number | null; rate_currency?: string; channel?: string;
  }) => api.post<VendorShare[]>(`/jds/${jdId}/vendor-shares`, body),
  /** What a vendor actually sent back: their message, profiles, quoted rates. */
  vendorShareDetail: (shareId: string) =>
    api.get<VendorShareDetail>(`/jds/vendor-shares/item/${shareId}/detail`),
  /** Fresh token + re-send. The old link stops working immediately. */
  resendVendorShare: (shareId: string) =>
    api.post<VendorShare>(`/jds/vendor-shares/item/${shareId}/resend`, {}),
  updateVendorShare: (shareId: string, body: { status?: string; response_note?: string }) =>
    api.patch<VendorShare>(`/jds/vendor-shares/item/${shareId}`, body),
  deleteVendorShare: (shareId: string) =>
    api.delete(`/jds/vendor-shares/item/${shareId}`),

  /** Open requirements this vendor could be sent — the vendor-side view. */
  /** One-time commissions owed to recruitment vendors. */
  commissions: (params?: { vendor_id?: string; status?: string; outstanding?: boolean }) => {
    const q = new URLSearchParams();
    if (params?.vendor_id) q.set("vendor_id", params.vendor_id);
    if (params?.status) q.set("status", params.status);
    if (params?.outstanding) q.set("outstanding", "true");
    const s = q.toString();
    return api.get<Commission[]>(`/commissions${s ? `?${s}` : ""}`);
  },
  updateCommission: (id: string, body: Partial<Commission>) =>
    api.patch<Commission>(`/commissions/${id}`, body),
  /** Vendor resources actually working. */
  deployments: (params?: { vendor_id?: string; status?: string; ending_within_days?: number }) => {
    const q = new URLSearchParams();
    if (params?.vendor_id) q.set("vendor_id", params.vendor_id);
    if (params?.status) q.set("status", params.status);
    if (params?.ending_within_days != null) q.set("ending_within_days", String(params.ending_within_days));
    const s = q.toString();
    return api.get<Deployment[]>(`/deployments${s ? `?${s}` : ""}`);
  },
  /** A deployment and everything it followed, oldest first. */
  deploymentChain: (id: string) => api.get<Deployment[]>(`/deployments/${id}`),
  updateDeployment: (id: string, body: Partial<Deployment>) =>
    api.patch<Deployment>(`/deployments/${id}`, body),
  /** Fill the SOW template from this deployment. */
  sowDownloadUrl: (id: string) =>
    api.get<{ url: string; filename: string }>(`/deployments/${id}/sow/download`),
  /** Extend / redeploy / replace — always a NEW deployment. */
  deploymentFollowOn: (id: string, body: {
    origin: "extension" | "redeployment" | "replacement";
    billing_start: string; billing_end: string;
    monthly_rate?: number | null; work_location?: string; contractor_id?: string;
  }) => api.post<Deployment>(`/deployments/${id}/follow-on`, body),
  /** Which template each kind resolves to for one vendor. */
  vendorTemplateStatus: (vendorId: string) =>
    api.get<VendorTemplateStatus[]>(`/agreement-templates/vendor/${vendorId}`),
  /** Drop a vendor's custom template so they fall back to the standard one. */
  resetVendorTemplate: (vendorId: string, kind: string) =>
    api.delete(`/agreement-templates/vendor/${vendorId}/${kind}`),
  /** A link to the template that applies — the starting point for editing. */
  templateDownloadUrl: (kind: string, vendorId?: string) =>
    api.get<{ url: string; filename: string }>(
      `/agreement-templates/download/${kind}${vendorId ? `?vendor_id=${vendorId}` : ""}`,
    ),
  /** The template rendered with sample data — what a real document looks like. */
  previewAgreementTemplate: (kind: string, vendorId?: string) =>
    api.get<{
      html: string; name: string; filename: string; version: number;
      is_custom: boolean; sample: boolean;
      variables: {
        name: string; label: string;
        source: "auto" | "typed" | "fixed";
        sample: string; used: boolean;
      }[];
    }>(`/agreement-templates/preview/${kind}${vendorId ? `?vendor_id=${vendorId}` : ""}`),
  /** A template's editable text — the draft if one exists, else what's published. */
  templateContent: (kind: string, vendorId?: string) =>
    api.get<{
      kind: string; state: string; version: number; name: string;
      blocks: { kind: string; index: number; text?: string | null;
                /** Paragraph content with its inline marks — what the editor edits. */
                html?: string | null;
                style?: string | null; heading: boolean;
                /** Clause nesting depth; -1 when the paragraph isn't numbered. */
                list_level?: number;
                rows?: string[][] | null }[];
      has_draft: boolean; published_version?: number | null;
      dropped_placeholders: string[];
    }>(`/agreement-templates/content/${kind}${vendorId ? `?vendor_id=${vendorId}` : ""}`),
  saveTemplateDraft: (kind: string, blocks: unknown[], vendorId?: string) =>
    api.put(`/agreement-templates/content/${kind}${vendorId ? `?vendor_id=${vendorId}` : ""}`, { blocks }),
  publishTemplate: (kind: string, vendorId?: string) =>
    api.post(`/agreement-templates/content/${kind}/publish${vendorId ? `?vendor_id=${vendorId}` : ""}`, {}),
  discardTemplateDraft: (kind: string, vendorId?: string) =>
    api.delete(`/agreement-templates/content/${kind}/draft${vendorId ? `?vendor_id=${vendorId}` : ""}`),
  restoreTemplateVersion: (templateId: string) =>
    api.post(`/agreement-templates/${templateId}/restore`, {}),
  /** Blank NDA / MSA / SOW templates, admin-managed. */
  agreementTemplates: () =>
    api.get<AgreementTemplateRow[]>("/agreement-templates"),
  registerAgreementTemplate: (body: {
    kind: "nda" | "msa" | "sow"; name: string; description?: string;
    filename: string; s3_key: string; vendor_company_id?: string;
  }) => api.post<AgreementTemplateRow>("/agreement-templates", body),
  deleteAgreementTemplate: (id: string) =>
    api.delete(`/agreement-templates/${id}`),
  /** NDA / MSA status, and the warnings the drawer shows. */
  vendorAgreements: (vendorId: string) =>
    api.get<VendorAgreementsOut>(`/jds/vendor-agreements/${vendorId}`),
  /** Fill the template, email it to the vendor, and await the signed reply. */
  sendVendorAgreement: (vendorId: string, kind: "nda" | "msa") =>
    api.post<VendorAgreementsOut>(`/jds/vendor-agreements/${vendorId}/send/${kind}`, {}),
  /** Confirm a returned document IS the signed agreement — the only thing
   *  that makes it count. */
  approveVendorAgreement: (vendorId: string, documentId: string) =>
    api.post<VendorAgreementsOut>(
      `/jds/vendor-agreements/${vendorId}/review/${documentId}/approve`, {}),
  /** It wasn't the signed agreement. The file is kept, marked rejected. */
  rejectVendorAgreement: (vendorId: string, documentId: string, reason?: string) =>
    api.post<VendorAgreementsOut>(
      `/jds/vendor-agreements/${vendorId}/review/${documentId}/reject`, { reason }),
  /** Email the agreement again, saying why we're asking. */
  requestAgreementResend: (vendorId: string, kind: "nda" | "msa", reason?: string) =>
    api.post<VendorAgreementsOut>(
      `/jds/vendor-agreements/${vendorId}/request-resend/${kind}`, { reason }),
  /** Record a signed agreement that was uploaded. */
  registerVendorAgreement: (vendorId: string, body: {
    kind: "nda" | "msa"; name: string; s3_key: string; content_type?: string;
  }) => api.post<VendorAgreementsOut>(`/jds/vendor-agreements/${vendorId}`, body),
  /** What has actually happened with a vendor — floats, replies, profiles. */
  vendorTimeline: (vendorId: string) =>
    api.get<VendorTimelineEvent[]>(`/jds/vendor-timeline/${vendorId}`),
  vendorOpenRequirements: (vendorId: string) =>
    api.get<VendorOpenRequirement[]>(`/jds/vendor-open-requirements/${vendorId}`),
  /** Send several requirements to one vendor, each with its own rate. */
  bulkShareToVendor: (vendorId: string, body: {
    contact_email: string; contact_name?: string;
    items: { jd_id: string; monthly_rate?: number | null }[];
    rate_currency?: string; channel?: string; note?: string;
  }) => api.post<VendorShare[]>(`/jds/vendor-bulk-share/${vendorId}`, body),

  byCandidate: (candidateId: string) =>
    api.get<JDSubmission[]>(`/jds/by-candidate/${candidateId}`),
};
