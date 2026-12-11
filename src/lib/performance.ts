/** Performance reviews API client (Ops > Performance). */
import { api } from "./api";

export interface KraItem { key: string; value: number }

export interface PerfReview {
  id: string;
  user_id: string;
  user_name?: string | null;
  cycle: string;
  period: string; // monthly | weekly
  score: number;
  goals_met: number;
  goals_total: number;
  note?: string | null;
  kras?: KraItem[] | null;
  strengths?: string[] | null;
  focus_areas?: string[] | null;
  reviewer_id?: string | null;
  reviewer_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PerfReviewUpsert {
  user_id: string;
  cycle: string;
  period?: string;
  score: number;
  goals_met?: number;
  goals_total?: number;
  note?: string | null;
  kras?: KraItem[] | null;
  strengths?: string[] | null;
  focus_areas?: string[] | null;
}

export const perfApi = {
  list: (period?: string) => api.get<PerfReview[]>(`/performance${period ? `?period=${period}` : ""}`),
  upsert: (body: PerfReviewUpsert) => api.post<PerfReview>("/performance", body),
};

export const DEFAULT_KRAS = ["Delivery quality", "Client communication", "Timesheet compliance", "Skill growth"];
