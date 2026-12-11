/** Typed API for recruitment reports (per-requirement / per-client / team). */
import { api, downloadAuthed } from "./api";

export type ReportLens = "requirements" | "clients" | "team";
export type JdHealth = "good" | "at_risk" | "bad";

export interface RequirementRow {
  jd_id: string;
  code: string;
  title: string;
  client?: string | null;
  department?: string | null;
  priority?: string | null;
  status: string;
  recruiter?: string | null;
  handler?: string | null;
  age_days: number;
  submitted: number;
  interviewing: number;
  offered: number;
  placed: number;
  rejected: number;
  interviews_scheduled: number;
  interviews_completed: number;
  time_to_fill_days?: number | null;
  health: JdHealth;
  submission_sla: "ok" | "at_risk" | "bad";
}

export interface ClientRow {
  client: string;
  requirements: number;
  open: number;
  filled: number;
  submitted: number;
  placed: number;
  good: number;
  bad: number;
  avg_time_to_fill_days?: number | null;
  placement_rate?: number | null;
}

export interface TeamRow {
  user_id: string;
  name: string;
  jds: number;
  submissions: number;
  interviews: number;
  placements: number;
  reports: number;
  reports_approved: number;
  avg_approval_turnaround_days?: number | null;
  approval_rate?: number | null;
  placement_rate?: number | null;
}

function qs(params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const recruitmentReportsApi = {
  requirements: (p: { from?: string; to?: string } = {}) =>
    api.get<{ rows: RequirementRow[] }>(`/reports/recruitment/requirements${qs(p)}`),
  clients: (p: { from?: string; to?: string } = {}) =>
    api.get<{ rows: ClientRow[] }>(`/reports/recruitment/clients${qs(p)}`),
  team: (p: { from?: string; to?: string; by?: "recruiter" | "handler" } = {}) =>
    api.get<{ rows: TeamRow[] }>(`/reports/recruitment/team${qs(p)}`),

  exportXlsx: (lens: ReportLens, p: { from?: string; to?: string; by?: string } = {}) =>
    downloadAuthed(`/reports/recruitment/${lens}.xlsx${qs(p)}`, `recruitment-${lens}.xlsx`),
};
