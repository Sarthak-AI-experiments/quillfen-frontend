/** Typed API helpers for the Query & Ticket Management module. */
import { api } from "./api";

export type TicketCategory =
  | "finance" | "salary" | "reimbursement" | "health" | "documents"
  | "hr_support" | "technical_support" | "client_concern" | "operations" | "other";

export type TicketPriority = "low" | "medium" | "high" | "critical";
export type TicketStatus = "open" | "closed";
export type TicketCommentKind =
  | "comment" | "status_change" | "priority_change" | "assignment" | "closure";

export const TICKET_CATEGORIES: { value: TicketCategory; label: string }[] = [
  { value: "finance",           label: "Finance" },
  { value: "salary",            label: "Salary" },
  { value: "reimbursement",     label: "Reimbursement" },
  { value: "health",            label: "Health" },
  { value: "documents",         label: "Documents" },
  { value: "hr_support",        label: "HR Support" },
  { value: "technical_support", label: "Technical Support" },
  { value: "client_concern",    label: "Client Concern" },
  { value: "operations",        label: "Operations" },
  { value: "other",             label: "Other" },
];

export const TICKET_PRIORITIES: { value: TicketPriority; label: string }[] = [
  { value: "low",      label: "Low" },
  { value: "medium",   label: "Medium" },
  { value: "high",     label: "High" },
  { value: "critical", label: "Critical" },
];

export interface TicketAttachment {
  s3_key: string;
  filename: string;
  content_type?: string | null;
  size?: number | null;
}

export interface Ticket {
  id: string;
  ticket_code: string;
  created_by_id: string | null;
  created_by_name: string | null;
  assignee_id: string | null;
  assignee_name: string | null;
  reporting_manager_id: string | null;
  reporting_manager_name: string | null;
  department: string | null;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  subject: string;
  description: string;
  attachments: TicketAttachment[];
  closure_remarks: string | null;
  closed_by_id: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TicketComment {
  id: string;
  ticket_id: string;
  author_id: string | null;
  author_name: string | null;
  kind: TicketCommentKind;
  body: string | null;
  meta: Record<string, unknown>;
  created_at: string;
}

export interface TicketDetail extends Ticket {
  comments: TicketComment[];
}

export interface TicketListResponse {
  items: Ticket[];
  total: number;
  page: number;
  page_size: number;
}

export interface TicketListParams {
  status?: TicketStatus;
  category?: TicketCategory;
  priority?: TicketPriority;
  assignee_id?: string;
  mine_only?: boolean;
  assigned_to_me?: boolean;
  search?: string;
  page?: number;
  page_size?: number;
}

export interface TicketCreatePayload {
  category: TicketCategory;
  priority: TicketPriority;
  subject: string;
  description: string;
  department?: string;
  attachments?: TicketAttachment[];
}

function qs(params: Record<string, unknown>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || v === false) continue;
    u.set(k, String(v));
  }
  const s = u.toString();
  return s ? `?${s}` : "";
}

export const ticketsApi = {
  list: (params: TicketListParams = {}) =>
    api.get<TicketListResponse>(`/tickets${qs(params as Record<string, unknown>)}`),
  get: (id: string) => api.get<TicketDetail>(`/tickets/${id}`),
  create: (body: TicketCreatePayload) => api.post<Ticket>("/tickets", body),
  update: (id: string, body: { priority?: TicketPriority; assignee_id?: string | null; department?: string | null }) =>
    api.patch<Ticket>(`/tickets/${id}`, body),
  comment: (id: string, body: string) => api.post<TicketComment>(`/tickets/${id}/comments`, { body }),
  close: (id: string, closure_remarks: string) =>
    api.post<Ticket>(`/tickets/${id}/close`, { closure_remarks }),
  reopen: (id: string) => api.post<Ticket>(`/tickets/${id}/reopen`),
};
