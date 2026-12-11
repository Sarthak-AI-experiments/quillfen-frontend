/** Deployments — who is running where, and what ends soon. */
import { api } from "./api";

export type DeploymentStatus = "pending" | "active" | "ended";
export type DeploymentOrigin = "new" | "extension" | "redeployment" | "replacement";

export interface Deployment {
  id: string;
  archived_at?: string | null;
  vendor_company_id: string | null;
  vendor_name?: string | null;
  /** in_house = Acme payroll · vendor = a vendor's person */
  payroll: "in_house" | "vendor";
  /** set when the status is derived from an expired end date */
  ended_reason?: string | null;
  candidate_id: string;
  contractor_name?: string | null;
  jd_id?: string | null;
  jd_code?: string | null;
  status: DeploymentStatus;
  origin: DeploymentOrigin;
  previous_deployment_id?: string | null;
  /** Omitted by the API for callers without the financial grant. */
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
  rm_owner_id?: string | null;
  rm_owner_name?: string | null;
  last_checkin_health?: "good" | "watch" | "problem" | null;
  last_checkin_date?: string | null;
  created_at: string;
}

export interface Checkin {
  id: string;
  health: "good" | "watch" | "problem";
  note: string;
  checkin_date: string;
  author_name?: string | null;
  created_at: string;
}

export interface DeploymentCreate {
  candidate_id?: string | null;
  full_name?: string | null;
  client_company_id?: string | null;
  client_name?: string | null;
  jd_id?: string | null;
  origin?: "new" | "redeployment";
  status?: "pending" | "active";
  onboarding_date?: string | null;
  billing_start?: string | null;
  billing_end?: string | null;
  role?: string | null;
  work_location?: string | null;
  monthly_rate?: number | null;
  rm_owner_id?: string | null;
}

export const deploymentApi = {
  create: (body: DeploymentCreate) => api.post<Deployment>("/deployments", body),
  clients: () => api.get<{ id: string; name: string }[]>("/deployments/clients"),
  archive: (id: string) => api.delete<Deployment>(`/deployments/${id}`),
  restore: (id: string) => api.post<Deployment>(`/deployments/${id}/restore`, {}),
  list: (params: { vendor_id?: string; status?: string; ending_within_days?: number; archived?: boolean } = {}) => {
    const qs = new URLSearchParams();
    if (params.archived) qs.set("archived", "true");
    if (params.vendor_id) qs.set("vendor_id", params.vendor_id);
    if (params.status) qs.set("status", params.status);
    if (params.ending_within_days != null) qs.set("ending_within_days", String(params.ending_within_days));
    const q = qs.toString();
    return api.get<Deployment[]>(`/deployments${q ? `?${q}` : ""}`);
  },
  /** The deployment and everything it followed, oldest first. */
  chain: (id: string) => api.get<Deployment[]>(`/deployments/${id}`),
  update: (id: string, body: Partial<Pick<Deployment,
    "status" | "monthly_rate" | "rate_currency" | "role" | "work_location" |
    "onboarding_date" | "billing_start" | "billing_end" | "notes" | "rm_owner_id" | "payroll" | "vendor_company_id">>) =>
    api.patch<Deployment>(`/deployments/${id}`, body),
  /** File the client's SOW — deployments receive paper, never issue it. */
  uploadSow: (id: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return api.postForm<Deployment>(`/deployments/${id}/sow`, fd);
  },
  checkins: (id: string) => api.get<Checkin[]>(`/deployments/${id}/checkins`),
  addCheckin: (id: string, body: { health: Checkin["health"]; note: string }) =>
    api.post<Checkin>(`/deployments/${id}/checkins`, body),
  followOn: (id: string, body: {
    origin: Exclude<DeploymentOrigin, "new">;
    billing_start: string;
    billing_end: string;
    monthly_rate?: number;
    work_location?: string;
    contractor_id?: string;
  }) => api.post<Deployment>(`/deployments/${id}/follow-on`, body),
};
