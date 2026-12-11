"use client";

/**
 * Public view-only screening report (share-link token, no login) — the
 * CLIENT EDITION (Satish 2026-09-16). The reader is a hiring manager at the
 * client. They get: the verdict in words, requirement coverage, strengths /
 * concerns / next-round probes, skills observed, communication in words,
 * ONE integrity sentence, the recording and the transcript (click a question
 * to play it). No rubric, no raw signal names, no scores per answer, no
 * internal notes. The "people decide" disclaimer is a visible banner.
 * Read-only by construction — the token can only fetch this one report.
 */
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { T, FONT, severityColor, REC_LABELS, COMPETENCY_LABELS, topPercentLabel } from "@/lib/screener-ui";
import { I } from "@/components/ui-icons";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
const PROBE = "#7c3aed";

const CSS = `
@keyframes rptPulse { 0%, 100% { opacity: 1; } 50% { opacity: .5; } }
.rpt-pulse { animation: rptPulse 1.4s ease-in-out infinite; }
.rpt-seek { background: none; border: 0; padding: 0; cursor: pointer; font: inherit; color: ${PROBE}; font-weight: 700; }
.rpt-seek:hover { text-decoration: underline; }
@media (max-width: 640px) {
  .rpt-hero { flex-direction: column !important; align-items: center !important; text-align: center; }
  .rpt-hero-text { display: flex; flex-direction: column; align-items: center; }
  .rpt-cols { grid-template-columns: 1fr !important; }
  .rpt-turn { grid-template-columns: 20px 1fr !important; }
}
`;

interface Competency { key: string; score: number; level_observed: string; anchors_met: string[]; anchors_missed: string[] }
interface Requirement { key: string; requirement: string; importance: string; status: string; reasoning: string }
interface SharedReport {
  candidate_name: string | null; role_title: string | null; status: string;
  started_at: string | null; duration_sec: number | null;
  overall_score: number | null; recommendation: string | null; summary: string | null;
  report: {
    verdict: { confidence?: string; benchmark: { cohort_n: number; percentile: number | null; rank: number } | null } | null;
    strengths: string[]; concerns: string[]; next_round_probes: string[];
    competencies: Competency[];
    communication: { level: string | null; summary: string | null; flags: string[] } | null;
    integrity: { score: number | null; sentence: string };
    jd_fit: {
      score: number | null; summary: string | null; coverage: string | null; coverage_pct: number | null;
      requirements: Requirement[];
      missed_questions: { requirement: string; why_it_matters: string | null; suggested_question: string | null }[];
    } | null;
  } | null;
  turns: { seq: number; kind: string; topic_key: string | null; question_text: string | null; answer_text: string | null; audio_start_sec: number | null }[];
  media: { id: string; kind: string; chunk_seq: number; url: string }[];
}

const REC_TONES: Record<string, [string, string]> = {
  proceed: [T.success, T.successSoft], hold: [T.warning, T.warningSoft],
  reject: [T.danger, T.dangerSoft], inconclusive: [T.textMuted, T.border],
};
const AI_WORD: Record<string, string> = { proceed: "move forward", hold: "second look", reject: "not now", inconclusive: "too short to judge" };
const STATUS_WORD: Record<string, { label: string; color: string }> = {
  demonstrated: { label: "Demonstrated", color: T.success }, partial: { label: "Partly shown", color: T.warning },
  not_demonstrated: { label: "Not demonstrated", color: T.danger }, not_asked: { label: "Not asked", color: T.textFaint },
};
const fitWord = (v: number) => v >= 80 ? "strong role match" : v >= 60 ? "partial role match" : "weak role match";
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

function compLabel(key: string): string {
  if (COMPETENCY_LABELS[key]) return COMPETENCY_LABELS[key];
  const s = key.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default function SharedReportPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <Inner />
    </Suspense>
  );
}

