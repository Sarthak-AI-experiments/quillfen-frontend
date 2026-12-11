"use client";

/** Candidate KYC capture page.
 *
 * Flow:
 *   1. Ask getUserMedia({ video, audio }).
 *   2. Show a live preview + an on-screen prompt the candidate reads aloud.
 *   3. MediaRecorder captures 15–30s of WebM into a single Blob.
 *   4. Grab one still frame from the video element (canvas → PNG dataURL).
 *   5. Server-issued presigned PUT to S3 for the WebM.
 *   6. /kyc/submit registers the row + snapshot PNG.
 *
 * The recorded video is intentionally NEVER played back to the candidate —
 * it's an audit artefact for HR only. If they want a do-over they re-record.
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { App, Alert, Button, Card, Checkbox } from "antd";
import {
  VideoCameraOutlined, PlayCircleFilled, StopFilled, CheckCircleFilled,
  ArrowLeftOutlined, ReloadOutlined,
} from "@ant-design/icons";
import { isAuthenticated } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { onboardingApi } from "@/lib/onboarding";
import type { KycMyStatus, Onboarding } from "@/lib/types";
import { Loading } from "@/components/ui";


/** True when an error came back from the API as a 404. Used to distinguish
 *  "the server says this resource doesn't exist" from generic transport
 *  failures so we can render a recovery card instead of a raw error pill. */
function isNotFound(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404;
}

const MIN_DURATION_MS = 10_000;   // refuse anything shorter than 10s
const MAX_DURATION_MS = 30_000;   // auto-stop at 30s
const PROMPT_TEXT =
  "My name is [your full name], today's date is [today's date], " +
  "and I'm submitting my video KYC to Acme Software.";


function pickRecorderMimeType(): string {
  // WebM/VP8 is the most broadly supported on Chrome/Firefox; Safari prefers
  // mp4/h264 but rejects video/webm. Probe both and let the browser pick.
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4;codecs=h264",
    "video/mp4",
  ];
  for (const m of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) {
      return m;
    }
  }
  return "";
}


