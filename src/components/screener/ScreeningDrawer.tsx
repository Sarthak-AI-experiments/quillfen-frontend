"use client";

/**
 * One interview, in a drawer — so HR never leaves the list for the routine
 * things: review/edit the plan before the candidate joins, resend or cancel,
 * and for a finished interview read the verdict AND decide.
 *
 * Round-3 drawer (Satish 2026-09-16, "apply all the suggested points"):
 *  - one headline sentence in Simple words above the tiles; every tile shows
 *    a word first and its number second, so five scales stop competing;
 *  - the AI's suggestion sits in the header next to the human's buttons;
 *  - Hold asks why and when to revisit — the report returns to the queue on
 *    that date with the reason;
 *  - a re-screen shows what changed against the previous attempt;
 *  - Summary · Transcript · Recording · Proctoring as tabs, Full report in
 *    the header;
 *  - "Probe next round" can be copied or emailed to the interviewer;
 *  - a comments thread at the bottom for the recruiter, BD and the manager.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { App, Badge, Button, Checkbox, DatePicker, Drawer, Input, Popconfirm, Popover, Select, Skeleton, Tabs, Tooltip } from "antd";
import {
  CalendarOutlined, CheckCircleOutlined, CloseOutlined, CopyOutlined, FileTextOutlined,
  MailOutlined, PaperClipOutlined, RedoOutlined, ReloadOutlined, SendOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import dayjs, { type Dayjs } from "dayjs";
import { api } from "@/lib/api";
import { usePermissions } from "@/lib/permissions";
import { downloadDocument as openDocument } from "@/lib/candidates";
import { Avatar } from "@/components/ui";
import { CommentThread } from "@/components/CommentThread";
import { timeAgo } from "@/lib/datetime";
import { Pill, STATUS_PILL, REC_TONE } from "./pills";
import { PlanEditor, type PlanSession } from "./PlanEditor";

interface Requirement { key?: string; requirement: string; importance?: string; status: string; score?: number | null }
interface DrawerSession extends PlanSession {
  candidate_name: string | null; candidate_email: string | null; jd_title: string | null;
  candidate_phone?: string | null; candidate_location?: string | null; candidate_experience_years?: number | null;
  attempt_no: number; created_by_name?: string | null;
  attempts?: AttemptRef[]; attempt_total?: number; resume_document_id?: string | null;
  overall_score: number | null; recommendation: string | null; summary: string | null;
  outcome_reason: string | null; duration_sec: number | null; created_at: string; updated_at?: string | null;
  started_at: string | null;
  invite_sent_at: string | null; invite_opened_at: string | null; consent_given_at: string | null;
  invite_expires_at: string | null; integrity_flags: unknown[];
  topic_scores?: { topic: string; score: number; confidence?: string }[] | null;
  candidate_feedback?: { rating?: number | null } | null;
  coding?: { challenges?: { started_at?: string | null; submitted_at?: string | null; verdict?: { passed?: boolean | null } | null }[] } | null;
  decision?: {
    status: string; recommendation: string | null; decided_by: string | null; reviewed_at: string | null;
    note?: string | null; hold_reason?: string | null; revisit_at?: string | null; revisit_due?: boolean; previous_recommendation?: string | null;
  } | null;
  report: {
    strengths: string[]; concerns: string[]; next_round_probes: string[];
    competencies?: { key: string; score: number; level_observed?: string }[];
    communication?: { talk_ratio: number | null; avg_answer_words: number | null; est_wpm: number | null;
                      filler_rate: number | null; avg_response_latency_ms: number | null;
      assessment?: { score: number; level: string; summary: string; flags: string[];
                     dimensions: { key: string; label: string; score: number; reasoning: string; examples: string[] }[] } | null;
    } | null;
    integrity?: { score: number; identity_status: string | null;
                  breakdown: { flag: string; count: number; penalty: number }[];
                  coverage?: { snapshots_analyzed: number; frames_flagged: number; fullscreen_held: boolean } } | null;
    jd_fit?: { score: number | null; coverage: string; coverage_pct?: number | null;
               requirements?: Requirement[];
               missed_questions: { requirement: string; suggested_question?: string }[] } | null;
  } | null;
}
interface Turn {
  id: string; seq: number; kind: string; topic_key: string | null;
  question_text: string | null; answer_text: string | null;
  score: number | null; score_rationale: string | null; flags: string[]; suspicion: string | null;
}
interface MediaChunk { id: string; kind: string; chunk_seq: number; url: string; offset_sec?: number | null }

const SIGNAL_SHORT: Record<string, string> = {
  gaze_away: "looked away", keyboard_sounds: "typing sounds", multi_person: "someone else in frame", typing: "typing",
  tab_blur: "switched tabs", fullscreen_exit: "left full screen", second_display: "second screen", phone: "phone visible",
  phone_detected: "phone visible", face_obscured: "face covered", no_face: "face out of frame", person_swap: "different person",
  paste: "pasted text", code_pasted: "pasted code", identity_mismatch: "photo mismatch", too_quick: "answered too fast",
};
const scoreTone = (v: number) => v >= 7 ? "text-emerald-600 dark:text-emerald-400" : v >= 4 ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400";
const trustTone = (v: number) => v < 40 ? "text-red-600 dark:text-red-400" : v < 70 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400";
const cap = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : s;
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)]}`;
/* Simple-mode vocabulary — the list already speaks this way. */
const AI_WORD: Record<string, string> = { proceed: "move forward", hold: "second look", reject: "not now", inconclusive: "too short to judge" };
const DECISION_WORD: Record<string, string> = { proceed: "Move forward", hold: "Second look", reject: "Not now" };
const wordScore = (v: number) => v >= 7 ? "Strong" : v >= 4 ? "Mixed" : "Weak";
const wordFit = (v: number) => v >= 80 ? "Strong match" : v >= 60 ? "Partial match" : "Weak match";
const wordTrust = (v: number) => v >= 70 ? "No serious concerns" : v >= 40 ? "Needs a look" : "Serious concerns";
const wordComm = (level: string) => cap(level.replace(/_/g, " "));

