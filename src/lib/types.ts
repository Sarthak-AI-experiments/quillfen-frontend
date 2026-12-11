// Hand-written; swap to OpenAPI-generated via `pnpm gen:api`.

export interface Me {
  id: string;
  email: string;
  name: string;
  profile_id?: string | null;
  profile_name?: string | null;
  is_admin: boolean;
  is_candidate: boolean;
  active: boolean;
}

// ─── Permissions (Phase 2) ──────────────────────────────────────────────
export type PermissionAction = "view" | "create" | "edit" | "delete" | "export";
export type PermissionScope = "none" | "own" | "team" | "department" | "all";

export interface PermissionEntry {
  module: string;
  action: PermissionAction;
  scope: PermissionScope;
}

export interface ProfileSummary {
  id: string;
  name: string;
  description?: string | null;
  is_system: boolean;
  permissions: PermissionEntry[];
  members?: number;
  member_names?: string[];
}

export interface PermissionSetSummary {
  id: string;
  name: string;
  description?: string | null;
  permissions: PermissionEntry[];
}

export interface MyPermissions {
  is_admin: boolean;
  profile?: ProfileSummary | null;
  permission_sets: PermissionSetSummary[];
  /** modules gated by a server-side email allowlist that this user is outside of — is_admin is not a bypass for these */
  locked_modules?: string[];
  effective: Record<string, Partial<Record<PermissionAction, PermissionScope>>>;
}

export type CustomFieldType =
  | "text" | "long_text" | "number" | "currency"
  | "date" | "datetime"
  | "single_select" | "multi_select" | "checkbox"
  | "url" | "email" | "phone" | "user_ref";

export interface CustomFieldDefinition {
  id: string;
  key: string;
  label: string;
  type: CustomFieldType;
  options?: string[] | null;
  config?: Record<string, unknown>;
  required: boolean;
  order: number;
  archived: boolean;
  created_at?: string;
}

export interface CustomFieldDefinitionList {
  definitions: CustomFieldDefinition[];
  active_count: number;
  max_active: number;
}

export type LeadState =
  | "NEW" | "QUALIFIED" | "CONTACTED" | "IN_FOLLOW_UP" | "ENGAGED"
  | "MEETING_SCHEDULED" | "PROPOSAL_SENT" | "NEGOTIATION" | "PARKED"
  | "CLOSED_WON" | "CLOSED_LOST" | "DISQUALIFIED";

