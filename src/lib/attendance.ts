/** Typed API helpers for derived attendance (Phase 1: read-only). */
import { api } from "./api";

/** 1 Oct 2026 policy cutover: hours prefill to 8, blanks stop being a valid
 *  resting state, the composer's absence path is a leave application. Before
 *  this date the composer behaves exactly as it always did. */
export const ATTENDANCE_CUTOVER_ISO = "2026-10-01";

export interface AttendanceCell {
  /** status: present | half_day | leave_paid | leave_unpaid | holiday | weekend | absent */
  s: string;
  /** decided_by: derived | leave | calendar | override */
  d: string;
  /** provisional — still fixable by the person (or 0.5 pending review) */
  p: boolean;
}

export interface AttendanceDayMeta {
  date: string; // ISO
  weekday: string; // Mon..Sun
  kind: "working" | "weekend" | "holiday";
  holiday_name?: string;
}

export interface MyAttendanceMonth {
  month: string; // YYYY-MM
  days: AttendanceDayMeta[];
  cells: Record<string, AttendanceCell>;
}

export interface GridPerson {
  user_id: string;
  name: string;
  email: string;
  department: string;
  zero_project: boolean;
  cells: Record<string, AttendanceCell>;
}

export interface GridKpis {
  provisional_absent: number;
  zero_project_users: number;
  pending_leaves: number;
  adoption_noted: number;
  adoption_owed: number;
  adoption_pct: number | null;
  encashment_liability_days?: number;
}

export interface AttendanceMonthGrid {
  month: string;
  days: AttendanceDayMeta[];
  people: GridPerson[];
  kpis: GridKpis;
  personnel?: { user_id: string; name: string; event: "joined" | "exited"; date: string; rule: string }[];
}

export interface CloseState {
  month: string;
  status: "open" | "closed";
  export_version: number;
  closed_at?: string | null;
  reopened_at?: string | null;
  reopen_reason?: string | null;
}

export const attendanceApi = {
  grid: (month: string, scope?: "reports") =>
    api.get<AttendanceMonthGrid>(`/attendance-days/grid?month=${month}${scope ? `&scope=${scope}` : ""}`),
  myMonth: (month: string) => api.get<MyAttendanceMonth>(`/attendance-days/me?month=${month}`),
  closeState: (month: string) => api.get<CloseState>(`/attendance-days/close-state?month=${month}`),
  close: (month: string) => api.post<{ version: number; people: number; flagged: number; encashed: number }>(
    "/attendance-days/close", { month }),
  reopen: (month: string, reason: string) => api.post("/attendance-days/reopen", { month, reason }),
  override: (body: { user_id: string; day: string; end_day?: string; status: string; reason: string }) =>
    api.patch<{ days: string[] }>("/attendance-days/override", body),
  dayDetail: (userId: string, day: string) =>
    api.get<DayDetail>(`/attendance-days/day-detail?user_id=${userId}&day=${day}`),
  closePreview: (month: string) =>
    api.get<ClosePreview>(`/attendance-days/close-preview?month=${month}`),
};

export interface DayDetail {
  entries: { project: string; hours: number; note: string }[];
  total_hours: number;
  pending_request: {
    id: string; type: string; start_date: string; end_date: string;
    total_days: number; half_day: boolean; note: string;
  } | null;
  verdict: { status: string; decided_by: string; provisional: boolean; override_reason?: string | null } | null;
}

export interface ClosePreview {
  month: string;
  absent_lop_days: number;
  ladder_half_pl: number;
  ladder_half_lop: number;
  flagged_days: number;
  people: { name: string; absent: number; half_pl: number; half_lop: number; flagged: number }[];
}

/** Shared verdict → glyph/tone vocabulary for strips and grids. */
export const ATTENDANCE_GLYPH: Record<string, { glyph: string; label: string; cls: string }> = {
  present:      { glyph: "P", label: "Present",      cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800" },
  half_day:     { glyph: "½", label: "Half day",     cls: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-900/30 dark:text-sky-300 dark:border-sky-800" },
  leave_paid:   { glyph: "L", label: "Paid leave",   cls: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800" },
  leave_unpaid: { glyph: "U", label: "Unpaid leave", cls: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-900/30 dark:text-violet-300 dark:border-violet-800" },
  holiday:      { glyph: "H", label: "Holiday",      cls: "bg-surface-2 text-ink-2 border-line" },
  weekend:      { glyph: "·", label: "Weekend",      cls: "bg-surface-2/60 text-ink-3 border-line" },
  absent:       { glyph: "A", label: "Absent",       cls: "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800" },
  not_tracked:  { glyph: "–", label: "Not tracked",  cls: "bg-surface-2/60 text-ink-3 border-line" },
};

export function attendanceTooltip(cell: AttendanceCell, meta?: AttendanceDayMeta): string {
  const v = ATTENDANCE_GLYPH[cell.s];
  let text = v ? v.label : cell.s;
  if (meta?.holiday_name) text += ` — ${meta.holiday_name}`;
  if (cell.d === "override") text += " (HR override)";
  if (cell.p && cell.s === "absent") text += " — provisional: write the update or apply leave";
  if (cell.p && cell.s === "half_day") text += " — worked half has no update yet";
  return text;
}