export interface AttemptRef {
  id: string; attempt_no: number; status: string; created_at: string | null;
  overall_score: number | null; recommendation: string | null;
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
/** "2nd · 3.5/10 hold · Sep 9" — one line per attempt in the switcher. */
export function attemptLabel(a: AttemptRef): string {
  const verdict = a.overall_score != null
    ? `${a.overall_score.toFixed(1)}/10${a.recommendation ? ` ${a.recommendation}` : ""}`
    : a.status.replace("_", " ");
  return `${ordinal(a.attempt_no)} · ${verdict}${a.created_at ? ` · ${dayjs(a.created_at).format("MMM D")}` : ""}`;
}

/** A tile reads word-first, number-second, so five different scales stop competing. */
function Tile({ k, word, num, tone, sub }: { k: string; word: ReactNode; num?: ReactNode; tone: string; sub?: ReactNode }) {
  return (
    <div className="border border-line rounded-[10px] px-3 py-2.5 min-w-0">
      <div className="text-[10.5px] uppercase tracking-wider font-semibold text-ink-3">{k}</div>
      <div className={`text-[15px] font-bold leading-tight mt-1 ${tone}`}>{word}{num != null && <span className="text-[11.5px] font-medium text-ink-3 tabular-nums ml-1.5">{num}</span>}</div>
      {sub && <div className="text-[11.5px] text-ink-2 mt-1 truncate">{sub}</div>}
    </div>
  );
}
function Strip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-2 border border-line rounded-[10px] px-3 py-2">
      <span className="text-[10.5px] uppercase tracking-wider font-semibold text-ink-3">{label}</span>
      {children}
    </div>
  );
}
function H4({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between mb-1.5 gap-2">
      <span className="text-[11px] uppercase tracking-wider font-semibold text-ink-2">{children}</span>
      {right && <span className="text-[11px] text-ink-3 flex items-center gap-1.5">{right}</span>}
    </div>
  );
}