function Inner() {
  const token = useSearchParams().get("token") || "";
  const [data, setData] = useState<SharedReport | null>(null);
  const [error, setError] = useState("");
  const [tokenRejected, setTokenRejected] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!token) { setError("This link is missing its token."); setTokenRejected(true); return; }
    (async () => {
      try {
        const r = await fetch(`${BASE}/screen/report-data?token=${encodeURIComponent(token)}`);
        if (r.ok) { setData(await r.json()); return; }
        let detail = "";
        try { detail = (await r.json()).detail || ""; } catch { /* non-JSON error body */ }
        if (r.status >= 400 && r.status < 500 && detail) { setTokenRejected(true); setError(detail); return; }
        throw new Error(`Request failed (${r.status})`);
      } catch (e) {
        const onLocalhost = typeof window !== "undefined" && ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
        setError(onLocalhost && e instanceof Error && e.message ? e.message : "This report can’t be loaded right now — please try again shortly.");
      }
    })();
  }, [token]);

  if (error) return (
    <Center>
      <div style={{ textAlign: "center", maxWidth: 440 }}>
        <div style={{ fontSize: 17, fontWeight: 700, color: T.text }}>{tokenRejected ? "This report isn’t available" : "Temporarily unavailable"}</div>
        <div style={{ fontSize: 14, color: T.textMuted, marginTop: 8 }}>{error}</div>
        {tokenRejected && <div style={{ fontSize: 12, color: T.textMuted, marginTop: 6 }}>Links expire after 30 days or when revoked — ask the sender for a fresh one.</div>}
      </div>
    </Center>
  );
  if (!data) return <LoadingState />;

  const r = data.report;
  const tone = data.recommendation ? REC_TONES[data.recommendation] : null;
  const fullVideo = data.media.find((m) => m.kind === "video_full");
  const video = fullVideo ? [fullVideo] : data.media.filter((m) => m.kind === "video").sort((a, b) => a.chunk_seq - b.chunk_seq);
  const scoreColor = severityColor(data.overall_score);
  const seekTo = (sec: number | null | undefined) => {
    if (videoRef.current && sec != null) {
      document.getElementById("rpt-recording")?.scrollIntoView({ behavior: "smooth", block: "start" });
      videoRef.current.currentTime = sec; videoRef.current.play().catch(() => {});
    }
  };
  const headline = r ? [
    data.recommendation ? `AI suggests: ${AI_WORD[data.recommendation] || data.recommendation}` : null,
    r.jd_fit?.score != null ? fitWord(r.jd_fit.score) : null,
    r.communication?.level ? `communication ${r.communication.level.replace(/_/g, " ")}` : null,
  ].filter(Boolean).join(" · ") : null;
  const groups = (["demonstrated", "partial", "not_demonstrated", "not_asked"] as const)
    .map((st) => ({ st, items: (r?.jd_fit?.requirements || []).filter((q) => q.status === st) }));

  return (
    <div style={{ fontFamily: FONT, background: T.bg, minHeight: "100vh" }}>
      <style>{CSS}</style>
      <div style={{ background: T.accent, color: "#fff", padding: "14px 0" }}>
        <div style={{ maxWidth: 860, margin: "0 auto", padding: "0 22px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand-lockup-dark.png" alt="Acme One" style={{ height: 20 }} />
          <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".14em", opacity: .85 }}>CONFIDENTIAL · INTERVIEW REPORT</span>
        </div>
      </div>

      <div style={{ maxWidth: 860, margin: "0 auto", padding: "26px 22px 80px" }}>
        {/* the disclaimer is a banner, not a footnote */}
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start", background: T.accentSoft, color: T.text, borderRadius: T.radius.md, padding: "10px 14px", marginBottom: 14, fontSize: 13, lineHeight: 1.5 }}>
          <I name="info" size={16} color={T.accent} style={{ marginTop: 2, flexShrink: 0 }} />
          <span><b>AI-assisted screening.</b> The interview was conducted and scored by an AI; every hiring decision is made by a person. Treat this as evidence for your own judgement, not a verdict.</span>
        </div>

        {/* hero: who, the verdict in words, the score */}
        <Card>
          <div className="rpt-hero" style={{ display: "flex", justifyContent: "space-between", gap: 20, alignItems: "center", flexWrap: "wrap" }}>
            <div className="rpt-hero-text" style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", color: T.textMuted }}>{(data.role_title || "SCREENING INTERVIEW").toUpperCase()}</div>
              <h1 style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.02em", margin: "4px 0 6px", color: T.text }}>{data.candidate_name || "Candidate"}</h1>
              <div style={{ fontSize: 13, color: T.textMuted }}>
                {data.started_at ? new Date(data.started_at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : ""}
                {data.duration_sec ? ` · ${Math.round(data.duration_sec / 60)} min` : ""}
                {data.turns.length ? ` · ${data.turns.length} questions` : ""}
              </div>
              {headline && (
                <div style={{ marginTop: 10, fontSize: 15, fontWeight: 600, color: tone ? tone[0] : T.text, lineHeight: 1.4 }}>{headline}</div>
              )}
            </div>
            <div style={{ textAlign: "center" }}>
              <div style={{ width: 100, height: 100, borderRadius: "50%", display: "grid", placeItems: "center", border: `4px solid ${scoreColor}` }}>
                <div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: T.text, lineHeight: 1 }}>{data.overall_score != null ? data.overall_score.toFixed(1) : "—"}</div>
                  <div style={{ fontSize: 10, color: T.textMuted, marginTop: 2 }}>/ 10</div>
                </div>
              </div>
              {r?.verdict?.benchmark?.percentile != null && (
                <div style={{ marginTop: 7, fontSize: 11, fontWeight: 700, borderRadius: T.radius.pill, padding: "3px 10px", background: T.text, color: "#fff", display: "inline-block" }}>
                  {topPercentLabel(r.verdict.benchmark.percentile)} of {r.verdict.benchmark.cohort_n}
                </div>
              )}
            </div>
          </div>
          {data.summary && <p style={{ fontSize: 14, lineHeight: 1.65, color: T.text, margin: "14px 0 0", whiteSpace: "pre-wrap" }}>{data.summary}</p>}
        </Card>

        {/* is this person right for the role? */}
        {r?.jd_fit && r.jd_fit.requirements.length > 0 && (
          <Card><H>Requirements coverage</H>
            <div style={{ fontSize: 13, color: T.textMuted, marginTop: -6, marginBottom: 12, lineHeight: 1.55 }}>
              {r.jd_fit.summary}
              {r.jd_fit.coverage_pct != null && <> <b style={{ color: T.text }}>{Math.round(r.jd_fit.coverage_pct)}%</b> of the requirements were reached in the interview.</>}
            </div>
            <div className="rpt-cols" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16 }}>
              {groups.map(({ st, items }) => (
                <div key={st}>
                  <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: STATUS_WORD[st].color, marginBottom: 6 }}>
                    {STATUS_WORD[st].label} <span style={{ color: T.textFaint }}>{items.length}</span>
                  </div>
                  {items.map((q) => (
                    <div key={q.key + q.requirement} style={{ borderLeft: `2px solid ${STATUS_WORD[st].color}`, paddingLeft: 10, marginBottom: 8 }}>
                      <div style={{ fontSize: 13.5, color: T.text, fontWeight: 500 }}>{q.requirement}{q.importance === "must" ? <span style={{ fontSize: 10.5, color: T.textFaint }}> · must</span> : null}</div>
                      {q.reasoning && st !== "not_asked" && <div style={{ fontSize: 12.5, color: T.textMuted, marginTop: 2, lineHeight: 1.45 }}>{q.reasoning}</div>}
                    </div>
                  ))}
                  {!items.length && <div style={{ fontSize: 12.5, color: T.textFaint }}>—</div>}
                </div>
              ))}
            </div>
          </Card>
        )}

        {r && (r.strengths.length > 0 || r.concerns.length > 0 || r.next_round_probes.length > 0 || (r.jd_fit?.missed_questions.length || 0) > 0) && (
          <Card>
            <div className="rpt-cols" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 20 }}>
              {([["Strengths", r.strengths, T.success], ["Concerns", r.concerns, T.warning]] as const).map(([t, items, col]) => (
                <div key={t}>
                  <H>{t}</H>
                  {items.map((x, i) => <div key={i} style={{ fontSize: 13, color: T.text, lineHeight: 1.5, marginBottom: 7, paddingLeft: 12, borderLeft: `2px solid ${col}` }}>{x}</div>)}
                  {items.length === 0 && <div style={{ fontSize: 13, color: T.textMuted }}>None noted.</div>}
                </div>
              ))}
              <div>
                <H>Ask in your interview</H>
                {[...r.next_round_probes, ...(r.jd_fit?.missed_questions || []).map((m) => m.suggested_question).filter(Boolean) as string[]]
                  .filter((q, i, arr) => arr.indexOf(q) === i).slice(0, 6)
                  .map((x, i) => <div key={i} style={{ fontSize: 13, color: T.text, lineHeight: 1.5, marginBottom: 7, paddingLeft: 12, borderLeft: `2px solid ${PROBE}` }}>{x}</div>)}
                {!r.next_round_probes.length && !(r.jd_fit?.missed_questions.length) && <div style={{ fontSize: 13, color: T.textMuted }}>Nothing left to probe.</div>}
              </div>
            </div>
          </Card>
        )}

        {(r?.competencies?.length || 0) > 0 && (
          <Card><H>Skills observed</H>
            <div className="rpt-cols" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 12 }}>
              {r!.competencies.map((c) => (
                <div key={c.key} style={{ background: T.bg, borderRadius: T.radius.md, padding: "12px 14px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                    <b style={{ fontSize: 13, color: T.text }}>{compLabel(c.key)}</b>
                    <span style={{ fontSize: 11, fontWeight: 600, borderRadius: T.radius.pill, padding: "2px 8px", background: T.accentSoft, color: T.accent, whiteSpace: "nowrap" }}>{c.level_observed}</span>
                  </div>
                  {c.anchors_met.slice(0, 2).map((a, i) => (
                    <div key={i} style={{ fontSize: 12, color: T.textMuted, marginTop: 6, display: "flex", gap: 6 }}><I name="check" size={11} color={T.success} style={{ marginTop: 3 }} /><span>{a}</span></div>))}
                  {c.anchors_missed.slice(0, 2).map((a, i) => (
                    <div key={i} style={{ fontSize: 12, color: T.textMuted, marginTop: 3, display: "flex", gap: 6 }}><I name="x" size={11} color={T.warning} style={{ marginTop: 3 }} /><span>{a}</span></div>))}
                </div>
              ))}
            </div>
          </Card>
        )}

        {r && (r.communication || r.integrity) && (
          <Card>
            <div className="rpt-cols" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
              <div>
                <H>Communication</H>
                {r.communication ? (
                  <>
                    <div style={{ fontSize: 15, fontWeight: 700, color: T.text, textTransform: "capitalize" }}>{(r.communication.level || "").replace(/_/g, " ")}</div>
                    {r.communication.summary && <p style={{ fontSize: 13, color: T.textMuted, lineHeight: 1.55, margin: "4px 0 0" }}>{r.communication.summary}</p>}
                    {r.communication.flags.length > 0 && <div style={{ fontSize: 12.5, color: T.warning, marginTop: 6 }}>{r.communication.flags.join(" · ")}</div>}
                  </>
                ) : <div style={{ fontSize: 13, color: T.textMuted }}>Not rated.</div>}
              </div>
              <div>
                <H>Integrity</H>
                <p style={{ fontSize: 13.5, color: T.text, lineHeight: 1.55, margin: 0 }}>{r.integrity.sentence}</p>
                <div style={{ fontSize: 12, color: T.textMuted, marginTop: 6 }}>Recorded as evidence for the reviewer — never an automatic rejection.</div>
              </div>
            </div>
          </Card>
        )}

        {video.length > 0 && (
          <Card><div id="rpt-recording"><H>Recording</H>
            <div style={{ background: T.dark.bg0, borderRadius: T.radius.md, overflow: "hidden" }}>
              <video ref={videoRef} controls preload="metadata" src={video[0].url} style={{ width: "100%", maxHeight: 400, display: "block" }} />
            </div>
            {!fullVideo && video.length > 1 && <div style={{ fontSize: 12, color: T.textMuted, marginTop: 8 }}>Playing the first of {video.length} segments — the combined recording is being prepared.</div>}
            <div style={{ fontSize: 12, color: T.textMuted, marginTop: 8 }}>Click a question in the transcript to jump to it in the recording.</div>
          </div></Card>
        )}

        {data.turns.length > 0 && (
          <Card><H>Transcript</H>
            {data.turns.map((t, i) => (
              <div key={t.seq} className="rpt-turn" style={{ display: "grid", gridTemplateColumns: "56px 1fr", marginBottom: 14 }}>
                <span style={{ fontSize: 13, color: PROBE }}>
                  {video.length > 0 && t.audio_start_sec != null
                    ? <button type="button" className="rpt-seek" title="Play in the recording" onClick={() => seekTo(t.audio_start_sec)}>▶ {mmss(t.audio_start_sec)}</button>
                    : <b>Q{i + 1}</b>}
                </span>
                <div style={{ fontSize: 13, fontWeight: 600, color: T.text }}>{t.question_text}</div>
                <div style={{ gridColumn: 2, fontSize: 13, color: T.text, marginTop: 4, lineHeight: 1.55 }}>{t.answer_text || <i style={{ color: T.textMuted }}>no answer</i>}</div>
              </div>
            ))}
          </Card>
        )}

        <div style={{ textAlign: "center", fontSize: 12, color: T.textMuted, marginTop: 22, lineHeight: 1.6 }}>
          Generated by Acme One AI Screener · advisory report — every hiring decision is made by a human.<br />
          This link is view-only and expires automatically.
        </div>
      </div>
    </div>
  );
}

function Card({ children, tint }: { children: React.ReactNode; tint?: string }) {
  return <div style={{ background: tint || T.surface, borderRadius: T.radius.lg, padding: "20px 24px", marginBottom: 14, boxShadow: T.shadow.sm }}>{children}</div>;
}
function H({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 15, fontWeight: 700, color: T.text, marginBottom: 10, letterSpacing: "-0.01em" }}>{children}</div>;
}
function Center({ children }: { children: React.ReactNode }) {
  return <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: FONT, color: T.textMuted, background: T.bg, padding: 20 }}>
    <style>{CSS}</style>
    {children}
  </div>;
}
function LoadingState() {
  return (
    <Center>
      <div style={{ width: "min(560px, 100%)" }}>
        <div className="rpt-pulse" style={{ height: 90, borderRadius: T.radius.lg, background: T.border, marginBottom: 14 }} />
        <div className="rpt-pulse" style={{ height: 180, borderRadius: T.radius.lg, background: T.border, animationDelay: ".15s" }} />
        <div style={{ textAlign: "center", fontSize: 13, color: T.textMuted, marginTop: 16 }}>Loading report…</div>
      </div>
    </Center>
  );
}
