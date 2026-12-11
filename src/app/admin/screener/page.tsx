"use client";

/**
 * AI Screener — recruiter home.
 *
 * Rebuilt on the app theme (Satish, 2026-08-29): the same antd components and
 * shared kit as every other admin page.
 *
 * Round-3 list (Satish, 2026-09-02, previewed three times before code): the
 * row carries what HR used to scroll the report for — verdict + JD fit,
 * communication, trust — in a two-line row with one shared grammar (headline
 * number, then small key/value pairs). Heavy detail lives on hover, not in the
 * row; the decision is made from the row (✓) and lands on the same
 * InterviewReport the report queue reviews. Email is hover-only; the role is
 * the candidate's second line. Cancelled attempts stay, dimmed.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ColumnsType } from "antd/es/table";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  App, Badge, Button, Input, Popconfirm, Popover, Rate, Segmented, Table, Tooltip,
} from "antd";
import {
  AudioOutlined, CalendarOutlined, CheckCircleOutlined, CheckOutlined, CloseCircleOutlined,
  CloseOutlined, FileTextOutlined, PlusOutlined, RedoOutlined, ReloadOutlined, SearchOutlined, LinkOutlined } from "@ant-design/icons";
import Link from "next/link";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { downloadDocument as openDocument } from "@/lib/candidates";
import { attemptLabel, type AttemptRef } from "@/components/screener/ScreeningDrawer";
import { useRequirePermission, usePermissions } from "@/lib/permissions";
import { Avatar, PageHeader, PAGE_SHELL } from "@/components/ui";
import { EmptyState } from "@/components/EmptyState";
import { timeAgo, formatDateTime } from "@/lib/datetime";
import { Pill, STATUS_PILL, REC_TONE } from "@/components/screener/pills";
import { ScreeningDrawer } from "@/components/screener/ScreeningDrawer";
import { NewInterviewDrawer } from "@/components/screener/NewInterviewDrawer";

interface ReportLite {
  strengths?: string[]; concerns?: string[]; next_round_probes?: string[];
  communication?: { talk_ratio: number | null; avg_answer_words: number | null; est_wpm: number | null; filler_rate: number | null } | null;
  integrity?: { score: number; identity_status: string | null;
                breakdown: { flag: string; count: number; penalty: number }[];
                coverage?: { snapshots_analyzed: number; frames_flagged: number; fullscreen_held: boolean } } | null;
  jd_fit?: { score: number | null; coverage_pct: number | null;
             requirements?: { requirement: string; importance: string; status: string }[];
             missed_questions: { requirement: string }[] } | null;
}
interface Session {
  id: string; candidate_id: string; candidate_name: string | null; candidate_email: string | null;
  candidate_phone?: string | null; candidate_location?: string | null; candidate_experience_years?: number | null;
  jd_id: string | null; jd_title: string | null; status: string; attempt_no: number;
  overall_score: number | null; recommendation: string | null; summary?: string | null;
  outcome_reason?: string | null;
  scheduled_at: string | null; invite_sent_at?: string | null; invite_opened_at?: string | null;
  consent_given_at?: string | null; invite_expires_at: string | null;
  started_at: string | null; duration_sec: number | null;
  integrity_flags: unknown[]; created_at: string; updated_at?: string | null;
  created_by_name?: string | null;
  coding?: { challenges?: { started_at?: string | null; submitted_at?: string | null }[] } | null;
  topic_scores?: { topic: string; score: number; confidence?: string }[] | null;
  report?: ReportLite | null;
  candidate_feedback?: { rating?: number | null } | null;
  max_questions?: number | null; max_duration_min?: number | null;
  blueprint?: { topics?: unknown[]; coding_enabled?: boolean; coding_challenges?: unknown[] } | null;
  decision?: { status: string; recommendation: string | null; decided_by: string | null; reviewed_at: string | null } | null;
  attempts?: AttemptRef[]; attempt_total?: number; resume_document_id?: string | null;
}
interface Stats {
  by_status: Record<string, { count: number; avg_score: number | null }>;
  by_recommendation: Record<string, number>;
  total: number; total_cost_usd: number;
  candidate_rating_avg: number | null;
}

/** Plain words for the identity line. Without a recruiter photo the check-in
 *  selfie is the reference, so "same person throughout" comes from the frame
 *  checks (no person_swap flag), not from a lobby comparison. */
function identityWord(status?: string | null, breakdown?: { flag: string; count: number }[] | null): string {
  if (status === "verified") return "verified against the photo on file";
  if (status === "mismatch") return "photo on file did not match";
  if (status === "no_face") return "no clear face at check-in";
  if (status === "error") return "check unavailable";
  if (!status) return "—";
  const swap = (breakdown || []).find((b) => b.flag === "person_swap")?.count || 0;
  return swap ? `a different person appeared (${swap}×)` : "same person throughout";
}
const FILTERS = [
  { key: "all", label: "All" },
  { key: "invited", label: "Invited" },
  { key: "in_progress", label: "Live" },
  { key: "to_decide", label: "To decide" },
  { key: "decided", label: "Decided" },
  { key: "inconclusive", label: "Inconclusive" },
];
// Which server status backs each facet; to_decide/decided are client-side
// slices of "completed".
const SERVER_STATUS: Record<string, string | null> = {
  all: null, invited: "invited", in_progress: "in_progress",
  to_decide: "completed", decided: "completed", inconclusive: "inconclusive",
};

const SIGNAL_SHORT: Record<string, string> = {
  gaze_away: "gaze", keyboard_sounds: "keys", multi_person: "multi", typing: "typing",
  tab_blur: "tab", fullscreen_exit: "fullscreen", second_display: "2nd screen", phone: "phone",
};

/* ── plain words (Simple view — the default for everyone, Satish 2026-09-02) ── */
type Mode = "simple" | "detailed";
const MODE_KEY = "screener-list-mode";
const FILTER_KEY = "screener-list-filter";   // last facet, per person (Satish 2026-09-16)
const SIMPLE_TAB: Record<string, string> = {
  all: "All", invited: "Waiting", in_progress: "Live",
  to_decide: "Your decision", decided: "Decided", inconclusive: "Too short",
};
const SIMPLE_STAGE: Record<string, string> = {
  draft: "Draft", invited: "Waiting", in_progress: "Live now", parked: "Paused", completed: "Done",
  inconclusive: "Too short", expired: "Link expired", abandoned: "Didn't return", cancelled: "Withdrawn",
};
const AI_WORD: Record<string, string> = { proceed: "move forward", hold: "second look", reject: "not now", inconclusive: "too short to judge" };
const DECISION_WORD: Record<string, string> = { proceed: "Move forward", hold: "Second look", reject: "Not now" };
const SIGNAL_PLAIN: Record<string, string> = {
  gaze_away: "looked away", keyboard_sounds: "typing sounds", multi_person: "someone else in frame", typing: "typing",
  tab_blur: "switched tabs", fullscreen_exit: "left full screen", second_display: "second screen", phone: "phone visible",
};
const wordScore = (v: number): [string, string] => v >= 7 ? ["Strong", "text-emerald-600 dark:text-emerald-400"] : v >= 4 ? ["Mixed", "text-amber-600 dark:text-amber-400"] : ["Weak", "text-red-600 dark:text-red-400"];
const wordFit = (v: number): [string, string] => v >= 80 ? ["Strong match", "text-emerald-600 dark:text-emerald-400"] : v >= 60 ? ["Partial match", "text-amber-600 dark:text-amber-400"] : ["Weak match", "text-red-600 dark:text-red-400"];
const wordTrust = (v: number): [string, string, string] => v >= 70 ? ["Clean", "text-emerald-600 dark:text-emerald-400", "bg-emerald-500"] : v >= 40 ? ["A few signals", "text-amber-600 dark:text-amber-400", "bg-amber-500"] : ["Needs a look", "text-red-600 dark:text-red-400", "bg-red-500"];
const plainSignal = (flag: string) => SIGNAL_PLAIN[flag] || flag.replace(/_/g, " ");
/** One rating for HR: interview 60% + role match 40% (skills only — red flags
 *  stay their own column, evidence never auto-rejection), to the nearest ½★. */
