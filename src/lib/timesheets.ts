/** Typed API helpers for the Projects & Timesheets module. */
import { api } from "./api";
import type {
  Project, ProjectMember, ProjectMemberRole, ProjectStatus,
  Timesheet, TimesheetEntry, TimesheetStep, TimesheetHistoryStep, TimesheetAuditStep, TimesheetAuditStatsRow, TimesheetStatus,
} from "./types";

/** Expected hours per submitted week — shared by the entry and review UIs. */
export const EXPECTED_WEEK_HOURS = 40;

export const projectApi = {
  list: (params: { status?: string; member_user_id?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set("status", params.status);
    if (params.member_user_id) qs.set("member_user_id", params.member_user_id);
    return api.get<Project[]>(`/projects${qs.toString() ? `?${qs}` : ""}`);
  },
  create: (body: Partial<Project>) => api.post<Project>("/projects", body),
  get: (id: string) => api.get<Project>(`/projects/${id}`),
  update: (id: string, body: Partial<Project>) => api.patch<Project>(`/projects/${id}`, body),
  remove: (id: string) => api.delete(`/projects/${id}`),

  listMembers: (projectId: string) => api.get<ProjectMember[]>(`/projects/${projectId}/members`),
  addMember: (projectId: string, body: { user_id: string; role?: ProjectMemberRole; allocation_pct?: number }) =>
    api.post<ProjectMember>(`/projects/${projectId}/members`, body),
  removeMember: (projectId: string, userId: string) =>
    api.delete(`/projects/${projectId}/members/${userId}`),
};

export const timesheetApi = {
  myWeek: (period_start?: string) =>
    api.get<Timesheet>(`/timesheets/me${period_start ? `?period_start=${period_start}` : ""}`),
  save: (body: {
    period_start: string;
    entries: Array<{ project_id: string; date: string; hours: number; day_type?: string | null; note?: string | null; billable?: boolean | null; custom_fields?: Record<string, unknown> | null }>;
    custom_fields?: Record<string, unknown> | null;
    user_id?: string;
  }) => api.post<Timesheet>("/timesheets/save", body),
  submit: (id: string) => api.post<Timesheet>(`/timesheets/${id}/submit`),
  decide: (id: string, body: { action: "approve" | "reject" | "return"; note?: string }) =>
    api.post<Timesheet>(`/timesheets/${id}/decide`, body),
  bulkDecide: (body: { timesheet_ids: string[]; action: "approve" | "reject" | "return"; note?: string }) =>
    api.post<{ updated: number; skipped: string[] }>("/timesheets/bulk-decide", body),
  reopen: (id: string, note?: string) =>
    api.post<Timesheet>(`/timesheets/${id}/reopen${note ? `?note=${encodeURIComponent(note)}` : ""}`),
  list: (body: {
    user_id?: string;
    approver_id?: string;
    status?: TimesheetStatus[];
    period_start?: string;
    period_end?: string;
    team?: boolean;
    limit?: number;
    offset?: number;
  }) => api.post<Timesheet[]>("/timesheets/list", body),
  get: (id: string) => api.get<Timesheet>(`/timesheets/${id}`),
  steps: (id: string) => api.get<TimesheetStep[]>(`/timesheets/${id}/steps`),
  myHistory: (limit = 200, offset = 0) =>
    api.get<TimesheetHistoryStep[]>(`/timesheets/my/history?limit=${limit}&offset=${offset}`),
  audit: (body: { user_id?: string; steps?: string[]; date_from?: string; date_to?: string; limit?: number; offset?: number }) =>
    api.post<TimesheetAuditStep[]>("/timesheets/audit", body),
  auditStats: (days = 60) => api.get<TimesheetAuditStatsRow[]>(`/timesheets/audit/stats?days=${days}`),
  unlock: (id: string, note: string) => api.post<Timesheet>(`/timesheets/${id}/unlock`, { note }),
  leaveOverlap: (period_start: string) =>
    api.get<{ on_leave_dates: string[]; holiday_dates?: string[]; holiday_names?: Record<string, string> }>(
      `/timesheets/leave-overlap/check?period_start=${period_start}`,
    ),
  teamMissing: (period_start: string) =>
    api.get<Array<{ user_id: string; name: string; status: "none" | "draft" | "returned" | "rejected"; total_hours: number; department?: string; designation?: string }>>(
      `/timesheets/team/missing?period_start=${period_start}`,
    ),
  remind: (body: { user_ids: string[]; period_start: string }) =>
    api.post<{ reminded: number; skipped: string[] }>("/timesheets/remind", body),
  teamDailyUpdates: (day: string) =>
    api.get<{
      day: string;
      people: Array<{
        user_id: string;
        name: string;
        entries: Array<{ project: string; project_code: string; hours: number; day_type?: string | null; note: string }>;
      }>;
      missing: Array<{ user_id: string; name: string }>;
    }>(`/timesheets/team/daily-updates?day=${day}`),
  teamDailyNudge: (user_ids: string[]) =>
    api.post<{ nudged: number }>("/timesheets/team/daily-nudge", { user_ids }),
  projectTotals: (period_start: string, period_end: string) =>
    api.get<Array<{ project_id: string; hours: number; billable: number }>>(
      `/timesheets/reports/project-totals?period_start=${period_start}&period_end=${period_end}`,
    ),
};