export default function KycCapturePage() {
  const router = useRouter();
  const { message } = App.useApp();

  const [ob, setOb] = useState<Onboarding | null>(null);
  const [status, setStatus] = useState<KycMyStatus | null>(null);
  const [loadingState, setLoadingState] = useState(true);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startedAtRef = useRef<number>(0);
  const autoStopRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<"idle" | "preview" | "recording" | "review" | "uploading" | "done">("idle");
  const [elapsed, setElapsed] = useState(0);  // ms shown in the recording HUD
  const [error, setError] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [snapshotDataUrl, setSnapshotDataUrl] = useState<string>("");
  // Explicit consent for storing the video. The passive text below is not
  // enough under DPDP-style expectations — needs an affirmative tick before
  // the camera is even opened.
  const [consented, setConsented] = useState(false);
  // True when the server can't find the onboarding the candidate is acting
  // against. Almost always means a stale ob id cached client-side; the
  // recovery card offers a re-fetch button that pulls a fresh `/onboarding/me`.
  const [notReady, setNotReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Pulls a fresh onboarding + KYC status. Called on mount and whenever the
  // candidate clicks "Refresh" from the not-ready card.
  async function loadOnboardingState() {
    setRefreshing(true); setError(null); setNotReady(false);
    try {
      const ob = await onboardingApi.myOnboarding();
      if (!ob) {
        setOb(null);
        setNotReady(true);
        return;
      }
      setOb(ob);
      try {
        const s = await onboardingApi.myKycStatus(ob.id);
        setStatus(s);
      } catch (e) {
        // A 404 here means "no KYC submission yet". Treat as the default
        // empty state rather than a hard error — the candidate can still
        // record. Anything else is surfaced normally.
        if (isNotFound(e)) {
          setStatus({ has_submission: false });
        } else {
          setError((e as Error).message || "Could not load your KYC status");
        }
      }
    } catch (e) {
      if (isNotFound(e)) {
        setNotReady(true);
      } else {
        setError((e as Error).message || "Could not load your onboarding");
      }
    } finally {
      setRefreshing(false);
      setLoadingState(false);
    }
  }

  // 1) Auth gate + onboarding fetch.
  useEffect(() => {
    if (!isAuthenticated()) { router.replace("/login"); return; }
    void loadOnboardingState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  // Tick the elapsed timer while recording.
  useEffect(() => {
    if (phase !== "recording") return;
    const id = setInterval(() => {
      setElapsed(Date.now() - startedAtRef.current);
    }, 200);
    return () => clearInterval(id);
  }, [phase]);

  // Clean up the camera stream whenever we leave a "live" phase.
  useEffect(() => {
    return () => stopStream();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopStream() {
    if (autoStopRef.current) { window.clearTimeout(autoStopRef.current); autoStopRef.current = null; }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try { recorderRef.current.stop(); } catch { /* already stopped */ }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }

  async function startPreview() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.muted = true;       // avoid audio feedback
        await videoRef.current.play().catch(() => {});
      }
      setPhase("preview");
    } catch (e) {
      const msg = (e as DOMException)?.message || (e as Error).message;
      setError(`Could not access your camera or microphone: ${msg}`);
    }
  }

  function startRecording() {
    if (!streamRef.current) return;
    const mimeType = pickRecorderMimeType();
    chunksRef.current = [];
    let rec: MediaRecorder;
    try {
      rec = mimeType ? new MediaRecorder(streamRef.current, { mimeType }) : new MediaRecorder(streamRef.current);
    } catch (e) {
      setError(`Recording isn't supported in this browser: ${(e as Error).message}`);
      return;
    }
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const type = rec.mimeType || mimeType || "video/webm";
      const b = new Blob(chunksRef.current, { type });
      setBlob(b);
      // Grab a single still frame for snapshot.
      try {
        const v = videoRef.current;
        if (v && v.videoWidth) {
          const c = document.createElement("canvas");
          c.width = v.videoWidth; c.height = v.videoHeight;
          const ctx = c.getContext("2d");
          if (ctx) {
            ctx.drawImage(v, 0, 0, c.width, c.height);
            setSnapshotDataUrl(c.toDataURL("image/png"));
          }
        }
      } catch { /* snapshot is best-effort */ }
      setPhase("review");
    };

    recorderRef.current = rec;
    startedAtRef.current = Date.now();
    setElapsed(0);
    rec.start(1000);  // collect 1s chunks so partial recordings aren't lost
    setPhase("recording");

    autoStopRef.current = window.setTimeout(() => {
      stopRecording();
    }, MAX_DURATION_MS);
  }

  function stopRecording() {
    if (autoStopRef.current) { window.clearTimeout(autoStopRef.current); autoStopRef.current = null; }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }

  async function uploadAndSubmit() {
    if (!ob || !blob) return;
    if (blob.size === 0) { setError("Recording is empty — please try again."); return; }
    const duration = Date.now() - startedAtRef.current;
    if (duration < MIN_DURATION_MS) {
      setError(`Recording too short. Please record at least ${Math.round(MIN_DURATION_MS / 1000)}s.`);
      return;
    }

    setPhase("uploading");
    try {
      const contentType = blob.type || "video/webm";
      const pre = await onboardingApi.kycPresign(ob.id, { content_type: contentType });
      const r = await fetch(pre.upload_url, {
        method: "PUT",
        headers: pre.headers,
        body: blob,
      });
      if (!r.ok) throw new Error(`Upload failed (${r.status})`);

      await onboardingApi.kycSubmit(ob.id, {
        s3_key: pre.s3_key,
        content_type: contentType,
        size: blob.size,
        duration_ms: duration,
        snapshot_png_data_url: snapshotDataUrl || undefined,
      });
      message.success("KYC submitted — HR will review it shortly.");
      stopStream();
      setPhase("done");
      // Refresh status so the dashboard reflects pending_review. A 404 here
      // is benign — the submit succeeded, just default to pending_review.
      try {
        const s = await onboardingApi.myKycStatus(ob.id);
        setStatus(s);
      } catch (e) {
        if (!isNotFound(e)) throw e;
        setStatus({ has_submission: true, status: "pending_review" });
      }
    } catch (e) {
      // 404 means the onboarding id the page is acting against doesn't exist
      // on the server (almost always a stale client-side id). Show the
      // recovery card instead of a raw error pill — the candidate can hit
      // Refresh to pull a fresh /onboarding/me without logging out.
      if (isNotFound(e)) {
        stopStream();
        setNotReady(true);
        setPhase("idle");
        return;
      }
      setError((e as Error).message || "Could not submit your KYC");
      setPhase("review");  // let them retry without re-recording
    }
  }

  function reset() {
    setBlob(null); setSnapshotDataUrl(""); setError(null);
    chunksRef.current = [];
    setPhase("preview");
  }

  if (loadingState) {
    return <Loading full />;
  }

  if (notReady || !ob) {
    // Recovery card. Fires when:
    //   • myOnboarding() returned null (no row for this user)
    //   • a per-id call (presign/submit/status) returned 404 (stale client id
    //     or HR deleted the row)
    // The Refresh button re-runs `loadOnboardingState`, which is the
    // cheapest way to recover from a stale React Query cache without
    // forcing the candidate to log out.
    return (
      <div className="min-h-screen bg-gray-50 p-6 flex items-center justify-center">
        <Card className="max-w-md w-full">
          <div className="text-base font-semibold mb-1">Your onboarding isn't ready</div>
          <p className="text-sm text-gray-600 mb-3">
            We couldn't find an active onboarding for your account on the server.
            This can happen right after an invite is reissued, or if HR is still
            setting things up.
          </p>
          {error && (
            <Alert type="error" showIcon className="mb-3" message={error} />
          )}
          <div className="flex gap-2">
            <Button
              type="primary"
              loading={refreshing}
              onClick={() => void loadOnboardingState()}
            >
              Refresh
            </Button>
            <Button onClick={() => router.replace("/onboarding")} icon={<ArrowLeftOutlined />}>
              Back to onboarding
            </Button>
          </div>
          <p className="text-xs text-gray-400 mt-3">
            If this keeps happening, ping HR — they can verify your invite is active.
          </p>
        </Card>
      </div>
    );
  }

  // If KYC is already approved / under review, short-circuit with a friendly view.
  const blocking =
    status?.has_submission &&
    (status?.status === "approved" || status?.status === "pending_review")
    && phase !== "done";

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-50/40 to-gray-50">
      <header className="h-14 bg-white border-b border-gray-200 flex items-center justify-between px-4 md:px-8 sticky top-0 z-10">
        <div className="flex items-center gap-2">
          <Button size="small" type="text" icon={<ArrowLeftOutlined />} onClick={() => router.push("/onboarding")}>
            Onboarding
          </Button>
        </div>
        <div className="text-sm font-semibold tracking-tight">Video KYC</div>
        <div style={{ width: 80 }} />
      </header>

      <div className="p-4 md:p-8 max-w-3xl mx-auto">
        <Card>
          <div className="flex items-center gap-3 mb-3">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-indigo-50 text-indigo-600">
              <VideoCameraOutlined />
            </span>
            <div>
              <div className="text-base font-semibold tracking-tight">Record your verification video</div>
              <div className="text-xs text-gray-500">10–30 seconds. Look into the camera and read the prompt below.</div>
            </div>
          </div>

          {blocking && status?.status === "approved" && (
            <Alert type="success" showIcon className="mb-3"
              message="Your KYC has been approved."
              description="No further action needed."
            />
          )}
          {blocking && status?.status === "pending_review" && (
            <Alert type="info" showIcon className="mb-3"
              message="Your KYC is under review."
              description="HR will get back to you shortly. You don't need to record again."
            />
          )}

          {/* Rejection / resubmit alerts surface ONLY when the user is in the
              idle phase. Once they've started a re-record we hide them — even
              if our status fetch hasn't yet replaced the stale rejected row,
              the user already knows they're correcting it. */}
          {phase === "idle" && status?.has_submission && status?.status === "rejected" && (
            <Alert type="warning" showIcon className="mb-3"
              message="Your previous KYC was rejected — please re-record."
              description={status.review_note || undefined}
            />
          )}
          {phase === "idle" && status?.has_submission && status?.status === "resubmit_requested" && (
            <Alert type="warning" showIcon className="mb-3"
              message="HR has asked you to re-record your KYC."
              description={status.review_note || undefined}
            />
          )}

          {/* Prompt box */}
          <div className="rounded-lg border border-indigo-100 bg-indigo-50/50 px-4 py-3 text-sm leading-relaxed text-gray-800">
            <div className="text-[11px] uppercase tracking-wider text-indigo-700 font-medium mb-1">Read this aloud</div>
            “{PROMPT_TEXT}”
          </div>

          {/* Video stage */}
          <div className="mt-4 rounded-xl overflow-hidden bg-black aspect-video relative">
            <video
              ref={videoRef}
              autoPlay playsInline muted
              className="absolute inset-0 h-full w-full object-cover"
            />
            {phase === "idle" && !blocking && (
              <div className="absolute inset-0 flex items-center justify-center text-white/80 text-sm">
                Click <span className="mx-1 font-semibold">Start camera</span> to begin
              </div>
            )}
            {phase === "recording" && (
              <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-1 text-xs font-semibold text-white">
                <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                REC · {(elapsed / 1000).toFixed(1)}s
              </div>
            )}
            {phase === "review" && blob && (
              <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white">
                <CheckCircleFilled /> Recorded · {(blob.size / 1024).toFixed(0)} KB
              </div>
            )}
            {phase === "uploading" && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-white">
                <Loading inline label="Uploading…" />
              </div>
            )}
          </div>

          {error && (
            <Alert type="error" showIcon className="mt-3" message={error} />
          )}

          {/* Consent — shown only before recording starts. */}
          {phase === "idle" && !blocking && (
            <div className="mt-4">
              <Checkbox
                checked={consented}
                onChange={(e) => setConsented(e.target.checked)}
              >
                <span className="text-sm text-gray-700">
                  I consent to Acme recording and storing this video for identity
                  verification. HR will use it internally to confirm my identity against
                  my government ID.
                </span>
              </Checkbox>
            </div>
          )}

          {/* Actions */}
          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
            {phase === "idle" && !blocking && (
              <Button
                type="primary" icon={<VideoCameraOutlined />}
                disabled={!consented} onClick={startPreview}
              >
                Start camera
              </Button>
            )}
            {phase === "preview" && (
              <>
                <Button onClick={() => { stopStream(); setPhase("idle"); }}>
                  Cancel
                </Button>
                <Button type="primary" icon={<PlayCircleFilled />} onClick={startRecording}>
                  Start recording
                </Button>
              </>
            )}
            {phase === "recording" && (
              <Button type="primary" danger icon={<StopFilled />} onClick={stopRecording}>
                Stop ({Math.max(0, Math.ceil((MAX_DURATION_MS - elapsed) / 1000))}s left)
              </Button>
            )}
            {phase === "review" && (
              <>
                <Button icon={<ReloadOutlined />} onClick={reset}>
                  Re-record
                </Button>
                <Button type="primary" icon={<CheckCircleFilled />} onClick={uploadAndSubmit}>
                  Submit for review
                </Button>
              </>
            )}
            {phase === "done" && (
              <Button type="primary" onClick={() => router.push("/onboarding")}>
                Back to onboarding
              </Button>
            )}
          </div>

          <div className="mt-4 text-[11px] text-gray-400 leading-relaxed">
            The video is not played back to you after submission — HR uses it internally.
          </div>
        </Card>
      </div>
    </div>
  );
}