const overallStars = (s: Session): number | null => {
  if (s.overall_score == null) return null;
  const fit = s.report?.jd_fit?.score;
  const pct = fit != null ? s.overall_score * 10 * 0.6 + fit * 0.4 : s.overall_score * 10;
  return Math.round((pct / 20) * 2) / 2;
};
const wordStars = (v: number): [string, string] => v >= 4.5 ? ["Excellent", "text-emerald-600 dark:text-emerald-400"] : v >= 3.5 ? ["Good", "text-emerald-600 dark:text-emerald-400"] : v >= 2.5 ? ["Okay", "text-amber-600 dark:text-amber-400"] : ["Weak", "text-red-600 dark:text-red-400"];

/* ── derived row facts ──────────────────────────────────────────────────── */
const hasReport = (s: Session) => s.status === "completed" || s.status === "inconclusive";
// needs_revision = a Hold whose revisit date has come — it is a decision to make again.
const awaiting = (s: Session) => s.status === "completed" && (s.decision?.status === "pending" || s.decision?.status === "needs_revision");
const decided = (s: Session) => s.status === "completed" && s.decision?.status === "approved";
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)]}`;
const codeScore = (s: Session) => s.topic_scores?.find((t) => /coding/i.test(t.topic))?.score ?? null;
const scoreTone = (v: number) => v >= 7 ? "text-emerald-600 dark:text-emerald-400" : v >= 4 ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400";
const trustTone = (v: number) => v < 40 ? "text-red-600 dark:text-red-400" : v < 70 ? "text-amber-600 dark:text-amber-400" : "text-ink";
const barColor = (v: number) => v < 40 ? "#dc2626" : v < 70 ? "#d97706" : "#059669";

function Meter({ value, color, split }: { value: number; color: string; split?: boolean }) {
  return (
    <span className="inline-block w-11 h-[5px] rounded-sm bg-surface-2 relative overflow-hidden shrink-0 align-middle">
      <i className="absolute inset-y-0 left-0 rounded-sm" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
      {split && <i className="absolute inset-y-0 right-0 rounded-sm bg-gray-400/40" style={{ width: `${100 - value}%` }} />}
    </span>
  );
}
function KV({ k, v, warn }: { k: string; v: ReactNode; warn?: boolean }) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      {k && <span className="text-[10.5px] text-ink-3">{k}</span>}
      <span className={`text-[11.5px] font-medium ${warn ? "text-amber-600 dark:text-amber-400" : "text-ink-2"}`}>{v}</span>
    </span>
  );
}
function CardTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-1.5">
      <span className="text-[11px] uppercase tracking-wider font-semibold text-ink-2">{children}</span>
      {right && <span className="text-[11px] text-ink-3">{right}</span>}
    </div>
  );
}

/** Rows without a report used to show three dashes. Instead the three analytic
 *  columns merge into one cell that says where the interview stands and what
 *  is planned — the invite funnel with times, the plan (questions · cap ·
 *  coding), the link expiry; or why it ended. */
function Funnel({ s }: { s: Session }) {
  const steps: [string, string | null | undefined][] = [
    ["sent", s.invite_sent_at || s.created_at], ["opened", s.invite_opened_at], ["consent", s.consent_given_at], ["started", s.started_at],
  ];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {steps.map(([k, t], i) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          {i > 0 && <span className="text-ink-3">→</span>}
          <span className={`inline-block w-1.5 h-1.5 rounded-full ${t ? "bg-emerald-500" : "bg-gray-300"}`} />
          <span className={t ? "text-ink" : "text-ink-3"}>{k}{t ? <span className="text-ink-3"> {dayjs(t).format("HH:mm")}</span> : null}</span>
        </span>
      ))}
    </span>
  );
}
/** "expires in 6 d" / "expires in 31 h" — amber inside 48 h, red inside 24 h.
 *  Reports showed 24 expiries nobody saw coming; the row must carry the risk. */
function expiryOf(s: Session): { text: string; cls: string; ms: number } | null {
  if (!s.invite_expires_at) return null;
  const ms = new Date(s.invite_expires_at).getTime() - Date.now();
  if (ms <= 0) return { text: "link expired", cls: "text-rose-600 dark:text-rose-400 font-medium", ms };
  const h = ms / 3_600_000;
  const text = h < 48 ? `expires in ${Math.max(1, Math.round(h))} h` : `expires in ${Math.round(h / 24)} d`;
  const cls = h <= 24 ? "text-rose-600 dark:text-rose-400 font-medium" : h <= 48 ? "text-amber-600 dark:text-amber-400 font-medium" : "";
  return { text, cls, ms };
}
function Expiry({ s }: { s: Session }) {
  const e = expiryOf(s);
  return e ? <span className={e.cls} title={`Link valid until ${dayjs(s.invite_expires_at).format("MMM D, HH:mm")}`}>{e.text}</span> : null;
}
function PlanLine({ s }: { s: Session }) {
  const bp = s.blueprint;
  const coding = bp?.coding_enabled ? (bp.coding_challenges?.length || 0) : 0;
  const parts = [
    s.max_questions ? `${s.max_questions} questions` : null,
    s.max_duration_min ? `≤${s.max_duration_min} min` : null,
    coding ? `coding ×${coding}` : bp ? "no coding" : null,
  ].filter(Boolean);
  const e = expiryOf(s);
  if (!parts.length && !e) return null;
  return <span className="text-[11.5px] text-ink-2 whitespace-nowrap"><span className="text-[10.5px] text-ink-3 mr-1">plan</span>{parts.join(" · ")}{e ? <>{parts.length ? " · " : ""}<Expiry s={s} /></> : null}</span>;
}
function StatusCell({ s, parked }: { s: Session; parked: boolean }) {
  if (s.status === "invited" || s.status === "draft") return (
    <div className="leading-tight">
      <div className="text-[12px]"><Funnel s={s} /></div>
      <div className="mt-0.5"><PlanLine s={s} /></div>
    </div>
  );
  if (s.status === "in_progress") return (
    <div className="leading-tight">
      <div className="text-[12px]"><Funnel s={s} /></div>
      <div className="mt-0.5 text-[11.5px] text-ink-2">
        {parked
          ? <>dropped <b className="font-medium text-amber-600 dark:text-amber-400">{timeAgo(s.updated_at!)}</b> · link valid 24h · score what we have from the ✓</>
          : <>in the call{s.started_at ? ` · ${Math.max(1, Math.round((Date.now() - new Date(s.started_at).getTime()) / 60000))} min in` : ""}{s.max_questions ? ` · ${s.max_questions} questions planned` : ""}</>}
      </div>
    </div>
  );
  const why = s.outcome_reason;
  const label = s.status === "cancelled" ? "attempt withdrawn" : s.status === "expired" ? "link expired" : s.status === "abandoned" ? "did not return within 24h" : s.status === "inconclusive" ? "too little signal to score" : s.status;
  return (
    <div className="leading-tight">
      <div className="text-[12px] text-ink-2">{label}{s.status === "expired" && s.invite_expires_at ? ` ${dayjs(s.invite_expires_at).format("MMM D")}` : ""}{s.status === "expired" ? " · resend to try again" : ""}</div>
      {why && <div className="mt-0.5 text-[11.5px] text-ink-2 truncate max-w-[520px]" title={why}>{why}</div>}
    </div>
  );
}

/* ── hover cards ────────────────────────────────────────────────────────── */
function CandidateCard({ s }: { s: Session }) {
  const rows: [string, ReactNode][] = [
    ["Email", s.candidate_email || "—"],
    ["Phone", s.candidate_phone || "—"],
    ["Location", s.candidate_location || "—"],
    ["Experience", s.candidate_experience_years != null ? `${s.candidate_experience_years} yrs` : "—"],
    ["Role", s.jd_title || "no JD attached"],
    ["Resume", s.resume_document_id
      ? <button type="button" className="text-indigo-600 dark:text-indigo-400 hover:underline" onClick={() => openDocument(s.resume_document_id!).catch(() => {})}>open resume</button>
      : "none on file"],
    ["Attempt", (s.attempt_total ?? 1) > 1
      ? <>#{s.attempt_no} of {s.attempt_total} · {(s.attempt_total ?? 1) - 1} re-invite{(s.attempt_total ?? 1) - 1 === 1 ? "" : "s"}
          <div className="text-ink-3 mt-0.5">{(s.attempts || []).filter((a) => a.id !== s.id).map((a) => <div key={a.id}>{attemptLabel(a)}</div>)}</div></>
      : `#${s.attempt_no}`],
    ["Invited", `${s.created_by_name ? `by ${s.created_by_name} · ` : ""}${formatDateTime(s.created_at)}`],
    ["Link", s.consent_given_at ? `opened · consent ${dayjs(s.consent_given_at).format("MMM D, HH:mm")}` : s.invite_opened_at ? "opened, no consent yet" : "not opened yet"],
  ];
  if (s.candidate_feedback?.rating) rows.push(["Rated us", `${"★".repeat(s.candidate_feedback.rating)}${"☆".repeat(5 - s.candidate_feedback.rating)}`]);
  return (
    <div className="w-[320px]">
      <CardTitle>{s.candidate_name || "Candidate"}</CardTitle>
      <table className="w-full text-[12px]">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-b border-line last:border-0">
              <td className="py-1 pr-3 text-ink-3 whitespace-nowrap align-top">{k}</td>
              <td className="py-1 text-ink break-all">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function VerdictCard({ s }: { s: Session }) {
  const r = s.report;
  const missed = r?.jd_fit?.missed_questions || [];
  return (
    <div className="w-[420px]">
      <CardTitle right={s.recommendation ? `AI: ${s.recommendation}` : undefined}>AI summary</CardTitle>
      <p className="text-[12.5px] text-ink leading-relaxed mb-2.5">{s.summary || s.outcome_reason || "—"}</p>
      <div className="grid grid-cols-2 gap-3.5">
        <div>
          <CardTitle>Strengths</CardTitle>
          <ul className="space-y-1">{(r?.strengths || []).slice(0, 4).map((x, i) => <li key={i} className="pl-2 border-l-2 border-emerald-500 text-[12px] text-ink">{x}</li>)}</ul>
        </div>
        <div>
          <CardTitle>Concerns</CardTitle>
          <ul className="space-y-1">{(r?.concerns || []).slice(0, 4).map((x, i) => <li key={i} className="pl-2 border-l-2 border-amber-500 text-[12px] text-ink">{x}</li>)}</ul>
        </div>
      </div>
      {missed.length > 0 && (
        <div className="mt-2.5 pt-2 border-t border-line text-[11.5px] text-ink-2">
          not probed: <b className="font-medium text-ink">{missed.map((m) => m.requirement).join(" · ")}</b>
        </div>
      )}
    </div>
  );
}
function CommCard({ s }: { s: Session }) {
  const c = s.report?.communication;
  const cell = (k: string, v: string, sub: string) => (
    <div><div className="text-[10.5px] text-ink-3">{k}</div><div className="text-[16px] font-bold tracking-tight tabular-nums">{v}</div><div className="text-[10.5px] text-ink-3">{sub}</div></div>
  );
  const rating = s.candidate_feedback?.rating;
  return (
    <div className="w-[380px]">
      <CardTitle>Communication</CardTitle>
      <div className="grid grid-cols-4 gap-2.5 mb-1.5">
        {cell("Talk ratio", c?.talk_ratio != null ? `${Math.round(c.talk_ratio * 100)}%` : "—", "candidate share")}
        {cell("Avg answer", c?.avg_answer_words != null ? `${Math.round(c.avg_answer_words)}` : "—", "words / question")}
        {cell("Pace", c?.est_wpm != null ? `${Math.round(c.est_wpm)}` : "—", "wpm, estimated")}
        {cell("Fillers", c?.filler_rate != null ? `${(c.filler_rate * 100).toFixed(1)}%` : "—", "um / uh / like")}
      </div>
      <div className="flex flex-wrap gap-x-3.5 gap-y-1 pt-2 border-t border-line text-[11.5px] text-ink-2">
        <span>{s.max_questions ? `${s.max_questions} questions · ` : ""}<b className="font-medium text-ink">{s.duration_sec ? `${Math.round(s.duration_sec / 60)} min` : "—"}</b></span>
        {rating ? <span>candidate rated the experience <span className="text-amber-500">{"★".repeat(rating)}{"☆".repeat(5 - rating)}</span></span> : null}
      </div>
    </div>
  );
}
function FitCard({ s }: { s: Session }) {
  const f = s.report?.jd_fit;
  const reqs = f?.requirements || [];
  const shown = reqs.filter((q) => q.status !== "not_asked");
  const missed = reqs.filter((q) => q.status === "not_asked");
  const word = (st: string) => st === "demonstrated" ? ["shown", "border-emerald-500"] : st === "partial" ? ["partly shown", "border-amber-500"] : st === "not_demonstrated" ? ["not shown", "border-red-500"] : ["not checked", "border-line"];
  return (
    <div className="w-[380px]">
      <CardTitle right={f?.coverage_pct != null ? `${f.coverage_pct}% of must-haves checked` : undefined}>Matches the role · {f?.score ?? "—"}%</CardTitle>
      <p className="text-[12px] text-ink-2 mb-2">Weighted by must-have, should-have and nice-to-have skills in the job description.</p>
      <ul className="space-y-1">
        {shown.slice(0, 6).map((q, i) => <li key={i} className={`pl-2 border-l-2 text-[12px] text-ink ${word(q.status)[1]}`}>{q.requirement} — <b className="font-medium">{word(q.status)[0]}</b><span className="text-ink-3"> · {q.importance}</span></li>)}
        {missed.map((q, i) => <li key={`m${i}`} className="pl-2 border-l-2 border-amber-400 text-[12px] text-ink">{q.requirement} — <b className="font-medium text-amber-700 dark:text-amber-400">not checked</b><span className="text-ink-3"> · ask next round</span></li>)}
        {!reqs.length && <li className="text-[12px] text-ink-3">No requirement breakdown on this report.</li>}
      </ul>
    </div>
  );
}
function TrustCard({ s, plain }: { s: Session; plain?: boolean }) {
  const t = s.report?.integrity;
  return (
    <div className="w-[360px]">
      <CardTitle right="evidence, never auto-rejection">{plain ? "Red flags" : "Trust"} {t?.score ?? "—"}/100</CardTitle>
      {plain && <p className="text-[12px] text-ink-2 mb-2">What the camera and microphone noticed during the interview. Evidence for your judgement — never an automatic rejection.</p>}
      <table className="w-full text-[12px]">
        <tbody>
          {(t?.breakdown || []).map((b) => (
            <tr key={b.flag} className="border-b border-line last:border-0">
              <td className="py-1 text-ink">{plain ? plainSignal(b.flag) : (SIGNAL_SHORT[b.flag] || b.flag.replace(/_/g, " "))} {plain && b.count > 1 ? `— ${b.count} times` : plain ? "" : `×${b.count}`}</td>
              <td className="py-1 text-right text-red-600 dark:text-red-400 font-semibold tabular-nums">−{b.penalty}</td>
            </tr>
          ))}
          {!(t?.breakdown || []).length && <tr><td className="py-1 text-ink-3">clean run — no signals</td></tr>}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-x-3.5 gap-y-1 mt-2 pt-2 border-t border-line text-[11.5px] text-ink-2">
        {t?.coverage && <span><b className="font-medium text-ink">{t.coverage.snapshots_analyzed} proctor checks · {t.coverage.frames_flagged} flagged{t.coverage.fullscreen_held ? " · fullscreen held" : ""}</b></span>}
        <span>identity: <b className="font-medium text-ink">{identityWord(t?.identity_status, t?.breakdown)}</b></span>
      </div>
    </div>
  );
}

/* ── page ───────────────────────────────────────────────────────────────── */
export default function ScreenerPage() {
  useRequirePermission("interviews", "view");
  const { scope } = usePermissions();
  // Recruiters decide; their scope is own/team, so anything above "none" counts.
  const canDecide = scope("interviews", "edit") !== "none";
  const canInvite = scope("interviews", "create") !== "none";
  const qc = useQueryClient();
  const { message, modal } = App.useApp();
  const [filter, setFilterState] = useState("all");
  const setFilter = (f: string) => { setFilterState(f); try { localStorage.setItem(FILTER_KEY, f); } catch { /* private mode */ } };
  const [q, setQ] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [decideFor, setDecideFor] = useState<string | null>(null);
  // Simple is the default for every user; the choice is remembered per browser.
  const [mode, setMode] = useState<Mode>("simple");
  useEffect(() => { try { const f = localStorage.getItem(FILTER_KEY); if (f && FILTERS.some((x) => x.key === f)) setFilterState(f); } catch { /* private mode */ } }, []);
  useEffect(() => { try { const m = localStorage.getItem(MODE_KEY); if (m === "detailed") setMode("detailed"); } catch { /* private mode */ } }, []);
  const switchMode = (m: Mode) => { setMode(m); try { localStorage.setItem(MODE_KEY, m); } catch { /* ignore */ } };
  const simple = mode === "simple";
  const [note, setNote] = useState("");

  const serverStatus = SERVER_STATUS[filter];
  const { data: sessions, isLoading } = useQuery({
    queryKey: ["screenings", serverStatus ?? "all"],
    queryFn: () => api.get<Session[]>(serverStatus ? `/screenings?status=${serverStatus}` : "/screenings"),
    refetchInterval: 20000,
  });
  // The quality strip reads completed rows regardless of the facet shown.
  const { data: completedRows } = useQuery({
    queryKey: ["screenings", "completed"],
    queryFn: () => api.get<Session[]>("/screenings?status=completed"),
    refetchInterval: 60000,
  });
  const { data: stats } = useQuery({
    queryKey: ["screening-stats"],
    queryFn: () => api.get<Stats>("/screenings/stats/summary"),
    refetchInterval: 60000,
  });

  const rows = useMemo(() => {
    let list = sessions || [];
    if (filter === "to_decide") list = list.filter(awaiting);
    if (filter === "decided") list = list.filter(decided);
    // Waiting: the link that dies first is the one to chase first.
    if (filter === "invited") list = [...list].sort((a, b) =>
      (a.invite_expires_at ? new Date(a.invite_expires_at).getTime() : Infinity) - (b.invite_expires_at ? new Date(b.invite_expires_at).getTime() : Infinity));
    const needle = q.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((s) =>
      `${s.candidate_name || ""} ${s.candidate_email || ""} ${s.jd_title || ""} ${s.created_by_name || ""}`
        .toLowerCase().includes(needle));
  }, [sessions, q, filter]);

  const quality = useMemo(() => {
    const c = completedRows || [];
    const avg = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    return {
      awaiting: c.filter(awaiting).length,
      decidedN: c.filter(decided).length,
      flagged: c.filter((s) => (s.report?.integrity?.score ?? 100) < 70).length,
      good: c.filter((s) => (overallStars(s) ?? 0) >= 3.5).length,
      strong: c.filter((s) => (s.report?.jd_fit?.score ?? 0) >= 80).length,
      fit: avg(c.map((s) => s.report?.jd_fit?.score).filter((v): v is number => v != null)),
      trust: avg(c.map((s) => s.report?.integrity?.score).filter((v): v is number => v != null)),
    };
  }, [completedRows]);

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["screenings"] });
    qc.invalidateQueries({ queryKey: ["screening-stats"] });
  }
  async function reattempt(id: string) {
    try {
      const created = await api.post<{ attempt_no: number }>(`/screenings/${id}/reattempt`, { review: false });
      message.success(`Re-invited — ${ordinal(created.attempt_no)} attempt sent with new questions`);
      invalidate();
    } catch (e) { message.error((e as Error).message); }
  }
  async function resend(id: string) {
    try { await api.post(`/screenings/${id}/resend`, {}); message.success("Invite email resent"); invalidate(); }
    catch (e) { message.error((e as Error).message); }
  }
  /** The exact link from the invite email (the token is reproducible from the
   *  session + expiry), so a recruiter can WhatsApp it without a new email. */
  async function copyLink(id: string) {
    try {
      const r = await api.get<{ url: string; expires_at: string }>(`/screenings/${id}/invite-link`);
      await navigator.clipboard.writeText(r.url);
      message.success(`Invite link copied — valid until ${dayjs(r.expires_at).format("MMM D, HH:mm")}`);
    } catch (e) { message.error((e as Error).message); }
  }
  /** in_progress but nobody is actually in it: socket quiet >10 min AND no
   *  coding exercise open. Mirrors the API's session_is_live(). */
  function isParked(s: Session) {
    if (s.status !== "in_progress" || !s.updated_at) return false;
    const now = Date.now();
    if (now - new Date(s.updated_at).getTime() <= 10 * 60_000) return false;
    const codingOpen = (s.coding?.challenges || []).some((ch) =>
      ch.started_at && !ch.submitted_at && now - new Date(ch.started_at).getTime() < 120 * 60_000);
    return !codingOpen;
  }
  async function scoreNow(id: string) {
    try { await api.post(`/screenings/${id}/finalize`, {}); message.success("Scored — the report is in the review queue"); invalidate(); }
    catch (e) { message.error((e as Error).message); }
  }
  async function cancel(id: string) {
    try { await api.post(`/screenings/${id}/cancel`, {}); message.success("Interview cancelled"); invalidate(); }
    catch (e) { message.error((e as Error).message); }
  }
  async function decide(id: string, decision: "proceed" | "hold" | "reject") {
    try {
      await api.post(`/screenings/${id}/decide`, { decision, note: note.trim() || null });
      message.success(`${simple ? DECISION_WORD[decision] : decision[0].toUpperCase() + decision.slice(1)} — ${simple ? "saved on the report" : "filed to the report queue"}`);
      setDecideFor(null); setNote(""); invalidate();
    } catch (e) { message.error((e as Error).message); }
  }

  const completed = stats?.by_status.completed;
  const liveCount = stats?.by_status.in_progress?.count || 0;
  const [healthBusy, setHealthBusy] = useState(false);
  async function runVoiceCheck() {
    if (healthBusy) return;
    setHealthBusy(true);
    let health: Record<string, unknown>;
    try { health = await api.get<Record<string, unknown>>("/screenings/voice-health"); }
    catch (e) { health = { ok: false, error: (e as Error).message }; }
    finally { setHealthBusy(false); }
    modal.info({
      title: health.ok ? "Voice is healthy" : "Voice check failed",
      width: 600,
      content: (
        <div>
          <p className="text-xs text-ink-2 !mt-0">Live Nova Sonic connection test from this server.</p>
          <div className={`flex items-center gap-2 text-sm font-medium ${health.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
            {health.ok ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
            <span>{health.ok ? "Voice is healthy — Nova Sonic answered." : `Voice check failed${health.error ? ` — ${String(health.error)}` : ""}`}</span>
          </div>
          <details className="mt-3">
            <summary className="text-xs text-ink-2 cursor-pointer select-none">Raw response</summary>
            <pre className="mt-2 bg-gray-900 text-gray-100 rounded-lg p-3 text-xs leading-relaxed overflow-auto max-h-[340px] whitespace-pre-wrap">{JSON.stringify(health, null, 2)}</pre>
          </details>
        </div>
      ),
    });
  }

  const statCount = (k: string) => {
    if (k === "all") return stats?.total ?? "";
    if (k === "to_decide") return quality.awaiting || "";
    if (k === "decided") return quality.decidedN || "";
    return stats?.by_status[k]?.count || "";
  };
  const decidePopover = (s: Session) => (
    <div className="w-[280px]" onClick={(e) => e.stopPropagation()}>
      <div className="font-semibold text-[13px] mb-2">{s.candidate_name} — your decision</div>
      <div className="grid grid-cols-3 gap-1.5 mb-2">
        <Button size="small" onClick={() => decide(s.id, "proceed")} className="!text-emerald-700 dark:!text-emerald-400 hover:!border-emerald-500">{simple ? "Move forward" : "Proceed"}</Button>
        <Button size="small" onClick={() => decide(s.id, "hold")} className="!text-amber-700 dark:!text-amber-400 hover:!border-amber-500">{simple ? "Second look" : "Hold"}</Button>
        <Button size="small" onClick={() => decide(s.id, "reject")} className="!text-red-700 dark:!text-red-400 hover:!border-red-500">{simple ? "Not now" : "Reject"}</Button>
      </div>
      <Input.TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the report (optional)" />
      <div className="text-[11px] text-ink-3 mt-1.5">AI said <b className="font-medium text-ink-2">{simple && s.recommendation ? AI_WORD[s.recommendation] || s.recommendation : s.recommendation}</b> · {simple ? "your call goes on the report" : "files to the same report Report Management reviews"}</div>
    </div>
  );

  /* ── Simple view columns: the recruiter's questions, words before numbers ── */
  const candidateCol: ColumnsType<Session>[number] = {
    title: "Candidate", key: "candidate", width: 196,
    render: (_, s) => (
      <Popover content={<CandidateCard s={s} />} mouseEnterDelay={0.35} placement="bottomLeft">
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar name={s.candidate_name || s.candidate_email || "?"} size={32} />
          <div className="min-w-0">
            <div className="text-sm font-medium text-ink truncate max-w-[140px]">
              {s.candidate_name || "—"}
              {s.attempt_no > 1 && (
                <Tooltip title={<div className="text-[12px] leading-relaxed">
                  <div>Attempt {s.attempt_no} of {s.attempt_total ?? s.attempt_no} · {(s.attempt_total ?? s.attempt_no) - 1} re-invite{(s.attempt_total ?? s.attempt_no) - 1 === 1 ? "" : "s"}</div>
                  {(s.attempts || []).filter((a) => a.id !== s.id).map((a) => <div key={a.id} className="opacity-80">{attemptLabel(a)}</div>)}
                  <div className="opacity-60 mt-0.5">earlier reports: open the row</div>
                </div>}>
                  <span className="ml-1.5 align-[1px] text-[10px] px-1.5 rounded-full border border-line text-ink-3 cursor-help">{ordinal(s.attempt_no)} try</span>
                </Tooltip>
              )}
            </div>
            <div className={`text-[11.5px] truncate max-w-[150px] ${s.jd_title ? "text-ink-2" : "text-ink-3"}`}>{s.jd_title || "no role attached"}</div>
          </div>
        </div>
      </Popover>
    ),
  };
  const whenCol: ColumnsType<Session>[number] = {
    title: "When", key: "when", width: 90,
    render: (_, s) => (
      <Tooltip title={`${formatDateTime(s.created_at)}${s.created_by_name ? ` · invited by ${s.created_by_name}` : ""}`}>
        <div className="leading-tight">
          <div className="text-xs text-ink-2 whitespace-nowrap">
            {s.scheduled_at && s.status === "invited" ? <><CalendarOutlined className="!text-blue-500 mr-1" />{dayjs(s.scheduled_at).format("MMM D")}</> : timeAgo(s.created_at)}
            {s.duration_sec ? <span className="text-ink-3"> · {Math.round(s.duration_sec / 60)}m</span> : null}
          </div>
          {s.created_by_name && <div className="text-[11px] text-ink-3 truncate max-w-[76px]">by {s.created_by_name.split(" ")[0]}</div>}
        </div>
      </Tooltip>
    ),
  };
  const noReport = (s: Session) => !hasReport(s) || s.overall_score == null;
  function SimpleStatusCell({ s }: { s: Session }) {
    const parked = isParked(s);
    const t = (v?: string | null) => (v ? dayjs(v).format("HH:mm") : "");
    if (s.status === "invited" || s.status === "draft") {
      const trail = s.consent_given_at
        ? <>Invite sent <b className="font-medium text-ink">{t(s.invite_sent_at || s.created_at)}</b> · accepted <b className="font-medium text-ink">{t(s.consent_given_at)}</b> · <b className="font-medium text-ink">ready to start</b></>
        : s.invite_opened_at
          ? <>Invite sent <b className="font-medium text-ink">{t(s.invite_sent_at || s.created_at)}</b> · opened <b className="font-medium text-ink">{t(s.invite_opened_at)}</b> · not accepted yet</>
          : <>Invite sent <b className="font-medium text-ink">{t(s.invite_sent_at || s.created_at)}</b> · <b className="font-medium text-ink">not opened yet</b></>;
      const bp = s.blueprint; const coding = bp?.coding_enabled ? (bp.coding_challenges?.length || 0) : 0;
      const plan = [s.max_questions ? `${s.max_questions} questions` : null, s.max_duration_min ? `${s.max_duration_min} min` : null,
        coding ? `${coding} coding` : null].filter(Boolean).join(" · ");
      const e = expiryOf(s);
      return <div className="leading-tight"><div className="text-[12.5px] text-ink-2">{trail}</div>{(plan || e) && <div className="mt-0.5 text-[11.5px] text-ink-3">{plan}{e ? <>{plan ? " · " : ""}<Expiry s={s} /></> : null}</div>}</div>;
    }
    if (s.status === "in_progress") return (
      <div className="leading-tight text-[12.5px] text-ink-2">
        {parked ? <>Dropped <b className="font-medium text-amber-600 dark:text-amber-400">{timeAgo(s.updated_at!)}</b> · they can come back for 24 hours · or score what we have (✓)</>
                : <>In the interview now{s.started_at ? ` · ${Math.max(1, Math.round((Date.now() - new Date(s.started_at).getTime()) / 60000))} min in` : ""}</>}
      </div>
    );
    const label = s.status === "cancelled" ? "Attempt withdrawn" : s.status === "expired" ? "Link expired · send it again" : s.status === "abandoned" ? "Didn't come back within 24 hours" : s.status === "inconclusive" ? "Too short to score fairly" : s.status;
    return <div className="leading-tight"><div className="text-[12.5px] text-ink-2">{label}</div>{s.outcome_reason && <div className="mt-0.5 text-[11.5px] text-ink-3 truncate max-w-[520px]" title={s.outcome_reason}>{s.outcome_reason}</div>}</div>;
  }
  const actionsCol: ColumnsType<Session>[number] = {
              title: "", key: "actions", width: 74, align: "right" as const,
              render: (_, s) => (
                <span onClick={(e) => e.stopPropagation()} className="inline-flex gap-0.5 justify-end">
                  {canDecide && awaiting(s) && (
                    <Popover
                      trigger="click" placement="bottomRight"
                      open={decideFor === s.id}
                      onOpenChange={(o) => { setDecideFor(o ? s.id : null); if (!o) setNote(""); }}
                      content={decidePopover(s)}
                    >
                      <Tooltip title="Decide — Proceed / Hold / Reject">
                        <Button size="small" icon={<CheckOutlined />} className="!border-indigo-200 dark:!border-indigo-800 !bg-indigo-50 dark:!bg-indigo-900/25 !text-indigo-600 dark:!text-indigo-400 hover:!bg-indigo-600 hover:!text-white" />
                      </Tooltip>
                    </Popover>
                  )}
                  {isParked(s) && (
                    <Popconfirm title="Score what we have?" okText="Score it"
                      description="Runs the normal scoring pass on the answers recorded so far and files the report. The candidate's link stops working."
                      onConfirm={() => scoreNow(s.id)}>
                      <Tooltip title="Score what we have — the candidate dropped and hasn't returned">
                        <Button size="small" type="text" icon={<CheckCircleOutlined />} />
                      </Tooltip>
                    </Popconfirm>
                  )}
                  {["completed", "inconclusive", "in_progress"].includes(s.status) && (
                    <Tooltip title={s.status === "in_progress" ? "Watch live" : "Full report"}>
                      <Link href={`/admin/screener/view?id=${s.id}`}><Button size="small" type="text" icon={<FileTextOutlined />} /></Link>
                    </Tooltip>
                  )}
                  {s.status === "invited" && (
                    <Tooltip title="Copy the invite link — same link as the email, for WhatsApp or a call"><Button size="small" type="text" icon={<LinkOutlined />} onClick={() => copyLink(s.id)} /></Tooltip>
                  )}
                  {(s.status === "invited" || s.status === "expired") && (
                    <Tooltip title="Resend the invite email (same link)"><Button size="small" type="text" icon={<ReloadOutlined />} onClick={() => resend(s.id)} /></Tooltip>
                  )}
                  {canInvite && ["completed", "inconclusive", "abandoned", "expired", "cancelled"].includes(s.status) && (
                    <Popconfirm title={`Re-invite ${s.candidate_name?.split(" ")[0] || "this candidate"} for a ${ordinal((s.attempt_total ?? s.attempt_no) + 1)} attempt?`}
                      okText="Re-invite" onConfirm={() => reattempt(s.id)}
                      description={<div className="max-w-[280px] text-[12px]">Same requirement and resume, <b>new questions</b>. The invite goes straight out; this report stays on file and BD is copied. Open the row to steer the plan or review it first.</div>}>
                      <Tooltip title="Re-invite — new attempt, fresh questions"><Button size="small" type="text" icon={<RedoOutlined />} /></Tooltip>
                    </Popconfirm>
                  )}
                  {["draft", "invited", "in_progress"].includes(s.status) && (
                    <Popconfirm title="Cancel this interview?" okText="Cancel it" okButtonProps={{ danger: true }}
                      description={s.status === "in_progress" ? "The candidate is live right now — their session ends immediately." : "Their invite link stops working."}
                      onConfirm={() => cancel(s.id)}>
                      <Tooltip title="Cancel"><Button size="small" type="text" danger icon={<CloseOutlined />} /></Tooltip>
                    </Popconfirm>
                  )}
                </span>
              ),
            };

  const simpleColumns: ColumnsType<Session> = [
    candidateCol,
    {
      title: "Stage", key: "status", width: 132,
      render: (_, s) => {
        const parked = isParked(s);
        const st = parked ? STATUS_PILL.parked : (STATUS_PILL[s.status] || STATUS_PILL.draft);
        let l2: ReactNode = null;
        if (s.status === "invited") l2 = s.scheduled_at ? <b className="font-medium text-ink">{dayjs(s.scheduled_at).format("ddd MMM D · HH:mm")}</b>
          : s.consent_given_at ? <>opened · <b className="font-medium text-ink">ready to start</b></> : s.invite_opened_at ? <>opened · <b className="font-medium text-ink">not accepted yet</b></> : <b className="font-medium text-ink">not opened yet</b>;
        else if (s.status === "in_progress") l2 = parked ? <>quiet for {timeAgo(s.updated_at!)}</> : <>in the interview</>;
        else if (s.status === "completed") l2 = decided(s) ? <><span className="text-emerald-600 dark:text-emerald-400 font-medium">{DECISION_WORD[s.decision!.recommendation!] || s.decision!.recommendation}</span>{s.decision!.decided_by ? ` · ${s.decision!.decided_by.split(" ")[0]}` : ""}</>
          : s.decision ? <span className="text-amber-600 dark:text-amber-400">needs your decision</span> : <>no report yet</>;
        else if (s.status === "cancelled") l2 = <>attempt cancelled</>;
        else if (s.status === "inconclusive") l2 = <>not enough was said</>;
        else if (s.status === "expired") l2 = <>send the invite again</>;
        return (
          <div>
            <Pill tone={st.tone} icon={s.status === "in_progress" && !parked ? <Badge status="processing" color="purple" /> : undefined}>{SIMPLE_STAGE[parked ? "parked" : s.status] || st.label}</Pill>
            <div className="mt-0.5 text-[11.5px] text-ink-3 leading-tight whitespace-nowrap">{l2}</div>
          </div>
        );
      },
    },
    {
      title: "Overall", key: "overall", width: 190,
      onCell: (s) => ({ colSpan: noReport(s) ? 3 : 1 }),
      render: (_, s) => {
        if (noReport(s)) return <SimpleStatusCell s={s} />;
        const stars = overallStars(s)!;
        const [w, cls] = wordStars(stars);
        const [sw] = wordScore(s.overall_score!);
        const cs = codeScore(s);
        const runs = s.coding?.challenges || [];
        const coding = cs != null && runs.length ? ` · coding ${runs.filter((x) => x.submitted_at).length} of ${runs.length}` : "";
        return (
          <Popover content={<VerdictCard s={s} />} mouseEnterDelay={0.35} placement="bottomLeft">
            <div>
              <div className="flex items-center gap-2 whitespace-nowrap">
                <Rate disabled allowHalf value={stars} className="!text-[13px] !leading-none [&_.ant-rate-star]:!mr-0.5" />
                <span className={`text-[13.5px] font-bold ${cls}`}>{w}</span>
              </div>
              <div className="mt-0.5 text-[11.5px] text-ink-3 leading-tight whitespace-nowrap">interview <b className="font-medium text-ink-2">{sw.toLowerCase()} {s.overall_score!.toFixed(1)}</b>{coding}</div>
            </div>
          </Popover>
        );
      },
    },
    {
      title: "Matches the role?", key: "fit", width: 164,
      onCell: (s) => ({ colSpan: noReport(s) ? 0 : 1 }),
      render: (_, s) => {
        const fit = s.report?.jd_fit?.score ?? null;
        if (fit == null) return <div><div className="text-[13px] font-semibold text-ink-3">No role attached</div><div className="text-[11.5px] text-ink-3">—</div></div>;
        const [w, cls] = wordFit(fit);
        const missed = (s.report?.jd_fit?.missed_questions || []).map((m) => m.requirement);
        return (
          <Popover content={<FitCard s={s} />} mouseEnterDelay={0.35} placement="bottomLeft">
            <div>
              <div className="flex items-center gap-2 whitespace-nowrap"><span className={`text-[13.5px] font-bold ${cls}`}>{w}</span><span className="text-[11.5px] text-ink-3 tabular-nums">{fit}%</span></div>
              <div className="mt-0.5 text-[11.5px] text-ink-3 leading-tight truncate max-w-[150px]">
                {missed.length ? <>not checked: <b className="font-medium text-ink-2">{missed[0]}</b>{missed.length > 1 ? <b className="font-medium text-ink-2"> +{missed.length - 1}</b> : null}</> : "all must-haves checked"}
              </div>
            </div>
          </Popover>
        );
      },
    },
    {
      title: "Any red flags?", key: "flags", width: 180,
      onCell: (s) => ({ colSpan: noReport(s) ? 0 : 1 }),
      render: (_, s) => {
        const t = s.report?.integrity;
        if (!t) return <span className="text-ink-3">—</span>;
        const [w, cls, dot] = wordTrust(t.score);
        const top = (t.breakdown || [])[0];
        return (
          <Popover content={<TrustCard s={s} plain />} mouseEnterDelay={0.35} placement="bottomLeft">
            <div>
              <div className="flex items-center gap-2 whitespace-nowrap"><span className={`inline-block w-2 h-2 rounded-full ${dot}`} /><span className={`text-[13.5px] font-bold ${cls}`}>{w}</span><span className="text-[11.5px] text-ink-3 tabular-nums">{t.score}</span></div>
              <div className="mt-0.5 text-[11.5px] text-ink-3 leading-tight truncate max-w-[168px]">
                {top ? <>{plainSignal(top.flag)}{top.count > 1 ? ` ${top.count}×` : ""}{(t.breakdown || []).length > 1 ? <b className="font-medium text-ink-2"> +{(t.breakdown || []).length - 1} more</b> : null}</> : "nothing unusual"}
              </div>
            </div>
          </Popover>
        );
      },
    },
    whenCol,
    actionsCol,
  ];

  return (
    <>
      <PageHeader
        actions={
          <>
            <Tooltip title="Voice check — run a live Nova Sonic connection test">
              <Button icon={<AudioOutlined />} loading={healthBusy} onClick={runVoiceCheck} aria-label="Voice check" />
            </Tooltip>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setInviteOpen(true)}>New interview</Button>
          </>
        }
        filters={
          <>
            <Segmented
              value={filter}
              onChange={(v) => setFilter(v as string)}
              options={FILTERS.map((f) => ({
                value: f.key,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    {simple ? SIMPLE_TAB[f.key] : f.label}
                    <span className={`tabular-nums text-xs ${
                      (f.key === "in_progress" && liveCount) || (f.key === "to_decide" && quality.awaiting)
                        ? "text-amber-600 dark:text-amber-400 font-medium" : "text-ink-3"}`}>
                      {statCount(f.key)}
                    </span>
                  </span>
                ),
              }))}
            />
            <Input
              allowClear prefix={<SearchOutlined className="text-ink-3" />}
              placeholder={simple ? "Search name, role, inviter…" : "Search candidates, roles, inviters…"}
              value={q} onChange={(e) => setQ(e.target.value)} className={simple ? "!w-[200px]" : "!w-[250px]"}
            />
            {liveCount > 0 && (
              <span className="inline-flex items-center gap-1.5 text-sm text-purple-700 dark:text-purple-400">
                <Badge status="processing" color="purple" />{liveCount} interview{liveCount > 1 ? "s" : ""} live
              </span>
            )}
          </>
        }
      />

      <div className={PAGE_SHELL + " space-y-4"}>
        {/* Quality strip — every number is a filter or a comparison HR makes. */}
        <div className="text-[12.5px] text-ink-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          {!!completed?.count && (
            <button type="button" onClick={() => setFilter(filter === "to_decide" ? "all" : "to_decide")}
              className={`hover:underline underline-offset-4 decoration-dotted ${filter === "to_decide" ? "text-indigo-700 dark:text-indigo-400" : ""}`}>
              <b className={`tabular-nums ${quality.awaiting ? "text-amber-600 dark:text-amber-400" : "text-ink"}`}>{quality.awaiting}</b> {simple ? "need your decision" : "awaiting decision"}
            </button>
          )}
          {!!completed?.count && (simple ? (
            <>
              <span><b className="text-ink tabular-nums">{quality.flagged}</b> {quality.flagged === 1 ? "has" : "have"} red flags</span>
              <span><b className="text-ink tabular-nums">{quality.good}</b> rated Good or better</span>
              <span><b className="text-ink tabular-nums">{quality.strong}</b> strong role match{quality.strong === 1 ? "" : "es"}</span>
              {stats?.candidate_rating_avg != null && <span>candidates rated us <b className="text-ink tabular-nums">{stats.candidate_rating_avg}/5</b></span>}
            </>
          ) : (
            <>
              <span>avg score <b className="text-ink tabular-nums">{completed.avg_score != null ? completed.avg_score.toFixed(1) : "–"}</b></span>
              <span>avg JD fit <b className="text-ink tabular-nums">{quality.fit != null ? Math.round(quality.fit) : "–"}</b></span>
              <span>avg trust <b className="text-ink tabular-nums">{quality.trust != null ? Math.round(quality.trust) : "–"}</b></span>
              <span>AI spend <b className="text-ink tabular-nums">${(stats?.total_cost_usd || 0).toFixed(2)}</b></span>
              {stats?.candidate_rating_avg != null && <span>candidate rating <b className="text-ink tabular-nums">{stats.candidate_rating_avg}/5</b></span>}
            </>
          ))}
          <span className="ml-auto">
            <Segmented size="small" value={mode} onChange={(v) => switchMode(v as Mode)}
              options={[{ label: "Simple", value: "simple" }, { label: "Detailed", value: "detailed" }]} />
          </span>
        </div>

        <Table<Session>
          rowKey="id"
          size="middle"
          loading={isLoading}
          dataSource={rows}
          scroll={{ x: 1000 }}
          pagination={rows.length > 25 ? { pageSize: 25, showSizeChanger: false } : false}
          onRow={(s) => ({ onClick: () => setOpenId(s.id), className: `cursor-pointer ${s.status === "cancelled" ? "opacity-50" : ""}` })}
          locale={{
            emptyText: (
              <EmptyState
                title={q ? "No matches" : filter === "to_decide" ? "Nothing waiting on you" : "No interviews yet"}
                description={q
                  ? "Try a different name, role or inviter."
                  : filter === "to_decide" ? "Every filed report has a decision."
                  : "Email + JD (resume optional) — the AI drafts a question bank you can edit, runs the interview, and files a report. Humans make every decision."}
                primaryAction={q || filter === "to_decide" ? undefined : { label: "Invite a candidate", onClick: () => setInviteOpen(true) }}
              />
            ),
          }}
          columns={simple ? simpleColumns : [
            {
              title: "Candidate",
              key: "candidate", width: 206,
              render: (_, s) => (
                <Popover content={<CandidateCard s={s} />} mouseEnterDelay={0.35} placement="bottomLeft">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={s.candidate_name || s.candidate_email || "?"} size={32} />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-ink truncate max-w-[150px]">
                        {s.candidate_name || "—"}
                        {s.attempt_no > 1 && (
                <Tooltip title={<div className="text-[12px] leading-relaxed">
                  <div>Attempt {s.attempt_no} of {s.attempt_total ?? s.attempt_no} · {(s.attempt_total ?? s.attempt_no) - 1} re-invite{(s.attempt_total ?? s.attempt_no) - 1 === 1 ? "" : "s"}</div>
                  {(s.attempts || []).filter((a) => a.id !== s.id).map((a) => <div key={a.id} className="opacity-80">{attemptLabel(a)}</div>)}
                  <div className="opacity-60 mt-0.5">earlier reports: open the row</div>
                </div>}>
                  <span className="ml-1.5 align-[1px] text-[10px] px-1.5 rounded-full border border-line text-ink-3 cursor-help">{ordinal(s.attempt_no)} try</span>
                </Tooltip>
              )}
                      </div>
                      <div className={`text-[11.5px] truncate max-w-[160px] ${s.jd_title ? "text-ink-2" : "text-ink-3"}`}>{s.jd_title || "no JD attached"}</div>
                    </div>
                  </div>
                </Popover>
              ),
            },
            {
              title: "Stage", key: "status", width: 128,
              render: (_, s) => {
                const parked = isParked(s);
                const st = parked ? STATUS_PILL.parked : (STATUS_PILL[s.status] || STATUS_PILL.draft);
                let l2: ReactNode = null;
                if (s.status === "invited") l2 = s.scheduled_at
                  ? <KV k="slot" v={dayjs(s.scheduled_at).format("ddd MMM D · HH:mm")} />
                  : s.consent_given_at ? <KV k="opened" v="consent given" /> : s.invite_opened_at ? <KV k="opened" v="no consent yet" /> : <KV k="link" v="not opened yet" />;
                else if (s.status === "in_progress") l2 = parked ? <KV k="quiet" v={timeAgo(s.updated_at!)} /> : <KV k="" v="in the call" />;
                else if (s.status === "completed") l2 = decided(s)
                  ? <KV k={s.decision!.recommendation!} v={s.decision!.decided_by || ""} />
                  : s.decision ? <span className="text-[11.5px] text-amber-600 dark:text-amber-400">awaiting decision</span> : <KV k="" v="no report filed" />;
                else if (s.status === "cancelled") l2 = <KV k="attempt" v="withdrawn" />;
                else if (s.status === "inconclusive") l2 = <KV k="" v="too little signal" />;
                else if (s.status === "expired") l2 = <KV k="" v="link expired" />;
                return (
                  <div>
                    <Pill tone={st.tone} icon={s.status === "in_progress" && !parked ? <Badge status="processing" color="purple" /> : undefined}>{st.label}</Pill>
                    <div className="mt-0.5 leading-tight">{l2}</div>
                  </div>
                );
              },
            },
            {
              title: "Verdict",
              key: "verdict", width: 206,
              onCell: (s) => ({ colSpan: (!hasReport(s) || s.overall_score == null) ? 3 : 1 }),
              render: (_, s) => {
                if (!hasReport(s) || s.overall_score == null) return <StatusCell s={s} parked={isParked(s)} />;
                const fit = s.report?.jd_fit?.score ?? null;
                const missed = s.report?.jd_fit?.missed_questions?.length ?? 0;
                const code = codeScore(s);
                return (
                  <Popover content={<VerdictCard s={s} />} mouseEnterDelay={0.35} placement="bottomLeft">
                    <div>
                      <div className="flex items-center gap-2 whitespace-nowrap">
                        <span className={`text-[15px] font-bold tabular-nums leading-none ${scoreTone(s.overall_score)}`}>{s.overall_score.toFixed(1)}</span>
                        {s.recommendation && <Pill tone={REC_TONE[s.recommendation] ?? "neutral"}>{s.recommendation}</Pill>}
                        {fit != null
                          ? <span className="inline-flex items-center gap-1.5"><KV k="fit" v={fit} /><Meter value={fit} color={barColor(fit)} /></span>
                          : <KV k="fit" v="no JD" />}
                      </div>
                      <div className="mt-0.5 flex gap-2 leading-tight">
                        <KV k="code" v={code != null ? `${code}/10` : "—"} />
                        <KV k="not probed" v={missed} warn={missed > 0} />
                      </div>
                    </div>
                  </Popover>
                );
              },
            },
            {
              title: "Communication",
              key: "comm", width: 160,
              onCell: (s) => ({ colSpan: (!hasReport(s) || s.overall_score == null) ? 0 : 1 }),
              render: (_, s) => {
                const c = s.report?.communication;
                if (!hasReport(s) || !c) return <span className="text-ink-3">—</span>;
                const talk = c.talk_ratio != null ? Math.round(c.talk_ratio * 100) : null;
                const fill = c.filler_rate != null ? +(c.filler_rate * 100).toFixed(1) : null;
                return (
                  <Popover content={<CommCard s={s} />} mouseEnterDelay={0.35} placement="bottomLeft">
                    <div>
                      <div className="flex items-center gap-2 whitespace-nowrap">
                        <span className="text-[15px] font-bold tabular-nums leading-none text-ink">{talk ?? "—"}<span className="text-[10.5px] font-medium text-ink-3">% talk</span></span>
                        {talk != null && <Meter value={talk} color="#4f46e5" split />}
                      </div>
                      <div className="mt-0.5 flex gap-2 leading-tight">
                        <KV k="" v={c.avg_answer_words != null ? `${Math.round(c.avg_answer_words)} w/ans` : "—"} />
                        <KV k="" v={c.est_wpm != null ? `${Math.round(c.est_wpm)} wpm` : "—"} />
                        <KV k="" v={fill != null ? `${fill}% um` : "—"} warn={fill != null && fill >= 5} />
                      </div>
                    </div>
                  </Popover>
                );
              },
            },
            {
              title: "Trust",
              key: "trust", width: 156,
              onCell: (s) => ({ colSpan: (!hasReport(s) || s.overall_score == null) ? 0 : 1 }),
              render: (_, s) => {
                const t = s.report?.integrity;
                if (!hasReport(s) || !t) return <span className="text-ink-3">—</span>;
                const n = (t.breakdown || []).reduce((a, b) => a + b.count, 0);
                const sig = (t.breakdown || []).slice(0, 3).map((b) => `${SIGNAL_SHORT[b.flag] || b.flag.replace(/_/g, " ")} ${b.count}`).join(" · ");
                return (
                  <Popover content={<TrustCard s={s} />} mouseEnterDelay={0.35} placement="bottomLeft">
                    <div>
                      <div className="flex items-center gap-2 whitespace-nowrap">
                        <span className={`text-[15px] font-bold tabular-nums leading-none ${trustTone(t.score)}`}>{t.score}</span>
                        <Meter value={t.score} color={barColor(t.score)} />
                        <KV k="signals" v={n} warn={n >= 10} />
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-ink-2 truncate max-w-[140px] leading-tight">{sig || "clean run"}</div>
                    </div>
                  </Popover>
                );
              },
            },
            {
              title: "When", key: "when", width: 96,
              render: (_, s) => (
                <Tooltip title={`${formatDateTime(s.created_at)}${s.created_by_name ? ` · invited by ${s.created_by_name}` : ""}`}>
                  <div className="leading-tight">
                    <div className="text-xs text-ink-2 whitespace-nowrap">
                      {s.scheduled_at && s.status === "invited"
                        ? <><CalendarOutlined className="!text-blue-500 mr-1" />{dayjs(s.scheduled_at).format("MMM D")}</>
                        : timeAgo(s.created_at)}
                      {s.duration_sec ? <span className="text-ink-3"> · {Math.round(s.duration_sec / 60)}m</span> : null}
                    </div>
                    {s.created_by_name && <div className="text-[11px] text-ink-3 truncate max-w-[80px]">by {s.created_by_name.split(" ")[0]}</div>}
                  </div>
                </Tooltip>
              ),
            },
            actionsCol,
          ]}
          rowClassName={(s) => s.status === "cancelled" ? "opacity-50" : ""}
        />


        {rows.length > 0 && (
          <div className="text-xs text-ink-3 text-center">
            {rows.length} interview{rows.length === 1 ? "" : "s"}{q ? ` matching “${q}”` : ""}
          </div>
        )}

        <NewInterviewDrawer
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          onDone={(created) => {
            setInviteOpen(false); invalidate();
            if (created.review) setOpenId(created.id);
          }}
          onOpenExisting={(id) => { setInviteOpen(false); setOpenId(id); }}
        />
        <ScreeningDrawer id={openId} onClose={() => setOpenId(null)} />
      </div>
    </>
  );
}
