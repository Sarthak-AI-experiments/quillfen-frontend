/** Monthly work reports — types mirror app/routers/work_reports.py + services/work_reports.py. */
import { api, downloadAuthed } from "./api";

export type WRStatus = "generated" | "submitted" | "approved" | "rejected" | "resubmitted" | "missing";
export type WRFilter = "all" | "awaiting" | "generated" | "submitted" | "resubmitted" | "approved" | "rejected" | "missing" | "incomplete";

export const STATUS_LABEL: Record<WRStatus, string> = {
  generated: "Generated", submitted: "Pending approval", approved: "Approved",
  rejected: "Rejected", resubmitted: "Resubmitted", missing: "Missing",
};
export const STATUS_TONE: Record<WRStatus, "success" | "warning" | "danger" | "info" | "neutral" | "primary"> = {
  generated: "neutral", submitted: "warning", approved: "success", rejected: "danger", resubmitted: "primary", missing: "danger",
};

export interface WRRow {
  report_id: string | null; user_id: string; month: string; status: WRStatus;
  name: string; employee_code: string | null; email: string | null; designation: string | null; department: string | null; manager?: string | null;
  partial?: boolean; activity_count: number | null; issue_count: number; issues: string[];
  days_logged?: number; hours?: number; days_recorded?: number; working_days?: number; missing_days?: number;
  req_handled?: number; req_completed?: number; submitted?: number; placed?: number; dep_handled?: number; checkins?: number;
  screens_sent?: number; screens_completed?: number; completed?: number; pending?: number; manual_count?: number;
  generated_at?: string | null; submitted_at?: string | null; decided_at?: string | null; decided_by?: string | null; decision_note?: string | null;
}

export interface WRList {
  month: string; month_over: boolean; scope: string;
  can: { generate: boolean; decide: boolean; export: boolean };
  counts: Record<"people" | "generated" | "awaiting" | "submitted" | "resubmitted" | "approved" | "rejected" | "missing" | "incomplete", number>;
  totals: Record<"days_logged" | "hours" | "activity_count" | "req_handled" | "req_completed" | "submitted" | "placed" | "dep_handled" | "checkins" | "screens_sent" | "screens_completed" | "completed" | "pending", number>;
  rows: WRRow[];
}

export interface WRMine { previous_month: string; previous_month_missing: boolean; can_generate_own: boolean; rows: WRRow[] }

export interface WRIssue { code: string; severity: "warning" | "info"; message: string; dates?: string[]; weeks?: string[] }
export interface WRData {
  schema_version: number; month: string; partial: boolean; as_of: string;
  period: { from: string; to: string; until: string };
  employee: { id: string; name: string; email: string; employee_code: string | null; designation: string | null; department: string | null; manager: string | null; hire_date: string | null; exit_date: string | null };
  timesheet: {
    tracked: boolean; working_days: number; days_recorded: number; days_logged: number; full: number; half: number; hours: number; notes: number;
    missing_dates: string[]; by_project: { project_id: string; name: string; days: number }[];
    weeks: { id: string; period_start: string; period_end: string; status: string; locked: boolean; days: number; submitted_at: string | null; decided_at: string | null }[];
    days: {
      date: string; day_type: string | null; hours: number; projects: string[]; note: string | null;
    }[];
    /** Stored AI summary of the month's timesheets, as it stood when the report was collected. */
    ai_summary?: { summary: string; points: string[]; provider: string | null; generated_at: string | null; days_covered: number; covers_until: string | null; stale: boolean } | null;
  };
  manual?: { items: WRActivity[]; count: number };
  requirements: {
    items: { id: string; code: string; title: string; client: string | null; roles: string[]; status: string; category: "completed" | "in_progress" | "pending" | "cancelled"; priority: string | null; positions: number; due_date: string | null; assigned_at: string | null; assigned_in_month: boolean; submitted_in_month: number; placed_in_month: number }[];
    counts: { handled: number; assigned_in_month: number; completed: number; in_progress: number; pending: number; cancelled: number; submitted: number; placed: number; submissions_by_status: Record<string, number> };
    submissions: { id: string; jd_code: string | null; jd_title: string | null; candidate: string | null; status: string; submitted_at: string; decided_at: string | null }[];
    placements: { id: string; jd_code: string | null; jd_title: string | null; candidate: string | null; decided_at: string }[];
  };
  deployments: {
    items: (WRDeployment & { involvement: string[]; checkins_in_month: number })[];
    own: WRDeployment[];
    checkins: { deployment_id: string; candidate: string | null; date: string; health: string; note: string }[];
    counts: { handled: number; active: number; pending: number; ended: number; started_in_month: number; ended_in_month: number; checkins: number };
  };
  screenings: {
    items: { id: string; candidate: string | null; jd_code: string | null; jd_title: string | null; client: string | null; status: string; attempt_no: number; invite_sent_at: string | null; ended_at: string | null; score: number | null; ai_verdict: string | null; decision: string | null; decision_status: string | null; awaiting: boolean }[];
    decisions: { session_id: string; candidate: string | null; jd_code: string | null; score: number | null; decision: string | null; decided_at: string }[];
    counts: { sent: number; completed: number; in_flight: number; awaiting_decision: number; decided: number; lost: number; decisions_recorded: number };
  };
  summary: { total_activities: number; manual_count?: number; completed: number; pending: number; carried_forward: { module: string; label: string; status: string }[]; highlights: string[]; by_module: Record<string, number> };
  issues: WRIssue[];
}
export interface WRDeployment {
  id: string; candidate: string | null; role: string | null; client: string | null; vendor: string | null; payroll: string; status: string; origin: string;
  jd_code: string | null; billing_start: string | null; billing_end: string | null; notes: string | null; started_in_month: boolean; ended_in_month: boolean; continues: boolean;
}
export interface WRActivity {
  id: string; date: string; title: string; description: string; category: string; project_name: string | null;
  link_url: string | null; attachment_name: string | null; has_attachment: boolean; created_at: string; updated_at: string;
}
export interface WRActivityIn {
  activity_date: string; title: string; description: string; category: string; project_name?: string | null;
  link_url?: string | null; attachment_key?: string | null; attachment_name?: string | null; remove_attachment?: boolean;
}
export interface WRActivityList { month: string; categories: string[]; editable: boolean; report_id: string | null; report_status: WRStatus | null; items: WRActivity[] }
export const CATEGORY_LABEL: Record<string, string> = {
  development: "Development", research: "Research", meetings: "Meetings", marketing: "Marketing", documentation: "Documentation",
  client_work: "Client work", training: "Training", support: "Support", other: "Other",
};

