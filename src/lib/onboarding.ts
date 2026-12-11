/** Typed API helpers for the Onboarding module. */
import { api, postBlob } from "./api";
import type {
  Onboarding, OnboardingDocTemplate, OnboardingDocument, ChecklistItem,
  OnboardingStep, OnboardingStatus, BgvStatus, OnboardingKind,
  OnboardingSignature, KycVideo, KycMyStatus, FaceMatchResult,
  SigningInputsOut,
} from "./types";

export const onboardingApi = {
  // Templates
  listTemplates: (includeInactive = false, kind?: OnboardingKind) => {
    const qs = new URLSearchParams();
    if (includeInactive) qs.set("include_inactive", "true");
    if (kind) qs.set("kind", kind);
    return api.get<OnboardingDocTemplate[]>(`/onboarding/templates${qs.toString() ? `?${qs}` : ""}`);
  },
  createTemplate: (body: Partial<OnboardingDocTemplate>) =>
    api.post<OnboardingDocTemplate>("/onboarding/templates", body),
  updateTemplate: (id: string, body: Partial<OnboardingDocTemplate>) =>
    api.patch<OnboardingDocTemplate>(`/onboarding/templates/${id}`, body),
  deleteTemplate: (id: string) => api.delete(`/onboarding/templates/${id}`),
  seedDefaults: () => api.post<{ inserted: number }>("/onboarding/templates/seed-defaults"),
  /** Render an HR letter as a PDF for the given user. Returns the blob; caller
   *  decides whether to open it in a new tab or save it. */
  renderLetter: (
    templateId: string,
    body: { user_id: string; overrides?: Record<string, unknown> },
  ): Promise<Blob> => postBlob(`/onboarding/templates/${templateId}/render`, body),

  // HR list / mutate
  list: (body: {
    hr_owner_id?: string;
    kind?: OnboardingKind;
    status?: OnboardingStatus[];
    bgv_status?: BgvStatus[];
    only_overdue?: boolean;
    limit?: number;
    offset?: number;
  }) => api.post<Onboarding[]>("/onboarding/list", body),
  invite: (body: {
    email: string; name: string; phone?: string;
    role_title?: string; department?: string;
    start_date?: string; location?: string; due_date?: string;
    custom_fields?: Record<string, unknown>;
    send_email?: boolean;
    project_ids?: string[];
  }) => api.post<Onboarding>("/onboarding/invite", body),
  initiateOffboarding: (body: {
    user_id: string;
    last_working_day?: string;
    notes?: string;
    custom_fields?: Record<string, unknown>;
  }) => api.post<Onboarding>("/onboarding/offboarding/initiate", body),
  get: (id: string) => api.get<Onboarding>(`/onboarding/${id}`),
  update: (id: string, body: Partial<Onboarding>) =>
    api.patch<Onboarding>(`/onboarding/${id}`, body),
  decide: (id: string, body: { action: "complete" | "reject" | "withdraw" | "reopen"; note?: string; force?: boolean }) =>
    api.post<Onboarding>(`/onboarding/${id}/decide`, body),
  setBgv: (id: string, body: { bgv_status: BgvStatus; note?: string }) =>
    api.post<Onboarding>(`/onboarding/${id}/bgv`, body),
  steps: (id: string) => api.get<OnboardingStep[]>(`/onboarding/${id}/steps`),

  // Documents
  checklist: (id: string) => api.get<ChecklistItem[]>(`/onboarding/${id}/checklist`),
  registerDocument: (id: string, body: {
    template_id: string; s3_key: string; filename: string;
    content_type?: string; size?: number;
    candidate_note?: string;
    custom_fields?: Record<string, unknown>;
  }) => api.post<OnboardingDocument>(`/onboarding/${id}/documents`, body),
  reviewDocument: (documentId: string, body: { action: "approve" | "reject" | "request_resubmit"; note?: string }) =>
    api.post<OnboardingDocument>(`/onboarding/documents/${documentId}/review`, body),
  // Soft-removes a single upload on a multi-file template. Server flips
  // `current=false` + `status=superseded`. Single-file templates reject this.
  removeDocument: (documentId: string) =>
    api.delete<OnboardingDocument>(`/onboarding/documents/${documentId}`),
  downloadUrl: (documentId: string) =>
    api.get<{ url: string }>(`/onboarding/documents/${documentId}/download`),

  // In-app signing (Phase 2). Candidate-only — HR cannot sign on their behalf.
  // The response now includes a `ready_to_sign` flag — for Jinja-rendered
  // templates we won't have a URL/hash until HR has filled the per-candidate
  // inputs, in which case the UI should render a "Waiting on HR" state.
  signPrepare: (onboardingId: string, templateId: string) =>
    api.post<{
      template_id: string;
      template_name: string;
      template_code: string;
      ready_to_sign: boolean;
      missing_required: string[];
      unsigned_pdf_url: string;
      unsigned_pdf_sha256: string;
      candidate_fields: Record<string, { type: string; label: string; required?: boolean; placeholder?: string; enum?: string[] }>;
      candidate_inputs: Record<string, unknown>;
    }>(`/onboarding/${onboardingId}/sign/prepare`, { template_id: templateId }),
  candidateUpdateSigningInputs: (onboardingId: string, templateCode: string, inputs: Record<string, unknown>) =>
    api.patch<{
      template_id: string;
      template_name: string;
      template_code: string;
      ready_to_sign: boolean;
      missing_required: string[];
      unsigned_pdf_url: string;
      unsigned_pdf_sha256: string;
      candidate_fields: Record<string, { type: string; label: string; required?: boolean; placeholder?: string; enum?: string[] }>;
      candidate_inputs: Record<string, unknown>;
    }>(`/onboarding/${onboardingId}/candidate-signing-inputs/${templateCode}`, { inputs }),
  signSubmit: (onboardingId: string, body: {
    template_id: string;
    typed_name: string;
    signature_png_data_url: string;
  }) =>
    api.post<{ signature_id: string; document_id: string; signed_pdf_url: string }>(
      `/onboarding/${onboardingId}/sign/submit`, body,
    ),
  listSignatures: (onboardingId: string) =>
    api.get<OnboardingSignature[]>(`/onboarding/${onboardingId}/signatures`),

  // HR fills the per-candidate inputs for a Jinja-rendered signable PDF
  // (offer letter / NDA / MSA / BGV consent). GET returns the schema +
  // defaults + saved values so the form can render dynamically.
  getSigningInputs: (onboardingId: string, templateCode: string) =>
    api.get<SigningInputsOut>(`/onboarding/${onboardingId}/signing-inputs/${templateCode}`),
  updateSigningInputs: (onboardingId: string, templateCode: string, inputs: Record<string, unknown>) =>
    api.patch<SigningInputsOut>(`/onboarding/${onboardingId}/signing-inputs/${templateCode}`, { inputs }),

  // Video KYC (Phase 3). Candidate-only; HR never gets these.
  kycPresign: (onboardingId: string, body: { content_type: string; filename?: string }) =>
    api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
      `/onboarding/${onboardingId}/kyc/presign`, body,
    ),
  kycSubmit: (onboardingId: string, body: {
    s3_key: string;
    content_type?: string;
    size?: number;
    duration_ms?: number;
    snapshot_png_data_url?: string;
  }) => api.post<KycVideo>(`/onboarding/${onboardingId}/kyc/submit`, body),
  myKycStatus: (onboardingId: string) =>
    api.get<KycMyStatus>(`/onboarding/${onboardingId}/kyc/me`),
  // HR-only — returns full history including non-current rows.
  listKyc: (onboardingId: string) =>
    api.get<KycVideo[]>(`/onboarding/${onboardingId}/kyc`),
  reviewKyc: (kycId: string, body: { action: "approve" | "reject" | "request_resubmit"; note?: string }) =>
    api.post<KycVideo>(`/onboarding/kyc/${kycId}/review`, body),
  kycDownloadUrl: (kycId: string, kind: "video" | "snapshot" = "video") =>
    api.get<{ url: string }>(`/onboarding/kyc/${kycId}/download?kind=${kind}`),

  // Face match (Phase 4). HR-only — candidate never sees these endpoints.
  runFaceMatch: (onboardingId: string, body?: {
    aadhaar_template_code?: string;
    pan_template_code?: string;
    threshold_pct?: number;
  }) => api.post<FaceMatchResult>(`/onboarding/${onboardingId}/face-match/run`, body || {}),
  latestFaceMatch: (onboardingId: string) =>
    api.get<FaceMatchResult | null>(`/onboarding/${onboardingId}/face-match/latest`),
  listFaceMatch: (onboardingId: string) =>
    api.get<FaceMatchResult[]>(`/onboarding/${onboardingId}/face-match`),
  overrideFaceMatch: (resultId: string, body: {
    hr_override?: "match" | "mismatch" | null;
    hr_note?: string;
  }) => api.post<FaceMatchResult>(`/onboarding/face-match/${resultId}/override`, body),

  // Candidate self / Member self
  myOnboarding: (kind?: OnboardingKind) =>
    api.get<Onboarding | null>(`/onboarding/me${kind ? `?kind=${kind}` : ""}`),

  // Reports
  funnel: () => api.get<Array<{ status: string; count: number }>>("/onboarding/reports/funnel"),
  perHr: () => api.get<Array<{ hr_owner_id: string | null; status: string; count: number }>>("/onboarding/reports/per-hr"),
  stuck: (days = 7) => api.get<Onboarding[]>(`/onboarding/reports/stuck?days=${days}`),
  bgvReport: () => api.get<Array<{ bgv_status: string; count: number }>>("/onboarding/reports/bgv"),

  // Public invite endpoints
  verifyInvite: (token: string) =>
    api.post<{ candidate_email: string; candidate_name: string; onboarding_id: string; expires_at: string }>(
      "/onboarding/invite/verify", { token },
    ),
  acceptInvite: (token: string, new_password: string) =>
    api.post<{ access_token: string; refresh_token: string; user: { id: string; email: string; name: string } }>(
      "/onboarding/invite/accept", { token, new_password },
    ),
};
