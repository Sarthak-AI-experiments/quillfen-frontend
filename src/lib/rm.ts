/** API helpers for the RM Modules redesign (Team Space wall + unified approvals). */
import { api } from "./api";

export interface DeptTag {
  user_id: string;
  name?: string | null;
}

export interface DeptPost {
  id: string;
  body: string;
  department?: string | null;
  author_id?: string | null;
  author_name?: string | null;
  author_email?: string | null;
  tags: DeptTag[];
  ack_count: number;
  acked_by_me: boolean;
  comment_count: number;
  edited_at?: string | null;
  created_at: string;
}

export interface DeptComment {
  id: string;
  post_id: string;
  author_id?: string | null;
  author_name?: string | null;
  body: string;
  created_at: string;
}

export interface DeptPostPatch {
  body?: string;
  department?: string | null;
  tagged_user_ids?: string[];
}

export interface ApprovalItem {
  kind: "leave" | "timesheet";
  id: string;
  who?: string | null;
  title: string;
  detail: string;
  step?: string | null;
  created_at?: string | null;
  days?: { date: string; weekday: string; hours: number; noted: boolean; day_type?: "full" | "half" | null }[] | null;
  note?: string | null;
  total_days?: number | null;
  notes?: number | null;
}

export interface ApprovalsOut {
  items: ApprovalItem[];
  leave_count: number;
  timesheet_count: number;
}

// ── Live attendance (sourced from the leave tracker) ───────────────────────
export interface LiveAttendanceRow {
  request_id: string;
  user_id: string;
  user_name: string;
  department?: string | null;
  type_code: string;
  type_name: string;
  kind: string;
  color?: string | null;
  start_date: string;
  end_date: string;
  half_day: boolean;
  half_day_slot?: string | null;
}

export interface LiveAttendanceOut {
  date: string;
  on_leave: LiveAttendanceRow[];
  wfh: LiveAttendanceRow[];
  count: number;
}

export const deptWallApi = {
  list: (department?: string, limit?: number) => {
    const u = new URLSearchParams();
    if (department) u.set("department", department);
    if (limit != null) u.set("limit", String(limit));
    const q = u.toString();
    return api.get<DeptPost[]>(`/dept-wall${q ? `?${q}` : ""}`);
  },
  create: (body: string, department?: string | null, tagged_user_ids: string[] = []) =>
    api.post<DeptPost>("/dept-wall", { body, department: department ?? null, tagged_user_ids }),
  update: (id: string, patch: DeptPostPatch) =>
    api.patch<DeptPost>(`/dept-wall/${id}`, patch),
  remove: (id: string) => api.delete<{ ok: true }>(`/dept-wall/${id}`),
  ack: (id: string) =>
    api.post<{ acked: true; ack_count: number }>(`/dept-wall/${id}/ack`),
  unack: (id: string) =>
    api.delete<{ acked: false; ack_count: number }>(`/dept-wall/${id}/ack`),
  comments: (id: string) => api.get<DeptComment[]>(`/dept-wall/${id}/comments`),
  addComment: (id: string, body: string) =>
    api.post<DeptComment>(`/dept-wall/${id}/comments`, { body }),
};

export const liveAttendanceApi = {
  get: (on?: string) =>
    api.get<LiveAttendanceOut>(
      `/leave-requests/live-attendance${on ? `?on=${encodeURIComponent(on)}` : ""}`,
    ),
};

export const approvalsApi = {
  list: () => api.get<ApprovalsOut>("/approvals"),
};