export interface WREvent { id: string; event: string; actor: string | null; note: string | null; from_status: string | null; to_status: string | null; created_at: string }
export interface WRDetail extends WRRow {
  data: WRData; employee_note: string | null; generated_by: string | null; generation_count: number; submitted_by: string | null;
  events: WREvent[]; month_over: boolean; is_owner: boolean;
  can: { refresh: boolean; submit: boolean; decide: boolean; reopen: boolean; export: boolean; add_activity: boolean; summarize_month: boolean };
}

export const workReportsApi = {
  list: (month: string, q?: string, status: WRFilter = "all") => {
    const p = new URLSearchParams({ month, status });
    if (q?.trim()) p.set("q", q.trim());
    return api.get<WRList>(`/work-reports?${p}`);
  },
  mine: () => api.get<WRMine>("/work-reports/mine"),
  get: (id: string) => api.get<WRDetail>(`/work-reports/${id}`),
  generate: (month: string, user_ids?: string[]) =>
    api.post<{ created: number; refreshed: number; unchanged: number; frozen: number }>("/work-reports/generate", { month, user_ids }),
  refresh: (id: string) => api.post<WRDetail>(`/work-reports/${id}/refresh`),
  submit: (id: string, note?: string) => api.post<WRDetail>(`/work-reports/${id}/submit`, { note }),
  approve: (id: string, note?: string) => api.post<WRDetail>(`/work-reports/${id}/approve`, { note }),
  reject: (id: string, note: string) => api.post<WRDetail>(`/work-reports/${id}/reject`, { note }),
  reopen: (id: string, note: string) => api.post<WRDetail>(`/work-reports/${id}/reopen`, { note }),
  summarizeMonth: (id: string) => api.post<WRDetail & { summarize_status: string }>(`/work-reports/${id}/summarize-timesheet`),
  activities: (month?: string) => api.get<WRActivityList>(`/work-reports/activities${month ? `?month=${month}` : ""}`),
  addActivity: (body: WRActivityIn) => api.post<WRActivity>("/work-reports/activities", body),
  editActivity: (id: string, body: WRActivityIn) => api.patch<WRActivity>(`/work-reports/activities/${id}`, body),
  deleteActivity: (id: string) => api.delete<{ ok: boolean }>(`/work-reports/activities/${id}`),
  attachmentUrl: (id: string) => api.get<{ url: string; name: string }>(`/work-reports/activities/${id}/attachment`),
  download: (id: string, format: "xlsx" | "pdf", name: string, month: string) =>
    downloadAuthed(`/work-reports/${id}/export?format=${format}`, `work-report-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}-${month}.${format}`),
  downloadTeam: (month: string, q?: string, status: WRFilter = "all") => {
    const p = new URLSearchParams({ month, status });
    if (q?.trim()) p.set("q", q.trim());
    return downloadAuthed(`/work-reports/export?${p}`, `work-reports-${month}.xlsx`);
  },
};
