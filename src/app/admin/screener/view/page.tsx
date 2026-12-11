"use client";

/**
 * AI Screener — interview report.
 *
 * Round-2 page (Satish, 2026-09-02, previewed before code): the header card IS
 * the overview — decide there (Proceed / Hold / Reject → note → file), four
 * metric tiles, summary, strengths · concerns · competencies. Below it is
 * evidence: one "Ask next" list (JD gaps + AI probes merged), JD fit rows that
 * quote only when the quote adds something, an Integrity block that owns the
 * trust ring and groups the proctor frames per signal, communication, rubric,
 * coding, the recording (capped) and a timeline whose flag runs collapse. A
 * sticky rail on the left carries each section's key number; the drawer's
 * footer anchors land on these ids.
 */
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { App, Button, Card, Input, Progress, Select, Skeleton, Steps, Tag, Tooltip } from "antd";
import {
  AudioOutlined, CalendarOutlined, CaretRightOutlined, CheckCircleOutlined, ClockCircleOutlined,
  CopyOutlined, EditOutlined, EyeOutlined, FileTextOutlined, FlagOutlined, IdcardOutlined,
  MailOutlined, MessageOutlined, MinusCircleOutlined, ReloadOutlined, SwapOutlined, WarningOutlined, PlayCircleOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { api, downloadAuthed } from "@/lib/api";
import { useRequirePermission, usePermissions } from "@/lib/permissions";
import { ProgressBar, Avatar, SkeletonRows } from "@/components/ui";
import { EmptyState } from "@/components/EmptyState";
import { PlanEditor } from "@/components/screener/PlanEditor";
import { Pill, REC_TONE } from "@/components/screener/pills";
import { attemptLabel, type AttemptRef } from "@/components/screener/ScreeningDrawer";
import { downloadDocument as openDocument } from "@/lib/candidates";

interface TopicScore { topic: string; score: number; confidence: string; evidence: string[]; }
interface IdentityCheck {
  status: string; confidence: number | null; people_count: number | null;
  notes: string | null; checked_at: string | null; selfie_media_id: string | null;
}
export interface ReportDoc {
  schema_version: number; engine_version: string;
  verdict: { overall: number | null; recommendation: string; confidence: string;
             benchmark: { cohort_n: number; percentile: number | null; rank: number } | null };
  competencies: { key: string; score: number; level_observed: string;
                  anchors_met: string[]; anchors_missed: string[];
                  evidence: { quote: string; turn: number }[] }[];
  strengths: string[]; concerns: string[]; next_round_probes: string[];
  communication: { talk_ratio: number | null; candidate_words: number;
                   avg_answer_words: number | null; est_wpm: number | null;
                   filler_rate: number | null; avg_response_latency_ms: number | null;
                   assessment?: { score: number; level: string; summary: string; flags: string[];
                                  dimensions: { key: string; label: string; score: number;
                                                reasoning: string; examples: string[] }[] } | null };
  integrity: { score: number; identity_status: string | null;
               breakdown: { flag: string; count: number; penalty: number }[];
               coverage?: { snapshots_analyzed: number; frames_flagged: number;
                            second_display: boolean; fullscreen_held: boolean };
               compliance_review_turns?: (number | null)[] };
  jd_fit?: JdFit | null;
}
interface JdFit {
  score: number | null; summary: string; coverage: "all_covered" | "gaps"; coverage_pct: number | null;
  requirements: { key: string; requirement: string; importance: "must" | "should" | "nice";
                  status: "demonstrated" | "partial" | "not_demonstrated" | "not_asked";
                  score: number; reasoning: string; evidence: string[] }[];
  missed_questions: { requirement: string; why_it_matters: string; suggested_question: string }[];
  declared_strengths: string[];
}

interface Session {
  id: string; candidate_name: string | null; candidate_email: string | null;
  candidate_phone?: string | null; candidate_location?: string | null; candidate_experience_years?: number | null;
  attempt_no?: number; created_by_name?: string | null;
  identity_check: IdentityCheck | null;
  coding: Coding | null;
  report: ReportDoc | null;
  candidate_feedback: { rating: number; comment: string; submitted_at: string } | null;
  share_active: boolean;
  blueprint: {
    topics: { key: string; label: string; opening_question: string; source?: string | null; why?: string | null;
              harder_followup?: string | null; question_bank?: string[]; covers?: string[] }[];
    coding_challenges?: { prompt: string; languages: string[]; kind?: string; difficulty?: string }[];
    coding_enabled?: boolean;
    resume_red_flags?: string[];
  } | null;
  max_duration_min: number | null;
  max_questions: number | null;
  jd_title: string | null; status: string; overall_score: number | null;
  invite_sent_at: string | null; invite_opened_at: string | null; consent_given_at: string | null;
  invite_expires_at: string | null; candidate_id?: string;
  recommendation: string | null; summary: string | null; outcome_reason: string | null;
  topic_scores: TopicScore[] | null;
  integrity_flags: { turn: number | null; flag: string; media_id?: string | null; at?: string }[];
  interview_report_id: string | null; started_at: string | null; ended_at: string | null;
  duration_sec: number | null; created_at: string; scheduled_at: string | null;
  attempts?: AttemptRef[]; attempt_total?: number; resume_document_id?: string | null;
  decision?: { status: string; recommendation: string | null; decided_by: string | null; reviewed_at: string | null } | null;
}
interface Turn {
  id: string; seq: number; kind: string; topic_key: string | null;
  audio_start_sec?: number | null;
  question_text: string | null; answer_text: string | null;
  score: number | null; score_rationale: string | null; flags: string[];
  suspicion: string | null; suspicion_reason: string | null;
  created_at: string;
}
interface CodingExercise {
  challenge: { prompt: string; languages: string[]; kind?: string; difficulty?: string;
               sample_tests?: { name: string; expected_stdout_contains: string }[] } | null;
  language?: string | null; code?: string | null;
  runs?: { stdout: string; stderr: string; exit_code: number; duration_ms: number; at: string;
           tests?: { name: string; passed: boolean }[] }[] | null;
  telemetry?: { keystrokes: number; paste_events: number; pasted_chars: number;
                time_spent_sec: number; tab_switches: number } | null;
  verdict?: { suspicion: string; reasons: string[] } | null;
  hint?: string | null;
  attempted?: boolean; skipped?: boolean; tests_passed?: number; tests_total?: number;
  started_at?: string | null; submitted_at?: string | null;
}
/** Multi-exercise shape ({ challenges: [...] }) or the legacy single-exercise dict. */
interface Coding extends CodingExercise {
  challenges?: CodingExercise[];
  current_index?: number;
}
interface MediaChunk { id: string; kind: string; chunk_seq: number; url: string; offset_sec?: number | null; }

const AI_WORD: Record<string, string> = { proceed: "move forward", hold: "second look", reject: "not now", inconclusive: "too short to judge" };
const ID_TAG: Record<string, { color?: string; label: string }> = {
  // Sentences, not codes: what happened and what to do about it (Satish 2026-09-16).
  verified:     { color: "green",  label: "Identity verified — the person on camera matched the photo on file" },
  mismatch:     { color: "red",    label: "Identity not confirmed — the photo on file did not match the person on camera; review the check-in and the flagged frames" },
  no_reference: { color: "blue",   label: "Identity tracked from the check-in photo — every frame was compared against it; a mismatch would show below as \"different person\"" },
  no_face:      { color: "orange", label: "Identity not checked — no clear face in the check-in photo; ask the candidate to sit facing the camera on a re-invite" },
  error:        { label: "Identity check unavailable — the verification service failed; frames were still recorded and can be reviewed by eye" },
  skipped:      { color: "orange", label: "Identity not checked — the candidate skipped the check-in photo" },
};
const SIGNAL_LABEL: Record<string, string> = {
  gaze_away: "Gaze away", keyboard_sounds: "Keyboard sounds", multi_person: "Multi person", typing: "Typing",
  tab_blur: "Tab switch", fullscreen_exit: "Left fullscreen", second_display: "Second display", phone: "Phone",
};

const scoreHex = (v: number) => (v >= 7 ? "#10b981" : v >= 4 ? "#f59e0b" : "#ef4444");
const scoreCls = (v: number) => v >= 7 ? "text-emerald-600 dark:text-emerald-400" : v >= 4 ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400";
const trustCls = (v: number) => v < 40 ? "text-red-600 dark:text-red-400" : v < 70 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400";
const trustHex = (v: number) => v < 40 ? "#dc2626" : v < 70 ? "#d97706" : "#059669";
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)]}`;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Drawer footer links land here as /view?id=…#integrity — the sections only
 *  exist after the fetch, so scroll once the data is in. */
function useScrollToHash(ready: boolean) {
  useEffect(() => {
    if (!ready || typeof window === "undefined" || !window.location.hash) return;
    const el = document.getElementById(window.location.hash.slice(1));
    if (el) setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }, [ready]);
}

export default function ScreeningDetailPage() {
  return (
    <Suspense fallback={<div className="p-6 max-w-[920px] mx-auto"><SkeletonRows rows={8} cols={3} /></div>}>
      <DetailInner />
    </Suspense>
  );
}

function Meter({ value, color }: { value: number; color: string }) {
  return (
    <span className="inline-block w-16 h-[5px] rounded-sm bg-surface-2 relative overflow-hidden shrink-0 align-middle">
      <i className="absolute inset-y-0 left-0 rounded-sm" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
    </span>
  );
}
function Tile({ k, v, unit, tone, children }: { k: string; v: ReactNode; unit: string; tone: string; children?: ReactNode }) {
  return (
    <div className="border border-line rounded-[10px] px-3 py-2 min-w-0">
      <div className="text-[10.5px] uppercase tracking-wider font-semibold text-ink-3">{k}</div>
      <div className={`text-[22px] font-extrabold tracking-tight leading-tight mt-0.5 tabular-nums ${tone}`}>{v}<span className="text-[11px] font-medium text-ink-3 tracking-normal ml-0.5">{unit}</span></div>
      {children && <div className="text-[11.5px] text-ink-2 mt-1 flex items-center gap-1.5 flex-wrap">{children}</div>}
    </div>
  );
}
function SectionTitle({ children, sub, right }: { children: ReactNode; sub?: string; right?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 flex-wrap">
      <span><span className="text-[13.5px] font-bold text-ink">{children}</span>{sub && <span className="text-[12px] text-ink-3 font-normal ml-2">{sub}</span>}</span>
      {right && <span className="text-[12px] text-ink-2 font-normal">{right}</span>}
    </div>
  );
}

function DetailInner() {
  const id = useSearchParams().get("id") || "";
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useRequirePermission("interviews", "view");
  const { scope } = usePermissions();
  // Recruiters decide; their scope is own/team, so anything above "none" counts.
  const canDecide = scope("interviews", "edit") !== "none";
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [pending, setPending] = useState<"proceed" | "hold" | "reject" | null>(null);
  const [note, setNote] = useState("");

  const { data: sess, isLoading, isError, refetch } = useQuery({
    queryKey: ["screening", id],
    queryFn: () => api.get<Session>(`/screenings/${id}`),
    enabled: !!id,
    refetchInterval: (q) =>
      q.state.data && ["invited", "in_progress"].includes(q.state.data.status) ? 15000 : false,
  });
  useScrollToHash(!!sess);
  const { data: turns, isLoading: turnsLoading } = useQuery({
    queryKey: ["screening-turns", id],
    queryFn: () => api.get<Turn[]>(`/screenings/${id}/turns`),
    enabled: !!sess,
    refetchInterval: sess?.status === "in_progress" ? 10000 : false,
  });
  const { data: media } = useQuery({
    queryKey: ["screening-media", id],
    queryFn: () => api.get<MediaChunk[]>(`/screenings/${id}/media`),
    enabled: !!sess,
  });

  async function fileDecision() {
    if (!pending) return;
    try {
      await api.post(`/screenings/${id}/decide`, { decision: pending, note: note.trim() || null });
      message.success(`${cap(pending)} — filed to the report queue`);
      setPending(null); setNote("");
      qc.invalidateQueries({ queryKey: ["screening", id] });
      qc.invalidateQueries({ queryKey: ["screenings"] });
    } catch (e) { message.error((e as Error).message); }
  }

  if (isError) {
    return (
      <div className="p-6 max-w-[920px] mx-auto">
        <EmptyState title="Couldn't load this interview" description="The report didn't come back — probably a blip."
          primaryAction={{ label: "Try again", onClick: () => void refetch() }} />
      </div>
    );
  }
  if (isLoading || !sess) {
    return (
      <div className="p-6 max-w-[920px] mx-auto space-y-4">
        <SkeletonRows rows={2} cols={3} /><SkeletonRows rows={5} cols={2} /><SkeletonRows rows={6} cols={1} />
      </div>
    );
  }

  const r = sess.report;
  const fullVideo = (media || []).find((m) => m.kind === "video_full");
  // Sorted: the browser-side fallback appends these in order, and a chunk out
  // of sequence would corrupt the stream.
  const chunkVideo = (media || []).filter((m) => m.kind === "video")
    .sort((a, b) => a.chunk_seq - b.chunk_seq);
  const video = fullVideo ? [fullVideo] : chunkVideo;
  const snapshots = (media || []).filter((m) => m.kind === "snapshot").sort((a, b) => (a.offset_sec ?? 0) - (b.offset_sec ?? 0));
  const flaggedMediaIds = new Set((sess.integrity_flags || []).map((f) => f.media_id).filter(Boolean) as string[]);
  const mediaById = new Map((media || []).map((m) => [m.id, m]));
  const reference = (media || []).find((m) => m.kind === "reference");
  const selfie = (media || []).find((m) => m.kind === "selfie");
  const idc = sess.identity_check;
  const score = sess.overall_score;
  const finished = ["completed", "inconclusive", "abandoned", "cancelled"].includes(sess.status);
  const awaiting = sess.status === "completed" && sess.decision?.status === "pending";
  const decidedRec = sess.decision?.status === "approved" ? sess.decision.recommendation : null;
  const code = sess.topic_scores?.find((t) => /coding/i.test(t.topic))?.score ?? null;
  const codingList: CodingExercise[] = sess.coding?.challenges
    ? sess.coding.challenges.filter((x) => x.submitted_at) : sess.coding?.submitted_at ? [sess.coding] : [];
  const seekTo = (sec: number | null | undefined) => {
    if (videoRef.current && sec != null) {
      document.getElementById("recording")?.scrollIntoView({ behavior: "smooth", block: "start" });
      videoRef.current.currentTime = sec; videoRef.current.play().catch(() => {});
    }
  };

  // "Ask next": JD requirements the interview never reached + the AI's probes, one list.
  const importanceOf = (req: string) => r?.jd_fit?.requirements.find((q) => norm(q.requirement) === norm(req))?.importance;
  const askNext: { title: string; question: string; tag: string; gap: boolean }[] = [
    ...(r?.jd_fit?.missed_questions || []).map((m) => ({
      title: m.requirement, question: m.suggested_question, gap: true,
      tag: `not probed${importanceOf(m.requirement) ? ` · ${importanceOf(m.requirement)}` : ""}`,
    })),
    ...(r?.next_round_probes || []).map((q) => ({ title: q.length > 60 ? "" : q, question: q.length > 60 ? q : "", gap: false, tag: "probe" })),
  ];

  const rail: { id: string; label: string; n?: ReactNode }[] = r ? [
    { id: "top", label: "Overview" },
    ...(askNext.length ? [{ id: "ask", label: "Ask next", n: askNext.length }] : []),
    ...(r.jd_fit?.requirements.length ? [{ id: "fit", label: "JD fit", n: r.jd_fit.score ?? "—" }] : []),
    ...(r.competencies?.length ? [{ id: "competencies", label: "Competencies", n: r.competencies.slice(0, 3).map((c) => c.score).join("·") }] : []),
    { id: "integrity", label: "Integrity", n: <span className={r.integrity.score < 40 ? "text-red-600 dark:text-red-400" : ""}>{r.integrity.score}</span> },
    { id: "communication", label: "Communication" },
    ...(sess.topic_scores?.length ? [{ id: "rubric", label: "Rubric" }] : []),
    ...(codingList.length ? [{ id: "coding", label: "Coding", n: codingList.length }] : []),
    ...(video.length || snapshots.length ? [{ id: "recording", label: "Recording", n: sess.duration_sec ? `${Math.round(sess.duration_sec / 60)}m` : undefined }] : []),
    { id: "transcript", label: "Transcript", n: turns?.length ? `${turns.length} Q` : undefined },
    { id: "timeline", label: "Timeline" },
  ] : [];

  return (
    <>
      {/* One line instead of breadcrumb + H1 + subtitle (Satish 2026-09-03):
          the nav names the page; the candidate's name is the real title. */}
      <div className="px-4 md:px-6 pt-3 max-w-[1240px] mx-auto">
        <div className="flex items-baseline gap-2 h-9 text-[12.5px] text-ink-2 border-b border-line">
          <Link href="/admin/screener" className="text-indigo-600 hover:underline">Screener</Link>
          <span className="text-ink-3">/</span>
          <b className="text-ink font-semibold">{sess.candidate_name || sess.candidate_email || "Candidate"}</b>
          <span className="text-ink-3 truncate">· {sess.jd_title || "Screening interview"} · screening</span>
          {(sess.attempts?.length ?? 0) > 1 ? (
            <Tooltip title={`${sess.attempt_total} attempts — switch to an earlier report`}>
              <Select size="small" variant="borderless" value={sess.id} popupMatchSelectWidth={false}
                      onChange={(v) => router.push(`/admin/screener/view?id=${v}`)}
                      className="!text-[12.5px] [&_.ant-select-selection-item]:!text-indigo-600 dark:[&_.ant-select-selection-item]:!text-indigo-400"
                      options={[...(sess.attempts || [])].sort((a, b) => b.attempt_no - a.attempt_no).map((a) => ({ value: a.id, label: attemptLabel(a) }))} />
            </Tooltip>
          ) : sess.attempt_no ? <span className="text-ink-3">· attempt {ordinal(sess.attempt_no)}</span> : null}
        </div>
      </div>

      <div className="px-4 md:px-6 pb-6 pt-3 max-w-[1240px] mx-auto">
        <div className={`grid gap-4 items-start ${rail.length ? "xl:grid-cols-[128px_1fr]" : ""}`}>
          {rail.length > 0 && <Rail items={rail} />}

          <div className="space-y-4 min-w-0">
            {/* ── overview card: identity, decision, tiles, summary, three columns ── */}
            <Card id="top" size="small" styles={{ body: { padding: 0 } }}>
              <div className="px-4 pt-3 pb-3 grid gap-3.5 md:grid-cols-[auto_1fr_auto] items-center">
                <Avatar name={sess.candidate_name || sess.candidate_email || "?"} size={44} />
                <div className="min-w-0">
                  <h2 className="text-[20px] font-extrabold tracking-tight text-ink !mt-0 !mb-1 truncate">{sess.candidate_name || sess.candidate_email}</h2>
                  <div className="text-[12.5px] text-ink-2 flex gap-x-4 gap-y-1 flex-wrap">
                    <Tooltip title={<div className="text-[12px] leading-relaxed">
                      <div>{sess.candidate_email || "—"}</div>
                      <div>{sess.candidate_phone || "no phone"} · {sess.candidate_location || "no location"}</div>
                      <div>{sess.candidate_experience_years != null ? `${sess.candidate_experience_years} yrs experience` : "experience unknown"}</div>
                    </div>}>
                      <span className="underline decoration-dotted underline-offset-[3px] cursor-help">contact</span>
                    </Tooltip>
                    {sess.resume_document_id && (
                      <Tooltip title="Open the resume this interview was planned from">
                        <button type="button" onClick={() => openDocument(sess.resume_document_id!).catch((e) => message.error((e as Error).message))}
                                className="text-indigo-600 dark:text-indigo-400 hover:underline">resume</button>
                      </Tooltip>
                    )}
                    <span className="inline-flex items-center gap-1.5"><CalendarOutlined />{dayjs(sess.created_at).format("MMMM D, YYYY")}{sess.scheduled_at ? ` · ${dayjs(sess.scheduled_at).format("HH:mm")} slot` : ""}</span>
                    {sess.duration_sec ? <span className="inline-flex items-center gap-1.5"><ClockCircleOutlined />{Math.round(sess.duration_sec / 60)} min{turns?.length ? ` · ${turns.length} questions` : ""}</span> : null}
                    {sess.created_by_name && <span>invited by {sess.created_by_name}</span>}
                    {sess.candidate_feedback && (
                      <Tooltip title={sess.candidate_feedback.comment ? `“${sess.candidate_feedback.comment}”` : `${sess.candidate_feedback.rating} of 5`}>
                        <span>rated us <span className="text-amber-500">{"★".repeat(sess.candidate_feedback.rating)}{"☆".repeat(5 - sess.candidate_feedback.rating)}</span></span>
                      </Tooltip>
                    )}
                  </div>
                </div>

                {/* decision */}
                <div className="justify-self-end text-right">
                  {awaiting && canDecide && !pending ? (
                    <div className="grid gap-1.5 justify-items-end">
                      <span className="text-[11px] text-ink-3">Your decision</span>
                      <div className="flex gap-1.5">
                        <Button onClick={() => setPending("proceed")} className="!font-semibold hover:!text-emerald-700 hover:!border-emerald-500">Proceed</Button>
                        <Button onClick={() => setPending("hold")} className="!font-semibold hover:!text-amber-700 hover:!border-amber-500">Hold</Button>
                        <Button onClick={() => setPending("reject")} className="!font-semibold hover:!text-red-700 hover:!border-red-500">Reject</Button>
                      </div>
                      {sess.recommendation && <span className="text-[11px] text-ink-3">AI recommends <b className="uppercase tracking-wide text-amber-600 dark:text-amber-400 text-[10.5px]">{sess.recommendation}</b> · human decides</span>}
                    </div>
                  ) : decidedRec ? (
                    <div className="text-[12.5px] text-ink-2">
                      <div className="text-[16px] font-extrabold text-emerald-600 dark:text-emerald-400">{cap(decidedRec)}</div>
                      {sess.decision?.decided_by}{sess.decision?.reviewed_at ? ` · ${dayjs(sess.decision.reviewed_at).format("MMM D")}` : ""}
                    </div>
                  ) : awaiting ? (
                    <span className="text-[12.5px] text-amber-600 dark:text-amber-400">awaiting decision</span>
                  ) : score == null && ["invited", "draft", "in_progress"].includes(sess.status) ? (
                    <span className={`w-[64px] h-[64px] rounded-full grid place-items-center ${sess.status === "in_progress" ? "bg-purple-50 dark:bg-purple-900/25" : "bg-surface-2"}`}>
                      {sess.status === "in_progress" ? <AudioOutlined className="!text-purple-500 text-[24px]" /> : <ClockCircleOutlined className="!text-ink-3 text-[24px]" />}
                    </span>
                  ) : null}
                </div>

                {pending && (
                  <div className="md:col-span-3 border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-900/25 rounded-[10px] p-3">
                    <div className="text-[12.5px] text-ink mb-1.5">
                      Filing <b className={pending === "proceed" ? "text-emerald-700 dark:text-emerald-400" : pending === "hold" ? "text-amber-700 dark:text-amber-400" : "text-red-700 dark:text-red-400"}>{cap(pending)}</b> for {sess.candidate_name}. Lands on the same report Report Management reviews.
                    </div>
                    <Input.TextArea autoFocus rows={2} value={note} onChange={(e) => setNote(e.target.value)}
                      placeholder="Note for the report (optional) — e.g. strong Python, verify cloud exposure in L2"
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void fileDecision(); } if (e.key === "Escape") { setPending(null); setNote(""); } }} />
                    <div className="flex items-center gap-2 mt-2">
                      <Button size="small" type="primary" onClick={fileDecision}>File {cap(pending)}</Button>
                      <Button size="small" type="text" onClick={() => { setPending(null); setNote(""); }}>Cancel</Button>
                      <span className="text-[11px] text-ink-3 ml-auto">Enter files · Esc cancels</span>
                    </div>
                  </div>
                )}
              </div>

              {r && score != null && (
                <div className="px-4 pb-4 space-y-3.5">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                    <Tile k="Interview" v={score.toFixed(1)} unit="/10" tone={scoreCls(score)}>
                      {sess.recommendation && <Pill tone={REC_TONE[sess.recommendation] ?? "neutral"}>AI: {sess.recommendation}</Pill>}
                      {r.verdict.benchmark?.percentile != null && (
                        <Tooltip title={`Ranked #${r.verdict.benchmark.rank} of ${r.verdict.benchmark.cohort_n} completed screenings for this requirement`}>
                          <span className="cursor-help">top {100 - r.verdict.benchmark.percentile}%</span>
                        </Tooltip>
                      )}
                    </Tile>
                    <Tile k="JD fit" v={r.jd_fit?.score ?? "—"} unit={r.jd_fit?.score != null ? "/100" : ""} tone={r.jd_fit?.score != null ? trustCls(r.jd_fit.score) : "text-ink-3"}>
                      {r.jd_fit?.score != null ? <><Meter value={r.jd_fit.score} color={trustHex(r.jd_fit.score)} /><span>{r.jd_fit.coverage_pct != null ? `${r.jd_fit.coverage_pct}% probed` : r.jd_fit.coverage === "all_covered" ? "all covered" : "gaps"}</span></> : <span>no JD attached</span>}
                    </Tile>
                    <Tile k="Trust" v={r.integrity.score} unit="/100" tone={trustCls(r.integrity.score)}>
                      <Meter value={r.integrity.score} color={trustHex(r.integrity.score)} />
                      <span className={(sess.integrity_flags?.length || 0) >= 10 ? "text-amber-600 dark:text-amber-400" : ""}>{sess.integrity_flags?.length || 0} signals</span>
                    </Tile>
                    <Tile k="Code" v={code ?? "—"} unit={code != null ? "/10" : ""} tone={code != null ? scoreCls(code) : "text-ink-3"}>
                      <span>{codingList.length ? `${codingList.length} exercise${codingList.length > 1 ? "s" : ""} submitted` : "no coding stage"}</span>
                    </Tile>
                  </div>
                  {/* the verdict, in words a hiring manager repeats */}
                  <div className="text-[14px] text-ink leading-snug font-semibold">
                    {[
                      sess.recommendation ? `AI suggests: ${AI_WORD[sess.recommendation] || sess.recommendation}` : null,
                      r.jd_fit?.score != null ? (r.jd_fit.score >= 80 ? "strong role match" : r.jd_fit.score >= 60 ? "partial role match" : "weak role match") : null,
                      r.integrity.score >= 70 ? "no serious integrity concerns" : `${sess.integrity_flags?.length || 0} integrity events`,
                      r.communication?.assessment ? `communication ${r.communication.assessment.level.replace(/_/g, " ")}` : null,
                    ].filter(Boolean).join(" · ")}
                  </div>
                  {sess.summary && <p className="text-[13px] leading-relaxed text-ink !m-0 whitespace-pre-wrap">{sess.summary}</p>}

                  {/* requirements: shown / partly / not shown / not asked — the "right for the role?" answer */}
                  {(r.jd_fit?.requirements?.length || 0) > 0 && (
                    <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
                      {([["demonstrated", "Demonstrated", "border-emerald-500"], ["partial", "Partly shown", "border-amber-500"],
                         ["not_demonstrated", "Not demonstrated", "border-red-500"], ["not_asked", "Not asked", "border-line"]] as const).map(([st, label, border]) => {
                        const items = r.jd_fit!.requirements.filter((q) => q.status === st);
                        return (
                          <div key={st}>
                            <div className="text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-1.5">{label} <span className="text-ink-3 font-medium">{items.length}</span></div>
                            {items.slice(0, 5).map((q) => (
                              <div key={q.key + q.requirement} className={`text-[12.5px] text-ink leading-snug mb-1 pl-2.5 border-l-2 ${border}`}>
                                {q.requirement}{q.importance === "must" ? <span className="text-ink-3 text-[10.5px]"> · must</span> : null}
                              </div>
                            ))}
                            {items.length > 5 && <a href="#fit" className="text-[11.5px] text-indigo-600 dark:text-indigo-400">+{items.length - 5} more ›</a>}
                            {!items.length && <div className="text-[12px] text-ink-3">—</div>}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="grid gap-4 grid-cols-1 md:grid-cols-3">
                    <div>
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-1.5">Strengths</div>
                      {r.strengths.slice(0, 3).map((x, i) => <div key={i} className="text-[12.5px] text-ink leading-snug mb-1.5 pl-2.5 border-l-2 border-emerald-500">{x}</div>)}
                      {!r.strengths.length && <div className="text-[12px] text-ink-3">None noted.</div>}
                    </div>
                    <div>
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-1.5">Concerns</div>
                      {r.concerns.slice(0, 3).map((x, i) => <div key={i} className="text-[12.5px] text-ink leading-snug mb-1.5 pl-2.5 border-l-2 border-amber-500">{x}</div>)}
                      {!r.concerns.length && <div className="text-[12px] text-ink-3">None noted.</div>}
                    </div>
                    <div>
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-1.5">Probe next round</div>
                      {askNext.slice(0, 4).map((a, i) => <div key={i} className="text-[12.5px] text-ink leading-snug mb-1.5 pl-2.5 border-l-2 border-indigo-500">{a.question || a.title}</div>)}
                      {!askNext.length && <div className="text-[12px] text-ink-3">Nothing left to probe.</div>}
                      {askNext.length > 4 && <a href="#ask" className="text-[11.5px] text-indigo-600 dark:text-indigo-400">+{askNext.length - 4} more ›</a>}
                    </div>
                  </div>

                  {/* can I trust the interview? — one sentence, evidence below */}
                  <div className="text-[12.5px] text-ink-2 border-t border-line pt-3">
                    <b className={`font-semibold ${trustCls(r.integrity.score)}`}>{r.integrity.score >= 70 ? "No serious integrity concerns" : r.integrity.score >= 40 ? "Some integrity concerns worth a look" : "Serious integrity concerns"}</b>
                    {" — "}{(ID_TAG[idc?.status || ""] || ID_TAG.error).label.split(" — ")[0].toLowerCase()}
                    {r.integrity.breakdown.length ? <>; most frequent: {r.integrity.breakdown.slice(0, 2).map((b) => `${(SIGNAL_LABEL[b.flag] || b.flag.replace(/_/g, " ")).toLowerCase()} ×${b.count}`).join(", ")}</> : "; no integrity events"}.
                    {" "}<a href="#integrity" className="text-indigo-600 dark:text-indigo-400">Evidence ›</a>
                  </div>
                </div>
              )}

              {finished && (
                <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
                  <span className="flex-1" />
                  <DownloadReportButton id={sess.id} name={sess.candidate_name || "candidate"} />
                  <ShareButton id={sess.id} active={sess.share_active} />
                  {!r && sess.status !== "cancelled" && <RescoreButton id={sess.id} />}
                </div>
              )}
            </Card>

            {/* before the candidate joins */}
            {(sess.status === "draft" || sess.status === "invited") && sess.blueprint && (
              <Card size="small" title={<span>Interview plan <span className="font-normal text-ink-3 text-[12px] ml-2">{sess.status === "draft" ? "the invite goes out only after you approve" : "editable until the candidate joins"} · {sess.max_duration_min || 45}-min hard stop</span></span>}>
                <PlanEditor sess={sess} />
              </Card>
            )}
            {sess.status === "invited" && (
              <Card size="small" title="Waiting for the candidate">
                <div className="text-[13px] text-ink-2 mb-4">
                  {sess.invite_opened_at ? `Opened the link ${dayjs(sess.invite_opened_at).format("MMM D, HH:mm")}` : "Invite email sent — not opened yet"}
                  {sess.consent_given_at ? " · consent given" : ""}
                  {sess.scheduled_at ? ` · scheduled ${dayjs(sess.scheduled_at).format("MMM D, HH:mm")}` : ""}
                  {sess.invite_expires_at ? ` · link valid until ${dayjs(sess.invite_expires_at).format("MMM D")}` : ""}
                </div>
                <Steps size="small" current={sess.identity_check ? 1 : 0} items={[{ title: "Identity check" }, { title: "Voice interview" }, { title: "Report" }]} />
              </Card>
            )}
            {sess.outcome_reason && !awaiting && (
              <Card size="small"><span className="text-sm text-ink-2"><b>Note:</b> {sess.outcome_reason}</span></Card>
            )}
            {sess.summary && !r && (
              <Card size="small" title="Summary"><p className="text-sm leading-relaxed text-ink !m-0 whitespace-pre-wrap">{sess.summary}</p></Card>
            )}

            {/* compliance: the INTERVIEWER touched protected ground */}
            {(r?.integrity.compliance_review_turns?.length || 0) > 0 && (
              <Card size="small" className="!border-red-200 dark:!border-red-800">
                <div className="text-[13px] text-red-700 dark:text-red-400 font-semibold inline-flex items-center gap-1.5"><WarningOutlined className="!text-red-600 dark:!text-red-400" />Compliance review required</div>
                <div className="text-[13px] text-ink-2 mt-1">
                  The AI interviewer may have touched a legally protected topic at turn {r!.integrity.compliance_review_turns!.filter(Boolean).join(", ") || "—"}.
                  Read those questions in the transcript before using this report in a decision. This flags the interviewer, not the candidate — it does not affect the trust score.
                </div>
              </Card>
            )}

            {/* ── ask next: one list ── */}
            {askNext.length > 0 && (
              <Card id="ask" size="small" title={<SectionTitle sub="requirements the interview never reached, and probes the AI suggests" right={`${askNext.length} question${askNext.length === 1 ? "" : "s"}`}>Ask next</SectionTitle>}>
                <div className="space-y-2">
                  {askNext.map((a, i) => (
                    <div key={i} className="border border-line rounded-[9px] px-3 py-2">
                      <div className="flex items-baseline justify-between gap-3">
                        <b className="text-[13px] font-semibold text-ink">{a.title || a.question}</b>
                        <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 rounded ${a.gap ? "bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400" : "bg-surface-2 text-ink-3"}`}>{a.tag}</span>
                      </div>
                      {a.title && a.question && <div className="text-[12.5px] text-ink-2 italic mt-0.5">“{a.question}”</div>}
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {r?.jd_fit && r.jd_fit.requirements.length > 0 && <JdFitCard fit={r.jd_fit} />}

            {(r?.competencies?.length || 0) > 0 && (
              <Card id="competencies" size="small" title={<SectionTitle sub="anchors met / missed, with the level observed">Competencies</SectionTitle>}>
                <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
                  {r!.competencies.map((c) => (
                    <div key={c.key} className="rounded-xl border border-line px-4 py-3">
                      <div className="flex justify-between items-baseline">
                        <span className="text-[13px] font-semibold text-ink capitalize">{c.key.replace(/_/g, " ")}</span>
                        <span className={`text-[15px] font-bold ${scoreCls(c.score)}`}>{c.score}<span className="text-[10px] text-ink-3 font-normal">/10</span></span>
                      </div>
                      <ProgressBar pct={c.score * 10} size="sm" tone={c.score >= 7 ? "complete" : c.score >= 4 ? "attention" : "critical"} ariaLabel="Competency score" />
                      <Tag className="!text-[11px]">observed: {c.level_observed}</Tag>
                      {c.anchors_met.slice(0, 2).map((a, i) => <div key={i} className="text-[12px] text-green-700 dark:text-green-400 mt-1.5 flex items-start gap-1.5"><CheckCircleOutlined className="!text-emerald-600 dark:!text-emerald-400 mt-0.5" /><span>{a}</span></div>)}
                      {c.anchors_missed.slice(0, 2).map((a, i) => <div key={i} className="text-[12px] text-amber-700 dark:text-amber-400 mt-1 flex items-start gap-1.5"><MinusCircleOutlined className="!text-amber-600 dark:!text-amber-400 mt-0.5" /><span>{a}</span></div>)}
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {/* ── integrity: trust ring, deductions, grouped signals, identity ── */}
            {(r || idc || reference || selfie) && (
              <IntegrityCard sess={sess} r={r} mediaById={mediaById} reference={reference} selfie={selfie} seekTo={video.length ? seekTo : undefined} />
            )}

            {r && (
              <Card id="communication" size="small" title={<SectionTitle sub="rated from the transcript · counts below are deterministic">Communication</SectionTitle>}>
                {r.communication.assessment && (() => {
                  const a = r.communication.assessment!;
                  const tone = a.score < 40 ? "#dc2626" : a.score < 70 ? "#d97706" : "#059669";
                  return (
                    <div className="mb-5 pb-5 border-b border-gray-100">
                      <div className="flex gap-5 items-start flex-wrap">
                        <div className="shrink-0 text-center">
                          <Progress type="circle" size={84} percent={a.score} strokeColor={tone}
                            format={() => <span className="text-gray-900"><span className="text-xl font-bold">{a.score}</span><span className="block text-[10px] text-gray-400">/ 100</span></span>} />
                          <div className="text-[11px] text-gray-400 mt-1 capitalize">{a.level}</div>
                        </div>
                        <div className="flex-1 min-w-[240px]">
                          <p className="text-sm leading-relaxed text-gray-700 !m-0">{a.summary}</p>
                          {(a.flags || []).length > 0 && (
                            <div className="flex gap-1.5 flex-wrap mt-2.5">
                              {a.flags.map((f) => <Tag key={f} color="orange" className="!mr-0 !text-[11px]">{f}</Tag>)}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="mt-4 grid gap-3 grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
                        {a.dimensions.map((dm) => (
                          <div key={dm.key} className="rounded-xl bg-gray-50 px-4 py-3">
                            <div className="flex justify-between items-baseline">
                              <span className="text-[13px] font-semibold text-gray-900">{dm.label}</span>
                              <span className={`text-[15px] font-bold ${dm.score >= 7 ? "text-green-700" : dm.score >= 4 ? "text-amber-700" : "text-red-700"}`}>
                                {dm.score}<span className="text-[10px] text-gray-400 font-normal">/10</span>
                              </span>
                            </div>
                            <ProgressBar pct={dm.score * 10} size="sm" tone={dm.score >= 7 ? "complete" : dm.score >= 4 ? "attention" : "critical"} ariaLabel={dm.label} />
                            <div className="text-[12px] text-gray-600 leading-relaxed mt-1.5">{dm.reasoning}</div>
                            {dm.examples.slice(0, 1).map((e, i) => (
                              <div key={i} className="text-[12px] text-gray-400 italic border-l-2 border-gray-200 pl-2.5 mt-1.5">“{e}”</div>
                            ))}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                  {([
                    ["Talk ratio", r.communication.talk_ratio != null ? `${Math.round(r.communication.talk_ratio * 100)}%` : "—", "candidate share of words"],
                    ["Avg answer", r.communication.avg_answer_words != null ? `${Math.round(r.communication.avg_answer_words)} words` : "—", "per question"],
                    ["Pace", r.communication.est_wpm ? `~${Math.round(r.communication.est_wpm)} wpm` : "—", "estimated"],
                    ["Fillers", r.communication.filler_rate != null ? `${(r.communication.filler_rate * 100).toFixed(1)}%` : "—", "um / uh / like rate"],
                    ["Time to answer", r.communication.avg_response_latency_ms != null ? `${(r.communication.avg_response_latency_ms / 1000).toFixed(1)}s` : "—", "avg response latency"],
                  ] as const).map(([label, value, capt]) => (
                    <div key={label}>
                      <div className="text-[11px] text-ink-3">{label}</div>
                      <div className="text-[20px] font-extrabold tracking-tight text-ink">{value}</div>
                      <div className="text-[11px] text-ink-3">{capt}</div>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {(sess.topic_scores?.length || 0) > 0 && (
              <Card id="rubric" size="small" title={<SectionTitle sub="per-topic scores with quoted evidence">Rubric</SectionTitle>}>
                <div className="space-y-5">
                  {sess.topic_scores!.map((t) => (
                    <div key={t.topic}>
                      <div className="flex justify-between items-baseline mb-1">
                        <span className="text-sm font-medium text-ink">{t.topic}</span>
                        <span className="text-[13px] text-ink-2">{t.confidence} confidence · <b className="text-ink">{t.score}</b>/10</span>
                      </div>
                      <ProgressBar pct={t.score * 10} tone={t.score >= 7 ? "complete" : t.score >= 4 ? "attention" : "critical"} ariaLabel="Topic score" />
                      {(t.evidence || []).map((e, j) => <div key={j} className="text-[13px] text-ink-2 italic border-l-2 border-line pl-3 mt-2 leading-relaxed">“{e}”</div>)}
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {codingList.length > 0 && <CodingCard list={codingList} total={sess.coding?.challenges?.length} />}

            {(video.length > 0 || snapshots.length > 0) && (
              <RecordingCard videoRef={videoRef} video={video} fullVideo={!!fullVideo} chunkCount={chunkVideo.length} chunks={chunkVideo} snapshots={snapshots} flagged={flaggedMediaIds} interviewSec={sess.duration_sec} />
            )}

            <Card id="transcript" size="small" title={<SectionTitle sub="the conversation, question by question">Transcript</SectionTitle>}>
              {turnsLoading ? (
                <div className="py-3"><Skeleton active paragraph={{ rows: 3 }} title={false} /></div>
              ) : !turns?.length ? (
                <div className="text-sm text-ink-3 py-3">{sess.status === "invited" ? "The candidate hasn't started yet." : "No conversation recorded."}</div>
              ) : (
                <div className="space-y-5">
                  {turns.map((t) => (
                    <div key={t.id}>
                      <div className="flex gap-1.5 items-center mb-1.5 flex-wrap">
                        <span className="text-[11px] font-semibold text-ink-3">#{t.seq}</span>
                        {video.length > 0 && t.audio_start_sec != null && (
                          <Tooltip title="Play this question in the recording">
                            <button type="button" onClick={() => seekTo(t.audio_start_sec)}
                              className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline tabular-nums inline-flex items-center gap-1">
                              <PlayCircleOutlined />{Math.floor(t.audio_start_sec / 60)}:{String(Math.round(t.audio_start_sec % 60)).padStart(2, "0")}
                            </button>
                          </Tooltip>
                        )}
                        {t.topic_key && <Tag className="!mr-0 !text-[11px]">{t.topic_key}</Tag>}
                        {t.kind === "probe" && <Tag color="purple" className="!mr-0 !text-[11px]">follow-up</Tag>}
                        {t.suspicion && t.suspicion !== "clean" && (
                          <Tooltip title={t.suspicion_reason || ""}><Tag color={t.suspicion === "flagged" ? "red" : "orange"} className="!mr-0 !text-[11px] cursor-help">{t.suspicion === "flagged" ? "integrity" : "suspect"}</Tag></Tooltip>
                        )}
                        {t.score != null && (
                          <Tooltip title={t.score_rationale || ""}><Tag className="!mr-0 !text-[11px] cursor-help" color={t.score >= 7 ? "green" : t.score >= 4 ? "orange" : "red"}>{t.score}/10</Tag></Tooltip>
                        )}
                        {(t.flags || []).map((f) => <Tag key={f} color="warning" icon={<FlagOutlined />} className="!mr-0 !text-[11px]">{f}</Tag>)}
                      </div>
                      <div className="flex mb-1.5"><div className="bg-surface-2 text-ink text-sm leading-relaxed rounded-2xl rounded-bl-md px-4 py-2.5 max-w-[85%] md:max-w-[75%]">{t.question_text}</div></div>
                      {t.answer_text
                        ? <div className="flex justify-end"><div className="bg-indigo-600 text-white text-sm leading-relaxed rounded-2xl rounded-br-md px-4 py-2.5 max-w-[85%] md:max-w-[75%]">{t.answer_text}</div></div>
                        : <div className="text-xs text-ink-3 italic text-right">no answer</div>}
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <TimelineCard sess={sess} turns={turns || []} />
          </div>
        </div>
      </div>
    </>
  );
}

/* ── sticky rail ─────────────────────────────────────────────────────────── */
/** Section labels only — the numbers were noise next to the words (Satish 2026-09-03). */
function Rail({ items }: { items: { id: string; label: string; n?: ReactNode }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const els = items.map((i) => document.getElementById(i.id)).filter(Boolean) as HTMLElement[];
    if (!els.length) return;
    const io = new IntersectionObserver((es) => {
      const hit = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (hit) setActive(hit.target.id);
    }, { rootMargin: "-15% 0px -70% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items]);
  return (
    <nav className="hidden xl:grid gap-0.5 sticky top-4">
      {items.map((i) => (
        <a key={i.id} href={`#${i.id}`}
           onClick={(e) => { e.preventDefault(); document.getElementById(i.id)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
           className={`flex justify-between items-baseline px-2 py-1 rounded-md text-[12px] border-l-2 no-underline ${
             active === i.id ? "text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/25 border-indigo-600 font-semibold" : "text-ink-2 border-transparent hover:bg-surface-2 hover:text-ink"}`}>
          <span>{i.label}</span>

        </a>
      ))}
    </nav>
  );
}

/* ── JD fit ──────────────────────────────────────────────────────────────── */
const FIT_STATUS: Record<JdFit["requirements"][number]["status"], { label: string; cls: string }> = {
  demonstrated:     { label: "Demonstrated",     cls: "text-green-700 dark:text-green-400" },
  partial:          { label: "Partial",          cls: "text-amber-700 dark:text-amber-400" },
  not_demonstrated: { label: "Not demonstrated", cls: "text-red-700 dark:text-red-400" },
  not_asked:        { label: "Not asked",        cls: "text-ink-3" },
};

/** Requirement coverage against the JD — deliberately not the 0-10 rubric.
 *  Quotes appear only when they say something the reasoning line didn't; the
 *  "ask next" list lives in its own card now. */
function JdFitCard({ fit }: { fit: JdFit }) {
  const [open, setOpen] = useState(false);
  const order = { must: 0, should: 1, nice: 2 } as const;
  const reqs = [...fit.requirements].sort((a, b) => order[a.importance] - order[b.importance]);
  const shown = open ? reqs : reqs.slice(0, 6);
  const missed = fit.missed_questions || [];
  const tone = fit.score == null ? "#d1d5db" : trustHex(fit.score);
  return (
    <Card id="fit" size="small" title={<SectionTitle sub="requirement coverage · separate from the interview score" right="weighted by must / should / nice">JD fit</SectionTitle>}>
      <div className="flex gap-5 items-center flex-wrap">
        <Progress type="circle" size={90} percent={fit.score ?? 0} strokeColor={tone}
          format={() => <span className="text-ink"><span className="text-[22px] font-extrabold">{fit.score ?? "—"}</span><span className="block text-[10px] text-ink-3">/ 100</span></span>} />
        <div className="flex-1 min-w-[240px]">
          <p className="text-sm leading-relaxed text-ink !m-0">{fit.summary}</p>
          <div className="flex gap-x-3 gap-y-1 flex-wrap mt-2 items-center text-[12.5px] text-ink-2">
            {missed.length === 0
              ? <span className="text-emerald-700 dark:text-emerald-400 font-semibold inline-flex items-center gap-1"><CheckCircleOutlined />All important requirements covered</span>
              : <span className="text-amber-700 dark:text-amber-400 font-semibold">{missed.length} important requirement{missed.length === 1 ? "" : "s"} not probed</span>}
            {fit.coverage_pct != null && <span>· {fit.coverage_pct}% of must/should tested</span>}
            {fit.declared_strengths?.length > 0 && <span>· candidate named as strongest: <b className="font-medium text-ink">{fit.declared_strengths.join(", ")}</b></span>}
          </div>
        </div>
      </div>
      <div className="mt-4 divide-y divide-line">
        {shown.map((q) => {
          const st = FIT_STATUS[q.status] || FIT_STATUS.not_asked;
          const quote = (q.evidence || [])[0];
          const showQuote = !!quote && norm(quote) !== norm(q.reasoning) && !norm(q.reasoning).includes(norm(quote).slice(0, 60));
          return (
            <div key={q.key + q.requirement} className="flex gap-3 items-start py-2.5">
              <span className="text-[10px] font-bold tracking-wider text-ink-3 w-[46px] shrink-0 mt-1">{q.importance.toUpperCase()}</span>
              <div className="flex-1 min-w-0">
                <div className="text-[13.5px] font-medium text-ink">{q.requirement}</div>
                <div className="text-[12.5px] text-ink-2 leading-relaxed mt-0.5">{q.status === "not_asked" ? <span>Not reached in this interview — <a href="#ask" className="text-indigo-600 dark:text-indigo-400" onClick={(e) => { e.preventDefault(); document.getElementById("ask")?.scrollIntoView({ behavior: "smooth" }); }}>listed under Ask next</a>.</span> : q.reasoning}</div>
                {showQuote && q.status !== "not_asked" && <div className="text-[12px] text-ink-3 italic border-l-2 border-line pl-2.5 mt-1.5">“{quote}”</div>}
              </div>
              <div className={`text-[12px] font-semibold whitespace-nowrap ${st.cls}`}>
                {st.label}{q.status !== "not_asked" ? <span className="text-ink-3 font-normal"> · {q.score}/10</span> : null}
              </div>
            </div>
          );
        })}
      </div>
      {reqs.length > 6 && (
        <Button type="link" size="small" className="!px-0 !mt-1" onClick={() => setOpen((v) => !v)}>{open ? "Show fewer" : `Show all ${reqs.length} requirements`}</Button>
      )}
    </Card>
  );
}

/* ── integrity ───────────────────────────────────────────────────────────── */
function IntegrityCard({ sess, r, mediaById, reference, selfie, seekTo }: {
  sess: Session; r: ReportDoc | null; mediaById: Map<string, MediaChunk>;
  reference?: MediaChunk; selfie?: MediaChunk; seekTo?: (sec: number | null | undefined) => void;
}) {
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const idc = sess.identity_check;
  const groups = useMemo(() => {
    const m = new Map<string, { flag: string; items: Session["integrity_flags"] }>();
    for (const f of sess.integrity_flags || []) {
      if (!m.has(f.flag)) m.set(f.flag, { flag: f.flag, items: [] });
      m.get(f.flag)!.items.push(f);
    }
    return [...m.values()].sort((a, b) => b.items.length - a.items.length);
  }, [sess.integrity_flags]);
  const ti = r?.integrity;
  const start = sess.started_at ? new Date(sess.started_at).getTime() : null;
  const stamp = (iso?: string) => {
    if (!iso) return "";
    if (start != null) { const d = Math.max(0, Math.round((new Date(iso).getTime() - start) / 1000)); return `+${String(Math.floor(d / 60)).padStart(2, "0")}:${String(d % 60).padStart(2, "0")}`; }
    return dayjs(iso).format("HH:mm");
  };
  const offsetOf = (f: Session["integrity_flags"][number]) => (f.media_id ? mediaById.get(f.media_id)?.offset_sec : null) ?? (f.at && start ? Math.max(0, (new Date(f.at).getTime() - start) / 1000) : null);
  return (
    <Card id="integrity" size="small" title={
      <SectionTitle sub="evidence for your judgement — never auto-rejection"
        right={ti?.coverage ? `${ti.coverage.snapshots_analyzed} proctor checks · ${ti.coverage.frames_flagged} flagged${ti.coverage.fullscreen_held ? " · fullscreen held" : ""}${ti.coverage.second_display ? " · second display" : ""}` : undefined}>
        Integrity
      </SectionTitle>}>
      {ti && (
        <div className="flex gap-5 items-start flex-wrap">
          <Progress type="circle" size={90} percent={ti.score} strokeColor={trustHex(ti.score)}
            format={() => <span className="text-ink"><span className={`text-[22px] font-extrabold ${trustCls(ti.score)}`}>{ti.score}</span><span className="block text-[10px] text-ink-3">trust / 100</span></span>} />
          <table className="flex-1 min-w-[240px] text-[12.5px]">
            <tbody>
              {ti.breakdown.map((b) => (
                <tr key={b.flag} className="border-b border-line last:border-0">
                  <td className="py-1 text-ink">{(SIGNAL_LABEL[b.flag] || b.flag.replace(/_/g, " ")).toLowerCase()} <span className="text-ink-3 text-[11.5px]">×{b.count}</span></td>
                  <td className="py-1 text-right text-red-600 dark:text-red-400 font-bold tabular-nums">−{b.penalty}</td>
                </tr>
              ))}
              {!ti.breakdown.length && <tr><td className="py-1 text-ink-3">clean run — no integrity events</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {groups.length > 0 && (
        <div className={`${ti ? "mt-4 border-t border-line" : ""}`}>
          {groups.map((g) => {
            const photos = g.items.filter((f) => f.media_id && mediaById.has(f.media_id));
            const isOpen = openGroup === g.flag;
            const shownPhotos = isOpen ? photos : photos.slice(0, 3);
            const first = g.items[0];
            return (
              <div key={g.flag} className="grid grid-cols-[150px_1fr_auto] gap-3 items-center py-2.5 border-b border-line last:border-0">
                <div>
                  <div className="text-[12.5px] font-semibold text-ink">{SIGNAL_LABEL[g.flag] || g.flag.replace(/_/g, " ")}</div>
                  <div className="text-[11px] text-ink-3">{g.items.length} {photos.length ? `frame${g.items.length === 1 ? "" : "s"}` : "event" + (g.items.length === 1 ? "" : "s")}{first?.at && g.items[g.items.length - 1]?.at ? ` · ${stamp(first.at)}${g.items.length > 1 ? ` → ${stamp(g.items[g.items.length - 1].at)}` : ""}` : ""}</div>
                </div>
                {photos.length > 0 ? (
                  <div className="flex gap-1.5 items-center flex-wrap">
                    {shownPhotos.map((f, i) => {
                      const m = mediaById.get(f.media_id!)!;
                      return (
                        <button key={i} type="button" title={`${stamp(f.at)} — play in the recording`}
                          onClick={() => (seekTo && offsetOf(f) != null ? seekTo(offsetOf(f)) : window.open(m.url, "_blank"))}
                          className="focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded-md">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={m.url} alt={g.flag} loading="lazy" className="w-[64px] h-[44px] object-cover rounded-md border border-amber-300 dark:border-amber-700" />
                        </button>
                      );
                    })}
                    {photos.length > 3 && (
                      <button type="button" onClick={() => setOpenGroup(isOpen ? null : g.flag)}
                        className="w-[64px] h-[44px] rounded-md border border-line bg-surface-2 text-[11.5px] font-semibold text-ink-2 hover:bg-surface-2">
                        {isOpen ? "less" : `+${photos.length - 3}`}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex gap-1 flex-wrap">
                    {g.items.slice(0, isOpen ? undefined : 12).map((f, i) => (
                      <button key={i} type="button" disabled={!seekTo || offsetOf(f) == null} onClick={() => seekTo && seekTo(offsetOf(f))}
                        title={seekTo && offsetOf(f) != null ? "Play this moment" : undefined}
                        className="text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/25 rounded px-1.5 disabled:cursor-default enabled:hover:underline">
                        {f.turn ? `turn ${f.turn}` : stamp(f.at) || "—"}
                      </button>
                    ))}
                    {g.items.length > 12 && !isOpen && <button type="button" className="text-[11px] text-ink-2 underline" onClick={() => setOpenGroup(g.flag)}>+{g.items.length - 12}</button>}
                  </div>
                )}
                <div className="text-right">
                  {seekTo && offsetOf(first) != null && (
                    <Button size="small" type="link" className="!px-0" onClick={() => seekTo(offsetOf(first))}>Play first ›</Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(idc || reference || selfie) && (
        <div className={`${ti || groups.length ? "mt-4 pt-3 border-t border-line" : ""}`}>
          <div className="text-[11px] uppercase tracking-wider font-semibold text-ink-2 mb-2">Identity</div>
          <div className="flex gap-4 items-start flex-wrap">
            {reference && <figure className="!m-0 text-center">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={reference.url} alt="Reference" loading="lazy" className="h-20 w-20 object-cover rounded-lg" /><figcaption className="text-[11px] text-ink-3 mt-1">On file</figcaption></figure>}
            {selfie && <figure className="!m-0 text-center">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={selfie.url} alt="Check-in selfie" loading="lazy" className="h-20 w-20 object-cover rounded-lg" /><figcaption className="text-[11px] text-ink-3 mt-1">Check-in</figcaption></figure>}
            <div className="flex-1 min-w-[200px]">
              {idc ? (
                <>
                  <Tag color={(ID_TAG[idc.status] || ID_TAG.error).color} className="!mr-0">{(ID_TAG[idc.status] || ID_TAG.error).label}{idc.confidence != null ? ` · ${idc.confidence}%` : ""}</Tag>
                  {idc.notes && <p className="text-[13px] text-ink-2 mt-2 !mb-0 leading-relaxed">{idc.notes}</p>}
                </>
              ) : <span className="text-[13px] text-ink-3">No check-in selfie yet.</span>}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

/* ── coding ──────────────────────────────────────────────────────────────── */
function CodingCard({ list, total }: { list: CodingExercise[]; total?: number }) {
  const worst = list.map((x) => x.verdict?.suspicion || "clean")
    .reduce((w, v) => (v === "flagged" || w === "flagged") ? "flagged" : (v === "suspect" || w === "suspect") ? "suspect" : "clean", "clean");
  return (
    <Card id="coding" size="small" title={
      <SectionTitle sub={`${list.length} exercise${list.length === 1 ? "" : "s"} submitted${total && total > list.length ? ` of ${total}` : ""}`}
        right={<Tag className="!mr-0 !text-[11px]" color={worst === "flagged" ? "red" : worst === "suspect" ? "orange" : "green"}>{worst === "flagged" ? "Integrity flagged" : worst === "suspect" ? "Some signals" : "Written here"}</Tag>}>
        Coding round
      </SectionTitle>}>
      <div className="space-y-6">
        {list.map((ex, i) => {
          const runs = ex.runs || []; const last = runs.length ? runs[runs.length - 1] : null;
          const tel = ex.telemetry; const tests = last?.tests || []; const passed = tests.filter((t) => t.passed).length;
          return (
            <div key={i} className={i > 0 ? "pt-5 border-t border-line" : ""}>
              <div className="flex items-center gap-2 flex-wrap mb-1.5">
                <span className="text-[11px] font-bold tracking-wider text-ink-3">EXERCISE {i + 1}</span>
                        {ex.attempted === false && (
                          <Tag className="!mr-0 !text-[11px]" color="red">{ex.skipped ? "skipped" : "not attempted"} · 0/10</Tag>
                        )}
                {ex.challenge?.kind && <Tag className="!mr-0 !text-[11px]">{ex.challenge.kind}{ex.challenge.difficulty ? ` · ${ex.challenge.difficulty}` : ""}</Tag>}
                {ex.language && <Tag className="!mr-0 !text-[11px]">{ex.language}</Tag>}
                {tests.length > 0 && <Tag className="!mr-0 !text-[11px]" color={passed === tests.length ? "green" : passed > 0 ? "orange" : "red"}>{passed}/{tests.length} checks passed</Tag>}
                {ex.hint && <Tag className="!mr-0 !text-[11px]" color="purple">hint used</Tag>}
                {ex.verdict && ex.verdict.suspicion !== "clean" && <Tag className="!mr-0 !text-[11px]" color={ex.verdict.suspicion === "flagged" ? "red" : "orange"}>{ex.verdict.suspicion === "flagged" ? "integrity flagged" : "some signals"}</Tag>}
              </div>
              <p className="text-sm text-ink !mt-0 !mb-2.5 leading-relaxed">{ex.challenge?.prompt}</p>
              {(ex.verdict?.reasons || []).length > 0 && <ul className="list-disc pl-5 !mt-0 !mb-2.5 space-y-0.5">{ex.verdict!.reasons.map((x, j) => <li key={j} className="text-[13px] text-red-700 dark:text-red-400">{x}</li>)}</ul>}
              {tel && (
                <div className="flex gap-4 flex-wrap text-xs text-ink-2 mb-2.5">
                  <span className="inline-flex items-center gap-1.5"><EditOutlined />{tel.keystrokes} keystrokes</span>
                  <span className="inline-flex items-center gap-1.5"><CopyOutlined />{tel.pasted_chars} chars pasted ({tel.paste_events} events)</span>
                  <span className="inline-flex items-center gap-1.5"><ClockCircleOutlined />{Math.floor(tel.time_spent_sec / 60)}m {tel.time_spent_sec % 60}s</span>
                  <span className="inline-flex items-center gap-1.5"><SwapOutlined />{tel.tab_switches} tab switches</span>
                  <span className="inline-flex items-center gap-1.5"><CaretRightOutlined />{runs.length} runs</span>
                </div>
              )}
              <pre className="bg-gray-900 text-gray-100 rounded-lg p-4 text-xs leading-relaxed overflow-x-auto !m-0 font-mono max-h-[360px]">{ex.code || "(no code submitted)"}</pre>
              {last && (
                <div className="mt-2.5 bg-surface-2 rounded-lg p-3 font-mono text-xs">
                  <div className="text-ink-3 mb-1">last run · exit {last.exit_code} · {last.duration_ms}ms</div>
                  {last.stdout && <pre className="!m-0 whitespace-pre-wrap text-ink">{last.stdout}</pre>}
                  {last.stderr && <pre className="!m-0 whitespace-pre-wrap text-red-600 dark:text-red-400">{last.stderr}</pre>}
                  {!last.stdout && !last.stderr && <span className="text-ink-3">(no output)</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/* ── recording ───────────────────────────────────────────────────────────── */
/** Play the raw chunks as one video, bypassing the stitched file.
 *
 *  The chunks are consecutive slices of a single MediaRecorder stream, so
 *  appending them to one SourceBuffer in order reproduces the whole recording —
 *  no server-side stitch involved. This is the fallback whenever `video_full`
 *  turns out to be shorter than the interview it came from.
 *
 *  Returns a blob/object URL to feed the <video>, or null while unavailable.
 */
function useChunkPlayback(chunks: MediaChunk[], enabled: boolean) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  // Key on the URLs, not the array: a fresh array each render would otherwise
  // restart the download loop on every parent update.
  const key = chunks.map((c) => c.id).join(",");

  useEffect(() => {
    if (!enabled || chunks.length === 0) return;
    const MIME = 'video/webm; codecs="vp8,opus"';
    if (typeof MediaSource === "undefined" || !MediaSource.isTypeSupported(MIME)) {
      setFailed(true);
      return;
    }
    let cancelled = false;
    const ms = new MediaSource();
    const url = URL.createObjectURL(ms);

    const onOpen = async () => {
      let sb: SourceBuffer;
      try {
        sb = ms.addSourceBuffer(MIME);
      } catch {
        if (!cancelled) setFailed(true);
        return;
      }
      const flushed = () => new Promise<void>((res) => {
        sb.addEventListener("updateend", () => res(), { once: true });
      });
      try {
        for (const c of chunks) {
          if (cancelled) return;
          const buf = await (await fetch(c.url)).arrayBuffer();
          if (cancelled) return;
          sb.appendBuffer(buf);
          await flushed();
        }
        if (!cancelled && ms.readyState === "open") ms.endOfStream();
      } catch {
        // A partial append still plays everything that landed before the error,
        // which beats the truncated file we are replacing.
        if (!cancelled && ms.readyState === "open") {
          try { ms.endOfStream(); } catch { /* already closed */ }
        }
      }
    };

    ms.addEventListener("sourceopen", onOpen, { once: true });
    setSrc(url);
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key]);

  return { src, failed };
}

function RecordingCard({ videoRef, video, fullVideo, chunkCount, chunks, snapshots, flagged, interviewSec }: {
  videoRef: React.MutableRefObject<HTMLVideoElement | null>; video: MediaChunk[]; fullVideo: boolean; chunkCount: number;
  chunks: MediaChunk[]; snapshots: MediaChunk[]; flagged: Set<string>; interviewSec: number | null;
}) {
  const [all, setAll] = useState(false);
  // What the file actually holds, once the browser has read its metadata. A
  // stitch that dropped footage looks fine until you compare the two.
  const [mediaSec, setMediaSec] = useState<number | null>(null);
  const shown = all ? snapshots : snapshots.slice(0, 12);
  // Treat it as short only when the gap is unmistakable — encoders round, and a
  // few seconds of lead-in or trailing silence is normal.
  const short = mediaSec != null && interviewSec != null && interviewSec > 60
    && Number.isFinite(mediaSec) && mediaSec < interviewSec * 0.8;
  // A short stitched file means the server-side join lost footage. The chunks
  // are still in S3, so play those instead rather than showing a stub.
  const { src: chunkSrc, failed: chunkFailed } = useChunkPlayback(chunks, short && chunks.length > 1);
  const usingChunks = !!chunkSrc && short;
  const mins = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  return (
    <Card id="recording" size="small" title={<SectionTitle sub="both voices" right={snapshots.length ? `${snapshots.length} proctor snapshots${video.length ? " — click to jump" : ""}` : undefined}>Recording</SectionTitle>}>
      {video.length > 0 && (
        <video ref={videoRef} controls preload="metadata" src={usingChunks ? chunkSrc! : video[0].url}
               poster={snapshots[0]?.url} className="w-full max-h-[300px] bg-black rounded-lg"
               onLoadedMetadata={(e) => { if (!usingChunks) setMediaSec(e.currentTarget.duration); }} />
      )}
      {short && !usingChunks && (
        <div className="text-xs text-amber-700 dark:text-amber-400 mt-2">
          Recording is shorter than the interview — {mins(mediaSec!)} of {mins(interviewSec!)}.
          {chunkFailed || chunks.length <= 1
            ? " The stored recording is incomplete; the transcript below is complete."
            : " Loading the full recording from its original segments…"}
        </div>
      )}
      {usingChunks && (
        <div className="text-xs text-ink-3 mt-2">Playing the original {chunks.length} segments — the combined file was incomplete.</div>
      )}
      {!fullVideo && chunkCount > 1 && <div className="text-xs text-ink-3 mt-2">Full recording is being prepared — playing the first segment.</div>}
      {snapshots.length > 0 && (
        <div className="flex gap-1.5 flex-wrap mt-3">
          {shown.map((m) => {
            const secs = Math.max(0, Math.round(m.offset_sec ?? 0));
            const label = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
            const isFlag = flagged.has(m.id);
            return (
              <button key={m.id} type="button" title={isFlag ? `${label} — flagged` : label}
                onClick={() => { if (videoRef.current && m.offset_sec != null) { videoRef.current.currentTime = m.offset_sec; videoRef.current.play().catch(() => {}); } }}
                className={`relative shrink-0 rounded-md overflow-hidden border-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${isFlag ? "border-amber-400" : "border-transparent"} ${video.length > 0 ? "cursor-pointer" : "cursor-default"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.url} alt={`snapshot ${label}`} loading="lazy" className="h-[38px] w-[56px] object-cover" />
                <span className="absolute bottom-0 right-0 text-[9px] font-semibold text-white bg-black/60 px-1 rounded-tl">{label}</span>
              </button>
            );
          })}
          {snapshots.length > 12 && (
            <button type="button" onClick={() => setAll((v) => !v)} className="h-[42px] w-[56px] rounded-md border border-line bg-surface-2 text-[11.5px] font-semibold text-ink-2 hover:bg-surface-2">
              {all ? "less" : `+${snapshots.length - 12}`}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}

/* ── timeline: flag runs collapse, the middle questions fold ─────────────── */
interface TlEvent { at: number; kind: "sys" | "q" | "flag" | "end"; icon: ReactNode; label: string; detail?: string; flags?: string[]; }

function TimelineCard({ sess, turns }: { sess: Session; turns: Turn[] }) {
  const [showAll, setShowAll] = useState(false);
  const start = sess.started_at ? new Date(sess.started_at).getTime() : null;
  const raw: TlEvent[] = [];
  const push = (iso: string | null | undefined, kind: TlEvent["kind"], icon: ReactNode, label: string, detail?: string) => {
    if (iso) raw.push({ at: new Date(iso).getTime(), kind, icon, label, detail });
  };
  push(sess.invite_sent_at, "sys", <MailOutlined />, "Invite sent");
  if (sess.scheduled_at) push(sess.scheduled_at, "sys", <CalendarOutlined />, "Scheduled slot");
  push(sess.invite_opened_at, "sys", <EyeOutlined />, "Link opened");
  push(sess.consent_given_at, "sys", <EditOutlined />, "Consent given");
  if (sess.identity_check?.checked_at) {
    const st = sess.identity_check.status;
    push(sess.identity_check.checked_at, "sys", <IdcardOutlined />, st === "verified" ? "Identity verified" : st === "mismatch" ? "Identity photo did not match" : st === "no_reference" ? "Check-in photo taken — the identity reference for every frame check" : "Check-in photo taken",
      sess.identity_check.confidence != null ? `${sess.identity_check.confidence}% confidence` : undefined);
  }
  push(sess.started_at, "sys", <AudioOutlined />, "Interview started");
  for (const t of turns) {
    if (!t.question_text) continue;
    push(t.created_at, "q", <MessageOutlined />, t.kind === "probe" ? `Follow-up${t.topic_key ? ` · ${t.topic_key}` : ""}` : `Q${t.seq}${t.topic_key ? ` · ${t.topic_key}` : ""}`,
      (t.question_text || "").slice(0, 90) + ((t.question_text || "").length > 90 ? "…" : ""));
  }
  for (const f of sess.integrity_flags || []) {
    if (f.at) raw.push({ at: new Date(f.at).getTime(), kind: "flag", icon: <FlagOutlined />, label: f.flag.replace(/_/g, " "), detail: f.media_id ? "photo" : undefined });
  }
  push(sess.ended_at, "end", <CheckCircleOutlined />, "Interview ended", sess.duration_sec ? `${Math.floor(sess.duration_sec / 60)}m ${sess.duration_sec % 60}s total` : undefined);
  if (sess.ended_at && sess.interview_report_id) {
    push(sess.ended_at, "end", <FileTextOutlined />, sess.decision?.status === "approved" ? `Report filed — decided: ${sess.decision.recommendation}${sess.decision.decided_by ? ` · ${sess.decision.decided_by}` : ""}` : "Report filed — awaiting decision");
  }
  if (raw.length < 2) return null;
  raw.sort((a, b) => a.at - b.at);

  // collapse consecutive flags into one run
  const events: (TlEvent & { until?: number; count?: number })[] = [];
  for (const e of raw) {
    const prev = events[events.length - 1];
    if (e.kind === "flag" && prev && prev.kind === "flag") {
      prev.until = e.at; prev.count = (prev.count || 1) + 1;
      prev.flags = [...(prev.flags || [prev.label]), e.label];
      continue;
    }
    events.push({ ...e, flags: e.kind === "flag" ? [e.label] : undefined });
  }
  // fold the middle questions: keep the first 4 and the last 1
  const qIdx = events.map((e, i) => (e.kind === "q" ? i : -1)).filter((i) => i >= 0);
  const foldFrom = qIdx[4], foldTo = qIdx[qIdx.length - 1];
  const folded = !showAll && qIdx.length > 6 && foldFrom != null && foldTo != null;
  const stamp = (t: number) => {
    if (start != null && t >= start) { const d = Math.max(0, Math.round((t - start) / 1000)); return `+${String(Math.floor(d / 60)).padStart(2, "0")}:${String(d % 60).padStart(2, "0")}`; }
    return dayjs(t).format("HH:mm");
  };
  const runLabel = (e: TlEvent & { count?: number; flags?: string[] }) => {
    const counts = new Map<string, number>();
    (e.flags || [e.label]).forEach((f) => counts.set(f, (counts.get(f) || 0) + 1));
    return [...counts.entries()].map(([f, n]) => n > 1 ? `${f} ×${n}` : f).join(" · ");
  };

  let hidden = 0;
  const rows: ReactNode[] = [];
  events.forEach((e, i) => {
    if (folded && i >= foldFrom && i < foldTo) {
      hidden += 1;
      if (i === foldFrom) {
        const hiddenQs = events.slice(foldFrom, foldTo).filter((x) => x.kind === "q").length;
        const hiddenFlags = events.slice(foldFrom, foldTo).filter((x) => x.kind === "flag").reduce((n, x) => n + (x.count || 1), 0);
        rows.push(
          <div key="fold" className="grid grid-cols-[20px_60px_1fr] gap-2.5 items-baseline py-2 border-b border-line text-[12px] text-ink-3">
            <span /><span />
            <span>… {hiddenQs} more questions{hiddenFlags ? ` and ${hiddenFlags} flags` : ""} — <button type="button" className="text-indigo-600 dark:text-indigo-400 hover:underline" onClick={() => setShowAll(true)}>show</button></span>
          </div>,
        );
      }
      return;
    }
    rows.push(
      <div key={i} className="grid grid-cols-[20px_60px_1fr] gap-2.5 items-baseline py-1.5 border-b border-line last:border-0 text-[12.5px]">
        <span className={`text-center ${e.kind === "flag" ? "text-amber-600 dark:text-amber-400" : "text-ink-3"}`}>{e.icon}</span>
        <span className="text-ink-3 tabular-nums text-[11.5px]">{stamp(e.at)}</span>
        {e.kind === "flag" ? (
          <span className="text-amber-700 dark:text-amber-400">{runLabel(e)}{e.until && e.until !== e.at ? <span className="text-ink-3"> · {stamp(e.at)} → {stamp(e.until)}</span> : null}{e.detail ? <span className="text-ink-3"> · {e.detail} evidence</span> : null}</span>
        ) : (
          <span className={e.kind === "q" ? "" : "font-medium text-ink"}><b className={e.kind === "q" ? "font-semibold text-ink mr-1.5" : ""}>{e.label}</b>{e.detail && <span className="text-ink-2">{e.detail}</span>}</span>
        )}
      </div>,
    );
  });

  return (
    <Card id="timeline" size="small" title={<SectionTitle sub="flags collapse into runs" right={hidden > 0 ? <button type="button" className="text-indigo-600 dark:text-indigo-400 hover:underline" onClick={() => setShowAll(true)}>Expand all</button> : showAll && events.length > 12 ? <button type="button" className="text-indigo-600 dark:text-indigo-400 hover:underline" onClick={() => setShowAll(false)}>Fold</button> : undefined}>Timeline</SectionTitle>}>
      <div>{rows}</div>
    </Card>
  );
}

/* ── header actions ──────────────────────────────────────────────────────── */
function ShareButton({ id, active }: { id: string; active: boolean }) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [isActive, setIsActive] = useState(active);
  return (
    <span className="inline-flex gap-1.5">
      <Button size="small" icon={<CopyOutlined />} loading={busy} onClick={async () => {
        if (busy) return; setBusy(true);
        try { const res = await api.post<{ url: string }>(`/screenings/${id}/share`, {}); await navigator.clipboard.writeText(res.url); setIsActive(true); message.success("View-only link copied — valid 30 days, no login needed"); }
        catch (e) { message.error((e as Error).message); } finally { setBusy(false); }
      }}>{isActive ? "Copy new share link" : "Share report"}</Button>
      {isActive && (
        <Button size="small" danger loading={revoking} onClick={async () => {
          if (revoking) return; setRevoking(true);
          try { await api.post(`/screenings/${id}/share/revoke`, {}); setIsActive(false); message.success("Shared links revoked"); }
          catch (e) { message.error((e as Error).message); } finally { setRevoking(false); }
        }}>Revoke</Button>
      )}
    </span>
  );
}
function RescoreButton({ id }: { id: string }) {
  const { message } = App.useApp(); const qc = useQueryClient(); const [busy, setBusy] = useState(false);
  return (
    <Button size="small" icon={<ReloadOutlined />} loading={busy} onClick={async () => {
      if (busy) return; setBusy(true);
      try { await api.post(`/screenings/${id}/rescore`, {}); message.success("Rescored with the latest engine"); qc.invalidateQueries({ queryKey: ["screening", id] }); }
      catch (e) { message.error((e as Error).message); } finally { setBusy(false); }
    }}>Upgrade report</Button>
  );
}
function DownloadReportButton({ id, name }: { id: string; name: string }) {
  const { message } = App.useApp(); const [busy, setBusy] = useState(false);
  return (
    <Button size="small" icon={<FileTextOutlined />} loading={busy} onClick={async () => {
      if (busy) return; setBusy(true);
      try { await downloadAuthed(`/screenings/${id}/report.pdf`, `screening-${name.replace(/\s+/g, "-").toLowerCase()}.pdf`); }
      catch { message.error("Couldn't generate the PDF — try again"); } finally { setBusy(false); }
    }}>Download PDF</Button>
  );
}
