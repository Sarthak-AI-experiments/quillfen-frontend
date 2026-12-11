"use client";

/**
 * Candidate interview experience (public, magic-link token).
 *
 * Token-styled, call-first flow: greeting → consent → lobby (countdown when
 * scheduled) → full-screen voice call with the AI interviewer (orb avatar,
 * live captions, PiP self-video, recording chunks → S3) → thank-you.
 * Text mode remains as a graceful fallback (mic denied, WS down).
 */
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { I } from "@/components/ui-icons";
import { T, FONT } from "@/lib/screener-ui";
import CodeMirror from "@uiw/react-codemirror";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { java } from "@codemirror/lang-java";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
const WS_BASE = BASE.replace(/^http/, "ws");

type Phase = "loading" | "error" | "consent" | "lobby" | "call" | "coding" | "text" | "done" | "terminated";

interface VerifyOut {
  candidate_name: string | null; role_title: string | null; status: string;
  max_duration_min: number | null; scheduled_at: string | null; can_join: boolean;
  has_reference_photo: boolean; identity_status: string | null;
  consent_text: string; consent_text_version: string; already_consented: boolean;
  accommodations: boolean; total_questions: number | null;
  /** "practice" = a pitch-practice call: the AI plays the person being called. */
  mode?: "screening" | "practice";
}
interface Caption { role: "user" | "assistant"; text: string; }

type ToastSeverity = "info" | "warning" | "danger";
interface ToastItem { id: number; msg: string; severity: ToastSeverity; }

/**
 * The ONE stylesheet for this page: interaction states (hover/active/focus),
 * keyframes and responsive rules. Rendered once per phase root.
 */
const sheet = `
@keyframes blink { 0%,100% { opacity: 1; } 50% { opacity: .25; } }
@keyframes spin { to { transform: rotate(360deg); } }
@keyframes fadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
@keyframes riseIn { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: none; } }

.scr-btn, .scr-btn-ghost, .scr-btn-danger, .scr-chip {
  font-family: ${FONT}; border: none; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  border-radius: ${T.radius.pill}px; font-weight: 600;
  transition: background .15s ease, filter .15s ease, transform .1s ease, box-shadow .15s ease;
}
.scr-btn { background: ${T.accent}; color: #fff; box-shadow: ${T.shadow.md}; }
.scr-btn:hover:not(:disabled) { background: ${T.accentHover}; }
.scr-btn.dark { background: ${T.dark.accent}; color: ${T.dark.bg1}; }
.scr-btn.dark:hover:not(:disabled) { filter: brightness(1.08); }
.scr-btn:active:not(:disabled) { transform: scale(.98); }
.scr-btn:focus-visible { outline: none; box-shadow: ${T.focusRing}; }
.scr-btn:disabled, .scr-btn.dark:disabled { background: ${T.textFaint}; color: #fff; cursor: default; box-shadow: none; filter: none; }
.scr-btn-ghost { background: rgba(255,255,255,.10); color: ${T.dark.text}; }
.scr-btn-ghost.light { background: ${T.surface}; color: ${T.text}; border: 1px solid ${T.border}; }
.scr-btn-ghost.light:hover:not(:disabled) { background: ${T.bg}; }
.scr-btn-ghost:hover:not(:disabled) { background: rgba(255,255,255,.16); }
.scr-btn-ghost:active:not(:disabled) { transform: scale(.98); }
.scr-btn-ghost:focus-visible { outline: none; box-shadow: ${T.focusRing}; }
.scr-btn-ghost:disabled { cursor: default; opacity: .6; }
.scr-btn-danger { background: ${T.danger}; color: #fff; box-shadow: ${T.shadow.md}; }
.scr-btn-danger:hover:not(:disabled) { filter: brightness(.92); }
.scr-btn-danger:active:not(:disabled) { transform: scale(.98); }
.scr-btn-danger:focus-visible { outline: none; box-shadow: ${T.focusRing}; }
.scr-chip { font-size: 12px; padding: 6px 14px; background: rgba(255,255,255,.08); color: ${T.dark.textMuted}; }
.scr-chip:hover:not(.on) { background: rgba(255,255,255,.14); }
.scr-chip:active { transform: scale(.98); }
.scr-chip:focus-visible { outline: none; box-shadow: ${T.focusRing}; }
.scr-chip.on { background: ${T.dark.accent}; color: ${T.dark.bg1}; }

.scr-check { width: 20px; height: 20px; accent-color: ${T.accent}; flex-shrink: 0; }
.scr-check:focus-visible { outline: 2px solid ${T.accent}; outline-offset: 2px; }

.scr-card { padding: 36px 36px 40px; }

.scr-green {
  display: grid; grid-template-columns: minmax(0, 1fr) 252px; gap: 16px;
  margin: 24px 0 20px; text-align: left;
}
@media (max-width: 700px) { .scr-green { grid-template-columns: 1fr; } }

details > summary::-webkit-details-marker { display: none; }
details > summary:hover { color: ${T.text}; }

.rail::-webkit-scrollbar { display: none; }

@media (max-width: 900px) {
  .rail { display: none !important; }
  .scr-body { flex-direction: column !important; }
  .scr-shell.coding-open .scr-stage { flex: 0 0 auto !important; padding: 8px 0 !important; }
  .scr-shell.coding-open .scr-codepanel { width: 100% !important; flex: 1 1 auto !important; transform: none !important; }
  .scr-shell.coding-open .scr-pip { display: none !important; }
}
@media (max-width: 640px) {
  .scr-card { padding: 24px; }
  .scr-role { display: none !important; }
  .scr-pip { width: 96px !important; height: 72px !important; right: 12px !important; left: auto !important; bottom: 12px !important; }
}
`;

export default function ScreenPage() {
  return (
    <Suspense fallback={<Shell><Loading /></Shell>}>
      <ScreenInner />
    </Suspense>
  );
}

