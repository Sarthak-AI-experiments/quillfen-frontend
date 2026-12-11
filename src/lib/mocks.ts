/** Typed helpers for Mocks & Feedbacks (reuses existing mock-interviews +
 *  users endpoints — no new backend). */
import { api } from "./api";

export interface Mock {
  id: string;
  user_id: string | null;
  candidate_id: string | null;
  bench_weekly_entry_id: string | null;
  mock_date: string;
  mode: string | null;
  domain_skill: string | null;
  panel_member_ids: string[] | null;
  status: string; // pending | completed | qualified | needs_improvement | rejected
  score: number | null;
  panel_feedback: string | null;
  improvement_areas: string | null;
  final_recommendation: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface UserRow { id: string; name: string; email: string }

export const MOCK_STATUSES = ["pending", "completed", "qualified", "needs_improvement", "rejected"] as const;

export const mockApi = {
  list: (params: { user_id?: string; status?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.user_id) qs.set("user_id", params.user_id);
    if (params.status) qs.set("status", params.status);
    return api.get<Mock[]>(`/mock-interviews${qs.toString() ? `?${qs}` : ""}`);
  },
  create: (body: { user_id?: string | null; candidate_id?: string | null; mock_date: string; mode?: string | null; domain_skill?: string | null; panel_member_ids?: string[] | null }) =>
    api.post<Mock>("/mock-interviews", body),
  update: (id: string, body: Partial<Pick<Mock, "status" | "score" | "panel_feedback" | "improvement_areas" | "final_recommendation" | "domain_skill" | "mode">>) =>
    api.patch<Mock>(`/mock-interviews/${id}`, body),
};

export const usersLite = {
  list: () => api.get<UserRow[]>("/users"),
};