export interface Lead {
  id: string;
  full_name: string;
  primary_email?: string | null;
  primary_phone?: string | null;
  source?: string | null;
  // Lifecycle state — READ-ONLY from the FE. Changes go through
  // POST /leads/{id}/transition {to_state, reason}, not create/update.
  state: LeadState;
  contact_id?: string | null;
  demand_signal?: string | null;
  qual_need?: string | null;
  qual_authority?: string | null;
  qual_uses_contract_staffing?: boolean | null;
  lead_score?: number | null;
  parked_until?: string | null;
  disqualify_reason?: string | null;
  notes?: string | null;
  tags?: string[] | null;
  owner_id?: string | null;
  created_by?: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface SavedView {
  id: string;
  user_id: string;
  entity_type: string;
  name: string;
  config: Record<string, unknown>;
  is_default: boolean;
  is_shared: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserRow {
  id: string;
  email: string;
  name: string;
  active: boolean;
  /** Attendance derives from daily notes; roles that never write notes are marked not tracked. */
  attendance_tracked?: boolean;
  manager_id?: string | null;
  secondary_manager_id?: string | null;
  gender?: string | null;
  hire_date?: string | null;
  exit_date?: string | null;
  probation_days?: number | null;
  profile_id?: string | null;
  profile_name?: string | null;
  created_at: string;
}

// ── Phase 2 ─────────────────────────────────────────────────────────────

export type CompanyType = "vendor" | "client";
export type CompanyStatus = "active" | "inactive" | "prospect";
export type CompanyPriority = "A" | "B" | "C";
export type ContactLevel = "L1" | "L2" | "L3";
export type CompanySegment = "MNC" | "GCC" | "Enterprise" | "MidMarket";

// ── Lead import (CSV) ──────────────────────────────────────────────────────
// Fields a CSV column can map onto. full_name is required.
export type LeadField =
  | "full_name" | "primary_email" | "primary_phone" | "source" | "demand_signal";

// ── Sales contacts (separate from L1/L2/L3 escalation contacts) ────────────
export type ContactRoleInDeal = "decision_maker" | "influencer" | "gatekeeper";

export interface SalesContact {
  id: string;
  company_id: string;
  full_name: string;
  designation?: string | null;
  email?: string | null;
  phone?: string | null;
  linkedin_url?: string | null;
  timezone?: string | null;
  role_in_deal?: ContactRoleInDeal | null;
  created_at: string;
  updated_at: string;
}

// ── Lead duplicates / merge ────────────────────────────────────────────────
export interface LeadDuplicate {
  id: string;
  full_name: string;
  primary_email?: string | null;
  state: LeadState;
  owner_id?: string | null;
}

/** Shape of the `detail` field on a 409 from POST /leads. */
export interface LeadDuplicateConflict {
  message: string;
  duplicates: LeadDuplicate[];
}

// ── Lead CSV import responses ──────────────────────────────────────────────
export interface LeadImportParseResponse {
  headers: string[];
  rows: Record<string, string>[];
  count: number;
}

export type LeadImportRowStatus = "ok" | "error" | "duplicate";

export interface LeadImportPreviewRow {
  index: number;
  status: LeadImportRowStatus;
  data: Record<string, unknown>;
  errors: string[];
  duplicate_ids: string[];
}

export interface LeadImportPreviewResponse {
  total: number;
  ok: number;
  errors: number;
  duplicates: number;
  rows: LeadImportPreviewRow[];
}

export interface LeadImportCommitResponse {
  created: number;
  skipped_errors: number;
  skipped_duplicates: number;
  rows: LeadImportPreviewRow[];
}

export interface CompanyContact {
  id?: string;
  level: ContactLevel;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  title?: string | null;
}

export interface Company {
  id: string;
  company_type: CompanyType;
  name: string;
  website?: string | null;
  primary_email?: string | null;
  primary_phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  status: CompanyStatus;
  notes?: string | null;
  tags?: string[] | null;
  owner_id?: string | null;
  created_by?: string | null;
  spoc_name?: string | null;
  spoc_email?: string | null;
  spoc_phone?: string | null;
  /** Vendor commercial terms (vendors only). */
  vendor_type?: string | null;            // 'staffing' | 'recruitment' | 'both'
  payment_terms_days?: number | null;     // invoice window; 45 is the norm
  commission_value?: number | null;       // percent OR flat amount
  commission_unit?: string | null;        // 'percent' | 'amount' 
  linkedin_url?: string | null;
  priority?: CompanyPriority | null;
  /** Analyser template used for this client's resumes (clients only). */
  resume_template_code?: string | null;
  // Account profile (Phase 2 — M2)
  industry?: string | null;
  segment?: CompanySegment | null;
  hq_location?: string | null;
  contacts?: CompanyContact[];
  custom_fields: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

// ── Account 360 (GET /companies/{id}/account-360) ──────────────────────────
export interface Account360Counts {
  contacts: number;
  leads: number;
  opportunities: number;
  activities: number;
  documents: number;
  [key: string]: number;
}

export interface Account360 {
  account: Company;
  contacts: SalesContact[];
  leads: Lead[];
  opportunities: Opportunity[];
  activities: Activity[];
  documents: DocumentRow[];
  counts: Account360Counts;
}

export type CandidateStatus = "active" | "on_hold" | "placed" | "rejected" | "withdrawn";
export type CandidateType = "V" | "MR";  // V = Vendor, MR = Managed Resource

export interface Candidate {
  id: string;
  full_name: string;
  primary_email?: string | null;
  primary_phone?: string | null;
  current_title?: string | null;
  current_company?: string | null;
  location?: string | null;
  tech_stack?: string[] | null;
  expertise?: string | null;
  years_of_experience?: number | null;
  status: CandidateStatus;
  candidate_type?: CandidateType | null;
  vendor_company_id?: string | null;
  talent_pool?: boolean | null;
  source?: string | null;
  notes?: string | null;
  tags?: string[] | null;
  resume_document_id?: string | null;
  owner_id?: string | null;
  created_by?: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export type EngagementType = "vendor_submission" | "client_pursuit" | "placement";
export type EngagementStatus = "active" | "paused" | "closed";

export interface Engagement {
  id: string;
  candidate_id: string;
  company_id: string;
  engagement_type: EngagementType;
  role_title?: string | null;
  status: EngagementStatus;
  started_at?: string | null;
  ended_at?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export type InterviewStage = "screening" | "l1" | "l2" | "managerial" | "final" | "offer";
export type InterviewStatus = "scheduled" | "completed" | "on_hold" | "next_round" | "cancelled" | "no_show";
export type InterviewFormat = "virtual" | "in_person";

export interface Interview {
  id: string;
  candidate_id?: string | null;
  interviewee_user_id?: string | null;
  subject_name?: string | null;
  subject_kind?: "candidate" | "employee" | null;
  company_id?: string | null;
  company_name?: string | null;
  engagement_id?: string | null;
  jd_id?: string | null;
  stage: InterviewStage;
  status: InterviewStatus;
  format?: InterviewFormat | null;
  location?: string | null;
  scheduled_at?: string | null;
  completed_at?: string | null;
  interviewer_user_ids?: string[] | null;
  score?: number | null;
  feedback?: string | null;
  meeting_id?: string | null;
  meet_link?: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface DocumentRow {
  id: string;
  entity_type: "lead" | "company" | "candidate";
  entity_id: string;
  name: string;
  s3_key: string;
  content_type?: string | null;
  size_bytes?: number | null;
  uploaded_by?: string | null;
  created_at: string;
}

export interface ListResponse<T> {
  rows: T[];
  total: number;
}

export type TaskStatus = "todo" | "in_progress" | "blocked" | "done" | "cancelled";
export type TaskPriority = "low" | "normal" | "high" | "urgent";
export type TaskEntityType = "lead" | "company" | "candidate";

export interface Task {
  id: string;
  title: string;
  description?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_at?: string | null;
  completed_at?: string | null;
  entity_type?: TaskEntityType | null;
  entity_id?: string | null;
  assignee_id?: string | null;
  originator_id?: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface Activity {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  actor_id?: string | null;
  payload?: Record<string, unknown> | null;
  created_at: string;
}

export interface GoogleStatus {
  connected: boolean;
  email?: string;
  connected_at?: string;
  scopes?: string[];
  gmail_watching?: boolean;
  calendar_watching?: boolean;
}

export interface MessageAttachment {
  id: string;
  name: string;
  content_type?: string | null;
  size_bytes?: number | null;
  cached: boolean;
}

export interface Message {
  id: string;
  gmail_message_id: string;
  gmail_thread_id?: string | null;
  direction: "inbound" | "outbound";
  from_address?: string | null;
  to_addresses?: string[] | null;
  cc_addresses?: string[] | null;
  bcc_addresses?: string[] | null;
  subject?: string | null;
  snippet?: string | null;
  body_text?: string | null;
  body_html?: string | null;
  entity_type?: string | null;
  entity_id?: string | null;
  sent_at?: string | null;
  received_at?: string | null;
  created_at: string;
  attachments?: MessageAttachment[];
}

export type MeetingStatus = "scheduled" | "completed" | "cancelled";

export interface Meeting {
  id: string;
  title: string;
  description?: string | null;
  location?: string | null;
  start_at: string;
  end_at: string;
  status: MeetingStatus;
  organizer_id: string;
  attendee_user_ids?: string[] | null;
  attendee_emails?: string[] | null;
  entity_type?: string | null;
  entity_id?: string | null;
  notes?: string | null;
  gcal_event_id?: string | null;
  gcal_html_link?: string | null;
  meet_link?: string | null;
  is_external?: boolean;
  external_organizer_email?: string | null;
  created_at: string;
  updated_at: string;
}

export type CadenceStatus = "draft" | "active" | "archived";
export type EnrollmentStatus = "active" | "paused" | "completed" | "cancelled";
export type StepRunStatus = "pending" | "sent" | "skipped" | "failed";

export type SkipOp =
  | "equals" | "not_equals" | "in" | "not_in"
  | "blank" | "not_blank" | "contains" | "not_contains";

export interface SkipCondition {
  field: string;          // 'lead.<col>' or 'custom.<key>'
  op: SkipOp;
  value?: unknown;
}

export interface CadenceStep {
  order: number;
  kind: "email";
  delay_days: number;
  subject_template: string;
  body_template: string;
  skip_if?: SkipCondition | null;
}

export interface CadencePreviewResponse {
  subject: string;
  body_html?: string | null;
  body_text?: string | null;
  missing: string[];
}

export interface Cadence {
  id: string;
  name: string;
  description?: string | null;
  status: CadenceStatus;
  steps: CadenceStep[];
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Enrollment {
  id: string;
  cadence_id: string;
  lead_id: string;
  owner_id: string;
  status: EnrollmentStatus;
  current_step_index: number;
  paused_reason?: string | null;
  started_at: string;
  last_advanced_at?: string | null;
  completed_at?: string | null;
}

export interface StepRun {
  id: string;
  enrollment_id: string;
  step_index: number;
  scheduled_at: string;
  sent_at?: string | null;
  gmail_message_id?: string | null;
  status: StepRunStatus;
  error?: string | null;
}

// Opportunity replaces the old Conversion type. The /conversions endpoints now
// return this shape. Kept the exported name `Conversion` as an alias so existing
// importers keep working; `Opportunity` is the canonical name going forward.
export type OpportunityState =
  | "NEW" | "QUALIFIED" | "PROPOSAL_SENT" | "NEGOTIATION"
  | "CLOSED_WON" | "CLOSED_LOST";

export interface Opportunity {
  id: string;
  lead_id: string;
  account_id?: string | null;
  state: OpportunityState | string;
  requirement_summary?: string | null;
  roles_required?: string[] | null;
  engagement_model?: string | null;
  estimated_value?: number | null;
  currency?: string | null;
  probability?: number | null;
  expected_close_date?: string | null;
  loss_reason?: string | null;
  notes?: string | null;
  cadence_enrollment_id?: string | null;
  converted_by?: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/** @deprecated Use Opportunity. Kept for backward-compat with existing imports. */
export type Conversion = Opportunity;

export interface FunnelReport {
  from: string;
  to: string;
  counts: Record<string, number>;
  total: number;
  rates: Record<string, number>;
}

export interface ConversionsTimeRow {
  bucket: string | null;
  // Opportunity deal state (replaces the old conversion_type dimension).
  state: string;
  currency: string | null;
  count: number;
  total_value: number;
}

export interface ConversionsTimeReport {
  from: string;
  to: string;
  bucket: string;
  rows: ConversionsTimeRow[];
}

export interface CadencePerformanceRow {
  cadence_id: string;
  name: string;
  status: string;
  enrollments: number;
  emails_sent: number;
  replies: number;
  reply_rate: number;
  wins: number;
  win_value_by_currency: Record<string, number>;
  win_rate: number;
}

export interface OwnerLeaderboardRow {
  user_id: string;
  name: string;
  email?: string | null;
  leads: number;
  wins: number;
  win_value_by_currency: Record<string, number>;
}

// ── Account hygiene report (GET /reports/hygiene) ──────────────────────────
export interface HygieneIncompleteContact {
  id: string;
  company_id: string;
  company_name?: string | null;
  full_name: string;
  designation?: string | null;
  email?: string | null;
  phone?: string | null;
  timezone?: string | null;
  role_in_deal?: ContactRoleInDeal | null;
  missing?: string[];
}

export interface HygieneStaleAccount {
  id: string;
  name: string;
  company_type?: CompanyType | null;
  owner_id?: string | null;
  last_activity_at?: string | null;
  updated_at?: string | null;
}

export interface HygieneReport {
  incomplete_contacts: HygieneIncompleteContact[];
  stale_accounts: HygieneStaleAccount[];
  counts: Record<string, number>;
}

export interface ActivityVolume {
  from: string;
  to: string;
  emails_sent: number;
  emails_received: number;
  meetings: number;
  tasks_completed: number;
}

// ─── Attendance & Leave ──────────────────────────────────────────────────
export type LeaveKind = "leave" | "wfh" | "comp_off";
export type LeaveAccrual = "upfront" | "monthly" | "quarterly" | "yearly";
export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled" | "withdrawn";

export interface LeaveType {
  id: string;
  code: string;
  name: string;
  color?: string | null;
  paid: boolean;
  kind: LeaveKind;
  default_annual_quota: number;
  accrual: LeaveAccrual;
  carry_forward_cap: number;
  encashable: boolean;
  allow_half_day: boolean;
  allow_negative: boolean;
  allow_backdate: boolean;
  requires_attachment_after_days?: number | null;
  min_days?: number | null;
  max_days?: number | null;
  notice_days?: number | null;
  gender_restriction?: string | null;
  profile_restriction?: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}


export interface LeaveBalance {
  id: string;
  user_id: string;
  leave_type_id: string;
  year: number;
  entitled: number;
  used: number;
  pending: number;
  carried_forward: number;
  available: number;
  notes?: string | null;
}

export interface LeaveAttachment {
  s3_key: string;
  filename: string;
  content_type?: string | null;
  size?: number | null;
}

export interface LeaveRequest {
  id: string;
  user_id: string;
  user_name?: string | null;  // employee the leave is for
  leave_type_id: string;
  start_date: string;
  end_date: string;
  half_day: boolean;
  half_day_slot?: "first" | "second" | null;
  total_days: number;
  sandwich_days?: number;
  lop_days?: number;
  day_breakdown?: { days: string[]; with_request?: string | null }[] | null;
  note?: string | null;
  attachments: LeaveAttachment[];
  status: LeaveStatus;
  current_step: "l1" | "done";
  l1_approver_id?: string | null;
  l2_approver_id?: string | null;
  custom_fields: Record<string, unknown>;
  decided_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeaveRequestStep {
  id: string;
  request_id: string;
  step: string;
  actor_id?: string | null;
  actor_name?: string | null;  // who performed this step (e.g. the L1 approver)
  note?: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
}

export interface Holiday {
  id: string;
  name: string;
  date: string;
  optional: boolean;
  location?: string | null;
  created_at: string;
}


export interface TeamMemberOverview {
  user_id: string;
  user_name: string;
  user_email: string;
  on_leave_today: boolean;
  upcoming_leaves: number;
  pending_requests: number;
  balances: LeaveBalance[];
}

// ─── Projects & Timesheets ───────────────────────────────────────────────
export type ProjectStatus = "active" | "on_hold" | "completed" | "archived";
export type ProjectMemberRole = "member" | "lead";

export interface Project {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  client_company_id?: string | null;
  resource_manager_id?: string | null;
  status: ProjectStatus;
  start_date?: string | null;
  end_date?: string | null;
  billable: boolean;
  default_hourly_rate?: number | null;
  color?: string | null;
  /** Filled by the list endpoint; 0 elsewhere. */
  member_count?: number;
  custom_fields: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ProjectMember {
  id: string;
  project_id: string;
  user_id: string;
  role: ProjectMemberRole;
  allocation_pct?: number | null;
  assigned_at: string;
  assigned_by_id?: string | null;
}

export type TimesheetStatus = "draft" | "submitted" | "returned" | "approved" | "rejected";

export interface TimesheetEntry {
  id: string;
  timesheet_id: string;
  project_id: string;
  date: string; // YYYY-MM-DD
  hours: number;
  day_type?: "full" | "half" | null;
  note?: string | null;
  billable: boolean;
  custom_fields: Record<string, unknown>;
  /** When the note was first written / last touched — drives lag markers. */
  created_at?: string | null;
  updated_at?: string | null;
}

export interface Timesheet {
  id: string;
  user_id: string;
  period_start: string;
  period_end: string;
  status: TimesheetStatus;
  submitted_at?: string | null;
  approver_id?: string | null;
  decided_at?: string | null;
  total_hours: number;
  total_days?: number;
  /** Holiday-adjusted expectation (40 − 8h per org holiday); /list only. */
  expected_hours?: number;
  locked: boolean;
  custom_fields: Record<string, unknown>;
  entries: TimesheetEntry[];
  created_at: string;
  updated_at: string;
}

export interface TimesheetStep {
  id: string;
  timesheet_id: string;
  step: string;
  actor_id?: string | null;
  note?: string | null;
  diff: Record<string, unknown>;
  snapshot?: Record<string, unknown> | null;
  created_at: string;
}

/** A profile that may be the same person as one already in the system. */
export interface DuplicateMatch {
  candidate_id: string;
  candidate_name?: string | null;
  reason: "email" | "phone" | "resume" | "name";
  tier: "strong" | "possible";
  detail: string;
  on_this_jd: boolean;
  submitted_by_name?: string | null;
  submitted_at?: string | null;
  vendor_company_name?: string | null;
}

/** A step joined with its week + actor name — the cross-week history feed. */
export interface TimesheetHistoryStep extends TimesheetStep {
  period_start: string;
  actor_name?: string | null;
}

/** Audit feed row: adds whose timesheet the step belongs to. */
export interface TimesheetAuditStep extends TimesheetHistoryStep {
  user_id: string;
  user_name?: string | null;
}

/** Per-person diary hygiene over a window. */
export interface TimesheetAuditStatsRow {
  user_id: string;
  user_name?: string | null;
  notes: number;
  same_day_pct: number;
  median_lag: number;
  late: number;
  backdated: number;
}

// ─── Onboarding ──────────────────────────────────────────────────────────
export type OnboardingStatus =
  | "invited" | "started" | "docs_in_progress" | "docs_submitted"
  | "bgv_in_progress" | "bgv_completed" | "hr_review" | "completed"
  | "rejected" | "withdrawn";

export type BgvStatus =
  | "not_started" | "initiated" | "in_progress"
  | "cleared" | "discrepancy" | "failed";

export type DocStatus =
  | "pending_review" | "approved" | "rejected"
  | "resubmit_requested" | "superseded";

export type DocCategory =
  | "identity" | "employment" | "education" | "financial"
  | "bgv" | "nda" | "asset" | "misc" | "exit";

export type OnboardingKind = "onboarding" | "offboarding";

export interface OnboardingDocTemplate {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  category?: DocCategory | null;
  kind: OnboardingKind;
  required: boolean;
  multi_file: boolean;
  hr_uploaded: boolean;
  outbound: boolean;
  inapp_signable: boolean;
  signing_template_s3_key?: string | null;
  allowed_mime_types?: string[] | null;
  max_size_mb?: number | null;
  order: number;
  active: boolean;
  custom_fields: Record<string, unknown>;
  /** Jinja-style HTML letter body. When present, the FE shows a "Generate PDF" action. */
  html_body?: string | null;
  /** Variable names referenced by html_body — drives the FE generate-letter form. */
  merge_vars: string[];
  created_at: string;
  updated_at: string;
}

export type KycStatus = "pending_review" | "approved" | "rejected" | "resubmit_requested" | "superseded";

export interface KycVideo {
  id: string;
  onboarding_id: string;
  candidate_user_id?: string | null;
  s3_key: string;
  content_type?: string | null;
  size?: number | null;
  duration_ms?: number | null;
  snapshot_s3_key?: string | null;
  capture_ip?: string | null;
  user_agent?: string | null;
  captured_at: string;
  status: KycStatus;
  reviewer_id?: string | null;
  review_note?: string | null;
  reviewed_at?: string | null;
  current: boolean;
}

export interface KycMyStatus {
  has_submission: boolean;
  status?: KycStatus | null;
  review_note?: string | null;
  captured_at?: string | null;
}

export type FaceMatchDecision = "match" | "mismatch" | "indeterminate";

export interface FaceMatchResult {
  id: string;
  onboarding_id: string;
  kyc_video_id?: string | null;
  aadhaar_doc_id?: string | null;
  pan_doc_id?: string | null;
  kyc_snapshot_s3_key?: string | null;
  provider: string;
  model?: string | null;
  similarity_pct?: number | null;
  threshold_used: number;
  decision: FaceMatchDecision;
  rationale?: string | null;
  error?: string | null;
  requested_by_id?: string | null;
  duration_ms?: number | null;
  hr_override?: "match" | "mismatch" | null;
  hr_note?: string | null;
  reviewer_id?: string | null;
  reviewed_at?: string | null;
  current: boolean;
  created_at: string;
}

export interface OnboardingSignature {
  id: string;
  onboarding_id: string;
  template_id: string;
  document_id?: string | null;
  signer_user_id?: string | null;
  typed_name: string;
  signature_png_s3_key?: string | null;
  unsigned_pdf_sha256?: string | null;
  signed_pdf_sha256: string;
  signed_pdf_s3_key: string;
  signer_ip?: string | null;
  user_agent?: string | null;
  signed_at: string;
}

export interface OnboardingDocument {
  id: string;
  onboarding_id: string;
  template_id: string;
  template_code?: string | null;
  template_name?: string | null;
  version: number;
  current: boolean;
  s3_key: string;
  filename: string;
  content_type?: string | null;
  size?: number | null;
  uploaded_by_id?: string | null;
  uploaded_at: string;
  status: DocStatus;
  reviewer_id?: string | null;
  review_note?: string | null;
  reviewed_at?: string | null;
  candidate_note?: string | null;
  custom_fields: Record<string, unknown>;
}

export interface ChecklistItem {
  template: OnboardingDocTemplate;
  // The newest `current=true` row — preserved for the original single-slot UI.
  current_document?: OnboardingDocument | null;
  // Every `current=true` row, newest first. For single-file templates this
  // has at most one entry; multi-file templates can list several. UI uses
  // this to render a list of files with per-file remove controls.
  current_documents: OnboardingDocument[];
  history: OnboardingDocument[];
  // True unless this is an in-app-signable template whose HR-filled inputs
  // are incomplete. Used by the candidate UI to render a "Waiting on HR"
  // state instead of letting them try to open the signing modal.
  ready_to_sign: boolean;
  missing_required: string[];
  // True when all missing required fields are candidate_fillable — the candidate
  // can fill their own details without waiting for HR.
  candidate_can_fill: boolean;
}

/** Field shape returned by GET /onboarding/{id}/signing-inputs/{code}. Drives
 *  the dynamic HR form — mirrors the FieldSchema TypedDict on the server. */
export interface SigningFieldSchema {
  type: "string" | "number" | "integer" | "date" | "enum";
  label?: string;
  required?: boolean;
  enum?: string[];
  default?: unknown;
  placeholder?: string;
  description?: string;
  min?: number;
  max?: number;
}

export interface SigningInputsOut {
  template_code: string;
  schema_fields: Record<string, SigningFieldSchema>;
  defaults: Record<string, unknown>;
  inputs: Record<string, unknown>;
  ready_to_sign: boolean;
  missing_required: string[];
}

export interface Onboarding {
  id: string;
  candidate_user_id: string;
  candidate_name?: string | null;
  candidate_email?: string | null;
  hr_owner_id?: string | null;
  hr_owner_name?: string | null;
  hr_owner_email?: string | null;
  kind: OnboardingKind;
  role_title?: string | null;
  department?: string | null;
  start_date?: string | null;
  last_working_day?: string | null;
  location?: string | null;
  phone?: string | null;
  status: OnboardingStatus;
  bgv_status: BgvStatus;
  invited_at?: string | null;
  started_at?: string | null;
  docs_submitted_at?: string | null;
  completed_at?: string | null;
  due_date?: string | null;
  notes?: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  // Derived rollups for the admin list table. Both may be undefined when the
  // candidate hasn't reached that step yet.
  kyc_status?: KycStatus | null;
  face_match_decision?:
    | "match" | "mismatch" | "indeterminate"
    | "hr_match" | "hr_mismatch"
    | null;
}

export interface OnboardingStep {
  id: string;
  onboarding_id: string;
  step: string;
  actor_id?: string | null;
  note?: string | null;
  diff: Record<string, unknown>;
  snapshot?: Record<string, unknown> | null;
  created_at: string;
}

// ─── LMS ──────────────────────────────────────────────────────────────
export type CourseVisibility = "draft" | "published" | "archived";
export type Difficulty = "beginner" | "intermediate" | "advanced";
export type LmsEnrollmentStatus = "not_started" | "in_progress" | "completed" | "failed";
export type LessonType = "video" | "document" | "text" | "link" | "quiz";
export type QuestionType = "single_choice" | "multi_choice" | "true_false" | "short_answer";

export interface LmsCategory {
  id: string;
  name: string;
  slug: string;
  parent_id?: string | null;
  description?: string | null;
  icon?: string | null;
  color?: string | null;
  order: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface LmsLesson {
  id: string;
  module_id: string;
  title: string;
  type: LessonType;
  order: number;
  body?: string | null;
  video_s3_key?: string | null;
  document_s3_key?: string | null;
  external_url?: string | null;
  duration_seconds?: number | null;
  quiz_id?: string | null;
  custom_fields: Record<string, unknown>;
}

export interface LmsModule {
  id: string;
  course_id: string;
  title: string;
  description?: string | null;
  order: number;
  lessons: LmsLesson[];
}

export interface LmsCourse {
  id: string;
  code: string;
  title: string;
  description?: string | null;
  cover_image_s3_key?: string | null;
  category_id?: string | null;
  tags: string[];
  visibility: CourseVisibility;
  difficulty?: Difficulty | null;
  estimated_minutes?: number | null;
  pass_threshold_pct: number;
  max_attempts: number;
  cooldown_hours: number;
  issues_certificate: boolean;
  prerequisite_course_ids: string[];
  author_id?: string | null;
  custom_fields: Record<string, unknown>;
  published_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LmsCourseDetail extends LmsCourse {
  modules: LmsModule[];
  enrolled_count: number;
}

export interface LmsQuizQuestion {
  id: string;
  quiz_id: string;
  type: QuestionType;
  prompt: string;
  explanation?: string | null;
  points: number;
  order: number;
  choices?: Array<{ id: string; text: string; correct?: boolean }> | null;
  correct_answers?: string[] | null;
}

export interface LmsQuizQuestionLearner {
  id: string;
  type: QuestionType;
  prompt: string;
  points: number;
  order: number;
  choices?: Array<{ id: string; text: string }> | null;
}

export interface LmsQuiz {
  id: string;
  title: string;
  description?: string | null;
  pass_threshold_pct?: number | null;
  time_limit_minutes?: number | null;
  randomize_questions: boolean;
  randomize_answers: boolean;
  show_feedback: "immediate" | "end" | "never";
  questions: LmsQuizQuestion[];
}

export interface LmsQuizListItem {
  id: string;
  title: string;
  description?: string | null;
  pass_threshold_pct?: number | null;
  time_limit_minutes?: number | null;
  question_count: number;
  updated_at: string;
}

export interface LmsEnrollment {
  id: string;
  user_id: string;
  user_name?: string | null;
  course_id: string;
  course_title?: string | null;
  course_code?: string | null;
  status: LmsEnrollmentStatus;
  assigned_by_id?: string | null;
  self_enrolled: boolean;
  assigned_at: string;
  due_date?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  score_pct?: number | null;
  attempts_used: number;
  last_attempt_at?: string | null;
  current_lesson_id?: string | null;
  custom_fields: Record<string, unknown>;
}

export interface LmsLessonProgress {
  id: string;
  enrollment_id: string;
  lesson_id: string;
  completed_at?: string | null;
  time_spent_seconds: number;
  video_position_seconds: number;
  last_accessed_at: string;
  /** Quiz lessons only: this quiz's own attempts (limits apply per quiz). */
  quiz_attempts_used?: number | null;
  quiz_next_attempt_at?: string | null;
  quiz_available?: boolean | null;
}

export interface LmsAttemptResult {
  id: string;
  enrollment_id: string;
  quiz_id: string;
  lesson_id?: string | null;
  attempt_number: number;
  started_at: string;
  submitted_at?: string | null;
  score_points?: number | null;
  score_max_points?: number | null;
  score_pct?: number | null;
  passed?: boolean | null;
  answers: Record<string, unknown>;
  per_question: Array<{
    question_id: string;
    correct: boolean;
    your_answer: unknown;
    correct_answer: unknown;
    explanation?: string | null;
    points: number;
  }>;
}

export interface LmsCertificate {
  id: string;
  enrollment_id: string;
  user_id: string;
  user_name?: string | null;
  course_id: string;
  course_title?: string | null;
  verification_code: string;
  issued_at: string;
  s3_key?: string | null;
}

// ─── Bench + Resume Analyser ─────────────────────────────────────────


export interface ResumeTemplate {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  category?: string | null;
  s3_key: string;
  filename: string;
  uploaded_by_id?: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ResumeRun {
  id: string;
  candidate_id: string;
  candidate_name?: string | null;
  template_id?: string | null;
  template_name?: string | null;
  actor_id?: string | null;
  actor_name?: string | null;
  /** What was analysed, and against what — the row's real identity. */
  source_cv_filename?: string | null;
  jd_filename?: string | null;
  /** First ~160 chars of the pasted JD — answers "90% match to what?". */
  jd_excerpt?: string | null;
  /** Requirement this run landed on (via attach), if any. */
  attached_jd_id?: string | null;
  attached_jd_title?: string | null;
  status: "queued" | "running" | "succeeded" | "failed";
  error?: string | null;
  score_pct?: number | null;
  recommendations?: string[] | null;
  output_s3_key?: string | null;
  output_filename?: string | null;
  model?: string | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  total_tokens?: number | null;
  duration_ms?: number | null;
  created_at: string;
}

export interface ResumeUsageRow {
  actor_id: string;
  actor_name?: string | null;
  runs: number;
  succeeded: number;
  failed: number;
  total_tokens: number;
  avg_score_pct?: number | null;
}

// ─── Job Descriptions ────────────────────────────────────────────────
export type JDStatus = "open" | "on_hold" | "filled" | "cancelled";
export type JDAssignmentStatus =
  | "submitted" | "interviewing" | "offered" | "placed" | "rejected" | "withdrawn";
export type JDSeniority = "junior" | "mid" | "senior" | "lead" | "principal";
export type JDEmploymentType = "full_time" | "contract" | "c2h" | "part_time";
export type JDPriority = "high" | "medium" | "low";

export interface JobDescription {
  id: string;
  code: string;
  title: string;
  description?: string | null;
  client_company_id?: string | null;
  client_company_name?: string | null;
  /** The client's analyser template — auto-selects step 3 when linked. */
  client_resume_template_code?: string | null;
  department?: string | null;
  location?: string | null;
  seniority?: JDSeniority | null;
  employment_type?: JDEmploymentType | null;
  rate_or_salary?: string | null;
  /** Internal monthly ceiling — what vendor margin is measured against. Never
   *  sent to a vendor; only the per-share rate is. */
  budget_monthly?: number | null;
  budget_currency?: string | null;
  priority?: JDPriority | null;
  /** Openings on this requirement (>= 1) and how many are filled (placed
   *  submissions). Optional only so the UI degrades to "—" until the API
   *  that returns them is deployed. */
  positions?: number;
  placed_count?: number;
  required_skills: string[];
  nice_to_have_skills: string[];
  years_of_experience_min?: number | null;
  years_of_experience_max?: number | null;
  status: JDStatus;
  assigned_to_user_id?: string | null;
  assigned_to_user_name?: string | null;
  handler_user_id?: string | null;
  handler_user_name?: string | null;
  assigned_at?: string | null;
  assigned_by_id?: string | null;
  due_date?: string | null;
  published_at?: string | null;
  /** Careers page (/apply): accepting public applications, since when, and
   *  how many people applied online. */
  apply_enabled?: boolean;
  apply_opened_at?: string | null;
  applicant_count?: number;
  /** Fixed interview plan: when set, the AI Screener asks exactly these
   *  questions (kind=knowledge_check) or plays exactly this practice call:
   *  the pool in a fresh order each time, the clock deciding how many scenes
   *  the call reaches (kind=practice). */
  interview_plan?: {
    kind?: "knowledge_check" | "practice";
    order?: "spread" | "sequential";   // sequential = raised exactly as written; spread (default) = fresh order, dealt across groups
    duration_min?: number | null;      // the round's length; a new practice call defaults to it
    never_say?: Array<{ key: string; text: string; correct?: string; severity?: "fail" | "major" | "minor" }>;
    stages?: Array<{ key: string; share: number }>;
    language?: string;
    intro?: string;
    pace_sec?: number;
    first_after_sec?: number;
    topics: Array<{ key: string; label: string; opening_question: string; question_bank?: string[];
      why?: string | null; group?: string | null; pace_sec?: number | null;
      never?: string | null; severity?: "fail" | "major" | "minor" | null; stage?: string | null }>;
    jd_requirements?: Array<{ key: string; requirement: string; importance: string }>;
  } | null;
  created_by_id?: string | null;
  created_by_user_name?: string | null;
  /** Additional recruiters; the primary stays on assigned_to_*. */
  co_recruiters?: Array<{ user_id: string; name: string }>;
  /** Discussion posts on this requirement. */
  comment_count?: number;
  custom_fields: Record<string, unknown>;
  submission_count: number;
  created_at: string;
  updated_at: string;
}

// ─── Phase 3 — Templates / Outreach Hub / My Day ─────────────────────────
export type TemplateKind = "email" | "call_script";
export type TemplateStatus = "draft" | "approved" | "archived";

export interface Template {
  id: string;
  name: string;
  kind: TemplateKind;
  version: number;
  family_id: string;
  status: TemplateStatus;
  subject?: string | null;
  body: string;
  created_by?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  created_at: string;
  updated_at: string;
}

/** Supported merge tokens, used by the editor's token helper. */
export const TEMPLATE_TOKENS = [
  "{{first_name}}", "{{designation}}", "{{account}}", "{{opening_line}}",
] as const;

export interface TemplateRenderResult {
  subject?: string | null;
  body: string;
  unresolved_tokens: string[];
}

export interface TemplateReplyRate {
  template_id: string;
  sends: number;
  replies: number;
  reply_rate: number; // 0..1
  flagged: boolean;   // true if reply_rate < 3%
}

// ── Outreach Hub ───────────────────────────────────────────────────────
export type CallOutcome = "connected" | "voicemail" | "no_answer";
export type LinkedinAction = "request_sent" | "accepted" | "message_sent";
export type EmailDirection = "outbound" | "inbound";

export interface SendWindowCheck {
  in_window: boolean;
  allowed: boolean;
  contact_timezone?: string | null;
}

/** Result of an outreach touch (call / linkedin / email). */
export interface TouchOut {
  id: string;
  lead_id: string;
  channel?: string | null;
  outcome?: string | null;
  contact_id?: string | null;
  next_action_date?: string | null;
  occurred_at?: string | null;
  override_reason?: string | null;
  created_at?: string;
}

export interface ComplianceRow {
  id: string;
  user_id: string;
  lead_id: string;
  channel: string;
  override_reason?: string | null;
  attempted_at: string;
  contact_timezone?: string | null;
}

export interface ComplianceReport {
  total: number;
  rows: ComplianceRow[];
}

// ── My Day ─────────────────────────────────────────────────────────────
export interface MyDayTask {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_at?: string | null;
  entity_type?: TaskEntityType | null;
  entity_id?: string | null;
  sequence_step?: number | null;
}

export interface MyDay {
  overdue: MyDayTask[];
  today: MyDayTask[];
  upcoming: MyDayTask[];
  unscheduled: MyDayTask[];
  new_assignments: MyDayTask[];
  counts: Record<string, number>;
}

// ─── Phase 4 — Pipeline Kanban + Documents/Handover/Profile-pack ─────────

/** A lead card on the pipeline board (GET /pipeline/board → leads). */
export interface PipelineLeadCard {
  id: string;
  full_name: string;
  state: LeadState | string;
  lead_score?: number | null;
  owner_id?: string | null;
  parked_until?: string | null;
}

/** An opportunity card on the pipeline board (GET /pipeline/board → opportunities). */
export interface PipelineOppCard {
  id: string;
  lead_id: string;
  state: OpportunityState | string;
  estimated_value?: number | null;
  currency?: string | null;
  probability?: number | null;
  expected_close_date?: string | null;
  stalled?: boolean;
  amber?: boolean;
  escalated?: boolean;
  idle_days?: number | null;
}

export interface PipelineColumns<T> {
  order: string[];
  columns: Record<string, T[]>;
}

export interface PipelineBoard {
  leads: PipelineColumns<PipelineLeadCard>;
  opportunities: PipelineColumns<PipelineOppCard>;
}

export interface PipelineStall {
  opportunity_id: string;
  lead_id: string;
  state: string;
  sla_days: number;
  idle_days: number;
  escalated: boolean;
}

/** loss_reason enum used when moving an opp to CLOSED_LOST. */
export type OpportunityLossReason =
  | "price" | "timing" | "competitor" | "no_budget"
  | "no_decision" | "lost_to_internal" | "other";

export type EngagementModel = "onsite" | "remote" | "hybrid";

// ── Opportunity documents (GET /pipeline/opportunities/{id}/documents) ──
export type OppDocType = "proposal" | "sow" | "profile_pack" | "agreement";
export type OppDocStatus = "draft" | "sent" | "viewed" | "signed" | "declined";

export interface OppDoc {
  id: string;
  opportunity_id: string;
  name: string;
  doc_type: OppDocType;
  version?: number | null;
  status: OppDocStatus;
  sent_at?: string | null;
  signed_at?: string | null;
  content_type?: string | null;
  size_bytes?: number | null;
  uploaded_by?: string | null;
  created_at: string;
}

// ── Handover checklist (GET /pipeline/opportunities/{id}/handover) ──
export type HandoverStatus = "open" | "in_progress" | "done";

export interface Handover {
  id: string;
  opportunity_id: string;
  requirement_summary?: string | null;
  agreed_terms?: string | null;
  onboarding_date?: string | null;
  status: HandoverStatus;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
}

// ── Profile-pack tracker (GET /pipeline/opportunities/{id}/profile-pack) ──
export type ProfilePackStatus =
  | "sent" | "shortlisted" | "rejected" | "interview" | "feedback_pending";

export interface ProfilePackItem {
  id: string;
  candidate_id?: string | null;
  candidate_name?: string | null;
  status: ProfilePackStatus;
  sent_at?: string | null;
  discovery_meeting_at?: string | null;
  client_feedback?: string | null;
  feedback_at?: string | null;
  sla_hours_elapsed?: number | null;
  sla_due_soon?: boolean;
  sla_breached?: boolean;
}

/** What a careers-page applicant told us beyond the candidate row. */
export interface CareersApplication {
  notice_period?: string | null;
  expected_ctc?: string | null;
  current_ctc?: string | null;
  linkedin_url?: string | null;
  portfolio_url?: string | null;
  cover_note?: string | null;
  location?: string | null;
  current_title?: string | null;
  current_company?: string | null;
  years_of_experience?: number | null;
  applied_at?: string | null;
}

export interface JDSubmission {
  id: string;
  jd_id: string;
  candidate_id: string;
  candidate_name?: string | null;
  candidate_email?: string | null;
  candidate_phone?: string | null;
  candidate_tech_stack?: string[] | null;
  candidate_yoe?: number | null;
  status: JDAssignmentStatus;
  resume_run_id?: string | null;
  resume_run_score_pct?: number | null;
  /** Fallback CV for manually-added profiles (no analyser run). */
  candidate_resume_document_id?: string | null;
  /** Set when the profile came from a vendor — via a vendor share, or the
   *  candidate's own vendor company. Own-bench profiles leave it null. */
  vendor_company_id?: string | null;
  vendor_company_name?: string | null;
  notes?: string | null;
  submitted_by_id?: string | null;
  /** null = a recruiter added it; "public_apply" = applied on the careers
   *  page, with what they told us in `application`. */
  source?: "public_apply" | string | null;
  application?: CareersApplication | null;
  /** Latest AI screening for this candidate on THIS requirement. Advisory
   *  only — a human decides. Absent when they were never screened here. */
  screening_id?: string | null;
  screening_status?: string | null;
  screening_score?: number | null;
  screening_recommendation?: string | null;
  screening_completed_at?: string | null;
  submitted_at: string;
  decided_at?: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Phase 5: Dashboards (M7) + Sales Admin / Audit (M8) ─────────────────

export type DashboardMetricUnit = "count" | "percent";

export interface DashboardMetric {
  value: number;
  target_low: number;
  target_high: number;
  unit: DashboardMetricUnit;
  period: string;
  on_target: boolean | null;
}

export interface LeadGenDashboard {
  view: string;
  from: string;
  to: string;
  metrics: {
    leads_per_week: DashboardMetric;
    emails_per_week: DashboardMetric;
    reply_rate_pct: DashboardMetric;
    sequence_compliance_pct: DashboardMetric;
  };
}

export interface StalledDeal {
  opportunity_id: string;
  lead_id: string;
  state: string;
  sla_days: number;
  idle_days: number;
  escalated: boolean;
}

export interface BdmDashboard {
  view: string;
  from: string;
  to: string;
  metrics: {
    dials_per_day: DashboardMetric;
    connect_rate_pct: DashboardMetric;
    meetings_per_week: DashboardMetric;
  };
  stalled_deals: StalledDeal[];
}

export interface WeightedPipelineMonth {
  month: string;
  weighted_value: number;
}

export interface StageConversions {
  qualified: number;
  meeting_scheduled: number;
  proposal_sent: number;
  negotiation: number;
  won: number;
  lost: number;
}

export interface LossReason {
  reason: string;
  count: number;
}

export interface BdHeadDashboard {
  view: string;
  from: string;
  to: string;
  metrics: {
    closures_per_month: DashboardMetric;
    proposal_to_close_pct: DashboardMetric;
  };
  weighted_pipeline_by_month: WeightedPipelineMonth[];
  stage_conversions: StageConversions;
  loss_reasons_ranked: LossReason[];
}

// ── M8: KPI targets ──────────────────────────────────────────────────────
export interface KpiTarget {
  id: string;
  role_view: string;
  metric: string;
  target_low: number;
  target_high: number;
  unit: DashboardMetricUnit;
  period: string;
}

// ── M8: Audit log ────────────────────────────────────────────────────────
/** For "updated"/"state_changed" actions payload is a {field:{before,after}} diff. */
export type AuditDiff = Record<string, { before: unknown; after: unknown }>;

export interface AuditEntry {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  actor_id: string | null;
  actor_name: string | null;
  payload: AuditDiff | Record<string, unknown> | null;
  created_at: string;
}

// ── M8: Export log ───────────────────────────────────────────────────────
export interface ExportLogEntry {
  id: string;
  user_id: string;
  entity: string;
  fmt: string;
  row_count: number;
  created_at: string;
}

// ── M8: Automation rules ─────────────────────────────────────────────────
export type AutomationKind = "event" | "scheduled";
export type AutomationStatus = "active" | "partial" | "planned";

export interface AutomationRule {
  code: string;
  name: string;
  trigger: string;
  effect: string;
  kind: AutomationKind;
  implemented_in: string;
  beat?: string | null;
  status: AutomationStatus;
}

export interface AutomationRulesResponse {
  rules: AutomationRule[];
}

// ── M8: Integrations status ──────────────────────────────────────────────
export interface IntegrationStatus {
  provider: string;
  available: boolean;
  note?: string | null;
}

export interface IntegrationsStatusResponse {
  telephony: IntegrationStatus;
  calendar: IntegrationStatus;
  email: IntegrationStatus;
  document_storage: IntegrationStatus;
  linkedin: IntegrationStatus;
}