function ScreenInner() {
  const params = useSearchParams();
  const token = params.get("token") || "";

  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState("");
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [info, setInfo] = useState<VerifyOut | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [speaking, setSpeaking] = useState(false);
  const [micLive, setMicLive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [identity, setIdentity] = useState<"pending" | "checking" | "verified" | "mismatch" | "skipped" | "baseline">("pending");
  const [elapsed, setElapsed] = useState(0);
  const [countdown, setCountdown] = useState("");
  const [canJoin, setCanJoin] = useState(true);
  const [doneMsg, setDoneMsg] = useState("");
  const [tabWarnings, setTabWarnings] = useState<number | null>(null); // warnings left
  // busy flags for the primary actions (spinner-in-button)
  const [consentBusy, setConsentBusy] = useState(false);
  const [idBusy, setIdBusy] = useState(false);
  const [joinBusy, setJoinBusy] = useState(false);
  // coding stage
  const [challenge, setChallenge] = useState<{
    prompt: string; languages: string[]; starter_code: string;
    index?: number; total?: number; kind?: string; difficulty?: string;
    sample_tests?: string[]; hint_available?: boolean;
  } | null>(null);
  const [codeLang, setCodeLang] = useState("python");
  const [code, setCode] = useState("");
  const [runOut, setRunOut] = useState<{
    stdout: string; stderr: string; exit_code: number; duration_ms: number;
    tests?: { name: string; passed: boolean }[];
  } | null>(null);
  const [running, setRunning] = useState(false);
  const [submittingCode, setSubmittingCode] = useState(false);
  const telRef = useRef({ keystrokes: 0, paste_events: 0, pasted_chars: 0, started_at: 0, tab_switches: 0 });

  // mic + camera are hard requirements — no text fallback (proof coverage
  // must be unbroken from consent to submit)
  const [deviceError, setDeviceError] = useState<string | null>(null);

  // green room (lobby): ONE shared camera+mic stream powers the live preview,
  // the mic meter and the identity photo — no second permission prompt
  const [camOn, setCamOn] = useState(false);
  const [preMicBars, setPreMicBars] = useState(0);      // 0..5 live level
  const [preMicOk, setPreMicOk] = useState(false);
  // Phones and tablets: the browser often hands us a working-but-silent mic
  // track (field report, 2026-11-16). Warn before they join; a laptop/PC is the ask.
  const [onMobile, setOnMobile] = useState(false);
  useEffect(() => {
    const ua = navigator.userAgent || "";
    const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1; // iPadOS reports as a Mac
    setOnMobile(/Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(ua) || touchMac);
  }, []);
  const [preSpkOk, setPreSpkOk] = useState(false);
  const [prePingMs, setPrePingMs] = useState<number | null>(null);
  const preStreamRef = useRef<MediaStream | null>(null);
  const preCtxRef = useRef<AudioContext | null>(null);
  const preTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lobbyVideoRef = useRef<HTMLVideoElement | null>(null);

  // interview progress + current question (from server events)
  const [progress, setProgress] = useState<{ answered: number; total: number | null } | null>(null);
  const [questionText, setQuestionText] = useState("");
  const newQuestionRef = useRef(false); // next assistant burst starts a new question

  // break (one per interview)
  const [onBreak, setOnBreak] = useState(false);
  const [breakUsed, setBreakUsed] = useState(false);
  const [breakElapsed, setBreakElapsed] = useState(0);

  // WS auto-reconnect
  const [reconnecting, setReconnecting] = useState(false);
  const intentionalCloseRef = useRef(false);
  const reconnectAttemptRef = useRef(0);

  // coding extras
  const [hintText, setHintText] = useState<string | null>(null);
  const [hintBusy, setHintBusy] = useState(false);
  // per-answer pace: starts when the candidate starts speaking; advisory only
  const [answerSecs, setAnswerSecs] = useState<number | null>(null);
  const answerT0Ref = useRef<number | null>(null);
  const lastQuestionRef = useRef("");
  const SUGGESTED_ANSWER_SEC = 120;
  const lastCodeRef = useRef("");

  // exit survey (done phase)
  const [surveyRating, setSurveyRating] = useState(0);
  const [surveyComment, setSurveyComment] = useState("");
  const [surveyState, setSurveyState] = useState<"idle" | "sending" | "done">("idle");

  // accommodations text mode
  const [textTurn, setTextTurn] = useState<{ seq: number; question_text: string } | null>(null);
  const [textAnswer, setTextAnswer] = useState("");
  const [textBusy, setTextBusy] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  // Recording mix: the interviewer's speech is decoded into WebAudio and never
  // touches the camera/mic MediaStream, so a plain recording of that stream
  // has only the candidate's voice. Both voices are routed into this
  // destination and THAT track is what gets recorded.
  const mixDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const playTimeRef = useRef(0);
  const mediaRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunkSeqRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const startedAtRef = useRef(0);
  const pendingFlagsRef = useRef<string[]>([]);
  const phaseRef = useRef<Phase>("loading");
  phaseRef.current = phase;
  const mutedRef = useRef(false);
  const micLevelRef = useRef(0);   // candidate voice amplitude (0..1)
  const aiLevelRef = useRef(0);    // interviewer voice amplitude (0..1)
  const speakingRef = useRef(false);          // half-duplex: gate mic while AI talks
  const speakingUntilRef = useRef(0);
  const lastFlagAtRef = useRef<Record<string, number>>({});
  const keyBurstRef = useRef<number[]>([]);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const toastIdRef = useRef(0);

  const notify = (m: string, severity: ToastSeverity = "info") => {
    const id = ++toastIdRef.current;
    setToasts((q) => [...q.slice(-2), { id, msg: m, severity }]); // queue of ≤3
    setTimeout(() => setToasts((q) => q.filter((t) => t.id !== id)),
      severity === "danger" ? 8000 : 4000);
  };

  // ---------- boot ----------
  useEffect(() => {
    if (!token) { setError("This link is missing its token."); setPhase("error"); return; }
    fetch(`${BASE}/screen/verify?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json()).detail || "This link is invalid");
        return r.json() as Promise<VerifyOut>;
      })
      .then((v) => {
        setInfo(v); setCanJoin(v.can_join);
        setProgress({ answered: 0, total: null });
        if (v.identity_status) setIdentity(v.identity_status === "verified" ? "verified"
          : v.identity_status === "mismatch" ? "mismatch" : "baseline");
        setPhase(v.already_consented ? "lobby" : "consent");
      })
      .catch((e) => { setError(e.message); setPhase("error"); });
  }, [token]);

  // countdown for scheduled sessions
  useEffect(() => {
    if (!info?.scheduled_at) return;
    const at = new Date(info.scheduled_at).getTime();
    const tick = () => {
      const opens = at - 10 * 60_000;
      const d = at - Date.now();
      setCanJoin(Date.now() >= opens || info.can_join);
      if (d <= 0) { setCountdown(""); return; }
      const h = Math.floor(d / 3_600_000), m = Math.floor((d % 3_600_000) / 60_000), s = Math.floor((d % 60_000) / 1000);
      setCountdown(h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [info]);

  // call timer
  useEffect(() => {
    if (phase !== "call" && phase !== "coding" && phase !== "text") return;
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000)), 1000);
    return () => clearInterval(id);
  }, [phase]);

  // break timer — auto-resume at the 2-minute cap
  useEffect(() => {
    if (!onBreak) return;
    const startedAt = Date.now();
    const id = setInterval(() => {
      const s = Math.floor((Date.now() - startedAt) / 1000);
      setBreakElapsed(s);
      if (s >= 120) endBreak();
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onBreak]);

  // preflight streams never outlive the page
  useEffect(() => () => stopPreflight(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // connection check runs itself the moment the green room opens
  useEffect(() => {
    if (phase !== "lobby") return;
    const t0 = performance.now();
    fetch(`${BASE}/screen/verify?token=${encodeURIComponent(token)}`)
      .then(() => setPrePingMs(Math.round(performance.now() - t0)))
      .catch(() => setPrePingMs(-1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // answer-pace clock: a new question resets it; it starts only when the
  // candidate's voice actually registers, and it enforces nothing.
  useEffect(() => {
    if (phase !== "call") return;
    const id = setInterval(() => {
      if (questionText !== lastQuestionRef.current) {
        lastQuestionRef.current = questionText;
        answerT0Ref.current = null;
        setAnswerSecs(null);
        return;
      }
      if (answerT0Ref.current == null) {
        if (!mutedRef.current && micLevelRef.current > 0.08 && !speakingRef.current) {
          answerT0Ref.current = Date.now();
          setAnswerSecs(0);
        }
      } else {
        setAnswerSecs(Math.floor((Date.now() - answerT0Ref.current) / 1000));
      }
    }, 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, questionText]);

  // transcript rail follows the conversation
  useEffect(() => {
    const el = transcriptRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [captions, phase]);

  // integrity signals
  useEffect(() => {
    if (phase !== "call" && phase !== "coding" && phase !== "text") return;
    let lastBlurAt = 0;
    const tabAway = () => {
      const now = Date.now();
      if (now - lastBlurAt < 1500) return; // blur + visibilitychange fire together
      lastBlurAt = now;
      sendFlag("tab_blur");
    };
    const onBlur = () => tabAway();
    const onVis = () => { if (document.visibilityState === "hidden") tabAway(); };
    const onPaste = () => sendFlag("paste");
    // typing during the voice interview is a cheating signal (the coding round
    // is the only phase where typing is expected)
    const onKey = () => {
      if (phaseRef.current !== "call") return;
      const now = Date.now();
      keyBurstRef.current = [...keyBurstRef.current.filter((t) => now - t < 5000), now];
      if (keyBurstRef.current.length >= 8) { keyBurstRef.current = []; sendFlag("typing"); }
    };
    const onFs = () => {
      if (!document.fullscreenElement && phaseRef.current !== "done" && phaseRef.current !== "terminated") {
        sendFlag("fullscreen_exit");
        notify("Please stay in fullscreen — leaving it is noted in the report.", "warning");
      }
    };
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // periodic proof snapshots while on the call or coding round — a single
  // frame every 20s misses transient glances, so sample tighter on the call
  useEffect(() => {
    if (phase !== "call" && phase !== "coding") return;
    const every = phase === "coding" ? 15_000 : 12_000;
    const id = setInterval(() => captureSnapshot("periodic"), every);
    const first = setTimeout(() => captureSnapshot("periodic"), 8_000);
    return () => { clearInterval(id); clearTimeout(first); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const FLAG_WARNINGS: Record<string, string> = {
    paste: "Pasting was detected — please answer in your own words. This is noted.",
    typing: "Typing was detected during the voice interview — this is noted in the report.",
    keyboard_sounds: "Keyboard sounds were detected — please answer without looking things up.",
  };

  function sendFlag(name: string) {
    const now = Date.now();
    // tab_blur is never throttled — every switch counts toward the limit
    if (name !== "tab_blur") {
      if (now - (lastFlagAtRef.current[name] || 0) < 20000) return;
      lastFlagAtRef.current[name] = now;
    }
    if (name === "tab_blur" && phaseRef.current === "coding") telRef.current.tab_switches++;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "flag", name }));
    } else if (phaseRef.current === "coding" || phaseRef.current === "text") {
      // REST path also enforces the tab-switch limit
      fetch(`${BASE}/screen/flag`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name }),
      }).then(async (r) => {
        if (!r.ok) return;
        const j = await r.json();
        if (j.terminated) { teardown(); setDoneMsg(j.message); setPhase("terminated"); }
        else if (name === "tab_blur" && j.warnings_left != null) warnTab(j.warnings_left);
      }).catch(() => {});
    } else pendingFlagsRef.current.push(name);
    if (FLAG_WARNINGS[name]) notify(FLAG_WARNINGS[name], "warning");
    captureSnapshot(name); // attach photo proof to the moment
  }

  function warnTab(left: number) {
    setTabWarnings(left);
    if (left > 0) {
      notify(`Stay on this tab. ${left} warning${left === 1 ? "" : "s"} left before the interview ends.`, "warning");
    } else {
      notify("One more tab switch will end the interview.", "danger");
    }
  }

  async function captureSnapshot(reason: string) {
    const vid = videoRef.current;
    if (!vid || !vid.videoWidth) return;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 480; canvas.height = Math.round(480 * vid.videoHeight / vid.videoWidth);
      canvas.getContext("2d")!.drawImage(vid, 0, 0, canvas.width, canvas.height);
      const b64 = canvas.toDataURL("image/jpeg", 0.6);
      const r = await fetch(`${BASE}/screen/snapshot`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, image_b64: b64, reason }),
      });
      if (r.ok) {
        const j = await r.json();
        if (j.flags?.includes("multi_person"))
          notify("Another person is visible on camera — this is noted in the report.", "warning");
        if (j.flags?.includes("person_swap"))
          notify("The person on camera doesn't match your check-in photo — noted in the report.", "warning");
        if (j.flags?.includes("phone_detected"))
          notify("A phone appears to be in use — this is noted in the report.", "warning");
        // NO gaze_away warning. The detector fires on nearly every candidate
        // (a 5/5 interview logged 40 of them) — thinking, glancing at notes and
        // ordinary eye movement all trip it, so telling the candidate they are
        // "not looking at the screen" is usually wrong and always unpleasant.
        // Akash Mishra, 16 Sep: "I was looking directly at the camera, but the
        // AI repeatedly said that I was not looking at the camera." The flag is
        // still recorded for the report; it is just never said to their face.
        if (j.flags?.includes("face_obscured"))
          notify("Please keep your face fully visible — covering it is noted in the report.", "warning");
      }
    } catch { /* evidence capture must never break the call */ }
  }

  async function captureIdentity() {
    const vid = lobbyVideoRef.current;
    if (!vid || !vid.videoWidth) return;
    setIdBusy(true);
    const canvas = document.createElement("canvas");
    canvas.width = 480; canvas.height = Math.round(480 * vid.videoHeight / vid.videoWidth);
    canvas.getContext("2d")!.drawImage(vid, 0, 0, canvas.width, canvas.height);
    const b64 = canvas.toDataURL("image/jpeg", 0.75);
    try {
      const r = await fetch(`${BASE}/screen/identity`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, image_b64: b64 }),
      });
      if (!r.ok) throw new Error((await r.json()).detail || "Check failed");
      const j = await r.json();
      // the stream stays live — it keeps powering the preview until Join
      if (j.status === "verified") { setIdentity("verified"); notify("Identity verified"); }
      else if (j.status === "mismatch") {
        setIdentity("mismatch");
        notify("We couldn't match you to the photo on file. You can still continue — the recruiter will review this.", "warning");
      } else { setIdentity("baseline"); notify("Photo saved for this interview"); }
    } catch (e) { notify((e as Error).message, "danger"); }
    finally { setIdBusy(false); }
  }

  async function acceptConsent() {
    setConsentBusy(true);
    try {
      const r = await fetch(`${BASE}/screen/consent`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, consent_text_version: info!.consent_text_version }),
      });
      if (!r.ok) throw new Error((await r.json()).detail || "Something went wrong");
      setPhase("lobby");
    } catch (e) { notify((e as Error).message, "danger"); }
    finally { setConsentBusy(false); }
  }

  // ---------- green room (lobby) ----------
  function stopPreflight() {
    if (preTimerRef.current) { clearInterval(preTimerRef.current); preTimerRef.current = null; }
    preStreamRef.current?.getTracks().forEach((t) => t.stop());
    preStreamRef.current = null;
    preCtxRef.current?.close().catch(() => {});
    preCtxRef.current = null;
    setCamOn(false);
    setPreMicBars(0);
  }

  /** One permission prompt: camera preview + live mic meter from one stream. */
  async function enableDevices() {
    if (camOn) return;
    setDeviceError(null);
    try {
      const st = await navigator.mediaDevices.getUserMedia({
        audio: true, video: { width: 640, facingMode: "user" },
      });
      preStreamRef.current = st;
      setCamOn(true);
      setTimeout(() => { if (lobbyVideoRef.current) lobbyVideoRef.current.srcObject = st; }, 50);
      const ctx = new AudioContext();
      preCtxRef.current = ctx;
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(st).connect(an);
      const buf = new Float32Array(an.fftSize);
      preTimerRef.current = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        setPreMicBars(Math.max(0, Math.min(5, Math.round(rms * 45))));
        if (rms > 0.04) setPreMicOk(true);
      }, 120);
    } catch {
      setDeviceError(
        "Camera and microphone access is required for this interview. Allow"
        + " both in your browser (check the address-bar permission icon) and try again."
      );
    }
  }

  function playTestTone() {
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      osc.frequency.value = 440;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.4);
      osc.onended = () => { ctx.close().catch(() => {}); };
      setPreSpkOk(true);
    } catch { /* no audio output — nothing to do */ }
  }

  // ---------- break (one per interview) ----------
  function startBreak() {
    if (breakUsed) return;
    setBreakUsed(true);
    setBreakElapsed(0);
    setOnBreak(true);
    mutedRef.current = true;
    setMuted(true);
  }

  function endBreak() {
    setOnBreak(false);
    setBreakElapsed(0);
    mutedRef.current = false;
    setMuted(false);
  }

  // ---------- exit survey ----------
  async function submitSurvey() {
    if (!surveyRating || surveyState !== "idle") return;
    setSurveyState("sending");
    try {
      await fetch(`${BASE}/screen/survey`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, rating: surveyRating,
          ...(surveyComment.trim() ? { comment: surveyComment.trim() } : {}) }),
      });
    } catch { /* skip silently */ }
    setSurveyState("done");
  }

  // ---------- accommodations text mode ----------
  async function startTextMode() {
    setTextBusy(true);
    stopPreflight();
    try {
      const r = await fetch(`${BASE}/screen/text/start`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!r.ok) throw new Error((await r.json()).detail || "Text mode is not available");
      const j = await r.json();
      setTextTurn(j.turn);
      setTextAnswer("");
      startedAtRef.current = Date.now();
      setPhase("text");
    } catch (e) { notify((e as Error).message, "danger"); }
    finally { setTextBusy(false); }
  }

  async function submitTextAnswer() {
    if (!textTurn || !textAnswer.trim() || textBusy) return;
    setTextBusy(true);
    try {
      const r = await fetch(`${BASE}/screen/text/answer`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, seq: textTurn.seq, answer_text: textAnswer.trim() }),
      });
      if (!r.ok) throw new Error((await r.json()).detail || "Something went wrong");
      const j = await r.json();
      if (!j.done && j.turn) { setTextTurn(j.turn); setTextAnswer(""); return; }
      if (j.done && j.coding_pending) { await startCoding(); return; }
      setDoneMsg(j.closing_message || "");
      setPhase("done");
    } catch (e) { notify((e as Error).message, "danger"); }
    finally { setTextBusy(false); }
  }

  // ---------- start ----------
  async function join() {
    stopPreflight();
    intentionalCloseRef.current = false;
    reconnectAttemptRef.current = 0;
    setJoinBusy(true);
    // enterprise proctor posture: fullscreen for the whole interview, and
    // note extended-display setups (a second screen is where answers live)
    try {
      const scr = screen as Screen & { isExtended?: boolean };
      if (scr.isExtended) sendFlag("second_display");
    } catch { /* API not available — fine */ }
    try { await document.documentElement.requestFullscreen?.(); } catch { /* denied — flagged via exit events */ }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: 16000, echoCancellation: true, noiseSuppression: true },
        video: { width: 640, height: 480, facingMode: "user" },
      });
      mediaRef.current = stream;
      ensurePlayback(stream);          // playback + recording mix graph, once per interview
      startVideoRecording(stream);
      await startVoice(stream);
    } catch {
      setJoinBusy(false);
      setDeviceError(
        "A microphone and camera are required for this interview. Allow both"
        + " in your browser and press Join again."
      );
    }
  }

  /** One 24 kHz playback context for the whole interview (survives WS
   *  reconnects). Interviewer audio -> speakers AND the recording mix; the
   *  mic -> the recording mix only (the candidate hears themselves live). */
  function ensurePlayback(stream: MediaStream) {
    if (playCtxRef.current && playCtxRef.current.state !== "closed") return;
    const ctx = new AudioContext({ sampleRate: 24000 });
    playCtxRef.current = ctx;
    playTimeRef.current = ctx.currentTime;
    ctx.resume().catch(() => {});
    try {
      const dest = ctx.createMediaStreamDestination();
      ctx.createMediaStreamSource(stream).connect(dest);
      mixDestRef.current = dest;
    } catch { mixDestRef.current = null; /* recording falls back to mic-only */ }
  }

  function startVideoRecording(stream: MediaStream) {
    try {
      // camera video + the MIXED audio track (both voices) — not the raw mic
      const mixed = mixDestRef.current?.stream.getAudioTracks()[0];
      const recStream = mixed
        ? new MediaStream([...stream.getVideoTracks(), mixed])
        : stream;
      const rec = new MediaRecorder(recStream, { mimeType: "video/webm;codecs=vp8,opus", videoBitsPerSecond: 400_000 });
      recorderRef.current = rec;
      rec.ondataavailable = async (ev) => {
        if (!ev.data.size) return;
        const seq = chunkSeqRef.current++;
        try {
          const pres = await fetch(`${BASE}/screen/media/presign`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token, kind: "video", chunk_seq: seq,
              offset_sec: (Date.now() - startedAtRef.current) / 1000 }),
          });
          if (!pres.ok) return;
          const { upload_url, headers } = await pres.json();
          await fetch(upload_url, { method: "PUT", headers, body: ev.data });
        } catch { /* never break the interview for recording */ }
      };
      rec.start(15000);
    } catch { /* unsupported — fine */ }
  }

  async function startVoice(stream: MediaStream) {
    if (!startedAtRef.current) startedAtRef.current = Date.now(); // stable across reconnects
    const ws = new WebSocket(`${WS_BASE}/screen/live?token=${encodeURIComponent(token)}`);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.onopen = async () => {
      reconnectAttemptRef.current = 0;
      setReconnecting(false);
      setJoinBusy(false);
      setPhase("call");
      // attach self-video once the <video> exists
      setTimeout(() => { if (videoRef.current) videoRef.current.srcObject = stream; }, 50);
      pendingFlagsRef.current.splice(0).forEach(sendFlag);

      const ctx = new AudioContext({ sampleRate: 16000 });
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);

      // Half-duplex gate + mute, shared by both capture paths: while the
      // interviewer is speaking (or the candidate muted), stream silence so
      // echo can't trigger barge-in and Sonic's audio clock stays fed.
      const shipPcm = (buf: ArrayBuffer) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const gated = mutedRef.current ||
          (speakingRef.current || Date.now() < speakingUntilRef.current);
        if (gated) {
          micLevelRef.current *= 0.7;
          ws.send(new ArrayBuffer(buf.byteLength));
          return;
        }
        // live mic amplitude for the visualizer — the candidate SEES the
        // system hearing them
        const pcm = new Int16Array(buf);
        let sum = 0;
        for (let i = 0; i < pcm.length; i += 4) sum += (pcm[i] / 32768) ** 2;
        const rms = Math.sqrt(sum / (pcm.length / 4));
        micLevelRef.current = Math.max(micLevelRef.current * 0.82, Math.min(1, rms * 5.5));
        ws.send(buf);
      };

      let workletOk = false;
      try {
        // Same-origin static file — never a blob: URL (prod CSPs reject those,
        // which surfaced as "Unable to load a worklet's module").
        await ctx.audioWorklet.addModule("/pcm-worklet.js");
        const node = new AudioWorkletNode(ctx, "pcm-sender");
        node.port.onmessage = (ev) => shipPcm(ev.data as ArrayBuffer);
        src.connect(node);
        workletOk = true;
      } catch { /* fall through to ScriptProcessor */ }

      if (!workletOk) {
        // Deprecated but universally supported fallback (old Safari, exotic CSPs).
        const proc = ctx.createScriptProcessor(4096, 1, 1);
        proc.onaudioprocess = (ev) => {
          const ch = ev.inputBuffer.getChannelData(0);
          const out = new Int16Array(ch.length);
          for (let i = 0; i < ch.length; i++) {
            const v = Math.max(-1, Math.min(1, ch[i]));
            out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
          }
          shipPcm(out.buffer);
        };
        src.connect(proc);
        proc.connect(ctx.destination); // required for onaudioprocess to fire
      }

      setMicLive(true);

      // keyboard-sound detector: sharp wideband transients while the candidate
      // isn't speaking read as keystrokes. Heuristic — a signal, not a verdict.
      try {
        const an = ctx.createAnalyser();
        an.fftSize = 1024;
        src.connect(an);
        const buf = new Float32Array(an.fftSize);
        let prevRms = 0, clicks: number[] = [];
        const timer = setInterval(() => {
          // The mic hears the interviewer through the speakers — speech
          // transients read as clicks. Only listen while the room is quiet.
          if (speakingRef.current || Date.now() < speakingUntilRef.current + 800) {
            prevRms = 0.02; // poison the silence precondition briefly
            return;
          }
          an.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);
          // click = sharp jump from true silence; stricter than before to kill
          // false positives from ambient noise
          if (prevRms < 0.01 && rms > 0.07) {
            const now = Date.now();
            clicks = [...clicks.filter((t) => now - t < 6000), now];
            if (clicks.length >= 6) { clicks = []; sendFlag("keyboard_sounds"); }
          }
          prevRms = rms;
        }, 60);
        ws.addEventListener("close", () => clearInterval(timer));
      } catch { /* analyser is best-effort */ }

      ensurePlayback(stream);   // no-op when the interview-long graph already exists
      if (playCtxRef.current) playTimeRef.current = playCtxRef.current.currentTime;
      ws.send(JSON.stringify({ type: "ready" }));
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") {
        const j = JSON.parse(ev.data);
        if (j.type === "transcript") {
          setCaptions((c) => [...c.slice(-60), { role: j.role, text: j.text }]);
          // current-question buffer: assistant bursts accumulate; the first
          // assistant burst after the candidate spoke starts a new question
          if (j.role === "assistant") {
            if (newQuestionRef.current) { newQuestionRef.current = false; setQuestionText(j.text); }
            else setQuestionText((q) => (q ? `${q} ${j.text}` : j.text));
          } else {
            newQuestionRef.current = true;
          }
        } else if (j.type === "progress") {
          setProgress({ answered: j.answered, total: j.total });
        } else if (j.type === "interrupted") {
          if (playCtxRef.current) playTimeRef.current = playCtxRef.current.currentTime;
          setSpeaking(false);
          speakingRef.current = false;
          speakingUntilRef.current = 0;
        } else if (j.type === "tab_warning") {
          warnTab(j.left);
        } else if (j.type === "terminated") {
          setDoneMsg(j.message || "The interview has ended.");
          teardown(); setPhase("terminated");
        } else if (j.type === "done") {
          if (phaseRef.current === "terminated") return;
          setDoneMsg(j.message || "");
          if (j.coding_pending) { teardownAudio(); startCoding(); }
          else { teardown(); setPhase("done"); }
        } else if (j.type === "error") {
          teardown();
          setJoinBusy(false);
          // A server-side fault is not the candidate's mic: 2026-09-07 every
          // interview for 17 hours died on our credentials and the lobby told
          // candidates to check their microphone. Say whose fault it is.
          setDeviceError(
            j.code === "interviewer_unavailable"
              ? "Our interviewer couldn't connect — this is on our side, not your mic or network. Wait a minute and press Join again; your time is not lost."
              : (j.message || "The voice connection dropped. Check your mic and press Join again."),
          );
          setPhase("lobby");
        }
      } else playPcm24(new Int16Array(ev.data));
    };
    ws.onclose = () => {
      if (phaseRef.current === "call") setSpeaking(false);
      // unexpected drop mid-call → auto-reconnect (server resumes the conversation)
      if (!intentionalCloseRef.current && phaseRef.current === "call") attemptReconnect();
    };
  }

  function attemptReconnect() {
    const attempt = reconnectAttemptRef.current;
    // 2s, 4s, 8s, then every 5s for ~3 minutes — long enough to ride out a
    // server restart (the API closes with 1012 and resumes on reconnect).
    if (attempt >= 40) {
      setReconnecting(false);
      teardown();
      setDeviceError("The voice connection dropped and could not be restored. Press Join to continue your interview.");
      setPhase("lobby");
      return;
    }
    reconnectAttemptRef.current = attempt + 1;
    setReconnecting(true);
    setTimeout(async () => {
      if (intentionalCloseRef.current || phaseRef.current !== "call") return;
      // After a few misses, ask whether the interview is even still live
      // before retrying again — a session that has already been scored will
      // refuse every socket, and looping on 403 for minutes helps nobody.
      if (attempt >= 2 && attempt % 3 === 2) {
        try {
          const r = await fetch(`${BASE}/screen/verify?token=${encodeURIComponent(token)}`);
          if (r.status === 410 || r.status === 404) {
            intentionalCloseRef.current = true;
            setReconnecting(false);
            teardown();
            setDoneMsg("This interview has already been closed and recorded. Thank you — the team will be in touch.");
            setPhase("done");
            return;
          }
        } catch { /* network still down — keep retrying */ }
      }
      // fresh CAPTURE graph per connection; the playback/recording mix graph
      // lives for the whole interview so the recording keeps both voices
      audioCtxRef.current?.close().catch(() => {});
      const stream = mediaRef.current;
      if (stream && stream.getTracks()[0]?.readyState === "live") {
        try { await startVoice(stream); } catch { attemptReconnect(); }
      } else {
        await join(); // tracks died — full re-join (new devices + recorder)
        // join failed before opening a socket (e.g. devices gone) → keep retrying
        if (phaseRef.current === "call" && (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED)) {
          attemptReconnect();
        }
      }
    }, [2000, 4000, 8000][attempt] ?? 5000);
  }

  function playPcm24(pcm: Int16Array) {
    const ctx = playCtxRef.current;
    if (!ctx) return;
    {
      // envelope for the visualizer
      let sum = 0;
      for (let i = 0; i < pcm.length; i += 8) sum += (pcm[i] / 32768) ** 2;
      const rms = Math.sqrt(sum / (pcm.length / 8));
      aiLevelRef.current = Math.max(aiLevelRef.current * 0.85, Math.min(1, rms * 4.5));
    }
    const f32 = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) f32[i] = pcm[i] / 0x8000;
    const buf = ctx.createBuffer(1, f32.length, 24000);
    buf.getChannelData(0).set(f32);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);                       // speakers
    if (mixDestRef.current) src.connect(mixDestRef.current);   // recording
    const at = Math.max(ctx.currentTime, playTimeRef.current);
    src.start(at);
    playTimeRef.current = at + buf.duration;
    setSpeaking(true);
    speakingRef.current = true;
    // 350ms hangover after playback drains, so speaker tail can't re-trigger
    speakingUntilRef.current = Date.now() + (playTimeRef.current - ctx.currentTime) * 1000 + 350;
    src.onended = () => {
      if (ctx && playTimeRef.current - ctx.currentTime < 0.05) {
        setSpeaking(false);
        speakingRef.current = false;
      }
    };
  }

  function teardownAudio() {
    // voice channel down, camera stays live (coding round is still recorded
    // and snapshot-checked)
    intentionalCloseRef.current = true; // never auto-reconnect a deliberate close
    audioCtxRef.current?.close().catch(() => {});
    playCtxRef.current?.close().catch(() => {});
    wsRef.current?.close();
    setMicLive(false);
  }

  function teardown() {
    teardownAudio();
    recorderRef.current?.stop();
    mediaRef.current?.getTracks().forEach((t) => t.stop());
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }

  async function startCoding() {
    try {
      const r = await fetch(`${BASE}/screen/coding`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!r.ok) { setPhase("done"); return; }
      const j = await r.json();
      setChallenge(j);
      setCodeLang(j.languages[0] || "python");
      setCode(j.starter_code || "");
      lastCodeRef.current = j.starter_code || "";
      setHintText(null);
      telRef.current = { keystrokes: 0, paste_events: 0, pasted_chars: 0, started_at: Date.now(), tab_switches: 0 };
      setPhase("coding");
    } catch { setPhase("done"); }
  }

  async function requestHint() {
    if (hintBusy || !challenge?.hint_available) return;
    setHintBusy(true);
    try {
      const r = await fetch(`${BASE}/screen/coding/hint`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, code }),
      });
      if (!r.ok) throw new Error((await r.json()).detail || "Hint unavailable");
      const j = await r.json();
      setHintText(j.hint);
      setChallenge((c) => (c ? { ...c, hint_available: false } : c));
    } catch (e) { notify((e as Error).message, "danger"); }
    finally { setHintBusy(false); }
  }

  async function runCode() {
    if (running || !code.trim()) return;
    setRunning(true); setRunOut(null);
    try {
      const r = await fetch(`${BASE}/screen/run-code`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, language: codeLang, code }),
      });
      if (!r.ok) throw new Error((await r.json()).detail || "Run failed");
      setRunOut(await r.json());
    } catch (e) { notify((e as Error).message, "danger"); }
    finally { setRunning(false); }
  }

  async function submitCode(skip = false) {
    if (submittingCode) return;
    if (!skip && !code.trim()) return;
    setSubmittingCode(true);
    try {
      const t = telRef.current;
      const r = await fetch(`${BASE}/screen/coding/submit`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token, language: codeLang, code, skip,
          telemetry: {
            keystrokes: t.keystrokes, paste_events: t.paste_events, pasted_chars: t.pasted_chars,
            time_spent_sec: Math.round((Date.now() - t.started_at) / 1000),
            tab_switches: t.tab_switches,
          },
        }),
      });
      if (!r.ok) throw new Error((await r.json()).detail || "Submit failed");
      const j = await r.json();
      if (!j.done && j.next) {
        // next exercise: fresh editor, fresh telemetry window
        setChallenge(j.next);
        setCodeLang(j.next.languages[0] || "python");
        setCode(j.next.starter_code || "");
        lastCodeRef.current = j.next.starter_code || "";
        setHintText(null);
        setRunOut(null);
        telRef.current = { keystrokes: 0, paste_events: 0, pasted_chars: 0,
                           started_at: Date.now(), tab_switches: 0 };
        notify(`Exercise ${j.next.index + 1} of ${j.next.total}`);
        return;
      }
      setDoneMsg(j.closing_message); teardown(); setPhase("done");
    } catch (e) { notify((e as Error).message, "danger"); }
    finally { setSubmittingCode(false); }
  }

  function endCall() {
    intentionalCloseRef.current = true; // candidate ended it — no auto-reconnect
    wsRef.current?.send(JSON.stringify({ type: "end" }));
    // server replies "done"; hard-stop as a fallback
    setTimeout(() => { if (phaseRef.current === "call") { teardown(); setPhase("done"); } }, 6000);
  }

  const mmss = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  const lastCaption = captions.length ? captions[captions.length - 1] : null;

  // ================= render =================
  if (phase === "loading") return <Shell><Loading /></Shell>;

  if (phase === "error") return (
    <Shell>
      <GlassCard>
        <div style={{
          width: 64, height: 64, margin: "0 auto 18px", borderRadius: "50%",
          background: T.warningSoft, display: "grid", placeItems: "center",
        }}><I name="alert" size={28} color={T.warning} /></div>
        <h1 style={h1}>This link isn&apos;t available</h1>
        <p style={sub}>{error}</p>
        <p style={{ ...sub, fontSize: 14 }}>If you think this is a mistake, reply to your invite email.</p>
      </GlassCard>
    </Shell>
  );

  if (phase === "terminated") return (
    <Shell>
      <GlassCard>
        <div style={{
          width: 72, height: 72, margin: "0 auto 20px", borderRadius: "50%",
          background: T.danger, display: "grid", placeItems: "center",
          boxShadow: T.shadow.md,
        }}>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none">
            <path d="M6 6l12 12M18 6L6 18" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
        </div>
        <h1 style={h1}>Interview ended</h1>
        <p style={sub}>{doneMsg || "The interview was ended automatically due to repeated tab switching."}</p>
        <p style={{ ...sub, fontSize: 14, marginTop: 12 }}>
          What was completed has been recorded and will still be reviewed by the team,
          along with the reason the session ended.
        </p>
      </GlassCard>
    </Shell>
  );

  if (phase === "done") return (
    <Shell>
      <GlassCard wide>
        <Stepper current={3} />
        <div style={{
          width: 72, height: 72, margin: "0 auto 20px", borderRadius: "50%",
          background: T.success, display: "grid", placeItems: "center",
          boxShadow: T.shadow.md,
        }}>
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
            <path d="M4.5 12.5l5 5 10-11" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <h1 style={h1}>Thank you{info?.candidate_name ? `, ${info.candidate_name.split(" ")[0]}` : ""}.</h1>
        <p style={sub}>{doneMsg || "Your interview is complete. The team will review it and get back to you soon."}</p>
        {elapsed > 0 && (
          <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap", marginTop: 16 }}>
            {([
              ["clock", mmss],
              ...(progress ? [["check", `${progress.answered} answer${progress.answered === 1 ? "" : "s"} recorded`] as const] : []),
              ["file", "Transcript & recording saved"],
            ] as const).map(([ic, t]) => (
              <span key={t} style={{
                display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 500,
                color: T.textMuted, background: T.bg, border: `1px solid ${T.border}`,
                borderRadius: T.radius.pill, padding: "5px 13px", fontVariantNumeric: "tabular-nums",
              }}>
                <I name={ic} size={13} color={T.textMuted} />{t}
              </span>
            ))}
          </div>
        )}
        <p style={{ ...sub, fontSize: 14, marginTop: 16 }}>The team typically reviews within 2–3 business days.</p>
        <p style={{ ...sub, fontSize: 14, marginTop: 6 }}>You can close this window.</p>

        {/* exit survey — one rating, optional note */}
        <div style={{ marginTop: 26, paddingTop: 22, borderTop: `1px solid ${T.border}` }}>
          {surveyState === "done" ? (
            <p style={{ ...sub, fontSize: 14 }}>Thanks for the feedback.</p>
          ) : (
            <>
              <p style={{ ...sub, fontSize: 14, marginBottom: 10 }}>How was your interview experience?</p>
              <div style={{ display: "flex", justifyContent: "center", gap: 6, marginBottom: 14 }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} onClick={() => setSurveyRating(n)}
                          aria-label={`${n} star${n === 1 ? "" : "s"}`}
                          style={{ background: "none", border: "none", cursor: "pointer", padding: 2, lineHeight: 0 }}>
                    <svg width="26" height="26" viewBox="0 0 24 24"
                         fill={n <= surveyRating ? T.warning : "none"}
                         stroke={n <= surveyRating ? T.warning : T.textFaint}
                         strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26" />
                    </svg>
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                <input value={surveyComment} onChange={(e) => setSurveyComment(e.target.value)}
                       placeholder="Anything to add? (optional)" maxLength={300}
                       style={{ flex: "1 1 200px", maxWidth: 280, height: 40, borderRadius: T.radius.md,
                                border: `1px solid ${T.border}`, outline: "none", padding: "0 14px",
                                fontSize: 14, color: T.text, background: T.surface, fontFamily: FONT }} />
                <button className="scr-btn" onClick={submitSurvey}
                        disabled={!surveyRating || surveyState === "sending"}
                        style={{ height: 40, padding: "0 22px", fontSize: 14 }}>
                  {surveyState === "sending" ? "Sending…" : "Submit"}
                </button>
              </div>
            </>
          )}
        </div>
      </GlassCard>
    </Shell>
  );

  if (phase === "consent") return (
    <Shell>
      <GlassCard wide>
        <Stepper current={0} />
        <p style={eyebrow}>{(info?.mode === "practice" ? "PRACTICE CALL" : (info?.role_title || "SCREENING INTERVIEW")).toUpperCase()}</p>
        <h1 style={h1}>Hi {info?.candidate_name?.split(" ")[0] || "there"}.</h1>
        {info?.mode === "practice" ? (
          <p style={sub}>
            You&apos;re about to practise your call{info?.role_title ? <> for <b style={{ color: T.text }}>{info.role_title}</b></> : null}.
            The AI plays the person you&apos;re calling — speak exactly as you would on a real call.
            <b style={{ color: T.text }}> They pick up first;</b> then it&apos;s your call.
          </p>
        ) : (
          <p style={sub}>
            You&apos;re about to speak with an AI interviewer
            {info?.role_title ? <> about the <b style={{ color: T.text }}>{info.role_title}</b> role</> : null}.
            Answer as you would in any interview — a human reviews everything.
          </p>
        )}

        <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap", margin: "18px 0 4px" }}>
          {([
            ["clock", `Up to ${info?.max_duration_min || 45} min`],
            ["laptop", "Laptop or PC"], ["mic", "Voice"], ["video", "Camera on"],
          ] as const).map(([ic, t]) => (
            <span key={t} style={{
              display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 500,
              color: T.textMuted, background: T.bg, border: `1px solid ${T.border}`,
              borderRadius: T.radius.pill, padding: "5px 13px",
            }}>
              <I name={ic} size={13} color={T.textMuted} />{t}
            </span>
          ))}
        </div>

        <div style={{ textAlign: "left", margin: "20px 0 4px", display: "flex", flexDirection: "column", gap: 14 }}>
          {(info?.mode === "practice" ? [
            ["chat", "A real conversation",
             "They will listen, ask what this is about, and raise the doubts a real person raises. Handle them the way you would on the phone."],
            ["camera", "Recorded for your coach",
             "Audio and a transcript go to your coach, who goes through it with you afterwards. This is practice, not a test of you."],
            ["eye", "Make it real",
             "Stay on this tab and speak naturally. Get the facts right, make your asks, and end with a clear next step."],
          ] as const : [
            ["chat", "A real conversation",
             "The interviewer asks about your actual experience and adapts to your answers. There are no trick questions."],
            ["camera", "Recorded for human review",
             "Video, audio and a transcript go to the hiring team. The AI never makes the decision — people do."],
            ["eye", "Proctored session",
             "Stay on this tab, on camera, and answer in your own words. Integrity events are noted in the report."],
          ] as const).map(([ic, title, body]) => (
            <div key={title} style={{ display: "flex", gap: 13, alignItems: "flex-start" }}>
              <span style={{
                width: 34, height: 34, borderRadius: 10, flexShrink: 0, background: T.accentSoft,
                display: "grid", placeItems: "center", marginTop: 1,
              }}><I name={ic} size={16} color={T.accent} /></span>
              <span>
                <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: T.text }}>{title}</span>
                <span style={{ display: "block", fontSize: 13, lineHeight: 1.55, color: T.textMuted, marginTop: 2 }}>{body}</span>
              </span>
            </div>
          ))}
        </div>

        {/* the same checklist the invite email carries and the lobby enforces */}
        <div style={{ textAlign: "left", margin: "22px 0 4px", background: T.bg, border: `1px solid ${T.border}`,
                      borderRadius: T.radius.md, padding: "13px 16px" }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase",
                        color: T.textMuted, marginBottom: 8 }}>Before you join</div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6, color: T.textMuted,
                       display: "flex", flexDirection: "column", gap: 3 }}>
            <li>Join from a <b style={{ color: T.text }}>laptop or desktop</b> in <b style={{ color: T.text }}>Google Chrome</b> — not a phone or tablet.</li>
            <li>When the browser asks, <b style={{ color: T.text }}>allow the camera and microphone</b>.</li>
            <li>Sit in a quiet room. Earphones with a mic work best; a laptop mic is fine.</li>
            <li>On the next screen, say a few words and wait until <b style={{ color: T.text }}>Microphone shows &ldquo;Working&rdquo;</b> before you join.</li>
            <li>Keep about {info?.max_duration_min || 45} minutes free, stable internet, and stay on this tab until the {info?.mode === "practice" ? "call" : "interview"} ends.</li>
          </ul>
        </div>

        <details style={{ textAlign: "left", margin: "20px 0" }}>
          <summary style={{ fontSize: 13, fontWeight: 600, color: T.textMuted, cursor: "pointer",
                            listStyle: "none", display: "inline-flex", alignItems: "center", gap: 6 }}>
            <I name="file" size={13} color={T.textMuted} />Read the full recording &amp; evaluation notice
          </summary>
          <div style={{
            background: T.bg, borderRadius: T.radius.md, padding: "14px 18px",
            marginTop: 10, fontSize: 13, lineHeight: 1.65, color: T.textMuted,
            maxHeight: 180, overflowY: "auto",
          }}>
            {info?.consent_text}
          </div>
        </details>

        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", textAlign: "left",
                        fontSize: 14, color: T.text, cursor: "pointer", marginBottom: 22,
                        background: T.bg, border: `1px solid ${T.border}`,
                        borderRadius: T.radius.md, padding: "13px 16px" }}>
          <input type="checkbox" className="scr-check" checked={agreed}
                 onChange={(e) => setAgreed(e.target.checked)} style={{ marginTop: 1 }} />
          I understand and consent to the recording and AI-assisted evaluation described above.
        </label>
        <PillButton disabled={!agreed} loading={consentBusy} onClick={acceptConsent}>Continue</PillButton>
      </GlassCard>
      <Toasts items={toasts} />
    </Shell>
  );

  if (phase === "lobby") {
    const scheduled = info?.scheduled_at ? new Date(info.scheduled_at) : null;
    const waiting = scheduled && !canJoin;
    const identityDone = identity === "verified" || identity === "baseline"
      || identity === "mismatch" || identity === "skipped";
    return (
      <Shell>
        <GlassCard wide width={waiting ? 560 : 780}>
          <Stepper current={1} />
          <p style={eyebrow}>{(info?.mode === "practice" ? "PRACTICE CALL" : (info?.role_title || "SCREENING INTERVIEW")).toUpperCase()}</p>
          {waiting ? (
            <>
              <h1 style={h1}>See you soon.</h1>
              <p style={sub}>
                Your interview is scheduled for<br />
                <b style={{ color: T.text, fontSize: 18 }}>
                  {scheduled!.toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
                </b>
              </p>
              <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: "-0.02em", margin: "18px 0 6px", color: T.text,
                            fontVariantNumeric: "tabular-nums" }}>
                {countdown || "…"}
              </div>
              <p style={{ ...sub, fontSize: 14 }}>The room opens 10 minutes before your slot.</p>
            </>
          ) : (
            <>
              <h1 style={h1}>Set up, then join.</h1>
              <p style={sub}>
                Find a quiet, well-lit spot. Enable your camera and microphone, say a few
                words so the mic check reads &ldquo;Working&rdquo;, take your check-in photo,
                and you&apos;re ready to go.
              </p>
              {onMobile && (
                <div role="alert" style={{
                  margin: "0 auto 16px", maxWidth: 520, fontSize: 13, lineHeight: 1.5, textAlign: "left",
                  color: T.text, background: T.warningSoft, border: `1px solid ${T.warning}`,
                  borderRadius: T.radius.md, padding: "11px 14px", display: "flex", gap: 10, alignItems: "flex-start",
                }}>
                  <I name="alert" size={16} color={T.warning} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>
                    <b>Please join from a laptop or desktop in Google Chrome.</b> On a phone or tablet the
                    microphone is often captured as silence and the {info?.mode === "practice" ? "call" : "interview"} records
                    nothing. Open the link from your invite email on a computer instead.
                  </span>
                </div>
              )}

              <div className="scr-green">
                {/* live preview — the same stream later powers the call */}
                <div style={{
                  position: "relative", aspectRatio: "4 / 3", borderRadius: T.radius.md + 2,
                  background: `linear-gradient(180deg, ${T.dark.bg1} 0%, ${T.dark.bg0} 100%)`,
                  overflow: "hidden", border: `1px solid ${T.border}`,
                }}>
                  <video ref={lobbyVideoRef} autoPlay muted playsInline style={{
                    position: "absolute", inset: 0, width: "100%", height: "100%",
                    objectFit: "cover", transform: "scaleX(-1)",
                    display: camOn ? "block" : "none",
                  }} />
                  {!camOn && (
                    <div style={{
                      position: "absolute", inset: 0, display: "flex", flexDirection: "column",
                      alignItems: "center", justifyContent: "center", gap: 14,
                    }}>
                      <span style={{
                        width: 52, height: 52, borderRadius: "50%", background: "rgba(255,255,255,.07)",
                        display: "grid", placeItems: "center",
                      }}><I name="camera" size={22} color={T.dark.textMuted} /></span>
                      <span style={{ fontSize: 13, color: T.dark.textMuted }}>Your camera is off</span>
                      <button className="scr-btn" style={{ height: 40, padding: "0 22px", fontSize: 14 }}
                              onClick={enableDevices}>
                        Enable camera &amp; mic
                      </button>
                    </div>
                  )}
                  {camOn && (
                    <div aria-label="microphone level" style={{
                      position: "absolute", left: 12, bottom: 12, display: "inline-flex",
                      alignItems: "flex-end", gap: 2, height: 18, padding: "5px 9px",
                      background: "rgba(9,9,11,.62)", borderRadius: T.radius.pill,
                      backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)", boxSizing: "content-box",
                    }}>
                      <I name="mic" size={11} color={preMicBars > 0 ? "#4ade80" : T.dark.textMuted}
                         style={{ marginRight: 3, alignSelf: "center" }} />
                      {[1, 2, 3, 4, 5].map((n) => (
                        <span key={n} style={{
                          width: 3.5, borderRadius: 2, height: 4 + n * 2.6,
                          background: preMicBars >= n ? "#4ade80" : "rgba(255,255,255,.22)",
                          transition: "background .1s",
                        }} />
                      ))}
                    </div>
                  )}
                  {camOn && identity === "pending" && (
                    <div style={{
                      position: "absolute", left: 0, right: 0, bottom: 12,
                      display: "flex", justifyContent: "center",
                    }}>
                      <button className="scr-btn" style={{ height: 40, padding: "0 20px", fontSize: 14 }}
                              disabled={idBusy} onClick={captureIdentity}>
                        {idBusy ? "Checking…" : "Take check-in photo"}
                      </button>
                    </div>
                  )}
                </div>

                {/* setup checklist */}
                <div style={{
                  border: `1px solid ${T.border}`, borderRadius: T.radius.md + 2,
                  padding: "6px 16px", display: "flex", flexDirection: "column",
                  justifyContent: "center",
                }}>
                  <CheckRow icon="video" label="Camera"
                    tone={camOn ? "ok" : "idle"}
                    status={camOn ? "Ready" : "Off"} />
                  <CheckRow icon="mic" label="Microphone"
                    tone={preMicOk ? "ok" : camOn ? "wait" : "idle"}
                    status={preMicOk ? "Working" : camOn ? "Say something…" : "Off"} />
                  <CheckRow icon="play" label="Speaker"
                    tone={preSpkOk ? "ok" : "idle"}
                    status={preSpkOk ? "Tone played" : undefined}
                    action={
                      <button className="scr-btn-ghost light" style={{ height: 28, padding: "0 12px", fontSize: 12 }}
                              onClick={playTestTone}>
                        {preSpkOk ? "Play again" : "Play tone"}
                      </button>
                    } />
                  <CheckRow icon="zap" label="Connection"
                    tone={prePingMs == null ? "wait" : prePingMs < 0 ? "warn"
                      : prePingMs < 300 ? "ok" : prePingMs < 800 ? "warn" : "warn"}
                    status={prePingMs == null ? "Checking…" : prePingMs < 0 ? "Unreachable"
                      : `${prePingMs < 300 ? "Good" : prePingMs < 800 ? "Okay" : "Slow"} · ${prePingMs}ms`} />
                  <CheckRow icon="idcard" label="Check-in photo" last
                    tone={identity === "verified" || identity === "baseline" ? "ok"
                      : identity === "mismatch" ? "warn" : camOn ? "wait" : "idle"}
                    status={identity === "verified" ? "Verified"
                      : identity === "baseline" ? "Saved"
                      : identity === "mismatch" ? "Didn't match — will be reviewed"
                      : identity === "skipped" ? "Skipped"
                      : camOn ? "Take your photo" : "Enable camera first"} />
                </div>
              </div>

              {deviceError && (
                <div style={{
                  margin: "0 auto 16px", maxWidth: 440, fontSize: 13, lineHeight: 1.5,
                  color: T.danger, background: T.dangerSoft,
                  borderRadius: T.radius.md, padding: "12px 16px",
                }}>{deviceError}</div>
              )}
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                {/* Join needs the mic check to have heard real sound: a track
                    that reads as silence here reads as silence on the call too. */}
                <PillButton loading={joinBusy} disabled={!identityDone || !preMicOk}
                            onClick={() => { setDeviceError(null); join(); }}>
                  {deviceError ? "Try again" : info?.mode === "practice" ? "Join the call" : "Join interview"}
                </PillButton>
                <span style={{ fontSize: 12, color: T.textMuted, marginTop: 8 }}>
                  {!camOn
                    ? "Enable your camera and microphone to continue."
                    : !preMicOk
                    ? "Say a few words so the Microphone check reads “Working”. If it stays silent, pick another input in your system sound settings and reload."
                    : !identityDone
                    ? "Take the check-in photo to join."
                    : info?.mode === "practice"
                    ? "When you join, the person you're calling picks up right away — then it's your call."
                    : "When you join, the interviewer greets you right away — speak naturally."}
                </span>
                {info?.accommodations && (
                  <button onClick={startTextMode} className="scr-btn-ghost light"
                          style={{ height: 34, padding: "0 16px", fontSize: 13, marginTop: 10 }}>
                    Use text instead (approved accommodation)
                  </button>
                )}
              </div>
            </>
          )}
        </GlassCard>
        <Toasts items={toasts} />
      </Shell>
    );
  }

  // ---------- ACCOMMODATIONS TEXT MODE ----------
  if (phase === "text") return (
    <Shell>
      <GlassCard wide>
        <Stepper current={2} />
        <p style={eyebrow}>{(info?.role_title || "SCREENING INTERVIEW").toUpperCase()} · TEXT ACCOMMODATION</p>
        {textTurn && (
          <>
            <div style={{
              textAlign: "left", background: T.bg, borderRadius: T.radius.md,
              padding: "16px 20px", margin: "8px 0 16px",
              fontSize: 15, lineHeight: 1.6, color: T.text,
            }}>
              <span style={{ fontWeight: 700, color: T.accent, marginRight: 8 }}>Q{textTurn.seq}</span>
              {textTurn.question_text}
            </div>
            <textarea
              value={textAnswer}
              onChange={(e) => setTextAnswer(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submitTextAnswer(); }}
              rows={5}
              placeholder="Type your answer…"
              style={{
                width: "100%", resize: "vertical", borderRadius: T.radius.md,
                border: `1px solid ${T.border}`, outline: "none", padding: "12px 16px",
                fontSize: 14, lineHeight: 1.6, fontFamily: FONT, color: T.text,
                background: T.surface,
              }}
            />
            <div style={{ marginTop: 14 }}>
              <PillButton loading={textBusy} onClick={submitTextAnswer}>Send answer</PillButton>
            </div>
          </>
        )}
      </GlassCard>
      <Toasts items={toasts} />
    </Shell>
  );

  // ---------- CALL + CODING (one continuous dark shell) ----------
  if (phase === "call" || (phase === "coding" && challenge)) {
    const codingOpen = phase === "coding" && !!challenge;
    return (
    <div className={codingOpen ? "scr-shell coding-open" : "scr-shell"} style={{
      minHeight: "100dvh", height: "100dvh",
      background: `radial-gradient(120% 100% at 50% 0%, ${T.dark.bg1} 0%, ${T.dark.bg0} 70%)`,
      fontFamily: FONT, display: "flex", flexDirection: "column", color: T.dark.text,
      overflow: "hidden", position: "relative",
    }}>
      {/* ambient glow follows the stage */}
      <div aria-hidden style={{
        position: "absolute", top: "18%", left: codingOpen ? "12%" : "50%",
        transform: "translateX(-50%)", width: 520, height: 520, borderRadius: "50%",
        background: "radial-gradient(circle, rgba(129,140,248,.14) 0%, transparent 65%)",
        transition: "left .6s cubic-bezier(.32,.72,0,1)", pointerEvents: "none",
      }} />

      {/* top bar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center",
                    flexWrap: "wrap", rowGap: 8,
                    padding: "16px 26px", position: "relative", zIndex: 3 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand-lockup-dark.png" alt="Acme One" style={{ height: 20, width: "auto" }} />
          <span style={{ width: 1, height: 16, background: T.dark.border }} />
          <span className="scr-role" style={{ fontSize: 14, color: T.dark.text, fontWeight: 500,
                          maxWidth: "40vw", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {info?.role_title || "Screening interview"}
          </span>
          {codingOpen && (
            <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: ".05em", color: T.dark.accent,
                           background: "rgba(129,140,248,.14)", borderRadius: T.radius.pill, padding: "3px 11px" }}>
              CODING ROUND
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 16, alignItems: "center", fontSize: 13, color: T.dark.textMuted }}>
          {tabWarnings != null && tabWarnings <= 3 && (
            <span style={{ color: T.danger, fontWeight: 600, fontSize: 12,
                           display: "inline-flex", alignItems: "center", gap: 5 }}>
              <I name="alert" size={12} color={T.danger} />
              {tabWarnings} tab warning{tabWarnings === 1 ? "" : "s"} left
            </span>
          )}
          {!codingOpen && info?.max_duration_min && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}
                  title={`${info.max_duration_min}-minute interview`}>
              <span style={{ width: 72, height: 3, borderRadius: 2, background: "rgba(255,255,255,.10)",
                             overflow: "hidden" }}>
                <span style={{ display: "block", height: "100%", borderRadius: 2, background: T.dark.accent,
                               width: `${Math.min(100, Math.round((elapsed / (info.max_duration_min * 60)) * 100))}%`,
                               transition: "width 1s linear" }} />
              </span>
              <span style={{ fontSize: 12, fontWeight: 600, color: T.dark.textMuted,
                             fontVariantNumeric: "tabular-nums" }}>
                {info.max_duration_min} min
              </span>
            </span>
          )}
          <span title="Identity, gaze and environment checks run every 20 seconds"
                style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12,
                         color: T.dark.textMuted, cursor: "help" }}>
            <I name="eye" size={12} color={T.dark.textMuted} />Monitoring active
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6,
                         background: "rgba(220,38,38,.16)", borderRadius: T.radius.pill, padding: "4px 12px" }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: T.danger,
                           animation: "blink 1.6s ease-in-out infinite" }} />
            <span style={{ fontSize: 11, fontWeight: 600, color: T.danger, letterSpacing: ".04em" }}>REC</span>
          </span>
          <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{mmss}</span>
        </div>
      </div>

      {/* body: transcript rail | stage | coding panel */}
      <div className="scr-body" style={{ flex: 1, display: "flex", minHeight: 0, position: "relative", zIndex: 2 }}>

        {/* live transcript — rises up and fades into the dark */}
        <div className="rail" style={{
          width: 330, flexShrink: 0, padding: "0 6px 12px 22px",
          display: "flex", flexDirection: "column", justifyContent: "flex-end", minHeight: 0,
        }}>
          <div ref={transcriptRef} style={{
            overflowY: "auto", maxHeight: "100%", paddingRight: 10,
            maskImage: "linear-gradient(to bottom, transparent 0%, black 22%, black 100%)",
            WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, black 22%, black 100%)",
            scrollbarWidth: "none",
          }}>
            {captions.map((c, i) => (
              <div key={i} style={{ marginBottom: 14, animation: "riseIn .45s cubic-bezier(.21,1,.27,1)" }}>
                <div style={{
                  fontSize: 10, fontWeight: 700, letterSpacing: ".09em", marginBottom: 4,
                  color: c.role === "assistant" ? T.dark.accent : T.dark.textMuted,
                }}>
                  {c.role === "assistant" ? "INTERVIEWER" : "YOU"}
                </div>
                <div style={{
                  fontSize: 13, lineHeight: 1.55,
                  color: c.role === "assistant" ? T.dark.text : T.dark.textMuted,
                }}>{c.text}</div>
              </div>
            ))}
            {captions.length === 0 && (
              <div style={{ fontSize: 13, color: T.dark.textMuted, marginBottom: 16 }}>
                The transcript will appear as you speak.
              </div>
            )}
          </div>
        </div>

        {/* stage */}
        <div className="scr-stage" style={{
          flex: 1, display: "flex", flexDirection: "column", alignItems: "center",
          justifyContent: "center", minWidth: 0, position: "relative",
          transition: "all .6s cubic-bezier(.32,.72,0,1)",
        }}>
          <VoiceVisual
            size={codingOpen ? 150 : 300}
            micLevelRef={micLevelRef}
            aiLevelRef={aiLevelRef}
            speakingRef={speakingRef}
            mode={codingOpen ? "coding" : micLive ? "live" : "connecting"}
            muted={muted}
          />

          {/* current question — voice evaporates; the question shouldn't */}
          {!codingOpen && questionText && (
            <div style={{
              maxWidth: 580, width: "calc(100% - 48px)", marginTop: 16,
              background: T.dark.surface, border: `1px solid ${T.dark.border}`,
              backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)",
              borderRadius: T.radius.lg, padding: "14px 20px 13px",
              boxShadow: "0 12px 32px rgba(0,0,0,.35)",
            }}>
              {progress && (
                <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".1em",
                              color: T.dark.accent, marginBottom: 6 }}>
                  QUESTION {progress.answered + 1}
                </div>
              )}
              <div style={{
                fontSize: 14.5, lineHeight: 1.55, color: T.dark.text,
                display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }}>
                {questionText}
              </div>
              {answerSecs != null && (
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
                  <div style={{ flex: 1, height: 3, borderRadius: 2, background: "rgba(255,255,255,.08)",
                                overflow: "hidden" }}>
                    <div style={{
                      width: `${Math.min(100, (answerSecs / SUGGESTED_ANSWER_SEC) * 100)}%`,
                      height: "100%", borderRadius: 2, transition: "width .25s linear",
                      background: answerSecs <= SUGGESTED_ANSWER_SEC ? T.dark.accent
                        : answerSecs <= SUGGESTED_ANSWER_SEC * 1.5 ? T.warning : T.danger,
                    }} />
                  </div>
                  <span style={{ fontSize: 11, color: T.dark.textMuted, whiteSpace: "nowrap",
                                 fontVariantNumeric: "tabular-nums" }}>
                    {Math.floor(answerSecs / 60)}:{String(answerSecs % 60).padStart(2, "0")}
                    <span style={{ color: T.dark.textFaint }}> · ~2:00 suggested</span>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* self view — only when a camera stream is actually attached */}
          <video ref={videoRef} className="scr-pip" autoPlay muted playsInline style={{
            display: mediaRef.current ? "block" : "none",
            position: "absolute", bottom: 18,
            right: codingOpen ? "auto" : 24, left: codingOpen ? 24 : "auto",
            width: codingOpen ? 128 : 168, height: codingOpen ? 96 : 126, objectFit: "cover",
            borderRadius: T.radius.md, transform: "scaleX(-1)", background: T.dark.bg1,
            border: `1px solid ${T.dark.border}`, boxShadow: T.shadow.lg,
            transition: "all .6s cubic-bezier(.32,.72,0,1)",
          }} />
        </div>

        {/* compiler — slides in from the right */}
        <div className="scr-codepanel" style={{
          width: codingOpen ? "min(600px, 52%)" : 0, flexShrink: 0,
          transform: codingOpen ? "translateX(0)" : "translateX(60px)",
          opacity: codingOpen ? 1 : 0, overflow: "hidden",
          transition: "all .6s cubic-bezier(.32,.72,0,1)",
          display: "flex", flexDirection: "column", minHeight: 0,
        }}>
          {challenge && (
            <div style={{
              flex: 1, margin: "0 20px 16px 8px", borderRadius: T.radius.lg, minHeight: 0,
              background: T.dark.surface, backdropFilter: "blur(24px)",
              WebkitBackdropFilter: "blur(24px)", border: `1px solid ${T.dark.border}`,
              boxShadow: T.shadow.lg,
              display: "flex", flexDirection: "column", padding: "20px 22px",
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".09em", color: T.dark.accent }}>
                  {challenge.total && challenge.total > 1
                    ? `EXERCISE ${(challenge.index ?? 0) + 1} OF ${challenge.total}`
                    : "YOUR TASK"}
                </span>
                {challenge.kind && (
                  <span style={{ fontSize: 10, fontWeight: 600, borderRadius: T.radius.pill, padding: "2px 9px",
                                 background: T.dark.border, color: T.dark.textMuted,
                                 textTransform: "uppercase", letterSpacing: ".05em" }}>
                    {challenge.kind}{challenge.difficulty ? ` · ${challenge.difficulty}` : ""}
                  </span>
                )}
              </div>
              <p style={{ fontSize: 14, lineHeight: 1.55, color: T.dark.text, margin: "0 0 14px" }}>
                {challenge.prompt}
              </p>
              <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                {challenge.languages.map((l) => (
                  <button key={l} onClick={() => setCodeLang(l)}
                          className={codeLang === l ? "scr-chip on" : "scr-chip"}>
                    {l === "javascript" ? "JavaScript" : l[0].toUpperCase() + l.slice(1)}
                  </button>
                ))}
              </div>
              <div
                onPaste={(e) => {
                  const txt = e.clipboardData.getData("text") || "";
                  telRef.current.paste_events++;
                  telRef.current.pasted_chars += txt.length;
                  if (txt.length > 80) {
                    notify("A large paste was detected — this is recorded with your submission.", "warning");
                    sendFlag("paste");
                  }
                }}
                style={{ flex: 1, minHeight: 200, borderRadius: T.radius.md, overflow: "hidden",
                         border: `1px solid ${T.dark.border}` }}
              >
                <CodeMirror
                  value={code}
                  height="100%"
                  minHeight="200px"
                  theme="dark"
                  extensions={[codeLang === "python" ? python()
                    : codeLang === "java" ? java() : javascript()]}
                  onChange={(v) => {
                    const delta = v.length - code.length;
                    if (delta === 1 || delta === -1) telRef.current.keystrokes++;
                    else if (delta > 10) {
                      // large single change without a paste event = paste-like
                      telRef.current.paste_events++;
                      telRef.current.pasted_chars += delta;
                    }
                    setCode(v);
                  }}
                  basicSetup={{ lineNumbers: true, highlightActiveLine: true,
                                autocompletion: false, foldGutter: false }}
                  style={{ fontSize: 13 }}
                />
              </div>

              {/* sample tests — self-verification chips */}
              {(challenge.sample_tests?.length || 0) > 0 && (
                <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: ".06em",
                                 color: T.dark.textMuted }}>CHECKS</span>
                  {challenge.sample_tests!.map((name, i) => {
                    const res = runOut?.tests?.[i];
                    const state = res == null ? "pending" : res.passed ? "pass" : "fail";
                    return (
                      <span key={name + i} style={{
                        display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12,
                        fontWeight: 600, borderRadius: T.radius.pill, padding: "3px 11px",
                        background: state === "pass" ? "rgba(22,163,74,.18)"
                          : state === "fail" ? "rgba(220,38,38,.18)" : "rgba(255,255,255,.07)",
                        color: state === "pass" ? "#4ade80"
                          : state === "fail" ? "#f87171" : T.dark.textMuted,
                      }}>
                        {state === "pass" && <I name="check" size={11} color="#4ade80" />}
                        {state === "fail" && <I name="x" size={11} color="#f87171" />}
                        {name}
                      </span>
                    );
                  })}
                </div>
              )}

              <div style={{ display: "flex", gap: 8, margin: "12px 0 0" }}>
                <button onClick={runCode} disabled={running} className="scr-btn-ghost"
                        style={{ height: 38, padding: "0 22px", fontSize: 13 }}>
                  {running ? "Running…" : <><I name="play" size={12} color={T.dark.text} />Run</>}
                </button>
                {(() => {
                  // a submission means: you changed the code AND ran it at least once
                  const changed = code.replace(/\s+/g, "") !== (lastCodeRef.current || "").replace(/\s+/g, "");
                  const ready = changed && runOut != null;
                  const isLast = !(challenge.total && (challenge.index ?? 0) + 1 < challenge.total);
                  return (
                    <>
                      <button onClick={() => submitCode(false)} disabled={submittingCode || !ready} className="scr-btn dark"
                              title={!changed ? "Write your solution first" : runOut == null ? "Run your code once before submitting" : undefined}
                              style={{ height: 38, padding: "0 26px", fontSize: 13 }}>
                        {submittingCode ? "Submitting…" : isLast ? "Submit solution" : "Submit & next exercise"}
                      </button>
                      <button onClick={() => submitCode(true)} disabled={submittingCode} className="scr-btn-ghost"
                              title="Recorded as skipped — scores 0 for this exercise"
                              style={{ height: 38, padding: "0 16px", fontSize: 12, marginLeft: "auto" }}>
                        Skip this exercise
                      </button>
                    </>
                  );
                })()}
              </div>
              {runOut && (
                <div style={{
                  marginTop: 10, borderRadius: T.radius.md, padding: "10px 14px", maxHeight: 130, overflowY: "auto",
                  background: T.dark.bg0, border: `1px solid ${T.dark.border}`,
                  fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace", fontSize: 12, lineHeight: 1.5,
                }}>
                  <div style={{ color: T.dark.textMuted, marginBottom: 4 }}>exit {runOut.exit_code} · {runOut.duration_ms}ms</div>
                  {runOut.stdout && <pre style={{ color: T.success, margin: 0, whiteSpace: "pre-wrap" }}>{runOut.stdout}</pre>}
                  {runOut.stderr && <pre style={{ color: T.danger, margin: runOut.stdout ? "6px 0 0" : 0, whiteSpace: "pre-wrap" }}>{runOut.stderr}</pre>}
                  {!runOut.stdout && !runOut.stderr && <span style={{ color: T.dark.textMuted }}>(no output)</span>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* controls */}
      <div style={{ display: "flex", justifyContent: "center", gap: 16, padding: "14px 0 26px",
                    position: "relative", zIndex: 3 }}>
        {!codingOpen && (
          <>
            <button
              onClick={() => { const m = !mutedRef.current; mutedRef.current = m; setMuted(m);
                               notify(m ? "Microphone muted" : "Microphone on"); }}
              title={muted ? "Unmute" : "Mute"}
              className={muted ? "scr-btn-danger" : "scr-btn-ghost"}
              style={{ height: 54, padding: "0 20px", fontSize: 14, backdropFilter: "blur(12px)" }}>
              {muted ? <MutedMicIcon /> : <MicIcon live={micLive} />}
              {muted ? "Unmute" : "Mute"}
            </button>
            <button onClick={startBreak} disabled={breakUsed}
                    title={breakUsed ? "Break already used" : "One 2-minute break"}
                    className="scr-btn-ghost" style={{ height: 54, padding: "0 20px", fontSize: 14 }}>
              <I name="clock" size={14} color={T.dark.textMuted} />
              {breakUsed ? "Break used" : "Take a break"}
            </button>
            <button onClick={endCall} title="End interview" className="scr-btn-danger"
                    style={{ height: 54, padding: "0 28px", fontSize: 15 }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="#fff">
                <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .4-.23.75-.57.92-1 .5-1.92 1.15-2.73 1.9-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.2 13.15a.996.996 0 010-1.41C3.34 8.6 7.46 6.9 12 6.9s8.66 1.7 11.8 4.84c.39.39.39 1.02 0 1.41l-2.49 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.1-.7-.28-.81-.75-1.73-1.4-2.73-1.9a1.02 1.02 0 01-.57-.92v-3.1C15.15 9.25 13.6 9 12 9z"/>
              </svg>
              End
            </button>
          </>
        )}
        {codingOpen && (
          <span style={{ fontSize: 12, color: T.dark.textMuted }}>
            Typing, pasting and tab switches are recorded with your submission.
          </span>
        )}
      </div>

      <Toasts items={toasts} dark />
      {reconnecting && !onBreak && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 70, background: "rgba(9,9,11,.86)",
          backdropFilter: "blur(10px)", display: "grid", placeItems: "center",
        }} role="alert" aria-label="Reconnecting">
          <div style={{ textAlign: "center", maxWidth: 380, padding: 24 }}>
            <div style={{
              width: 44, height: 44, margin: "0 auto 18px", borderRadius: "50%",
              border: "3px solid rgba(255,255,255,.14)", borderTopColor: T.dark.accent,
              animation: "spin .8s linear infinite",
            }} />
            <div style={{ fontSize: 20, fontWeight: 700, color: T.dark.text }}>Reconnecting…</div>
            <div style={{ fontSize: 14, color: T.dark.textMuted, marginTop: 8, lineHeight: 1.55 }}>
              Hold on — we&apos;re restoring your connection. The interviewer will
              pick up exactly where you left off.
            </div>
          </div>
        </div>
      )}
      {onBreak && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 60, background: "rgba(9,9,11,.9)",
          backdropFilter: "blur(10px)", display: "grid", placeItems: "center",
        }} role="dialog" aria-label="On a break">
          <div style={{ textAlign: "center", maxWidth: 380, padding: 24 }}>
            <div style={{ width: 60, height: 60, margin: "0 auto 18px", borderRadius: "50%",
                          background: "rgba(255,255,255,.08)", display: "grid", placeItems: "center" }}>
              <I name="clock" size={26} color={T.dark.textMuted} />
            </div>
            <div style={{ fontSize: 20, fontWeight: 700, color: T.dark.text }}>On a break</div>
            <div style={{ fontSize: 14, color: T.dark.textMuted, marginTop: 8, lineHeight: 1.55 }}>
              Your microphone is off and the interviewer is waiting.
              Say &ldquo;I&apos;m back&rdquo; after you resume.
            </div>
            <div style={{ fontSize: 26, fontWeight: 700, color: T.dark.text, marginTop: 14,
                          fontVariantNumeric: "tabular-nums" }}>
              {Math.floor(breakElapsed / 60)}:{String(breakElapsed % 60).padStart(2, "0")}
              <span style={{ fontSize: 13, color: T.dark.textMuted, fontWeight: 400 }}> / 2:00</span>
            </div>
            <button onClick={endBreak} className="scr-btn dark"
                    style={{ height: 46, padding: "0 30px", fontSize: 15, marginTop: 18 }}>
              Resume interview
            </button>
          </div>
        </div>
      )}
      <style>{sheet}</style>
    </div>
    );
  }

  return null; // unreachable — every phase is rendered above
}

// ---------- audio-reactive voice visual ----------
/**
 * Replaces the static orb: a fluid multi-layer waveform that moves with the
 * REAL audio envelope — indigo/violet when the interviewer speaks, cyan when
 * it hears the candidate, a slow breath when idle. Canvas + rAF; zero React
 * re-renders on the hot path.
 */
function VoiceVisual({ size, micLevelRef, aiLevelRef, speakingRef, mode, muted }: {
  size: number;
  micLevelRef: React.MutableRefObject<number>;
  aiLevelRef: React.MutableRefObject<number>;
  speakingRef: React.MutableRefObject<boolean>;
  mode: "connecting" | "live" | "coding";
  muted: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusRef = useRef<HTMLDivElement | null>(null);
  const subRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const g = canvas.getContext("2d")!;
    g.scale(dpr, dpr);
    const C = size / 2;
    let raf = 0;
    let t = 0;
    let smoothed = 0;
    let hue: "ai" | "you" | "idle" = "idle";
    let lastStatus = "";

    const LAYERS = [
      { harmonics: [[3, 1.0], [5, 0.55], [8, 0.28]], speed: 0.9,  width: 2.2, alpha: 0.95 },
      { harmonics: [[4, 0.8], [6, 0.45], [9, 0.22]], speed: -0.7, width: 1.6, alpha: 0.55 },
      { harmonics: [[2, 0.9], [7, 0.35], [11, 0.18]], speed: 0.5, width: 1.1, alpha: 0.32 },
    ];

    const draw = () => {
      t += 0.016;
      const ai = aiLevelRef.current;
      const you = muted ? 0 : micLevelRef.current;
      aiLevelRef.current *= 0.94;      // decay envelopes between chunks
      micLevelRef.current *= 0.94;

      const speaking = speakingRef.current || ai > 0.04;
      const hearing = !speaking && you > 0.05;
      hue = speaking ? "ai" : hearing ? "you" : "idle";
      const target = speaking ? 0.25 + ai * 0.75
                   : hearing ? 0.18 + you * 0.6
                   : 0.07 + Math.sin(t * 1.4) * 0.02;      // idle breath
      smoothed += (target - smoothed) * 0.18;

      g.clearRect(0, 0, size, size);
      const r0 = size * 0.27;

      // ambient glow — indigo family (#6366f1 / #818cf8), cyan (#22d3ee) when hearing
      const glow = g.createRadialGradient(C, C, r0 * 0.2, C, C, size * 0.5);
      const glowCol = hue === "ai" ? "99,102,241" : hue === "you" ? "34,211,238" : "129,140,248";
      glow.addColorStop(0, `rgba(${glowCol},${0.16 + smoothed * 0.3})`);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = glow;
      g.fillRect(0, 0, size, size);

      for (let li = 0; li < LAYERS.length; li++) {
        const L = LAYERS[li];
        g.beginPath();
        for (let a = 0; a <= 128; a++) {
          const th = (a / 128) * Math.PI * 2;
          let d = 0;
          for (const [n, w] of L.harmonics) {
            d += w * Math.sin(n * th + t * L.speed * (1 + li * 0.3) + li * 2.1);
          }
          const r = r0 * (1 + smoothed * 0.38 * d + smoothed * 0.10);
          const x = C + r * Math.cos(th);
          const y = C + r * Math.sin(th);
          if (a === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.closePath();
        const grad = g.createLinearGradient(0, 0, size, size);
        if (hue === "you") {
          // cyan #22d3ee
          grad.addColorStop(0, `rgba(34,211,238,${L.alpha})`);
          grad.addColorStop(1, `rgba(34,211,238,${L.alpha * 0.8})`);
        } else {
          // indigo #6366f1 → #818cf8 → violet #a78bfa
          grad.addColorStop(0, `rgba(99,102,241,${L.alpha})`);
          grad.addColorStop(0.55, `rgba(129,140,248,${L.alpha})`);
          grad.addColorStop(1, `rgba(167,139,250,${L.alpha * 0.85})`);
        }
        g.strokeStyle = grad;
        g.lineWidth = L.width;
        g.shadowColor = hue === "you" ? "rgba(34,211,238,.55)" : "rgba(129,140,248,.55)";
        g.shadowBlur = 14 + smoothed * 26;
        g.stroke();
        g.shadowBlur = 0;
      }

      // status text — written directly to the DOM, no re-render
      const status =
        mode === "coding" ? "WAITING FOR YOUR SOLUTION"
        : mode === "connecting" ? "CONNECTING"
        : muted ? "MUTED"
        : speaking ? "SPEAKING"
        : hearing ? "HEARING YOU"
        : "LISTENING";
      if (status !== lastStatus && statusRef.current) {
        lastStatus = status;
        statusRef.current.textContent = status;
        statusRef.current.style.color =
          status === "HEARING YOU" ? "#22d3ee"
          : status === "SPEAKING" ? "#a78bfa"
          : status === "MUTED" ? T.danger : T.dark.textMuted;
        if (subRef.current) {
          subRef.current.textContent =
            status === "LISTENING" ? "go ahead — take your time"
            : status === "HEARING YOU" ? ""
            : status === "MUTED" ? "tap the mic to speak"
            : status === "CONNECTING" ? "one moment" : "";
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, mode, muted]);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <canvas ref={canvasRef} style={{ width: size, height: size, display: "block", marginBottom: -6 }} />
      <div ref={statusRef} style={{
        fontSize: 11, fontWeight: 700, letterSpacing: "0.22em", color: T.dark.textMuted,
        transition: "color .3s", fontVariantNumeric: "tabular-nums",
      }}>CONNECTING</div>
      <div ref={subRef} style={{ fontSize: 12, color: T.dark.textMuted, marginTop: 6, minHeight: 16 }} />
    </div>
  );
}

// ---------- shared bits ----------
const h1: React.CSSProperties = { fontSize: 32, fontWeight: 700, letterSpacing: "-0.02em", color: T.text, margin: "0 0 10px" };
const sub: React.CSSProperties = { fontSize: 16, lineHeight: 1.55, color: T.textMuted, margin: 0 };
const eyebrow: React.CSSProperties = { fontSize: 12, fontWeight: 600, letterSpacing: "0.08em", color: T.textMuted, margin: "0 0 14px" };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      minHeight: "100dvh", display: "grid", placeItems: "center", padding: 20, fontFamily: FONT,
      background: `linear-gradient(180deg, ${T.surface} 0%, ${T.bg} 100%)`,
    }}>
      {children}
      <style>{sheet}</style>
    </div>
  );
}

function GlassCard({ children, wide, width }: {
  children: React.ReactNode; wide?: boolean; width?: number;
}) {
  return (
    <div className="scr-card" style={{
      width: "100%", maxWidth: width ?? (wide ? 560 : 480), background: T.surface,
      borderRadius: T.radius.lg, textAlign: "center",
      boxShadow: T.shadow.lg,
      border: `1px solid ${T.border}`, animation: "fadeUp .5s ease",
    }}>{children}</div>
  );
}

/** Where the candidate is in the flow — Consent → Check-in → Interview → Wrap-up. */
const STEPS = ["Consent", "Check-in", "Interview", "Wrap-up"] as const;
function Stepper({ current }: { current: number }) {
  return (
    <div aria-label={`Step ${current + 1} of ${STEPS.length}: ${STEPS[current]}`} style={{
      display: "flex", alignItems: "center", justifyContent: "center",
      marginBottom: 28, flexWrap: "wrap", rowGap: 6,
    }}>
      {STEPS.map((s, i) => (
        <span key={s} style={{ display: "inline-flex", alignItems: "center" }}>
          {i > 0 && (
            <span aria-hidden style={{
              width: 30, height: 1.5, borderRadius: 1, margin: "0 9px",
              background: i <= current ? T.accent : T.border,
            }} />
          )}
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{
              width: 19, height: 19, borderRadius: "50%", display: "grid", placeItems: "center",
              fontSize: 10.5, fontWeight: 700, boxSizing: "border-box",
              background: i < current ? T.accent : i === current ? T.accentSoft : "transparent",
              border: i < current ? "none" : `1.5px solid ${i === current ? T.accent : T.border}`,
              color: i === current ? T.accent : T.textFaint,
            }}>
              {i < current ? <I name="check" size={10} color="#fff" strokeWidth={3} /> : i + 1}
            </span>
            <span style={{
              fontSize: 12, fontWeight: 600,
              color: i === current ? T.text : i < current ? T.textMuted : T.textFaint,
            }}>{s}</span>
          </span>
        </span>
      ))}
    </div>
  );
}

/** One row of the green-room setup checklist. */
function CheckRow({ icon, label, tone, status, action, last }: {
  icon: string; label: string; tone: "ok" | "warn" | "wait" | "idle";
  status?: string; action?: React.ReactNode; last?: boolean;
}) {
  const color = tone === "ok" ? T.success : tone === "warn" ? T.warning : T.textMuted;
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 10, padding: "11px 0",
      borderBottom: last ? "none" : `1px solid ${T.border}`,
    }}>
      <span style={{
        width: 28, height: 28, borderRadius: 8, flexShrink: 0,
        background: tone === "ok" ? T.successSoft : tone === "warn" ? T.warningSoft : T.bg,
        display: "grid", placeItems: "center",
      }}>
        {tone === "ok" ? <I name="check" size={13} color={T.success} strokeWidth={2.4} />
          : <I name={icon} size={13} color={tone === "warn" ? T.warning : T.textFaint} />}
      </span>
      <span style={{ minWidth: 0, flex: 1 }}>
        <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: T.text }}>{label}</span>
        {status && (
          <span style={{ display: "block", fontSize: 12, color, marginTop: 1,
                         overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {status}
          </span>
        )}
      </span>
      {action}
    </div>
  );
}

function PillButton({ children, onClick, disabled, loading }: {
  children: React.ReactNode; onClick?: () => void; disabled?: boolean; loading?: boolean;
}) {
  return (
    <button className="scr-btn" onClick={onClick} disabled={disabled || loading}
            style={{ height: 50, padding: "0 38px", fontSize: 16 }}>
      {loading && (
        <span aria-hidden style={{
          width: 16, height: 16, borderRadius: "50%",
          border: "2px solid rgba(255,255,255,.45)", borderTopColor: "#fff",
          animation: "spin .8s linear infinite", display: "inline-block",
        }} />
      )}
      {children}
    </button>
  );
}

function MutedMicIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="#fff">
      <path d="M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5a3 3 0 10-6 0v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11a3 3 0 003 3c.23 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52a5.1 5.1 0 01-5.1-5.1H5a7 7 0 006 6.92V21h2v-3.08c.57-.08 1.12-.24 1.64-.46L19.73 21 21 19.73 4.27 3z"/>
    </svg>
  );
}

function MicIcon({ live }: { live: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill={live ? T.success : T.dark.textMuted}>
      <path d="M12 14a3 3 0 003-3V5a3 3 0 10-6 0v6a3 3 0 003 3zm5-3a5 5 0 01-10 0H5a7 7 0 006 6.92V21h2v-3.08A7 7 0 0019 11h-2z"/>
    </svg>
  );
}

function Spinner() {
  return <div style={{ width: 28, height: 28, border: `3px solid ${T.border}`, borderTopColor: T.accent,
                       borderRadius: "50%", animation: "spin .8s linear infinite" }} />;
}

function Loading() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
      <Spinner />
      <p style={{ fontSize: 14, color: T.textMuted, margin: 0, fontFamily: FONT }}>Checking your invitation…</p>
    </div>
  );
}

function Toasts({ items, dark }: { items: ToastItem[]; dark?: boolean }) {
  if (!items.length) return null;
  return (
    <div style={{
      position: "fixed", top: 22, left: "50%", transform: "translateX(-50%)", zIndex: 50,
      display: "flex", flexDirection: "column", alignItems: "center", gap: 8,
      width: "max-content", maxWidth: "92vw",
    }}>
      {items.map((t) => <Toast key={t.id} msg={t.msg} severity={t.severity} dark={dark} />)}
    </div>
  );
}

function Toast({ msg, severity = "info", dark }: { msg: string; severity?: ToastSeverity; dark?: boolean }) {
  const tone = severity === "danger" ? T.danger : severity === "warning" ? T.warning : undefined;
  return (
    <div role="alert" aria-live="assertive" style={{
      display: "flex", alignItems: "center", gap: 8, maxWidth: "min(92vw, 460px)",
      background: dark ? T.dark.surface : T.surface, backdropFilter: "blur(16px)",
      WebkitBackdropFilter: "blur(16px)",
      color: dark ? T.dark.text : T.text, borderRadius: T.radius.md, padding: "11px 20px", fontSize: 14,
      boxShadow: T.shadow.lg, border: `1px solid ${dark ? T.dark.border : T.border}`, fontFamily: FONT,
    }}>
      {tone && <I name="alert" size={16} color={tone} />}
      {msg}
    </div>
  );
}
