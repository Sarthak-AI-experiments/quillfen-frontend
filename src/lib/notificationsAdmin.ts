/** Typed API client for the Notification Studio admin endpoints. */
import { api } from "./api";

export interface KindEffective {
  enabled: boolean;
  in_app: boolean;
  email: boolean;
  parties: string[];
  batch_minutes: number;
  escalate_after_hours: number | null;
  renudge_hours: number | null;
}

export interface KindRow {
  kind: string;
  module: string;
  label: string;
  description: string;
  curated: boolean;
  default_parties: string[];
  optional_parties: string[];
  effective: KindEffective;
  customized: boolean;
  editable?: boolean;
}

export interface TemplateFields {
  subject_tmpl?: string | null;
  heading_tmpl?: string | null;
  lead_tmpl?: string | null;
  note_label?: string | null;
  cta_label?: string | null;
}

export interface GalleryCard {
  kind: string;
  label: string;
  module: string;
  audience: string;
  subject?: string;
  html?: string;
  /** Set instead of html when this kind failed to render. */
  error?: string;
}

export interface TemplateVersion {
  id: string;
  subject_tmpl?: string | null;
  heading_tmpl?: string | null;
  lead_tmpl?: string | null;
  note_label?: string | null;
  cta_label?: string | null;
  replaced_by_name?: string | null;
  created_at: string;
}

export interface TemplatePayload {
  /** False when this email's copy can't be changed here — either it's sent
   *  outside the notification pipeline (an override would be ignored) or it's
   *  deliberately locked. `not_editable_reason` says which. */
  editable?: boolean;
  not_editable_reason?: string | null;
  /** Placeholder name -> the value it renders to in the preview. */
  placeholder_samples?: Record<string, string>;
  /** Set on save: placeholders the default had that this edit dropped. */
  dropped_placeholders?: string[];
  kind: string;
  label: string;
  placeholders: Record<string, string>;
  sample_context: Record<string, string>;
  defaults: Required<TemplateFields>;
  effective: TemplateFields & { customized: string[] };
}

export interface OutboxRow {
  id: string;
  kind: string;
  recipient: string;
  subject: string;
  status: string;
  attempts: number;
  last_error: string | null;
  is_digest: boolean;
  created_at: string;
  sent_at: string | null;
}

export interface OutboxDetail extends OutboxRow {
  ses_message_id: string | null;
  reply_to: string | null;
  scheduled_at: string;
  html_body: string;
  text_body: string | null;
}

export interface SuppressionRow {
  id: string;
  email: string;
  reason: string;
  detail: string | null;
  created_at: string;
}

export const notificationsAdminApi = {
  listSettings: () =>
    api.get<{ parties: string[]; kinds: KindRow[] }>("/admin/notifications/settings"),
  putSettings: (kind: string, body: Partial<KindEffective> & { in_app_enabled?: boolean; email_enabled?: boolean }) =>
    api.put<{ kind: string; effective: KindEffective }>(`/admin/notifications/settings/${kind}`, body),
  resetSettings: (kind: string) =>
    api.delete(`/admin/notifications/settings/${kind}`),

  getTemplate: (kind: string) =>
    api.get<TemplatePayload>(`/admin/notifications/templates/${kind}`),
  putTemplate: (kind: string, body: TemplateFields) =>
    api.put<TemplatePayload>(`/admin/notifications/templates/${kind}`, body),
  resetTemplate: (kind: string) =>
    api.delete<TemplatePayload>(`/admin/notifications/templates/${kind}`),
  /** Every curated kind rendered with sample data — the preview wall. */
  templatesGallery: () =>
    api.get<GalleryCard[]>("/admin/notifications/templates-gallery"),
  /** Superseded versions of this kind's copy, newest first. */
  templateVersions: (kind: string) =>
    api.get<TemplateVersion[]>(`/admin/notifications/templates/${kind}/versions`),
  /** Put an earlier version back; the current text is archived first. */
  restoreTemplateVersion: (kind: string, versionId: string) =>
    api.post<TemplatePayload>(`/admin/notifications/templates/${kind}/versions/${versionId}/restore`, {}),
  previewTemplate: (kind: string, body: TemplateFields) =>
    api.post<{ subject: string; html: string; text: string }>(`/admin/notifications/templates/${kind}/preview`, body),
  testSendTemplate: (kind: string, body: TemplateFields) =>
    api.post<{ queued: boolean; to: string; note: string }>(`/admin/notifications/templates/${kind}/test-send`, body),

  listOutbox: (params: { status?: string; kind?: string; recipient?: string; limit?: number; offset?: number }) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    }
    return api.get<{ total: number; rows: OutboxRow[] }>(`/admin/notifications/outbox?${qs}`);
  },
  getOutboxRow: (id: string) =>
    api.get<OutboxDetail>(`/admin/notifications/outbox/${id}`),
  retryOutboxRow: (id: string) =>
    api.post<{ id: string; status: string }>(`/admin/notifications/outbox/${id}/retry`),

  listSuppressions: () =>
    api.get<SuppressionRow[]>("/admin/notifications/suppressions"),
  addSuppression: (body: { email: string; detail?: string }) =>
    api.post("/admin/notifications/suppressions", body),
  removeSuppression: (id: string) =>
    api.delete(`/admin/notifications/suppressions/${id}`),
};
