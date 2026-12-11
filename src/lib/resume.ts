/** Resume machinery — templates and analyser runs.
 *  Extracted from lib/bench.ts (2026-08-30): seven of its nine importers were
 *  resume consumers (JDs, analyser, settings), not bench. Zero API change. */
import { api } from "./api";
import type {
  ResumeTemplate, ResumeRun, ResumeUsageRow, Candidate,
} from "./types";




export const resumeTemplateApi = {
  list: (includeInactive = false) =>
    api.get<ResumeTemplate[]>(`/resume-templates${includeInactive ? "?include_inactive=true" : ""}`),
  create: (body: { code: string; name: string; description?: string; category?: string; s3_key: string; filename: string }) =>
    api.post<ResumeTemplate>("/resume-templates", body),
  update: (id: string, body: Partial<ResumeTemplate>) =>
    api.patch<ResumeTemplate>(`/resume-templates/${id}`, body),
  remove: (id: string) => api.delete(`/resume-templates/${id}`),
};

export interface ClientTemplateRow {
  company_id: string;
  company_name: string;
  template_code?: string | null;
}

/** Which template each client's resumes use. Many clients → one template. */
export interface TemplateMapping {
  house_template_code: string;
  clients: ClientTemplateRow[];
}

export interface AdhocAnalyzeResponse {
  score_pct: number | null;
  recommendations: string[];
  output_url: string;
  output_filename: string;
  model: string | null;
  total_tokens: number | null;
  duration_ms: number | null;
}

export interface HtmlAnalyzeResponse {
  score_pct: number | null;
  score_before: number | null;
  score_after: number | null;
  recommendations: string[];
  applied_recommendations: string[];
  resume: Record<string, unknown>;
  preview_html: string;
  preview_html_highlighted: string | null;
  pdf_url: string;
  pdf_filename: string;
  docx_url: string | null;
  docx_filename: string | null;
  model: string | null;
  total_tokens: number | null;
  duration_ms: number | null;
}

export const resumeApi = {
  analyze: (body: {
    candidate_id: string; template_id: string;
    jd_text?: string; jd_s3_key?: string; jd_filename?: string;
  }) => api.post<ResumeRun>("/resume/analyze", body),
  analyzeAdhoc: (body: {
    template_id: string;
    cv_s3_key: string; cv_filename: string;
    jd_id?: string; jd_text?: string; jd_s3_key?: string; jd_filename?: string;
  }) => api.post<AdhocAnalyzeResponse>("/resume/analyze-adhoc", body),
  // Async pair for DOCX adhoc — same shape as the HTML async pair.
  analyzeAdhocAsync: (body: {
    template_id: string;
    cv_s3_key: string; cv_filename: string;
    jd_id?: string; jd_text?: string; jd_s3_key?: string; jd_filename?: string;
  }) => api.post<{ run_id: string; status: string }>("/resume/analyze-adhoc-async", body),
  analyzeAdhocAsyncStatus: (runId: string) =>
    api.get<{
      run_id: string;
      status: "queued" | "running" | "succeeded" | "failed";
      error?: string;
      result?: AdhocAnalyzeResponse;
      queue_position?: number | null;
      queue_size?: number | null;
    }>(`/resume/analyze-adhoc-async/${runId}`),

  // HTML/CSS-based templates (option-2 architecture)
  listHtmlTemplates: () =>
    api.get<{ code: string; name: string; description: string }[]>("/resume/html-templates"),
  /** Client → template mapping. Many clients can share one template. */
  getTemplateMapping: () =>
    api.get<TemplateMapping>("/resume/template-mapping"),
  setTemplateMapping: (body: { company_ids: string[]; template_code: string | null }) =>
    api.put<TemplateMapping>("/resume/template-mapping", body),
  renderPreview: (body: { template_code: string; resume: Record<string, unknown> }) =>
    api.post<{ html: string }>("/resume/render-preview", body),
  analyzeHtml: (body: {
    template_code: string;
    cv_s3_key: string; cv_filename: string;
    jd_id?: string; jd_text?: string; jd_s3_key?: string; jd_filename?: string;
  }) => api.post<HtmlAnalyzeResponse>("/resume/analyze-html", body),
  // Async pair used by the bulk-upload UI: enqueue, then poll.
  analyzeHtmlAsync: (body: {
    template_code: string;
    cv_s3_key: string; cv_filename: string;
    jd_id?: string; jd_text?: string; jd_s3_key?: string; jd_filename?: string;
  }) => api.post<{ run_id: string; status: string }>("/resume/analyze-html-async", body),
  analyzeHtmlAsyncStatus: (runId: string) =>
    api.get<{
      run_id: string;
      status: "queued" | "running" | "succeeded" | "failed";
      error?: string;
      result?: HtmlAnalyzeResponse;
      queue_position?: number | null;
      queue_size?: number | null;
    }>(`/resume/analyze-html-async/${runId}`),
  listRuns: (params: { candidate_id?: string; actor_id?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.candidate_id) qs.set("candidate_id", params.candidate_id);
    if (params.actor_id) qs.set("actor_id", params.actor_id);
    if (params.limit) qs.set("limit", String(params.limit));
    return api.get<ResumeRun[]>(`/resume/runs${qs.toString() ? `?${qs}` : ""}`);
  },
  downloadRun: (runId: string) => api.get<{ url: string }>(`/resume/runs/${runId}/download`),
  /** Best-effort contact extraction from an uploaded resume (text layer, no OCR). */
  parseContact: (body: { cv_s3_key: string; cv_filename: string }) =>
    api.post<{ name?: string | null; email?: string | null; phone?: string | null }>("/resume/parse-contact", body),
  usage: () => api.get<ResumeUsageRow[]>("/resume/usage"),
};
