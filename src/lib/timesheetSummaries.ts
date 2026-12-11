/** AI month summaries of timesheets — mirrors app/routers/timesheet_summaries.py. */
import { api } from "./api";

export interface MonthSummaryState {
  month: string;
  /** none = not summarised yet · fresh = matches the entries · stale = entries changed since · empty = nothing written */
  status: "none" | "fresh" | "stale" | "empty";
  entry_count: number;
  days_with_entries: number;
  can_generate: boolean;
  summary: {
    summary: string; points: string[]; provider: string | null; model: string | null; generated_at: string | null;
    days_covered: number; entry_count: number; covers_until: string | null; stale: boolean;
  } | null;
}

export const monthSummaryApi = {
  get: (month: string, userId = "me") => api.get<MonthSummaryState>(`/timesheet-summaries?month=${month}&user_id=${encodeURIComponent(userId)}`),
  generate: (month: string, userId = "me", force = false) =>
    api.post<MonthSummaryState>("/timesheet-summaries", { month, user_id: userId, force }),
};
