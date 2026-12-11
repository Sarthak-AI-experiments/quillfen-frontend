/** Typed API helpers for the Attendance & Leave module. */
import { api } from "./api";
export interface LeavePreview {
  approver_name?: string | null;
  base_days: number;
  sandwich_days: number;
  total_days: number;
  breakdown: { days: string[]; with_request?: string | null }[];
  available: number | null;
  lop_projection: number;
  messages: string[];
}

export interface LeaveLedgerStatement {
  year: number;
  balance: number;
  entries: {
    id: string; date: string; kind: string; days: number; balance: number;
    note: string; request_id?: string | null; leave_type_id: string;
  }[];
}

import type {
  LeaveType, LeaveBalance, LeaveRequest, LeaveRequestStep,
  Holiday, TeamMemberOverview, LeaveStatus,
} from "./types";

export const leaveApi = {
  // Types
  listTypes: (includeInactive = false) =>
    api.get<LeaveType[]>(`/leave-types${includeInactive ? "?include_inactive=true" : ""}`),
  createType: (body: Partial<LeaveType>) => api.post<LeaveType>("/leave-types", body),
  updateType: (id: string, body: Partial<LeaveType>) => api.patch<LeaveType>(`/leave-types/${id}`, body),
  deleteType: (id: string) => api.delete(`/leave-types/${id}`),

  // Policies

  // Balances
  myBalances: (year?: number) =>
    api.get<LeaveBalance[]>(`/leave-balances/me${year ? `?year=${year}` : ""}`),
  listBalances: (params: { user_id?: string; year?: number }) => {
    const qs = new URLSearchParams();
    if (params.user_id) qs.set("user_id", params.user_id);
    if (params.year) qs.set("year", String(params.year));
    return api.get<LeaveBalance[]>(`/leave-balances?${qs.toString()}`);
  },
  upsertBalance: (body: { user_id: string; leave_type_id: string; year: number; entitled?: number; carried_forward?: number; notes?: string }) =>
    api.post<LeaveBalance>("/leave-balances/upsert", body),

  // Requests
  apply: (body: {
    leave_type_id: string;
    start_date: string;
    end_date: string;
    half_day?: boolean;
    half_day_slot?: "first" | "second";
    note?: string;
    attachments?: Array<{ s3_key: string; filename: string; content_type?: string | null; size?: number | null }>;
    custom_fields?: Record<string, unknown>;
    user_id?: string;
  }) => api.post<LeaveRequest>("/leave-requests", body),
  list: (body: {
    user_id?: string;
    approver_id?: string;
    status?: LeaveStatus[];
    leave_type_id?: string;
    start_date?: string;
    end_date?: string;
    team?: boolean;
    scoped?: boolean;
    limit?: number;
    offset?: number;
  }) => api.post<LeaveRequest[]>("/leave-requests/list", body),
  preview: (body: {
    leave_type_id: string; start_date: string; end_date: string;
    half_day?: boolean; user_id?: string;
  }) => api.post<LeavePreview>("/leave-requests/preview", body),
  myLedger: (year?: number) =>
    api.get<LeaveLedgerStatement>(`/leave-ledger/me${year ? `?year=${year}` : ""}`),
  userLedger: (userId: string, year?: number) =>
    api.get<LeaveLedgerStatement>(`/leave-ledger/${userId}${year ? `?year=${year}` : ""}`),
  get: (id: string) => api.get<LeaveRequest>(`/leave-requests/${id}`),
  steps: (id: string) => api.get<LeaveRequestStep[]>(`/leave-requests/${id}/steps`),
  decide: (id: string, body: { action: "approve" | "reject" | "request_clarification" | "add_note"; note?: string; custom_fields?: Record<string, unknown> }) =>
    api.post<LeaveRequest>(`/leave-requests/${id}/decide`, body),
  bulkDecide: (body: { request_ids: string[]; action: "approve" | "reject"; note?: string }) =>
    api.post<{ updated: number; skipped: string[] }>("/leave-requests/bulk-decide", body),
  attachmentUrl: (id: string, index: number) => api.get<{ url: string; filename: string | null }>(`/leave-requests/${id}/attachments/${index}/url`),
  withdraw: (id: string, note?: string) =>
    api.post<LeaveRequest>(`/leave-requests/${id}/withdraw${note ? `?note=${encodeURIComponent(note)}` : ""}`, {}),
  reply: (id: string, note: string) =>
    api.post<LeaveRequest>(`/leave-requests/${id}/reply?note=${encodeURIComponent(note)}`, {}),
  teamOverview: () => api.get<TeamMemberOverview[]>("/leave-requests/team/overview"),

  // Holidays
  listHolidays: (year?: number) =>
    api.get<Holiday[]>(`/holidays${year ? `?year=${year}` : ""}`),
  createHoliday: (body: Partial<Holiday>) => api.post<Holiday>("/holidays", body),
  updateHoliday: (id: string, body: Partial<Holiday>) => api.patch<Holiday>(`/holidays/${id}`, body),
  deleteHoliday: (id: string) => api.delete(`/holidays/${id}`),

  // Comp-off
};