/* ── re-screen comparison ─────────────────────────────────────────────────── */
function AttemptDelta({ sess, prevId }: { sess: DrawerSession; prevId: string }) {
  const { data: prev } = useQuery({ queryKey: ["screening", prevId], queryFn: () => api.get<DrawerSession>(`/screenings/${prevId}`) });
  if (!prev || !prev.report || prev.overall_score == null || sess.overall_score == null) return null;
  const d = sess.overall_score - prev.overall_score;
  const reqNow = new Map((sess.report?.jd_fit?.requirements || []).map((r) => [r.requirement, r.status]));
  const moved: { req: string; from: string; to: string }[] = [];
  for (const r of prev.report.jd_fit?.requirements || []) {
    const to = reqNow.get(r.requirement);
    if (to && to !== r.status) moved.push({ req: r.requirement, from: r.status, to });
  }
  const prevConcerns = new Set(prev.report.concerns || []);
  const newConcerns = (sess.report?.concerns || []).filter((c) => !prevConcerns.has(c)).slice(0, 2);
  const word = (s: string) => s === "demonstrated" ? "shown" : s === "partial" ? "partly shown" : s === "not_probed" ? "not asked" : s.replace(/_/g, " ");
  const better = (to: string) => to === "demonstrated";
  return (
    <div className="border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-900/20 rounded-[10px] px-3 py-2 text-[12.5px] text-ink flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="text-[10.5px] uppercase tracking-wider font-semibold text-indigo-700 dark:text-indigo-300">vs {ordinal(prev.attempt_no)} attempt</span>
      <span>score <b className="tabular-nums">{prev.overall_score.toFixed(1)} → {sess.overall_score.toFixed(1)}</b> <b className={d > 0 ? "text-emerald-600 dark:text-emerald-400" : d < 0 ? "text-red-600 dark:text-red-400" : "text-ink-3"}>{d > 0 ? "+" : ""}{d.toFixed(1)}</b></span>
      {moved.slice(0, 3).map((m) => (
        <span key={m.req}><b>{m.req}</b>: {word(m.from)} → <b className={better(m.to) ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>{word(m.to)}</b></span>
      ))}
      {!moved.length && <span className="text-ink-2">no requirement changed status</span>}
      {newConcerns.map((c) => <span key={c} className="text-amber-700 dark:text-amber-400">new concern: {c}</span>)}
    </div>
  );
}

/* ── tabs ─────────────────────────────────────────────────────────────────── */
function TranscriptTab({ id }: { id: string }) {
  const { data: turns, isLoading } = useQuery({ queryKey: ["screening-turns", id], queryFn: () => api.get<Turn[]>(`/screenings/${id}/turns`) });
  if (isLoading) return <Skeleton active paragraph={{ rows: 6 }} />;
  const qs = (turns || []).filter((t) => t.kind === "question" || t.question_text);
  if (!qs.length) return <div className="text-[12.5px] text-ink-3">No transcript was captured.</div>;
  return (
    <div className="space-y-3">
      {qs.map((t, i) => (
        <div key={t.id} className="border-b border-line last:border-0 pb-3">
          <div className="flex items-start gap-2">
            <span className="text-[10.5px] font-bold text-ink-3 tabular-nums mt-0.5 w-6 shrink-0">Q{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] text-ink font-medium leading-snug">{t.question_text}</div>
              <div className="text-[12.5px] text-ink-2 leading-relaxed mt-1 whitespace-pre-wrap">{t.answer_text || <i className="text-ink-3">no answer captured</i>}</div>
              <div className="text-[11px] text-ink-3 mt-1 flex flex-wrap gap-x-3">
                {t.score != null && <span>scored <b className={`font-semibold ${scoreTone(t.score)}`}>{t.score}</b>/10</span>}
                {t.topic_key && <span>{t.topic_key.replace(/_/g, " ")}</span>}
                {(t.flags || []).map((f) => <span key={f} className="text-amber-600 dark:text-amber-400">{SIGNAL_SHORT[f] || f.replace(/_/g, " ")}</span>)}
                {t.suspicion && t.suspicion !== "clean" && <span className="text-red-600 dark:text-red-400">{t.suspicion}</span>}
              </div>
              {t.score_rationale && <div className="text-[11.5px] text-ink-3 mt-1 italic">{t.score_rationale}</div>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
function RecordingTab({ id, sessionId }: { id: string; sessionId: string }) {
  const { data: media, isLoading } = useQuery({ queryKey: ["screening-media", id], queryFn: () => api.get<MediaChunk[]>(`/screenings/${id}/media`) });
  if (isLoading) return <Skeleton active paragraph={{ rows: 4 }} />;
  const full = (media || []).find((m) => m.kind === "video_full");
  const chunks = (media || []).filter((m) => m.kind === "video").sort((a, b) => a.chunk_seq - b.chunk_seq);
  const src = full?.url || chunks[0]?.url;
  const snaps = (media || []).filter((m) => m.kind === "snapshot").sort((a, b) => (a.offset_sec ?? 0) - (b.offset_sec ?? 0));
  if (!src) return <div className="text-[12.5px] text-ink-3">No recording was kept for this interview.</div>;
  return (
    <div className="space-y-2">
      <video controls preload="metadata" src={src} poster={snaps[0]?.url} className="w-full max-h-[320px] bg-black rounded-lg" />
      <div className="text-[11.5px] text-ink-3 flex flex-wrap gap-x-3">
        {full ? <span>combined recording</span> : chunks.length > 1 ? <span>first of {chunks.length} segments — the combined file is being prepared</span> : null}
        {snaps.length > 0 && <span>{snaps.length} proctor snapshots</span>}
        <Link href={`/admin/screener/view?id=${sessionId}#recording`} className="text-indigo-600 dark:text-indigo-400 hover:underline">Open in the full report for segment playback and snapshots ›</Link>
      </div>
    </div>
  );
}
function ProctoringTab({ sess }: { sess: DrawerSession }) {
  const trust = sess.report?.integrity;
  const { data: media } = useQuery({ queryKey: ["screening-media", sess.id], queryFn: () => api.get<MediaChunk[]>(`/screenings/${sess.id}/media`) });
  const snaps = (media || []).filter((m) => m.kind === "snapshot").sort((a, b) => (a.offset_sec ?? 0) - (b.offset_sec ?? 0));
  const flaggedIds = new Set((sess.integrity_flags as { media_id?: string | null }[] || []).map((f) => f?.media_id).filter(Boolean) as string[]);
  const flagged = snaps.filter((s) => flaggedIds.has(s.id));
  if (!trust) return <div className="text-[12.5px] text-ink-3">No proctoring data for this interview.</div>;
  return (
    <div className="grid grid-cols-2 gap-4">
      <div>
        <H4 right={`trust ${trust.score}/100`}>{wordTrust(trust.score)}</H4>
        <table className="w-full text-[12.5px]">
          <tbody>
            {(trust.breakdown || []).map((b) => (
              <tr key={b.flag} className="border-b border-line last:border-0">
                <td className="py-1 text-ink">{SIGNAL_SHORT[b.flag] || b.flag.replace(/_/g, " ")} <span className="text-ink-3">×{b.count}</span></td>
                <td className="py-1 text-right text-red-600 dark:text-red-400 font-semibold tabular-nums">−{b.penalty}</td>
              </tr>
            ))}
            {!(trust.breakdown || []).length && <tr><td className="py-1 text-ink-3">clean run — no signals</td></tr>}
          </tbody>
        </table>
        <div className="text-[12px] text-ink-2 leading-relaxed mt-3">
          {trust.coverage && <div><b className="font-medium text-ink">{trust.coverage.snapshots_analyzed}</b> frame checks · <b className="font-medium text-ink">{trust.coverage.frames_flagged}</b> flagged{trust.coverage.fullscreen_held ? " · full screen held" : ""}</div>}
          <div>identity: <b className="font-medium text-ink">{identityWord(trust.identity_status, trust.breakdown)}</b></div>
          <div className="text-ink-3 mt-1">Evidence for a human reader — never an automatic rejection.</div>
        </div>
      </div>
      <div>
        <H4 right={flagged.length ? `${flagged.length} flagged of ${snaps.length}` : `${snaps.length} snapshots`}>Frames</H4>
        {(flagged.length ? flagged : snaps).length ? (
          <div className="flex flex-wrap gap-1.5">
            {(flagged.length ? flagged : snaps).slice(0, 18).map((m) => {
              const secs = Math.max(0, Math.round(m.offset_sec ?? 0));
              return (
                <a key={m.id} href={m.url} target="_blank" rel="noreferrer" title={`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`}
                   className={`relative rounded-md overflow-hidden border-2 ${flaggedIds.has(m.id) ? "border-amber-400" : "border-line"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={m.url} alt="proctor frame" loading="lazy" className="h-[44px] w-[64px] object-cover" />
                </a>
              );
            })}
          </div>
        ) : <div className="text-[12.5px] text-ink-3">No frames stored.</div>}
        <Link href={`/admin/screener/view?id=${sess.id}#integrity`} className="text-indigo-600 dark:text-indigo-400 text-[12px] hover:underline inline-block mt-2">All frames and the timeline ›</Link>
      </div>
    </div>
  );
}

/* ── probes: copy + send to the interviewer ───────────────────────────────── */
function ProbeActions({ sess, probes }: { sess: DrawerSession; probes: string[] }) {
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const missed = (sess.report?.jd_fit?.missed_questions || []).map((m) => m.suggested_question).filter(Boolean) as string[];
  const all = [...probes, ...missed.filter((q) => !probes.includes(q))];
  if (!all.length) return null;
  const text = `Next-round questions for ${sess.candidate_name || "the candidate"}${sess.jd_title ? ` — ${sess.jd_title}` : ""}\n\n` + all.map((q, i) => `${i + 1}. ${q}`).join("\n");
  const copy = async () => { try { await navigator.clipboard.writeText(text); message.success(`${all.length} questions copied`); } catch { message.error("Copy failed"); } };
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ sent_to: string; questions: number }>(`/screenings/${sess.id}/send-probes`, { to_email: to.trim(), note: note.trim() || null });
      message.success(`${r.questions} questions sent to ${r.sent_to}`); setOpen(false); setTo(""); setNote("");
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <>
      <Tooltip title="Copy the questions as text"><button type="button" onClick={copy} className="text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"><CopyOutlined />copy</button></Tooltip>
      <Popover open={open} onOpenChange={setOpen} trigger="click" placement="bottomRight"
        content={
          <div className="w-[300px] space-y-2">
            <div className="text-[12.5px] text-ink">Email {all.length} question{all.length === 1 ? "" : "s"} to the interviewer</div>
            <Input size="small" type="email" autoFocus placeholder="interviewer@company.com" value={to} onChange={(e) => setTo(e.target.value)} onPressEnter={send} />
            <Input.TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={400} placeholder="A line for them (optional)" className="!text-[12px]" />
            <div className="flex justify-end gap-2"><Button size="small" onClick={() => setOpen(false)}>Cancel</Button><Button size="small" type="primary" loading={busy} disabled={!to.includes("@")} onClick={send}>Send</Button></div>
          </div>
        }>
        <button type="button" className="text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"><SendOutlined />send to interviewer</button>
      </Popover>
    </>
  );
}

export function ScreeningDrawer({ id: rootId, onClose }: { id: string | null; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { scope } = usePermissions();
  // Recruiters make this call. Their edit scope is own/team, not org-wide — the
  // old `=== "all"` test hid the buttons from exactly the people who decide.
  const canDecide = scope("interviews", "edit") !== "none";
  const canInvite = scope("interviews", "create") !== "none";
  const [pending, setPending] = useState<"proceed" | "hold" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const [holdReason, setHoldReason] = useState("");
  const [revisit, setRevisit] = useState<Dayjs>(dayjs().add(7, "day"));
  const [tab, setTab] = useState("summary");
  // The row opens the LATEST attempt; the switcher in the header can move to
  // an earlier one without the parent knowing. A new root resets the view.
  const [viewId, setViewId] = useState<string | null>(null);
  useEffect(() => { setViewId(null); setTab("summary"); }, [rootId]);
  const id = viewId ?? rootId;
  const [reSteer, setReSteer] = useState("");
  const [reReview, setReReview] = useState(false);

  const { data: sess, isLoading } = useQuery({
    queryKey: ["screening", id],
    queryFn: () => api.get<DrawerSession>(`/screenings/${id}`),
    enabled: !!id,
    refetchInterval: (q) =>
      q.state.data && ["in_progress"].includes(q.state.data.status) ? 10000 : false,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["screening", id] });
    qc.invalidateQueries({ queryKey: ["screenings"] });
    qc.invalidateQueries({ queryKey: ["screening-stats"] });
  };
  const resetDecision = () => { setPending(null); setNote(""); setHoldReason(""); setRevisit(dayjs().add(7, "day")); };
  async function resend() {
    try { await api.post(`/screenings/${id}/resend`, {}); message.success("Invite email resent"); refresh(); }
    catch (e) { message.error((e as Error).message); }
  }
  async function cancel() {
    try { await api.post(`/screenings/${id}/cancel`, {}); message.success("Interview cancelled"); refresh(); onClose(); }
    catch (e) { message.error((e as Error).message); }
  }
  async function reattempt() {
    try {
      const created = await api.post<{ id: string; attempt_no: number }>(`/screenings/${id}/reattempt`, {
        steer: reSteer.trim() || null, review: reReview,
      });
      message.success(reReview
        ? `${ordinal(created.attempt_no)} attempt drafted — review the new questions, then send`
        : `Re-invited — ${ordinal(created.attempt_no)} attempt sent with new questions`);
      setReSteer(""); setReReview(false);
      refresh();
      setViewId(created.id);   // land on the new attempt (the plan editor, in review mode)
    } catch (e) { message.error((e as Error).message); }
  }
  async function scoreNow() {
    try { await api.post(`/screenings/${id}/finalize`, {}); message.success("Scored — the report is in the review queue"); refresh(); }
    catch (e) { message.error((e as Error).message); }
  }
  async function fileDecision() {
    if (!pending) return;
    if (pending === "hold" && !holdReason.trim()) { message.warning("Say why — the reason comes back with the report"); return; }
    try {
      await api.post(`/screenings/${id}/decide`, {
        decision: pending, note: note.trim() || null,
        hold_reason: pending === "hold" ? holdReason.trim() : null,
        revisit_at: pending === "hold" ? revisit.toDate().toISOString() : null,
      });
      message.success(pending === "hold" ? `On hold — back in your queue on ${revisit.format("MMM D")}` : `${DECISION_WORD[pending]} — filed to the report queue`);
      resetDecision(); refresh();
    } catch (e) { message.error((e as Error).message); }
  }

  const st = sess ? (STATUS_PILL[sess.status] || STATUS_PILL.draft) : null;
  const editable = sess && (sess.status === "draft" || sess.status === "invited") && !!sess.blueprint;
  const finished = sess && ["completed", "inconclusive", "abandoned", "cancelled", "expired"].includes(sess.status);
  const parked = !!sess && sess.status === "in_progress" && !!sess.updated_at
    && Date.now() - new Date(sess.updated_at).getTime() > 10 * 60_000
    && !(sess.coding?.challenges || []).some((ch) => ch.started_at && !ch.submitted_at);
  // needs_revision = a Hold whose revisit date has come: it is a decision to make again.
  const awaiting = !!sess && sess.status === "completed" && (sess.decision?.status === "pending" || sess.decision?.status === "needs_revision");
  const backFromHold = !!sess?.decision?.revisit_due;
  const decidedRec = sess?.decision?.status === "approved" ? sess.decision.recommendation : null;
  const r = sess?.report;
  const code = sess?.topic_scores?.find((t) => /coding/i.test(t.topic))?.score ?? null;
  const missed = r?.jd_fit?.missed_questions || [];
  const comm = r?.communication;
  const trust = r?.integrity;
  const codingRuns = sess?.coding?.challenges || [];
  const codingSummary = codingRuns.length
    ? `${codingRuns.filter((c) => c.submitted_at).length} of ${codingRuns.length} submitted`
    : null;
  const prevAttempt = useMemo(() => {
    if (!sess?.attempts || sess.attempts.length < 2) return null;
    return [...sess.attempts].filter((a) => a.attempt_no < sess.attempt_no && a.overall_score != null).sort((a, b) => b.attempt_no - a.attempt_no)[0] || null;
  }, [sess]);

  /* one sentence a hiring manager can repeat */
  const headline = sess && r && sess.overall_score != null ? [
    sess.recommendation ? `AI suggests: ${AI_WORD[sess.recommendation] || sess.recommendation}` : null,
    r.jd_fit?.score != null ? wordFit(r.jd_fit.score).toLowerCase() : null,
    trust ? (trust.score >= 70 ? "no serious concerns" : `${sess.integrity_flags?.length || 0} integrity events`) : null,
    comm?.assessment ? `communication ${comm.assessment.level.replace(/_/g, " ")}` : null,
  ].filter(Boolean).join(" · ") : null;

  const headerRight = sess && st ? (
    <div className="flex items-center gap-2">
      {finished && sess.recommendation && sess.overall_score != null && (
        <Tooltip title="The AI's suggestion. People decide.">
          <Pill tone={REC_TONE[sess.recommendation] ?? "neutral"}>AI: {AI_WORD[sess.recommendation] || sess.recommendation}</Pill>
        </Tooltip>
      )}
      {awaiting && canDecide && !pending ? (
        <>
          <span className="text-[11px] text-ink-3 mr-0.5">{backFromHold ? "Back from hold" : "Your decision"}</span>
          <Button size="small" onClick={() => setPending("proceed")} className="!font-semibold hover:!text-emerald-700 hover:!border-emerald-500">Proceed</Button>
          <Button size="small" onClick={() => setPending("hold")} className="!font-semibold hover:!text-amber-700 hover:!border-amber-500">Hold</Button>
          <Button size="small" onClick={() => setPending("reject")} className="!font-semibold hover:!text-red-700 hover:!border-red-500">Reject</Button>
        </>
      ) : awaiting && canDecide && pending ? (
        <span className="text-[12px] text-ink-2">Confirming <b className="text-ink">{DECISION_WORD[pending]}</b> below</span>
      ) : (
        <>
          <Pill tone={st.tone} icon={sess.status === "in_progress" && !parked ? <Badge status="processing" color="purple" /> : undefined}>
            {parked ? STATUS_PILL.parked.label : st.label}
          </Pill>
          {decidedRec && (
            <Tooltip title={sess.decision?.note ? <div className="text-[12px]">{sess.decision.note}</div> : undefined}>
              <span className="text-[12.5px] text-ink-2">
                · <b className={`font-bold ${decidedRec === "proceed" ? "text-emerald-600 dark:text-emerald-400" : decidedRec === "reject" ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"}`}>{DECISION_WORD[decidedRec] || cap(decidedRec)}</b>
                {sess.decision?.decided_by ? ` · ${sess.decision.decided_by}` : ""}
                {sess.decision?.reviewed_at ? ` · ${dayjs(sess.decision.reviewed_at).format("MMM D")}` : ""}
                {decidedRec === "hold" && sess.decision?.revisit_at ? ` · revisit ${dayjs(sess.decision.revisit_at).format("MMM D")}` : ""}
              </span>
            </Tooltip>
          )}
          {awaiting && !canDecide && <span className="text-[12px] text-amber-600 dark:text-amber-400">awaiting decision</span>}
        </>
      )}
      {(sess.status === "invited" || sess.status === "expired") && (
        <Tooltip title="Resend the invite email (same link)"><Button size="small" icon={<ReloadOutlined />} onClick={resend}>Resend</Button></Tooltip>
      )}
      {finished && canInvite && !pending && (
        <Popconfirm
          title={`Re-invite for a ${ordinal((sess.attempt_total ?? sess.attempt_no) + 1)} attempt?`}
          okText="Re-invite" onConfirm={reattempt} icon={null}
          description={
            <div className="w-[300px] space-y-2 pt-1">
              <div className="text-[12px] text-ink-2">Same requirement and resume. The AI plans <b>new questions</b> — it is told what was asked before. This report stays on file; BD is copied.</div>
              <Input.TextArea rows={2} value={reSteer} onChange={(e) => setReSteer(e.target.value)} maxLength={600}
                              placeholder="Steer the new plan (optional) — e.g. “go deeper on system design”" className="!text-[12px]" />
              <Checkbox checked={reReview} onChange={(e) => setReReview(e.target.checked)} className="!text-[12px]">Review the questions before it goes out</Checkbox>
            </div>
          }>
          <Tooltip title="New attempt with fresh questions"><Button size="small" icon={<RedoOutlined />}>Re-invite</Button></Tooltip>
        </Popconfirm>
      )}
      {parked && (
        <Popconfirm title="Score what we have?" okText="Score it" onConfirm={scoreNow}
          description="Runs the normal scoring pass on the answers recorded so far and files the report. The candidate's link stops working.">
          <Button size="small" type="primary" icon={<CheckCircleOutlined />}>Score what we have</Button>
        </Popconfirm>
      )}
      {["draft", "invited", "in_progress"].includes(sess.status) && (
        <Popconfirm title="Cancel this interview?" okText="Cancel it" okButtonProps={{ danger: true }} onConfirm={cancel}
                    description={sess.status === "in_progress" && !parked ? "The candidate is live — their session ends immediately." : "Their invite link stops working."}>
          <Button size="small" danger icon={<CloseOutlined />}>Cancel</Button>
        </Popconfirm>
      )}
      {sess.status === "in_progress" && !parked && (
        <Link href={`/admin/screener/view?id=${sess.id}`}><Button size="small" type="primary" icon={<FileTextOutlined />}>Watch live</Button></Link>
      )}
      {finished && r && (
        <Tooltip title="Rubric, timeline, coding, all evidence"><Link href={`/admin/screener/view?id=${sess.id}`}><Button size="small" icon={<FileTextOutlined />}>Full report</Button></Link></Tooltip>
      )}
    </div>
  ) : null;

  const summaryTab = sess && r && sess.overall_score != null ? (
    <div className="space-y-5">
      {headline && <div className="text-[14px] text-ink leading-snug"><span className="font-semibold">{headline}</span></div>}

      {prevAttempt && <AttemptDelta sess={sess} prevId={prevAttempt.id} />}

      <div className="grid grid-cols-5 gap-2.5">
        <Tile k="Interview" word={wordScore(sess.overall_score)} num={`${sess.overall_score.toFixed(1)}/10`} tone={scoreTone(sess.overall_score)}
              sub={`${sess.max_questions || "—"} questions planned`} />
        <Tile k="Role match" word={r.jd_fit?.score != null ? wordFit(r.jd_fit.score) : "Not scored"} num={r.jd_fit?.score != null ? `${Math.round(r.jd_fit.score)}/100` : undefined}
              tone={r.jd_fit?.score != null ? trustTone(r.jd_fit.score) : "text-ink-3"}
              sub={r.jd_fit?.coverage_pct != null ? `${r.jd_fit.coverage_pct}% of requirements probed` : r.jd_fit?.coverage === "all_covered" ? "all requirements probed" : "gaps in coverage"} />
        <Tile k="Trust" word={trust ? wordTrust(trust.score) : "—"} num={trust ? `${trust.score}/100` : undefined} tone={trust ? trustTone(trust.score) : "text-ink-3"}
              sub={trust ? `${sess.integrity_flags?.length || 0} integrity event${(sess.integrity_flags?.length || 0) === 1 ? "" : "s"}` : undefined} />
        <Tile k="Communication" word={comm?.assessment ? wordComm(comm.assessment.level) : "Not rated"} num={comm?.assessment ? `${comm.assessment.score}/100` : undefined}
              tone={comm?.assessment ? trustTone(comm.assessment.score) : "text-ink-3"}
              sub={comm?.assessment?.flags?.[0] || (comm?.talk_ratio != null ? `${Math.round(comm.talk_ratio * 100)}% talk ratio` : undefined)} />
        <Tile k="Code" word={code != null ? wordScore(code) : "No coding stage"} num={code != null ? `${code}/10` : undefined} tone={code != null ? scoreTone(code) : "text-ink-3"}
              sub={codingSummary || undefined} />
      </div>

      {(r.competencies || []).length > 0 && (
        <Strip label="Competencies">
          {(r.competencies || []).slice(0, 4).map((c) => (
            <span key={c.key}><b className={`font-semibold ${scoreTone(c.score)}`}>{c.score}</b><span className="text-ink-3 text-[10.5px]">/10</span> {c.key.replace(/_/g, " ")}{c.level_observed ? <span className="text-ink-3"> · {c.level_observed}</span> : null}</span>
          ))}
          <Link href={`/admin/screener/view?id=${sess.id}#competencies`} className="ml-auto text-indigo-600 dark:text-indigo-400 text-[12px] hover:underline">evidence ›</Link>
        </Strip>
      )}
      {comm && (
        <Strip label="Communication">
          {comm.assessment && (comm.assessment.flags || []).slice(0, 2).map((f: string) => (
            <span key={f} className="text-amber-700 dark:text-amber-400">{f}</span>
          ))}
          <span><b className="text-ink font-semibold">{comm.talk_ratio != null ? `${Math.round(comm.talk_ratio * 100)}%` : "—"}</b> talk ratio</span>
          <span><b className="text-ink font-semibold">{comm.avg_answer_words != null ? Math.round(comm.avg_answer_words) : "—"}</b> words / answer</span>
          <span><b className="text-ink font-semibold">{comm.est_wpm != null ? `~${Math.round(comm.est_wpm)}` : "—"}</b> wpm</span>
          <span><b className={`font-semibold ${comm.filler_rate != null && comm.filler_rate >= 0.05 ? "text-amber-600 dark:text-amber-400" : "text-ink"}`}>{comm.filler_rate != null ? `${(comm.filler_rate * 100).toFixed(1)}%` : "—"}</b> fillers</span>
          {comm.avg_response_latency_ms != null && <span><b className="text-ink font-semibold">{(comm.avg_response_latency_ms / 1000).toFixed(1)}s</b> to answer</span>}
          {sess.candidate_feedback?.rating ? <span className="ml-auto">rated us <span className="text-amber-500">{"★".repeat(sess.candidate_feedback.rating)}{"☆".repeat(5 - sess.candidate_feedback.rating)}</span></span> : null}
        </Strip>
      )}

      {sess.summary && (
        <div className="grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-2 items-start">
          <span className="text-[10.5px] font-bold uppercase tracking-wider px-2 py-1 rounded-md bg-surface-2 text-ink-2 whitespace-nowrap">AI summary</span>
          <p className="text-[13px] leading-relaxed text-ink !m-0">{sess.summary}</p>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3.5">
        <div>
          <H4>Strengths</H4>
          {(r.strengths || []).slice(0, 4).map((x, i) => <div key={i} className="text-[12.5px] text-ink leading-snug mb-1.5 pl-2 border-l-2 border-emerald-500">{x}</div>)}
          {!(r.strengths || []).length && <div className="text-[12px] text-ink-3">None noted.</div>}
        </div>
        <div>
          <H4>Concerns</H4>
          {(r.concerns || []).slice(0, 4).map((x, i) => <div key={i} className="text-[12.5px] text-ink leading-snug mb-1.5 pl-2 border-l-2 border-amber-500">{x}</div>)}
          {!(r.concerns || []).length && <div className="text-[12px] text-ink-3">None noted.</div>}
        </div>
        <div>
          <H4 right={<ProbeActions sess={sess} probes={r.next_round_probes || []} />}>Probe next round</H4>
          {(r.next_round_probes || []).slice(0, 4).map((x, i) => <div key={i} className="text-[12.5px] text-ink leading-snug mb-1.5 pl-2 border-l-2 border-indigo-500">{x}</div>)}
          {!(r.next_round_probes || []).length && <div className="text-[12px] text-ink-3">None noted.</div>}
        </div>
      </div>

      {missed.length > 0 && (
        <div className="border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-900/25 rounded-[10px] px-3 py-2.5">
          <H4 right="ask these in the next round"><span className="text-amber-700 dark:text-amber-400">{missed.length} requirement{missed.length === 1 ? "" : "s"} not probed</span></H4>
          <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
            {missed.map((m, i) => (
              <div key={i} className="contents">
                <b className="font-semibold text-ink whitespace-nowrap">{m.requirement}</b>
                <i className="text-ink-2">{m.suggested_question ? `“${m.suggested_question}”` : ""}</i>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  ) : null;

  return (
    <Drawer
      open={!!id} onClose={() => { resetDecision(); onClose(); }} width={920} destroyOnHidden
      title={sess ? (
        <div className="flex items-center gap-3 min-w-0">
          <Avatar name={sess.candidate_name || sess.candidate_email || "?"} size={36} />
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-ink truncate leading-tight">{sess.candidate_name || sess.candidate_email}</div>
            <div className="text-[12px] text-ink-2 truncate font-normal">
              {sess.jd_title || "no JD attached"} ·{" "}
              <Tooltip title={<div className="text-[12px] leading-relaxed">
                <div>{sess.candidate_email || "—"}</div>
                <div>{sess.candidate_phone || "no phone"} · {sess.candidate_location || "no location"}</div>
                <div>{sess.candidate_experience_years != null ? `${sess.candidate_experience_years} yrs experience` : "experience unknown"}</div>
              </div>}>
                <span className="underline decoration-dotted underline-offset-[3px] cursor-help text-ink-3">contact</span>
              </Tooltip>
              {sess.resume_document_id && (
                <>
                  {" · "}
                  <Tooltip title="Open the resume this interview was planned from">
                    <button type="button" onClick={() => openDocument(sess.resume_document_id!).catch((e) => message.error((e as Error).message))}
                            className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline">
                      <PaperClipOutlined className="text-[11px]" />resume
                    </button>
                  </Tooltip>
                </>
              )}
              {" · "}
              {(sess.attempts?.length ?? 0) > 1 ? (
                <Tooltip title={`${sess.attempt_total} attempts · ${(sess.attempt_total ?? 1) - 1} re-invite${(sess.attempt_total ?? 1) - 1 === 1 ? "" : "s"} — switch to see an earlier report`}>
                  <Select size="small" variant="borderless" value={sess.id} onChange={(v) => { resetDecision(); setViewId(v); }}
                          popupMatchSelectWidth={false} className="!text-[12px] -my-1 [&_.ant-select-selector]:!px-1 [&_.ant-select-selection-item]:!text-indigo-600 dark:[&_.ant-select-selection-item]:!text-indigo-400"
                          options={[...(sess.attempts || [])].sort((a, b) => b.attempt_no - a.attempt_no).map((a) => ({ value: a.id, label: attemptLabel(a) }))} />
                </Tooltip>
              ) : <>attempt {ordinal(sess.attempt_no)}</>}
            </div>
          </div>
        </div>
      ) : "Interview"}
      extra={headerRight}
    >
      {!id ? null : isLoading || !sess ? <Skeleton active paragraph={{ rows: 8 }} /> : (
        <div className="space-y-5">
          {/* decision — appears after a choice; Enter files, Esc cancels. Hold asks why and when. */}
          {pending && (
            <div className="border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-900/25 rounded-[10px] p-3">
              <div className="text-[12.5px] text-ink mb-1.5">
                Filing <b className={pending === "proceed" ? "text-emerald-700 dark:text-emerald-400" : pending === "hold" ? "text-amber-700 dark:text-amber-400" : "text-red-700 dark:text-red-400"}>{DECISION_WORD[pending]}</b> for {sess.candidate_name}
                {sess.recommendation ? <> — AI suggested <b>{AI_WORD[sess.recommendation] || sess.recommendation}</b></> : null}
              </div>
              {pending === "hold" && (
                <div className="grid grid-cols-[1fr_180px] gap-2 mb-2">
                  <Input autoFocus value={holdReason} onChange={(e) => setHoldReason(e.target.value)} maxLength={300}
                         placeholder="Why on hold? — e.g. waiting for the client's budget call, compare with two more candidates"
                         status={!holdReason.trim() ? "warning" : undefined}
                         onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void fileDecision(); } if (e.key === "Escape") resetDecision(); }} />
                  <DatePicker value={revisit} onChange={(v) => v && setRevisit(v)} allowClear={false} format="ddd, MMM D"
                              disabledDate={(d) => d.isBefore(dayjs().add(1, "day"), "day")} />
                </div>
              )}
              <Input.TextArea
                autoFocus={pending !== "hold"} rows={2} value={note} onChange={(e) => setNote(e.target.value)}
                placeholder={pending === "hold" ? "Anything else for the report (optional)" : "Note for the report (optional) — e.g. strong Python, verify cloud exposure in L2"}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void fileDecision(); } if (e.key === "Escape") resetDecision(); }}
              />
              <div className="flex items-center gap-2 mt-2">
                <Button size="small" type="primary" onClick={fileDecision} disabled={pending === "hold" && !holdReason.trim()}>
                  {pending === "hold" ? `Hold until ${revisit.format("MMM D")}` : `File ${DECISION_WORD[pending]}`}
                </Button>
                <Button size="small" type="text" onClick={resetDecision}>Cancel</Button>
                <span className="text-[11px] text-ink-3 ml-auto">{pending === "hold" ? "Comes back to your queue on that date, with the reason" : "Enter files · Esc cancels"}</span>
              </div>
            </div>
          )}

          {/* a Hold whose date has come: say why it is back */}
          {backFromHold && sess.decision?.hold_reason && (
            <div className="border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-900/25 rounded-[10px] px-3 py-2 text-[12.5px] text-ink">
              <b>Back from hold.</b> Put on hold {sess.decision.reviewed_at ? dayjs(sess.decision.reviewed_at).format("MMM D") : ""}{sess.decision.decided_by ? ` by ${sess.decision.decided_by}` : ""}: <i>{sess.decision.hold_reason}</i>
            </div>
          )}
          {decidedRec === "hold" && sess.decision?.hold_reason && !backFromHold && (
            <div className="text-[12.5px] text-ink-2 bg-surface-2 rounded-lg px-3 py-2"><b className="text-ink">On hold</b> — {sess.decision.hold_reason}{sess.decision.revisit_at ? <> · back in the queue <b className="text-ink">{dayjs(sess.decision.revisit_at).format("ddd, MMM D")}</b></> : null}</div>
          )}

          {/* the invite trail */}
          <div className="text-[12px] text-ink-2 flex flex-wrap gap-x-4 gap-y-1">
            <span><MailOutlined className="mr-1" />{sess.invite_sent_at ? <>Invite sent <b className="font-medium text-ink">{dayjs(sess.invite_sent_at).format("MMM D, HH:mm")}</b></> : "Invite not sent yet"}</span>
            {sess.invite_opened_at && <span>opened <b className="font-medium text-ink">{dayjs(sess.invite_opened_at).format("MMM D, HH:mm")}</b></span>}
            <span>consent <b className="font-medium text-ink">{sess.consent_given_at ? dayjs(sess.consent_given_at).format("MMM D, HH:mm") : "not yet"}</b></span>
            {sess.scheduled_at && <span><CalendarOutlined className="mr-1" />slot <b className="font-medium text-ink">{dayjs(sess.scheduled_at).format("ddd, MMM D · HH:mm")}</b></span>}
            {sess.invite_expires_at && sess.status === "invited" && <span>link valid until <b className="font-medium text-ink">{dayjs(sess.invite_expires_at).format("MMM D, HH:mm")}</b></span>}
            {sess.created_by_name && <span>by <b className="font-medium text-ink">{sess.created_by_name}</b></span>}
            {finished && sess.duration_sec ? <span>length <b className="font-medium text-ink">{Math.round(sess.duration_sec / 60)} min{sess.max_questions ? ` · ${sess.max_questions} questions planned` : ""}</b></span> : null}
          </div>

          {sess.outcome_reason && !awaiting && (
            <div className="text-[13px] text-ink bg-surface-2 rounded-lg px-3 py-2"><b>Note:</b> {sess.outcome_reason}</div>
          )}

          {/* before the interview: the plan is the whole story */}
          {editable && <PlanEditor sess={sess} onSaved={refresh} />}
          {sess.status === "invited" && !sess.blueprint && (
            <div className="text-[12.5px] text-ink-2 border border-dashed border-line rounded-[10px] p-3 leading-relaxed">
              <b>Waiting for the candidate.</b> {sess.consent_given_at ? "Consent is given — the interview starts when they press Join." : sess.invite_opened_at ? "The link was opened but consent hasn't been given yet; the interview can't start until it is." : "The invite hasn't been opened yet."}
            </div>
          )}

          {sess.status === "in_progress" && (
            <div className="text-[12.5px] text-ink-2 border border-dashed border-line rounded-[10px] p-3 leading-relaxed">
              {parked
                ? <><b>The candidate dropped {timeAgo(sess.updated_at!)} and hasn't come back.</b> Their link keeps working for 24 hours — or score what was captured now and file the report.</>
                : <><b>In the call now</b>{sess.started_at ? ` — started ${dayjs(sess.started_at).format("HH:mm")}, ${Math.max(1, Math.round((Date.now() - new Date(sess.started_at).getTime()) / 60000))} min in` : ""}. Watch live opens the transcript as it streams.</>}
            </div>
          )}

          {/* after: the verdict as tabs, then the conversation about it */}
          {finished && r && sess.overall_score != null && (
            <Tabs activeKey={tab} onChange={setTab} size="small" className="[&_.ant-tabs-nav]:!mb-4"
              items={[
                { key: "summary", label: "Summary", children: summaryTab },
                { key: "transcript", label: "Transcript", children: <TranscriptTab id={sess.id} /> },
                { key: "recording", label: "Recording", children: <RecordingTab id={sess.id} sessionId={sess.id} /> },
                { key: "proctoring", label: <span>Proctoring{trust && trust.score < 70 ? <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-amber-500 align-middle" /> : null}</span>, children: <ProctoringTab sess={sess} /> },
              ]} />
          )}
          {finished && !(r && sess.overall_score != null) && (
            <div className="text-[12.5px] text-ink-3">No report was produced for this session.</div>
          )}

          {finished && (
            <div className="pt-4 border-t border-line">
              <H4 right="recruiter, BD and the hiring manager see this thread">Notes on this interview</H4>
              <CommentThread entityType="screening" entityId={sess.id} />
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
