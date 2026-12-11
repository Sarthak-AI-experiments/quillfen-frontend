"use client";

/** Resume analyser — single-page, two-pane:
 *  Left  → 3 step cards (Timesheets card idiom: header rule + body) with a
 *          done-tick per step, plus a sticky Analyse CTA.
 *  Right → empty / template preview / loading / result with downloads at top.
 *  Tokens follow the rest of the app: border-line cards, indigo accent,
 *  shared EmptyState / Skeleton primitives.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { App, Button, Checkbox, Input, Progress, Select, Spin, Tooltip, Upload } from "antd";
import {
  CheckCircleFilled, CheckOutlined, CloseOutlined, DownloadOutlined, EditOutlined, FileTextOutlined,
  PaperClipOutlined, ThunderboltOutlined, UploadOutlined, ReloadOutlined, FileOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  resumeApi, resumeTemplateApi,
  type AdhocAnalyzeResponse, type HtmlAnalyzeResponse,
} from "@/lib/resume";
import { jdApi } from "@/lib/jds";
import type { JobDescription } from "@/lib/types";
import { EmptyState } from "@/components/EmptyState";
import { ProgressBar, Skeleton } from "@/components/ui";

type JdSource = "text" | "saved" | "file";

interface UploadedFile { s3_key: string; filename: string; size?: number }

/** The house template — used whenever a linked requirement's client has no
 *  preference of its own (74% of all runs to date). */
const HOUSE_TEMPLATE_CODE = "house";

interface BatchItem {
  cv: UploadedFile;
  status: "pending" | "queued" | "running" | "done" | "failed";
  result?: HtmlAnalyzeResponse | AdhocAnalyzeResponse;
  error?: string;
  queuePosition?: number | null;
  queueSize?: number | null;
}
interface BatchState {
  isHtml: boolean;
  items: BatchItem[];
  /** run_id per item (HTML batches only); used so a refresh can re-attach
   *  to the in-flight backend jobs instead of starting fresh. */
  runIds?: (string | null)[];
}

/** Persisted shape — minimal info needed to rehydrate a batch after refresh. */
interface BatchSnapshot {
  isHtml: boolean;
  cvs: UploadedFile[];
  runIds: (string | null)[];
}

const BATCH_LS_KEY = "resume-analyzer:active-batch";
/** Persisted shape for a single-file async run (HTML or DOCX adhoc). */
interface SingleSnapshot { cv: UploadedFile; runId: string; kind: "html" | "docx" }
const SINGLE_LS_KEY = "resume-analyzer:active-single";

async function uploadFile(file: File): Promise<UploadedFile> {
  const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
    "/uploads/presign", { filename: file.name, content_type: file.type },
  );
  const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
  if (!r.ok) throw new Error(`Upload failed (${r.status})`);
  return { s3_key: presign.s3_key, filename: file.name, size: file.size };
}

function fmtBytes(n?: number): string {
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Sanitize a candidate filename: collapse whitespace, replace separators, drop unsafe chars. */
function sanitizeName(input: string): string {
  return input
    .replace(/[\\/:*?"<>|]+/g, "")          // illegal in filesystems
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s/g, "_");
}

/** Build a default file basename like "Aditya_Sharma_Senior_Backend_Engineer". */
function defaultBasename(resume: Record<string, unknown> | undefined, fallback: string): string {
  if (!resume) return stripExt(fallback);
  const name = typeof resume.name === "string" ? resume.name.trim() : "";
  const title = typeof resume.title === "string" ? resume.title.trim() : "";
  let stack = title;
  if (!stack) {
    const skills = resume.skills;
    if (Array.isArray(skills) && skills.length) {
      stack = (skills as unknown[]).slice(0, 2).filter((s) => typeof s === "string").join(" ");
    }
  }
  const parts = [name, stack].filter(Boolean).map(sanitizeName);
  if (parts.length === 0) return stripExt(fallback);
  return parts.join("_");
}

function stripExt(name: string): string {
  return name.replace(/\.[a-z0-9]{1,5}$/i, "");
}

function getExt(name: string, fallback: string): string {
  const m = name.match(/\.[a-z0-9]{1,5}$/i);
  return m ? m[0] : fallback;
}

/** Fetch a presigned URL and trigger a Blob download with a custom filename.
 *  Falls back to a normal anchor click if fetch is blocked (CORS / opaque). */
async function downloadAs(url: string, filename: string) {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const blob = await r.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(blobUrl);
  } catch {
    // Fallback: open in new tab — original filename will be used by the browser.
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noreferrer";
    a.click();
  }
}

const MAX_BYTES = 10 * 1024 * 1024;
const RESUME_TYPES = [".pdf", ".docx"];
const JD_TYPES = [".pdf", ".docx", ".txt"];

/* ─── Page ─────────────────────────────────────────────────────────────── */

export function AnalyzerTab({ linkJdId }: { linkJdId?: string } = {}) {
  const { message, notification } = App.useApp();

  const [cvs, setCvs] = useState<UploadedFile[]>([]);
  const [cvUploading, setCvUploading] = useState(false);

  const [jdText, setJdText] = useState("");
  // The requirement this run is linked to — PARALLEL to the pasted text, not
  // a mode. Selecting one fills an empty paste box; pasting never unlinks.
  const [linkedJd, setLinkedJd] = useState<JobDescription | null>(null);
  const autoFilledRef = useRef("");
  const [savingJd, setSavingJd] = useState(false);
  const [jdFile, setJdFile] = useState<UploadedFile | null>(null);
  const [jdUploading, setJdUploading] = useState(false);

  const [templateKey, setTemplateKey] = useState<string | undefined>();
  // Where an auto-selected template came from, so step 3 can say so and stay
  // trustworthy. Cleared the moment the recruiter picks something else.
  const [templateSource, setTemplateSource] = useState<
    { code: string; label: string; fromClient: boolean } | null
  >(null);

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<AdhocAnalyzeResponse | null>(null);
  const [htmlResult, setHtmlResult] = useState<HtmlAnalyzeResponse | null>(null);
  const [batch, setBatch] = useState<BatchState | null>(null);
  // Live status for the single-file async path (HTML template only).
  const [singlePhase, setSinglePhase] = useState<{
    status: "queued" | "running";
    queuePosition?: number | null;
    queueSize?: number | null;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const { data: docxTemplates } = useQuery({
    queryKey: ["resume-templates", false],
    queryFn: () => resumeTemplateApi.list(false),
  });
  const { data: htmlTemplates } = useQuery({
    queryKey: ["html-templates"],
    queryFn: () => resumeApi.listHtmlTemplates(),
  });
  const { data: jds } = useQuery({
    queryKey: ["jds-open"],
    queryFn: () => jdApi.search({ status: ["open"], limit: 100 }),
    staleTime: 60_000,
  });
  // Open requirements, most recently WORKED first (matches the Requirements
  // list default) — the picker and the paste-matcher share it.
  const openJds = useMemo(
    () => [...(jds || [])].sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || "")),
    [jds],
  );

  // When inputs change after a result lands, the result is stale → clear it.
  const cvKeysSig = cvs.map((c) => c.s3_key).join("|");
  const hasResult = !!result || !!htmlResult || !!batch;
  useEffect(() => {
    if (!hasResult) return;
    setResult(null); setHtmlResult(null); setBatch(null); setSinglePhase(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cvKeysSig, jdText, linkedJd?.id, jdFile?.s3_key, templateKey]);

  const isBatch = cvs.length > 1;
  // JD is optional: with no JD, the LLM still runs and just reformats the
  // resume into the chosen template without JD-driven tailoring.
  const canRun = cvs.length > 0 && !!templateKey && !running;
  // Per-step "done" for the step-card ticks. JD counts as provided only for
  // the source currently selected, mirroring what `run` will actually send.
  const hasJd = !!jdFile || jdText.trim().length >= 200;
  const missing = [cvs.length === 0 && "a resume", !templateKey && "a template"].filter(Boolean) as string[];

  function validateFile(file: File, types: string[]): string | null {
    if (file.size > MAX_BYTES) return "File is over 10 MB.";
    const ext = "." + file.name.split(".").pop()?.toLowerCase();
    if (!ext || !types.includes(ext)) return `Unsupported file type. Allowed: ${types.join(", ")}`;
    return null;
  }

  async function handleCvUpload(file: File) {
    const err = validateFile(file, RESUME_TYPES);
    if (err) { message.error(err); return false; }
    setCvUploading(true);
    try {
      const uploaded = await uploadFile(file);
      setCvs((prev) => {
        // Dedupe by filename (replace if same name re-uploaded).
        const filtered = prev.filter((p) => p.filename !== uploaded.filename);
        return [...filtered, uploaded];
      });
    } catch (e) { message.error((e as Error).message); }
    finally { setCvUploading(false); }
    return false;
  }
  function removeCv(s3_key: string) {
    setCvs((prev) => prev.filter((c) => c.s3_key !== s3_key));
  }
  async function handleJdUpload(file: File) {
    const err = validateFile(file, JD_TYPES);
    if (err) { message.error(err); return false; }
    setJdUploading(true);
    try {
      setJdFile(await uploadFile(file));
    } catch (e) { message.error((e as Error).message); }
    finally { setJdUploading(false); }
    return false;
  }

  function buildJdPayload(): Record<string, string | undefined> {
    // The paste box is the source of truth for the analysis text (an uploaded
    // file wins when present). The linked requirement is context, not a mode —
    // its description was copied into the box on selection, so what you see
    // is exactly what the model gets.
    const baseJd: Record<string, string | undefined> = {};
    if (jdFile) {
      baseJd.jd_s3_key = jdFile.s3_key;
      baseJd.jd_filename = jdFile.filename;
    } else if (jdText.trim()) {
      baseJd.jd_text = jdText;
    }
    return baseJd;
  }

  function linkRequirement(jd: JobDescription | null) {
    setLinkedJd(jd);
    if (!jd) {
      // Unlinking clears the box only if we auto-filled it and it's untouched.
      if (jdText === autoFilledRef.current) setJdText("");
      autoFilledRef.current = "";
      setTemplateSource(null);
      return;
    }
    const desc = (jd.description || "").trim();
    if (desc && (jdText.trim() === "" || jdText === autoFilledRef.current)) {
      setJdText(desc);
      autoFilledRef.current = desc;
    }
    // Step 3 is a consequence of the client, not a separate decision: the
    // client's template wins, the house template is the fallback. It stays
    // editable — this sets a default, it doesn't lock the choice.
    const code = jd.client_resume_template_code || HOUSE_TEMPLATE_CODE;
    setTemplateKey(`html:${code}`);
    setTemplateSource(
      jd.client_resume_template_code
        ? { code, label: jd.client_company_name || "this client", fromClient: true }
        : { code, label: "house default", fromClient: false },
    );
  }

  /** A manual pick drops the "set from…" label. When it overrides a
   *  client-derived default, log it — that is the signal that the client's
   *  configured template is wrong or missing. */
  function onTemplateChange(v: string) {
    const src = templateSource;
    setTemplateKey(v);
    setTemplateSource(null);
    if (src?.fromClient && linkedJd && v !== `html:${src.code}`) {
      void jdApi.logTemplateOverride(linkedJd.id, {
        from_code: src.code,
        to_code: v.startsWith("html:") ? v.slice("html:".length) : v,
        client: src.label,
      }).catch(() => { /* telemetry only — never block the run */ });
    }
  }

  // Deep link from a requirement's "Analyse a resume →": pre-link it.
  useEffect(() => {
    if (!linkJdId || linkedJd || openJds.length === 0) return;
    const jd = openJds.find((j) => j.id === linkJdId);
    if (jd) linkRequirement(jd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkJdId, openJds.length]);

  // Pasted text that resembles an open requirement → offer the link. Cheap
  // word-overlap against a few dozen JDs, computed locally.
  const suggestedJd = useMemo(() => {
    if (linkedJd || jdFile || jdText.trim().length < 200) return null;
    const hay = jdText.toLowerCase();
    let best: { jd: JobDescription; score: number } | null = null;
    for (const j of openJds) {
      let score = 0;
      for (const w of (j.title || "").toLowerCase().split(/[^a-z0-9+#.]+/)) {
        if (w.length > 3 && hay.includes(w)) score += 2;
      }
      if (j.client_company_name && hay.includes(j.client_company_name.toLowerCase())) score += 2;
      for (const s of j.required_skills || []) {
        if (s.length > 2 && hay.includes(s.toLowerCase())) score += 1;
      }
      if (!best || score > best.score) best = { jd: j, score };
    }
    return best && best.score >= 4 ? best.jd : null;
  }, [jdText, linkedJd, jdFile, openJds]);

  async function saveAsRequirement() {
    const text = jdText.trim();
    if (!text) return;
    const title = (text.split("\n").find((l) => l.trim().length > 3) || "Pasted requirement")
      .replace(/[#*_>•-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    setSavingJd(true);
    try {
      const jd = await jdApi.create({ title, description: text });
      linkRequirement(jd);
      notification.success({
        key: `jd-created-${jd.id}`,
        message: `Requirement created — ${jd.code}`,
        description: title,
        btn: (
          <span className="flex gap-3 text-sm">
            <a href={`/admin/jds?id=${jd.id}`} target="_blank" rel="noreferrer">Open</a>
            <a
              onClick={async (e) => {
                e.preventDefault();
                try { await jdApi.remove(jd.id); } catch { /* already gone */ }
                setLinkedJd(null);
                autoFilledRef.current = "";
                notification.destroy(`jd-created-${jd.id}`);
                message.info("Requirement removed");
              }}
            >
              Undo
            </a>
          </span>
        ),
      });
    } catch (e) {
      message.error((e as Error).message || "Could not create the requirement");
    } finally { setSavingJd(false); }
  }

  /** Poll each runId until terminal. Reflects the server's queued/running
   *  phase plus queue position, so the UI can show "In queue · 2 of 4". */
  async function pollBatch(runIds: (string | null)[], kind: "html" | "docx") {
    const POLL_INTERVAL_MS = 20000;
    const POLL_TIMEOUT_MS = 15 * 60 * 1000;  // 15 min per item
    await Promise.all(
      runIds.map(async (runId, i) => {
        if (!runId) return;
        const startedAt = Date.now();
        while (true) {
          if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
            setBatch((prev) => prev ? {
              ...prev,
              items: prev.items.map((x, idx) => idx === i ? { ...x, status: "failed", error: "Timed out waiting for analysis" } : x),
            } : prev);
            return;
          }
          try {
            const s = kind === "html"
              ? await resumeApi.analyzeHtmlAsyncStatus(runId)
              : await resumeApi.analyzeAdhocAsyncStatus(runId);
            if (s.status === "succeeded" && s.result) {
              setBatch((prev) => prev ? {
                ...prev,
                items: prev.items.map((x, idx) => idx === i ? { ...x, status: "done", result: s.result, queuePosition: null, queueSize: null } : x),
              } : prev);
              return;
            }
            if (s.status === "failed") {
              setBatch((prev) => prev ? {
                ...prev,
                items: prev.items.map((x, idx) => idx === i ? { ...x, status: "failed", error: s.error || "Analysis failed" } : x),
              } : prev);
              return;
            }
            // queued or running — reflect phase + queue position.
            setBatch((prev) => prev ? {
              ...prev,
              items: prev.items.map((x, idx) => idx === i ? {
                ...x,
                status: s.status === "running" ? "running" : "queued",
                queuePosition: s.queue_position ?? null,
                queueSize: s.queue_size ?? null,
              } : x),
            } : prev);
          } catch {
            // Transient — keep polling unless we hit the timeout above.
          }
          await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
        }
      })
    );
  }

  /** Poll a single async run_id and drive single-file state.
   *
   *  `kind === "html"` writes the result into `htmlResult` (HTML template flow).
   *  `kind === "docx"` writes into `result` (DOCX adhoc flow).
   *
   *  Transient network errors are swallowed so a flaky connection never marks
   *  the run failed — the backend's status is the only source of truth. */
  async function pollSingle(runId: string, kind: "html" | "docx"): Promise<"succeeded" | "failed" | "timeout"> {
    const POLL_INTERVAL_MS = 20000;
    const POLL_TIMEOUT_MS = 15 * 60 * 1000;
    const startedAt = Date.now();
    while (true) {
      if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
        setSinglePhase(null);
        message.error("Timed out waiting for analysis");
        return "timeout";
      }
      try {
        const s = kind === "html"
          ? await resumeApi.analyzeHtmlAsyncStatus(runId)
          : await resumeApi.analyzeAdhocAsyncStatus(runId);
        if (s.status === "succeeded" && s.result) {
          if (kind === "html") setHtmlResult(s.result as HtmlAnalyzeResponse);
          else setResult(s.result as AdhocAnalyzeResponse);
          setSinglePhase(null);
          return "succeeded";
        }
        if (s.status === "failed") {
          setSinglePhase(null);
          message.error(s.error || "Analysis failed");
          return "failed";
        }
        setSinglePhase({
          status: s.status === "running" ? "running" : "queued",
          queuePosition: s.queue_position ?? null,
          queueSize: s.queue_size ?? null,
        });
      } catch {
        // Transient — keep polling.
      }
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
  }

  // On mount, re-attach to any in-flight batch left over from a previous
  // session (refresh, navigation, browser-close). The user can come back to
  // this tab and watch their jobs finish.
  useEffect(() => {
    let cancelled = false;
    try {
      const rawBatch = localStorage.getItem(BATCH_LS_KEY);
      if (rawBatch) {
        const snap = JSON.parse(rawBatch) as BatchSnapshot;
        if (snap && Array.isArray(snap.runIds) && snap.runIds.length > 0) {
          const items: BatchItem[] = snap.cvs.map((cv, i) => ({
            cv,
            status: snap.runIds[i] ? "queued" : "failed",
            error: snap.runIds[i] ? undefined : "Lost track of this job",
          }));
          setBatch({ isHtml: snap.isHtml, items, runIds: snap.runIds });
          setRunning(true);
          void (async () => {
            await pollBatch(snap.runIds, snap.isHtml ? "html" : "docx");
            if (cancelled) return;
            try { localStorage.removeItem(BATCH_LS_KEY); } catch { /* ignore */ }
            setRunning(false);
          })();
          return;  // batch takes precedence over a stray single snapshot
        }
      }
      const rawSingle = localStorage.getItem(SINGLE_LS_KEY);
      if (rawSingle) {
        const snap = JSON.parse(rawSingle) as SingleSnapshot;
        if (snap && snap.runId) {
          setCvs([snap.cv]);
          setSinglePhase({ status: "queued" });
          setRunning(true);
          void (async () => {
            await pollSingle(snap.runId, snap.kind || "html");
            if (cancelled) return;
            try { localStorage.removeItem(SINGLE_LS_KEY); } catch { /* ignore */ }
            setRunning(false);
          })();
        }
      }
    } catch {
      try { localStorage.removeItem(BATCH_LS_KEY); } catch { /* ignore */ }
      try { localStorage.removeItem(SINGLE_LS_KEY); } catch { /* ignore */ }
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run() {
    if (cvs.length === 0 || !templateKey || !canRun) return;
    if (abortRef.current) abortRef.current.abort();
    abortRef.current = new AbortController();

    setRunning(true);
    setResult(null);
    setHtmlResult(null);

    const isHtml = templateKey.startsWith("html:");

    // ─ Single-file path ─
    // Both HTML and DOCX-adhoc go through the async backend + poll so the
    // run survives leaving the page (persisted to localStorage and rehydrated
    // on mount). The browser holds the HTTP request open only for the ~100ms
    // enqueue — no more gateway timeouts mid-analysis.
    if (cvs.length === 1) {
      const baseJd = buildJdPayload();
      setSinglePhase({ status: "queued" });
      try {
        let run_id: string;
        const kind: "html" | "docx" = isHtml ? "html" : "docx";
        if (isHtml) {
          const code = templateKey!.slice("html:".length);
          const r = await resumeApi.analyzeHtmlAsync({
            template_code: code,
            cv_s3_key: cvs[0].s3_key, cv_filename: cvs[0].filename,
            ...baseJd,
          });
          run_id = r.run_id;
        } else {
          const id = templateKey!.slice("docx:".length);
          const r = await resumeApi.analyzeAdhocAsync({
            template_id: id,
            cv_s3_key: cvs[0].s3_key, cv_filename: cvs[0].filename,
            ...baseJd,
          });
          run_id = r.run_id;
        }
        try {
          const snap: SingleSnapshot = { cv: cvs[0], runId: run_id, kind };
          localStorage.setItem(SINGLE_LS_KEY, JSON.stringify(snap));
        } catch { /* quota / disabled — ignore */ }

        const outcome = await pollSingle(run_id, kind);
        try { localStorage.removeItem(SINGLE_LS_KEY); } catch { /* ignore */ }
        // Screened profile → requirement, no ceremony: a linked run lands on
        // the JD as an "In process" profile (candidate deduped server-side).
        if (outcome === "succeeded" && linkedJd) {
          try {
            await jdApi.attachRun(linkedJd.id, run_id);
            message.success(`Profile attached to ${linkedJd.title} — In process`);
          } catch (e) {
            message.warning(`Analysed, but attaching to ${linkedJd.title} failed: ${(e as Error).message}`);
          }
        }
      } catch (e) {
        setSinglePhase(null);
        message.error((e as Error).message || "Analysis failed");
      } finally {
        setRunning(false);
      }
      return;
    }

    // ─ Batch path ─
    // For HTML templates we use the async backend: enqueue every CV up-front
    // (no long-running HTTP request held open per CV), then poll status. This
    // sidesteps nginx/CloudFront timeouts on slow renders.
    // DOCX adhoc batches still run sync with a small concurrency cap.
    const items: BatchItem[] = cvs.map((cv) => ({ cv, status: "pending" }));
    setBatch({ isHtml, items });

    // Batch path — same enqueue+poll shape for both HTML and DOCX adhoc.
    const baseJd = buildJdPayload();
    const kind: "html" | "docx" = isHtml ? "html" : "docx";

    // Enqueue all jobs in parallel; backend returns a run_id immediately.
    const runIds: (string | null)[] = await Promise.all(
      items.map(async (it, i) => {
        setBatch((prev) => prev ? {
          ...prev,
          items: prev.items.map((x, idx) => idx === i ? { ...x, status: "queued" } : x),
        } : prev);
        try {
          if (isHtml) {
            const code = templateKey!.slice("html:".length);
            const r = await resumeApi.analyzeHtmlAsync({
              template_code: code,
              cv_s3_key: it.cv.s3_key, cv_filename: it.cv.filename,
              ...baseJd,
            });
            return r.run_id;
          }
          const id = templateKey!.slice("docx:".length);
          const r = await resumeApi.analyzeAdhocAsync({
            template_id: id,
            cv_s3_key: it.cv.s3_key, cv_filename: it.cv.filename,
            ...baseJd,
          });
          return r.run_id;
        } catch (e) {
          setBatch((prev) => prev ? {
            ...prev,
            items: prev.items.map((x, idx) => idx === i ? { ...x, status: "failed", error: (e as Error).message } : x),
          } : prev);
          return null;
        }
      })
    );

    // Persist the batch so a refresh / navigation can re-attach.
    setBatch((prev) => prev ? { ...prev, runIds } : prev);
    try {
      const snap: BatchSnapshot = { isHtml, cvs: items.map((it) => it.cv), runIds };
      localStorage.setItem(BATCH_LS_KEY, JSON.stringify(snap));
    } catch { /* quota / disabled — ignore */ }

    await pollBatch(runIds, kind);
    // Attach every successful run of this batch to the linked requirement —
    // the endpoint rejects failed/timed-out runs, so those skip silently.
    if (linkedJd) {
      let attached = 0;
      for (const rid of runIds) {
        if (!rid) continue;
        try { await jdApi.attachRun(linkedJd.id, rid); attached += 1; }
        catch { /* run not succeeded — skip */ }
      }
      if (attached > 0) {
        message.success(`${attached} profile${attached === 1 ? "" : "s"} attached to ${linkedJd.title} — In process`);
      }
    }

    // Clear the snapshot once every item has reached a terminal state.
    try { localStorage.removeItem(BATCH_LS_KEY); } catch { /* ignore */ }

    setRunning(false);
  }

  function reset() {
    if (abortRef.current) abortRef.current.abort();
    setCvs([]); setJdText(""); setLinkedJd(null); autoFilledRef.current = ""; setJdFile(null);
    setResult(null); setHtmlResult(null); setBatch(null); setSinglePhase(null);
    try { localStorage.removeItem(SINGLE_LS_KEY); } catch { /* ignore */ }
    try { localStorage.removeItem(BATCH_LS_KEY); } catch { /* ignore */ }
  }

  // Cmd/Ctrl + Enter → analyze
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        if (canRun) run();
        // The advertised shortcut must never be a silent no-op — say what is
        // missing rather than letting the keypress vanish.
        else if (!running && missing.length > 0) {
          message.info(`Add ${missing.join(" and ")} first, then ⌘↵ runs it`);
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRun, running, missing.join("|")]);

  const templateOptions = [
    ...((htmlTemplates || []).map((t) => ({
      value: `html:${t.code}`,
      label: t.name,
      hint: "Live preview · PDF + Word",
    }))),
    ...((docxTemplates || []).map((t) => ({
      value: `docx:${t.id}`,
      label: t.name,
      hint: t.category ? `${t.category} · DOCX` : "DOCX",
    }))),
  ];

  const isHtmlTemplate = templateKey?.startsWith("html:");
  const htmlTemplateCode = isHtmlTemplate ? templateKey!.slice("html:".length) : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] gap-5 lg:items-stretch">
      {/* LEFT — inputs */}
      <div className="lg:sticky lg:top-4 self-start flex flex-col gap-3 lg:max-h-[calc(100vh-2rem)]">
        <div className="flex-1 min-h-0 overflow-auto pr-1 -mr-1 space-y-2.5 rounded-xl">
          {/* Step 1 */}
          <Step
            number={1}
            title={cvs.length > 1 ? `Resumes · ${cvs.length}` : "Resume"}
            hint="PDF or DOCX. Drop multiple to batch."
            done={cvs.length > 0}
          >
            <div className="space-y-1.5">
              {cvs.map((c) => (
                <FileChip key={c.s3_key} file={c} onRemove={() => removeCv(c.s3_key)} />
              ))}
              <DropZone
                accept={RESUME_TYPES.join(",")}
                uploading={cvUploading}
                onUpload={handleCvUpload}
                idleLine={cvs.length === 0 ? "Drop your resume here" : "Add more"}
                idleSub={cvs.length === 0 ? "or click to browse · PDF, DOC, DOCX · single or many" : "Drop or click — runs as a batch"}
                multiple
              />
            </div>
          </Step>

          {/* Step 2 */}
          <Step number={2} title="Job description" hint="Optional. Link a requirement, paste, or attach." done={hasJd}>
            {/* Parallel, not modal: the requirement link and the JD text are
                two fields shown together — picking fills the box, pasting
                never unlinks. Usage data: pasting is ~100% of runs, so the
                box is always visible; upload (11 uses ever) is the 📎. */}
            <div className="flex gap-2">
              <Select
                showSearch optionFilterProp="label" allowClear
                placeholder="Link a requirement (optional)…"
                className="flex-1 min-w-0"
                value={linkedJd?.id}
                onChange={(id) => linkRequirement(openJds.find((j) => j.id === id) || null)}
                options={openJds.map((j) => ({
                  value: j.id,
                  label: `${j.title}${j.client_company_name ? ` — ${j.client_company_name}` : ""}`,
                  jd: j,
                }))}
                optionRender={(o) => {
                  const j = (o.data as { jd: JobDescription }).jd;
                  const days = j.created_at
                    ? Math.max(0, Math.round((new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime()
                        - new Date(new Date(j.created_at).getFullYear(), new Date(j.created_at).getMonth(), new Date(j.created_at).getDate()).getTime()) / 86400000))
                    : null;
                  const age = days == null ? "" : days === 0 ? "today" : days === 1 ? "yesterday" : `${days}d`;
                  const yoe = j.years_of_experience_min != null || j.years_of_experience_max != null
                    ? `${j.years_of_experience_min ?? "?"}–${j.years_of_experience_max ?? "?"} yrs`
                    : null;
                  const prio = j.priority === "high" ? "text-red-600 dark:text-red-400" : j.priority === "medium" ? "text-amber-600 dark:text-amber-400" : "text-ink-3";
                  return (
                    <div className="py-0.5">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="text-[13px] font-semibold truncate">{j.title}</span>
                        {j.priority && <span className={`text-[10px] font-bold uppercase ${prio} flex-none`}>{j.priority}</span>}
                        <span className="text-[10px] text-ink-3 tabular-nums ml-auto flex-none">{age}</span>
                      </div>
                      <div className="text-xs text-ink-3 truncate">
                        {[
                          j.client_company_name,
                          j.location,
                          yoe,
                          `${j.placed_count ?? 0}/${j.positions ?? 1} filled`,
                          j.submission_count ? `${j.submission_count} submitted` : "no submissions",
                          j.assigned_to_user_name ? `→ ${j.assigned_to_user_name}` : "unassigned",
                        ].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                  );
                }}
                notFoundContent="No open requirements."
              />
              <Tooltip title="Upload a JD file instead">
                <Upload accept={JD_TYPES.join(",")} showUploadList={false} beforeUpload={handleJdUpload} disabled={jdUploading}>
                  <Button icon={<PaperClipOutlined />} loading={jdUploading} />
                </Upload>
              </Tooltip>
            </div>
            {jdFile && (
              <div className="mt-2"><FileChip file={jdFile} onRemove={() => setJdFile(null)} /></div>
            )}
            <div className="mt-2">
              <Input.TextArea
                rows={4}
                value={jdText}
                onChange={(e) => setJdText(e.target.value)}
                placeholder="Paste the role description, must-haves, and nice-to-haves..."
                className="!resize-none"
                disabled={!!jdFile}
              />
              <div className="mt-1 flex items-center gap-2 text-[11px] text-ink-3 min-h-[22px]">
                <span className="tabular-nums">
                  {jdText.trim().length < 200 ? `Min ~200 characters · ${jdText.length}` : `${jdText.length.toLocaleString()} chars`}
                </span>
                <span className="flex-1" />
                {linkedJd ? (
                  <button
                    type="button"
                    onClick={() => linkRequirement(null)}
                    className="inline-flex items-center gap-1 rounded-full bg-indigo-600 text-white px-2.5 py-0.5 text-[11px] font-medium max-w-[65%] truncate"
                    title="Linked — click to unlink"
                  >
                    ✓ {linkedJd.title}{linkedJd.client_company_name ? ` · ${linkedJd.client_company_name}` : ""} ✕
                  </button>
                ) : suggestedJd ? (
                  <button
                    type="button"
                    onClick={() => linkRequirement(suggestedJd)}
                    className="inline-flex items-center gap-1 rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-900/25 text-indigo-700 dark:text-indigo-400 px-2.5 py-0.5 text-[11px] font-medium max-w-[65%] truncate"
                  >
                    ⚡ Looks like {suggestedJd.title}{suggestedJd.client_company_name ? ` · ${suggestedJd.client_company_name}` : ""} — link
                  </button>
                ) : jdText.trim().length >= 200 && !jdFile ? (
                  <button
                    type="button"
                    onClick={saveAsRequirement}
                    disabled={savingJd}
                    className="inline-flex items-center gap-1 rounded-full border border-dashed border-line text-ink-2 hover:text-indigo-600 dark:hover:text-indigo-400 dark:hover:text-indigo-400 hover:border-indigo-300 dark:hover:border-indigo-700 dark:hover:border-indigo-700 px-2.5 py-0.5 text-[11px] font-medium"
                  >
                    ＋ Save as requirement
                  </button>
                ) : null}
              </div>
            </div>
          </Step>

          {/* Step 3 — auto-selected from the linked requirement's client
              (Satish, 2026-08-27). Still a Select: a default, not a lock. */}
          <Step
            number={3}
            title="Template"
            hint={templateSource ? "Set from the linked requirement — change if needed." : "Choose how the rewritten resume looks."}
            done={!!templateKey}
          >
            <Select
              placeholder="Pick a template"
              className="!w-full"
              value={templateKey} onChange={onTemplateChange}
              options={templateOptions.map((t) => ({ value: t.value, label: t.label, hint: t.hint }))}
              optionRender={(o) => {
                const opt = templateOptions.find((t) => t.value === o.value);
                return (
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate">{o.label}</span>
                    <span className="text-[11px] text-ink-3 shrink-0">{opt?.hint}</span>
                  </div>
                );
              }}
              notFoundContent={templateOptions.length === 0 ? "No templates available" : "No matches"}
            />
            {templateSource && (
              <p className="mt-1.5 text-[11px] text-ink-2">
                {templateSource.fromClient
                  ? <>Set from <span className="font-medium text-ink">{templateSource.label}</span> — change it if this resume needs a different look.</>
                  : <>Using the <span className="font-medium text-ink">house template</span> — this client has no template set.</>}
              </p>
            )}
            {templateOptions.length === 0 && (
              <p className="mt-2 text-[11px] text-ink-2">
                Add a template in the{" "}
                <a href="/admin/resume-analyzer/templates" className="text-indigo-600 dark:text-indigo-400 hover:underline">Templates</a> tab.
              </p>
            )}
          </Step>
        </div>

        {/* Sticky CTA */}
        <div className="shrink-0 border-t border-line pt-3 flex items-center gap-2 flex-wrap">
          <Tooltip title={!canRun && !running && missing.length > 0 ? `Needs ${missing.join(" and ")}` : undefined}>
          <Button
            type="primary"
            icon={<ThunderboltOutlined />}
            loading={running}
            disabled={!canRun}
            onClick={run}
          >
            {running
              ? (isBatch ? "Analysing batch…" : "Analysing…")
              : (isBatch ? `Analyse ${cvs.length} resumes` : "Analyse resume")}
          </Button>
          </Tooltip>
          <kbd
            title="Cmd/Ctrl + Enter"
            className="hidden sm:inline-flex items-center h-6 px-1.5 rounded-md border border-line bg-surface-2 text-[11px] font-medium text-ink-2"
          >
            ⌘↵
          </kbd>
          {!running && missing.length > 0 && (
            <span className="text-xs text-ink-2">Needs {missing.join(" and ")}</span>
          )}
          <span className="flex-1" />
          {(cvs.length > 0 || jdText || jdFile || result || htmlResult || batch) && (
            <Button type="text" size="small" onClick={reset} disabled={running}>
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* RIGHT — output. Fills the viewport beside the sticky rail so the
          result panel isn't a short card in a tall empty column. */}
      <div className="min-w-0 flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start lg:h-[calc(100vh-8rem)] lg:min-h-[560px] [&>*]:lg:flex-1 [&>*]:lg:min-h-0 [&>*]:lg:flex [&>*]:lg:flex-col">
        {batch ? (
          <BatchPanel batch={batch} running={running} onAgain={run} />
        ) : running ? (
          <LoadingPanel phase={singlePhase} />
        ) : htmlResult ? (
          <HtmlResultPanel result={htmlResult} onAgain={run} />
        ) : result ? (
          <DocxResultPanel result={result} onAgain={run} />
        ) : htmlTemplateCode ? (
          <TemplatePreviewPanel code={htmlTemplateCode} canRun={canRun} onRun={run} />
        ) : (
          <EmptyPanel canRun={canRun} onRun={run} />
        )}
      </div>
    </div>
  );
}

/* ─── Step card (Timesheets card idiom: header rule + body) ─────────────── */

function Step({
  number, title, hint, done = false, children,
}: { number: number; title: string; hint?: string; done?: boolean; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-surface overflow-hidden lg:overflow-y-auto">
      <div className="px-4 py-2.5 border-b border-line flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 shrink-0">
          <span
            aria-label={done ? `Step ${number} done` : `Step ${number}`}
            className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums shrink-0 transition-colors ${
              done ? "bg-emerald-500 text-white" : "bg-indigo-50 dark:bg-indigo-900/25 text-indigo-700 dark:text-indigo-400"
            }`}
          >
            {done ? <CheckOutlined className="text-[10px]" /> : number}
          </span>
          <span className="text-sm font-semibold text-ink whitespace-nowrap">{title}</span>
        </span>
        {/* Hint yields first: title never truncates, hint does. */}
        {hint && <span className="text-xs text-ink-2 truncate min-w-0 hidden md:block">{hint}</span>}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

/* ─── Drop zone (idle / drag / uploading states) ───────────────────────── */

function DropZone({
  accept, uploading, onUpload, idleLine, idleSub, multiple = false,
}: {
  accept: string;
  uploading: boolean;
  onUpload: (file: File) => Promise<boolean> | boolean;
  idleLine: string;
  idleSub: string;
  multiple?: boolean;
}) {
  const [drag, setDrag] = useState(false);
  return (
    <div
      className={`rounded-lg transition-all duration-150 ${
        drag ? "ring-2 ring-indigo-300 dark:ring-indigo-700 bg-indigo-50/40 dark:bg-indigo-900/25" : ""
      }`}
      onDragEnter={() => setDrag(true)}
      onDragLeave={() => setDrag(false)}
      onDrop={() => setDrag(false)}
    >
      <Upload.Dragger
        beforeUpload={(f) => onUpload(f)}
        multiple={multiple} maxCount={multiple ? undefined : 1} showUploadList={false}
        accept={accept} disabled={uploading}
        className="!rounded-lg !border-dashed"
      >
        <div className="px-3 py-2.5">
          {uploading ? (
            <div className="flex items-center justify-center gap-2 py-0.5">
              <Spin size="small" />
              <span className="text-sm text-ink-2">Uploading...</span>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-3">
              <UploadOutlined className={`text-lg ${drag ? "text-indigo-500" : "text-ink-3"} transition-colors`} />
              <div className="text-left">
                <div className="text-sm font-medium text-ink leading-tight">
                  {drag ? "Drop to upload" : idleLine}
                </div>
                <div className="text-[11px] text-ink-3 leading-tight mt-0.5">{idleSub}</div>
              </div>
            </div>
          )}
        </div>
      </Upload.Dragger>
    </div>
  );
}

/* ─── Uploaded file chip ───────────────────────────────────────────────── */

function FileChip({ file, onRemove }: { file: UploadedFile; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border border-line bg-surface-2/40">
      <FileOutlined className="text-ink-3" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-ink truncate leading-tight">{file.filename}</div>
        <div className="text-[11px] text-ink-2 inline-flex items-center gap-1.5 leading-tight">
          <CheckCircleFilled className="text-emerald-500 text-[10px]" /> Uploaded
          {file.size ? <><span className="text-ink-3">·</span><span className="tabular-nums">{fmtBytes(file.size)}</span></> : null}
        </div>
      </div>
      <button
        onClick={onRemove}
        className="text-ink-3 hover:text-red-500 transition-colors p-1 rounded-md hover:bg-surface"
        aria-label="Remove"
      >
        <CloseOutlined className="text-xs" />
      </button>
    </div>
  );
}

/* ─── Right pane: empty / template preview / loading / result ─────────── */

function EmptyPanel({ canRun, onRun }: { canRun: boolean; onRun: () => void }) {
  return (
    <div className="rounded-xl border border-line bg-surface min-h-[420px] flex items-center justify-center h-full">
      <EmptyState
        title="Result will appear here"
        description="Add a resume, give us a JD, pick a template — we'll surface a match score, gaps, and a tailored CV."
        primaryAction={canRun ? { label: "Analyse resume", onClick: onRun, icon: <ThunderboltOutlined /> } : undefined}
      />
    </div>
  );
}

function LoadingPanel({ phase }: {
  phase?: { status: "queued" | "running"; queuePosition?: number | null; queueSize?: number | null } | null;
}) {
  // The bar is ambience: it ramps to 90% so the panel looks alive, but the
  // NUMBER is no longer shown — the backend has only said queued/running, and
  // printing "47%" was a made-up claim next to a real queue position.
  const [pct, setPct] = useState(2);
  const queuedNow = phase?.status === "queued";
  useEffect(() => {
    // While queued nothing is happening — hold the bar rather than pretend progress.
    if (queuedNow) { setPct(4); return; }
    let p = 4;
    const id = setInterval(() => {
      // Slow down as we approach the cap so the bar doesn't sit flat at 90.
      const remaining = 90 - p;
      const step = Math.max(0.4, remaining * 0.04);
      p = Math.min(90, p + step);
      setPct(Math.round(p * 10) / 10);
    }, 350);
    return () => clearInterval(id);
  }, [queuedNow]);

  const isQueued = phase?.status === "queued";
  const headerLabel = (() => {
    if (!phase) return "Analysing resume";
    if (phase.status === "queued") {
      if (phase.queuePosition && phase.queueSize) {
        return `In queue · ${phase.queuePosition} of ${phase.queueSize}`;
      }
      return "In queue";
    }
    return "Processing on the server";
  })();

  return (
    <div className="rounded-xl border border-line bg-surface overflow-hidden lg:overflow-y-auto">
      {/* TOP progress header */}
      <div className="px-5 pt-4 pb-3 border-b border-line">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-ink tracking-tight">{headerLabel}</span>
          <span className="text-sm text-ink-3">
            {isQueued ? "waiting for a worker" : "usually under a minute"}
          </span>
        </div>
        <ProgressBar pct={pct} tone={isQueued ? "attention" : "progress"} ariaLabel="Run progress" />
        <div className="text-[11px] text-ink-3 mt-1.5">
          {phase
            ? <>Safe to leave this tab — pick up where you left off in <strong className="text-ink-2 font-medium">My runs</strong>.</>
            : <>Typically 20–40s. We&apos;ll surface a match score, gaps, and a tailored CV.</>}
        </div>
      </div>

      {/* Body skeleton */}
      <div className="p-5 space-y-4">
        <Skeleton className="!block h-3 w-2/5" />
        <Skeleton className="!block h-[420px] w-full !rounded-lg" />
        <div className="space-y-2">
          <Skeleton className="!block h-3 w-1/4" />
          <Skeleton className="!block h-3 w-3/4" />
          <Skeleton className="!block h-3 w-2/3" />
        </div>
      </div>
    </div>
  );
}

/** Inline-editable filename. Click to edit, Enter saves, Esc cancels.
 *  Shows the extension as muted suffix; only the basename is editable. */
function FilenameField({
  basename, ext, onChange, className,
}: {
  basename: string;
  ext: string;
  onChange: (next: string) => void;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(basename);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => { setDraft(basename); }, [basename]);
  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  function commit() {
    const cleaned = sanitizeName(draft) || basename;
    onChange(cleaned);
    setDraft(cleaned);
    setEditing(false);
  }
  function cancel() {
    setDraft(basename);
    setEditing(false);
  }

  if (!editing) {
    return (
      <button
        onClick={() => setEditing(true)}
        title="Click to rename"
        className={`group inline-flex items-center gap-1.5 min-w-0 text-left text-sm text-ink-2 hover:text-ink transition-colors px-2 py-1 -mx-2 -my-1 rounded-md hover:bg-surface-2 ${className || ""}`}
      >
        <span className="truncate font-medium">{basename}</span>
        <span className="text-ink-3 shrink-0">{ext}</span>
        <EditOutlined className="text-[11px] text-ink-3 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
      </button>
    );
  }

  return (
    <div className={`inline-flex items-center gap-0 min-w-0 rounded-md border border-indigo-300 dark:border-indigo-700 bg-surface focus-within:ring-2 focus-within:ring-indigo-100 ${className || ""}`}>
      <input
        ref={inputRef}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          else if (e.key === "Escape") { e.preventDefault(); cancel(); }
        }}
        className="flex-1 min-w-0 px-2 py-1 text-sm bg-transparent border-0 outline-none text-ink"
        spellCheck={false}
      />
      <span className="px-2 py-1 text-sm text-ink-3 border-l border-line shrink-0">{ext}</span>
    </div>
  );
}

function ScoreBadge({ score }: { score: number }) {
  const tone = score >= 80 ? "good" : score >= 60 ? "warn" : "bad";
  const dotCls =
    tone === "good" ? "bg-emerald-500" :
    tone === "warn" ? "bg-amber-500" : "bg-red-500";
  return (
    <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-surface-2 border border-line">
      <span className={`h-1.5 w-1.5 rounded-full ${dotCls}`} />
      <span className="text-sm font-semibold tabular-nums tracking-tight text-ink">{score}%</span>
    </span>
  );
}

/* ─── Result: HTML flow (preview + dual download) ──────────────────────── */

function HtmlResultPanel({
  result, onAgain,
}: { result: HtmlAnalyzeResponse; onAgain: () => void }) {
  const after = result.score_after ?? result.score_pct ?? 0;
  const before = result.score_before;
  const delta = before != null ? after - before : null;
  const applied = result.applied_recommendations.length > 0
    ? result.applied_recommendations
    : result.recommendations;

  const initialBasename = defaultBasename(result.resume, result.pdf_filename);
  const pdfExt = getExt(result.pdf_filename, ".pdf");
  const docxExt = result.docx_filename ? getExt(result.docx_filename, ".docx") : ".docx";
  const [basename, setBasename] = useState(initialBasename);
  // Reset the name only when a NEW result lands. Depending on result.resume
  // (an object recreated on every parent render) refired this constantly and
  // wiped a filename the user was mid-way through renaming.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setBasename(defaultBasename(result.resume, result.pdf_filename)); }, [result.pdf_filename]);

  return (
    <div className="rounded-xl border border-line bg-surface overflow-hidden lg:overflow-y-auto">
      {/* TOP HEADER — score + filename rename + downloads */}
      <div className="px-5 py-3.5 border-b border-line flex items-center gap-3 flex-wrap">
        <ScoreBadge score={after} />
        {delta != null && delta !== 0 && (
          <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold tabular-nums ${
            delta > 0 ? "bg-emerald-50 dark:bg-emerald-900/25 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800" :
                       "bg-red-50 dark:bg-red-900/25 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800"
          }`}>
            {delta > 0 ? "+" : ""}{delta} from {before}
          </span>
        )}
        <FilenameField
          basename={basename}
          ext={pdfExt}
          onChange={setBasename}
          className="flex-1 min-w-[180px]"
        />
        <Button
          type="primary"
          icon={<DownloadOutlined />}
          onClick={() => downloadAs(result.pdf_url, `${basename || "resume"}${pdfExt}`)}
        >
          Download PDF
        </Button>
        {result.docx_url ? (
          <Button
            icon={<DownloadOutlined />}
            onClick={() => downloadAs(result.docx_url!, `${basename || "resume"}${docxExt}`)}
          >
            .docx
          </Button>
        ) : null}
        <Tooltip title="Run again with current inputs">
          <button
            onClick={onAgain}
            className="text-ink-3 hover:text-ink transition-colors p-1.5"
            aria-label="Run again"
          >
            <ReloadOutlined />
          </button>
        </Tooltip>
      </div>

      {/* PREVIEW */}
      <PreviewSection
        cleanHtml={result.preview_html}
        highlightedHtml={result.preview_html_highlighted}
      />

      {/* APPLIED RECS */}
      {applied.length > 0 && (
        <div className="px-5 py-4 border-t border-line">
          <div className="text-[11px] uppercase tracking-wider font-medium text-ink-3 mb-2">
            What changed
          </div>
          <ul className="space-y-1.5">
            {applied.map((r, i) => (
              <li key={i} className="flex gap-2 text-sm text-ink leading-relaxed">
                <CheckCircleFilled className="text-emerald-500 mt-0.5 shrink-0 text-xs" />
                <span>{r}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-ink-3">
            Highlighted in yellow above; downloads come out clean.
          </p>
        </div>
      )}

      {/* META */}
      <MetaStrip
        model={result.model}
        tokens={result.total_tokens}
        durationMs={result.duration_ms}
      />
    </div>
  );
}

/* ─── Result: legacy DOCX flow ─────────────────────────────────────────── */

function DocxResultPanel({
  result, onAgain,
}: { result: AdhocAnalyzeResponse; onAgain: () => void }) {
  const score = result.score_pct ?? 0;
  // Legacy DOCX flow doesn't return a parsed resume; fall back to filename only.
  const initialBasename = defaultBasename(undefined, result.output_filename);
  const ext = getExt(result.output_filename, ".docx");
  const [basename, setBasename] = useState(initialBasename);
  useEffect(() => { setBasename(defaultBasename(undefined, result.output_filename)); }, [result.output_filename]);

  return (
    <div className="rounded-xl border border-line bg-surface overflow-hidden lg:overflow-y-auto">
      {/* TOP HEADER */}
      <div className="px-5 py-3.5 border-b border-line flex items-center gap-3 flex-wrap">
        <ScoreBadge score={score} />
        <FilenameField
          basename={basename}
          ext={ext}
          onChange={setBasename}
          className="flex-1 min-w-[180px]"
        />
        <Button
          type="primary"
          icon={<DownloadOutlined />}
          onClick={() => downloadAs(result.output_url, `${basename || "resume"}${ext}`)}
        >
          Download
        </Button>
        <Tooltip title="Run again">
          <button onClick={onAgain} className="text-ink-3 hover:text-ink transition-colors p-1.5">
            <ReloadOutlined />
          </button>
        </Tooltip>
      </div>

      {result.recommendations.length > 0 && (
        <div className="px-5 py-4 border-b border-line">
          <div className="text-[11px] uppercase tracking-wider font-medium text-ink-3 mb-2">
            Recommendations
          </div>
          <ul className="space-y-1.5">
            {result.recommendations.map((r, i) => (
              <li key={i} className="flex gap-2 text-sm text-ink leading-relaxed">
                <span className="text-indigo-500 mt-0.5">•</span>
                <span>{r}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <MetaStrip
        model={result.model}
        tokens={result.total_tokens}
        durationMs={result.duration_ms}
      />
    </div>
  );
}

/* ─── HTML preview iframe + highlight toggle ───────────────────────────── */

function PreviewSection({
  cleanHtml, highlightedHtml,
}: { cleanHtml: string; highlightedHtml: string | null }) {
  const [showHighlights, setShowHighlights] = useState(true);
  const html = showHighlights && highlightedHtml ? highlightedHtml : cleanHtml;
  return (
    <div className="bg-surface-2/40 px-5 py-4 flex-1 min-h-0 flex flex-col">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] uppercase tracking-wider font-medium text-ink-3">Preview</span>
        {highlightedHtml && (
          <Checkbox
            checked={showHighlights}
            onChange={(e) => setShowHighlights(e.target.checked)}
            className="!text-[11px] !text-ink-2"
          >
            Highlight changes
          </Checkbox>
        )}
      </div>
      <iframe
        srcDoc={html}
        title="Resume preview"
        sandbox=""
        className="w-full flex-1 min-h-[520px] bg-surface rounded-lg border border-line"
      />
    </div>
  );
}

/* ─── Sample-data live template preview (before analysis) ──────────────── */

const SAMPLE_RESUME_FOR_THUMB = {
  name: "MEHUL",
  title: "Data Platform Engineer",
  headline_skills: "Python, AWS, Docker/K8s, CI/CD, AI/ML Pipelines",
  years_experience: "4 Years",
  summary_bullets: [
    "4 years of experience transitioning from backend/software engineering into data and AI platform engineering, building production-grade systems across healthcare, fintech, and SaaS platforms — including large-scale data migration pipelines and end-to-end ML/AI systems from ingestion to deployment and monitoring.",
    "Strong software engineering fundamentals in Python, with hands-on experience building distributed, fault-tolerant data pipelines (Celery-based parallel/dispatch-worker processing at scale) — architecturally the same distributed-systems thinking required for Spark/PySpark-based data platform workloads.",
    "Hands-on experience with AWS cloud infrastructure (EC2, S3, Lambda, SageMaker, Bedrock, CloudWatch, IAM) and Docker/Kubernetes for containerized, scalable infrastructure, with CI/CD pipeline experience using Jenkins.",
    "Experience building production ETL-style pipelines with schema mapping, upsert-based ingestion, versioned/idempotent jobs, and multi-tenant data isolation — core data-platform patterns transferable to Databricks/PySpark and Delta Lake/lakehouse architectures.",
    "Strong SQL skills across MySQL, PostgreSQL, and SQLite for large-scale data validation, transformation, and reconciliation, with experience designing REST APIs and microservices (FastAPI, Flask) that expose platform and ML services to production consumers.",
    "Experience with event-driven and asynchronous processing (Celery, Redis, WebSockets) reflecting the same architectural thinking required for Kafka-based streaming platforms, and cron-based job scheduling transferable to Airflow DAG orchestration.",
    "Direct hands-on experience enabling production-ready AI/ML pipelines — fine-tuning and deploying LLMs (LLaMA, DeepSeek), building RAG systems with vector databases (ChromaDB, Pinecone), and orchestrating multi-agent systems (LangChain, LangGraph, Strands) — strong GenAI/LLM exposure directly relevant to modern AI platform infrastructure.",
    "Comfortable owning platform observability (AWS CloudWatch job monitoring and alerting) and thinks like a software engineer when solving data/AI infrastructure problems, writing clean, production-quality, well-tested code.",
    "Collaborates effectively with cross-functional engineering and ML teams to translate business requirements into scalable, reliable platform solutions.",
  ],
  skills_grouped: [
    { label: "Languages", value: "Python" },
    { label: "Distributed Systems & Data Processing", value: "Distributed/parallel task processing (Celery dispatch-worker architecture) — concepts transferable to PySpark/Spark and Databricks-based data platform workloads" },
    { label: "Cloud & Infrastructure", value: "AWS (EC2, S3, Lambda, SageMaker, Bedrock, CloudWatch, IAM), Docker, Kubernetes — infrastructure fundamentals transferable to platform-engineering ownership" },
    { label: "Streaming & Orchestration", value: "Event-driven & async processing (Celery, Redis, WebSockets — concepts transferable to Kafka streaming), cron-based job scheduling (transferable to Airflow DAG orchestration)" },
    { label: "IaC & Platform Tooling", value: "CI/CD pipeline design (Jenkins), containerized deployment patterns — working exposure to Terraform/IaC and ArgoCD-style GitOps principles" },
    { label: "Frameworks", value: "TensorFlow, PyTorch, Hugging Face Transformers, Django, Flask, FastAPI, LangChain, JAX" },
    { label: "Agentic AI Frameworks", value: "LangChain, LangGraph, Strands, Agentic AI, Prompt Engineering, Chain-of-Thought (CoT)" },
    { label: "AI/ML Tools", value: "OpenAI (GPT-3.5, GPT-4), AWS Bedrock (Claude, Titan, LLaMA), AWS SageMaker, DALL-E, MidJourney, Retrieval-Augmented Generation (RAG), Hugging Face Transformers, Scikit-learn, Keras, Pandas, MLOps fundamentals (model deployment, monitoring)" },
    { label: "Machine Learning & NLP", value: "LLM fine-tuning and optimization, model development, training, and deployment, sentiment analysis, Named Entity Recognition (NER), text classification, LLM evaluation using Hugging Face" },
    { label: "Data Engineering & ETL", value: "Large-scale Data Migration, Schema Mapping & Type Casting, Upsert-based Ingestion, Multi-tenant Parallel Processing, Data Validation & Reconciliation, Cross-database Joins & Enrichment" },
    { label: "Web Stacks", value: "FastAPI, BeautifulSoup, Scrapy, AWS (EC2, S3, Lambda, SageMaker, Bedrock), GCP" },
    { label: "DevOps / Containerization", value: "Docker, Kubernetes, Jenkins CI/CD pipelines" },
    { label: "Database Design", value: "MySQL, PostgreSQL, MongoDB, SQLite, VectorDB" },
    { label: "Practices", value: "Vibe Coding, Spec-Driven Development (SDD), Agile" },
  ],
  experience: [
    {
      company: "StrideStrong",
      start: "Jul 2025",
      summary: "StrideStrong is a mobile-first, voice-enabled fitness and wellness application tailored for older adults and individuals with mobility or balance challenges. The platform leverages advanced Computer Vision, Object Detection, and Image Processing techniques to analyze user movements during workouts.",
      tech: ["Agentic AI", "LangGraph", "Strands", "Computer Vision", "YOLOv8n-Pose", "MediaPipe", "Image Processing", "Python", "WebRTC", "LiveKit", "FastAPI", "REST APIs", "AWS Bedrock", "Docker", "Git"],
      bullets: [
        "Designed and developed computer vision pipelines for real-time workout analysis using pose estimation and object detection.",
        "Integrated YOLOv8n-Pose and MediaPipe for accurate posture detection, joint tracking, and movement analysis.",
        "Applied preprocessing techniques such as normalization, resizing, and filtering to improve inference accuracy.",
        "Built AI modules to detect incorrect posture and unsafe movements during exercises.",
        "Generated real-time feedback and corrective coaching cues based on pose analysis.",
        "Integrated vision outputs with PAX AI Assistant, orchestrated using LangGraph and Strands, for conversational and voice-based coaching.",
        "Evaluated AWS Bedrock-hosted models to compare coaching-response quality and latency for the PAX AI Assistant.",
        "Implemented WebRTC-based LiveKit communication for low-latency multi-agent interaction.",
        "Used fitness assessment data to personalize exercise plans dynamically.",
        "Ensured compliance with privacy standards including HIPAA.",
        "Collaborated with cross-functional teams to align AI logic with clinical and UX requirements.",
      ],
    },
    {
      company: "Quivio CRM Migration",
      start: "Oct 2024", end: "Jun 2025",
      summary: "Designed and implemented a scalable, AI-enhanced data migration system to transfer CRM data from on-premise MySQL (POS systems) to cloud-based PostgreSQL databases. The platform supports large-scale, multi-tenant migrations with parallel processing, automated scheduling, and intelligent data transformation — architecturally the closest analog in this portfolio to a distributed big-data ingestion/orchestration pipeline.",
      tech: ["Python", "FastAPI", "Celery", "Redis", "PostgreSQL", "MySQL", "Pandas", "NumPy", "Docker"],
      bullets: [
        "Developed end-to-end data migration pipelines from MySQL to PostgreSQL, handling 30+ CRM tables including customers, transactions, memberships, and loyalty data.",
        "Built an asynchronous, distributed task processing system using Celery with retry and fault tolerance, using a dispatch-worker architecture to split large migrations into parallel subtasks — the same distributed-processing pattern PySpark applies at cluster scale.",
        "Designed paginated data migration for handling large historical datasets efficiently.",
        "Created RESTful APIs using FastAPI to trigger and manage table-level and tenant-level migrations.",
        "Enabled bulk back-sync operations with support for concurrent multi-tenant migrations.",
        "Built upsert-based data insertion with configurable conflict resolution strategies.",
        "Developed a data transformation layer using JSON-based schema mapping and type casting.",
        "Integrated cron-based scheduling for automated recurring data synchronization — conceptually equivalent to Airflow DAG scheduling for recurring ETL jobs.",
        "Implemented migration versioning to track completed jobs and avoid duplication.",
        "Added cache invalidation mechanisms (Redis) to maintain consistency across downstream services.",
        "Performed cross-database joins and data enrichment during migration (e.g., loyalty points, pricing, segmentation), applying the same data validation and reconciliation discipline required for enterprise big-data pipelines.",
      ],
    },
    {
      company: "Text-to-SQL Query Generation",
      start: "Apr 2024", end: "Sep 2024",
      summary: "Developed an intelligent API that converts natural language queries into optimized SQL statements. The system leverages advanced LLMs and transformer-based architectures to handle complex, nested, and multi-table queries efficiently.",
      tech: ["Python", "LLaMA 3 SQL Coder", "DeepSeek R1", "PyTorch", "PEFT", "FSDP", "ChromaDB", "RAG", "Prompt Engineering", "Chain-of-Thought (CoT)", "Flask"],
      bullets: [
        "Implemented natural language to SQL conversion using LLaMA 3 SQL Coder and DeepSeek R1.",
        "Fine-tuned transformer models using PyTorch with PEFT and FSDP for optimized training.",
        "Integrated ChromaDB to retrieve schema and historical query context efficiently.",
        "Designed RAG pipelines to enhance query generation with contextual information.",
        "Applied Chain-of-Thought reasoning to improve handling of complex queries.",
        "Developed robust prompt engineering strategies to increase accuracy.",
        "Optimized SQL queries for better performance and correctness.",
        "Built scalable Flask APIs for real-time query processing.",
        "Implemented fast inference techniques including flash attention and optimized language modules.",
        "Ensured system scalability, security, and low-latency performance.",
      ],
    },
    {
      company: "TradersHub",
      start: "Oct 2023", end: "Mar 2024",
      summary: "TradersHub is an AI-powered SaaS platform that provides predictive analytics and intelligent trading recommendations. The system leverages machine learning and reinforcement learning models to analyze market trends and optimize trading strategies.",
      tech: ["Python", "Django", "TensorFlow", "Scikit-learn", "XGBoost", "Reinforcement Learning", "AWS (EC2", "S3", "Amplify", "Bedrock)", "Jenkins"],
      bullets: [
        "Built predictive models for real-time market analysis using ML and AI techniques.",
        "Developed intelligent trade recommendation systems based on market patterns.",
        "Applied reinforcement learning to create adaptive trading strategies.",
        "Evaluated AWS Bedrock-hosted LLMs to generate natural-language trade rationale summaries for end users.",
        "Deployed scalable infrastructure on AWS for handling real-time analytics.",
        "Integrated CI/CD pipelines using Jenkins for efficient deployment.",
        "Improved system performance and model accuracy through continuous optimization.",
      ],
    },
    {
      company: "PepsiCo — RAG-based Conversational AI Platform",
      start: "Apr 2023", end: "Sep 2023",
      summary: "Developed an enterprise-level conversational AI platform using RAG architecture to enable natural language interaction with structured CSV datasets. The platform supports intelligent querying, automated workflows, and real-time insights through a multi-agent architecture.",
      tech: ["Python", "FastAPI", "LangChain", "LangGraph", "Azure AI Search", "SQLite", "WebSockets", "QuickChart API", "JWT Authentication"],
      bullets: [
        "Designed and implemented a scalable RAG-based conversational AI system using LangChain and LangGraph agents.",
        "Enabled natural language querying over structured datasets using vector embeddings.",
        "Built multiple AI agents for data validation, segmentation, and automation tasks.",
        "Developed conversational memory for multi-turn interactions.",
        "Implemented JWT-based authentication and secure user workflows.",
        "Integrated QuickChart API for dynamic data visualization.",
        "Used SQLite for storing responses, audit logs, and tracking.",
        "Enabled real-time streaming using WebSockets for better user experience.",
        "Designed modular architecture to support extensibility and scalability.",
      ],
    },
    {
      company: "Veto777 Scraper",
      start: "Aug 2022", end: "Mar 2023",
      summary: "A robust web scraping solution designed to extract real-time sports betting data and trends from multiple platforms. The system ensures high data accuracy and supports analytical decision-making for betting strategies.",
      tech: ["Python", "BeautifulSoup", "Selenium", "Scrapy", "REST APIs", "PostgreSQL", "AWS (Lambda", "EC2", "CloudWatch)"],
      bullets: [
        "Developed and maintained automated scripts for real-time data scraping and ingestion.",
        "Extracted and processed sports odds and betting trends efficiently, feeding a structured PostgreSQL data store.",
        "Analyzed collected data to derive actionable insights.",
        "Scheduled and monitored scraping jobs using AWS CloudWatch, establishing job health and alerting patterns applicable to production data-pipeline monitoring.",
        "Managed data storage and integrity using PostgreSQL.",
        "Ensured system reliability and performance for continuous data extraction.",
      ],
    },
  ],
  education: [
    { degree: "Bachelor of Science", institution: "Chaudhary Charan Singh University" },
  ],
};

function TemplatePreviewPanel({
  code, canRun, onRun,
}: { code: string; canRun: boolean; onRun: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["render-preview", code],
    queryFn: () => resumeApi.renderPreview({ template_code: code, resume: SAMPLE_RESUME_FOR_THUMB }),
  });
  return (
    <div className="rounded-xl border border-line bg-surface overflow-hidden lg:overflow-y-auto">
      <div className="px-5 py-3.5 border-b border-line flex items-center gap-3">
        <FileTextOutlined className="text-ink-3" />
        <span className="text-sm font-medium text-ink">Template preview</span>
        <span className="text-[11px] text-ink-3">sample data</span>
        <span className="flex-1" />
        {canRun && (
          <Button type="primary" icon={<ThunderboltOutlined />} onClick={onRun}>
            Analyse resume
          </Button>
        )}
      </div>
      <div className="bg-surface-2/40 px-5 py-4 flex-1 min-h-0 flex flex-col">
        {isLoading || !data?.html ? (
          <div className="skeleton flex-1 min-h-[520px] !rounded-lg flex items-center justify-center text-xs text-ink-3">
            Rendering…
          </div>
        ) : (
          <iframe
            title="Template preview"
            srcDoc={data.html}
            sandbox=""
            className="w-full flex-1 min-h-[520px] bg-surface rounded-lg border border-line"
          />
        )}
      </div>
    </div>
  );
}

/* ─── Meta strip (model · tokens · duration) ───────────────────────────── */

/* ─── Batch panel — progress while running, ZIP download when done ────── */

function BatchPanel({
  batch, running, onAgain,
}: { batch: BatchState; running: boolean; onAgain: () => void }) {
  const total = batch.items.length;
  const done = batch.items.filter((it) => it.status === "done").length;
  const failed = batch.items.filter((it) => it.status === "failed").length;
  const completed = done + failed;
  const pct = total === 0 ? 0 : Math.round((completed / total) * 100);
  const allFinished = !running && completed === total;

  // Average score across successful items.
  const scores = batch.items
    .map((it) => {
      const r = it.result as HtmlAnalyzeResponse | AdhocAnalyzeResponse | undefined;
      if (!r) return null;
      if ("score_after" in r) return r.score_after ?? r.score_pct ?? null;
      return r.score_pct ?? null;
    })
    .filter((n): n is number => typeof n === "number");
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;

  const [zipping, setZipping] = useState(false);

  async function downloadZip() {
    setZipping(true);
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      const usedNames = new Set<string>();
      for (const it of batch.items) {
        if (it.status !== "done" || !it.result) continue;
        const r = it.result as HtmlAnalyzeResponse | AdhocAnalyzeResponse;
        // Pick PDF if available, otherwise DOCX.
        const isHtml = "pdf_url" in r;
        const url = isHtml ? r.pdf_url : (r as AdhocAnalyzeResponse).output_url;
        const filenameRaw = isHtml ? r.pdf_filename : (r as AdhocAnalyzeResponse).output_filename;
        const ext = getExt(filenameRaw, ".pdf");
        const resumeData = isHtml ? (r as HtmlAnalyzeResponse).resume : undefined;
        let basename = defaultBasename(resumeData, filenameRaw);
        // Dedupe within zip.
        let candidate = `${basename}${ext}`;
        let n = 2;
        while (usedNames.has(candidate)) {
          candidate = `${basename}_${n}${ext}`;
          n++;
        }
        usedNames.add(candidate);
        try {
          const resp = await fetch(url);
          if (!resp.ok) continue;
          const blob = await resp.blob();
          zip.file(candidate, blob);
          // If HTML flow also has DOCX, include it under same basename.
          if (isHtml && (r as HtmlAnalyzeResponse).docx_url) {
            const docxUrl = (r as HtmlAnalyzeResponse).docx_url!;
            const docxName = (r as HtmlAnalyzeResponse).docx_filename || `${basename}.docx`;
            const docxExt = getExt(docxName, ".docx");
            const docxResp = await fetch(docxUrl);
            if (docxResp.ok) {
              zip.file(`${basename}${docxExt}`, await docxResp.blob());
            }
          }
        } catch {
          // skip on fetch fail; still produce zip with what we got
        }
      }
      const out = await zip.generateAsync({ type: "blob" });
      const blobUrl = URL.createObjectURL(out);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `resumes_${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } finally {
      setZipping(false);
    }
  }

  return (
    <div className="rounded-xl border border-line bg-surface overflow-hidden lg:overflow-y-auto">
      {/* Top: status + progress bar */}
      <div className="px-5 pt-4 pb-3 border-b border-line">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-ink tracking-tight">
            {allFinished
              ? (failed === 0 ? "Batch complete" : `Batch finished · ${failed} failed`)
              : "Analysing batch"}
          </span>
          <span className="text-sm tabular-nums text-ink-2">
            {completed} / {total}
          </span>
        </div>
        <ProgressBar pct={pct}
          tone={allFinished ? (failed === 0 ? "complete" : "attention") : "progress"}
          ariaLabel="Batch progress" />
        {!allFinished && (
          <div className="text-[11px] text-ink-3 mt-1.5">
            Processing on the server — safe to leave this tab. Check the
            <strong className="text-ink-2 font-medium"> My runs</strong> tab to pick up where you left off.
          </div>
        )}
      </div>

      {/* Body: result */}
      <div className="px-5 py-6">
        {allFinished ? (
          <div className="text-center">
            {failed === 0 ? (
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-900/25 text-emerald-600 dark:text-emerald-400 mb-4">
                <CheckCircleFilled className="text-2xl" />
              </div>
            ) : (
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-900/25 text-amber-600 dark:text-amber-400 mb-4">
                <ThunderboltOutlined className="text-2xl" />
              </div>
            )}
            <h3 className="text-base font-semibold text-ink tracking-tight">
              {done} resume{done === 1 ? "" : "s"} ready
            </h3>
            {avg != null && (
              <p className="text-sm text-ink-2 mt-1.5">
                Average match score <span className="font-medium text-ink tabular-nums">{avg}%</span>
              </p>
            )}
            <div className="mt-5 flex items-center justify-center gap-2">
              <Button
                type="primary"
                size="large"
                icon={<DownloadOutlined />}
                loading={zipping}
                disabled={done === 0}
                onClick={downloadZip}
              >
                {zipping ? "Preparing zip..." : "Download all (.zip)"}
              </Button>
              <Tooltip title="Run again with the same inputs">
                <button
                  onClick={onAgain}
                  className="text-ink-3 hover:text-ink transition-colors p-2"
                  aria-label="Run again"
                >
                  <ReloadOutlined />
                </button>
              </Tooltip>
            </div>

            {failed > 0 && (
              <div className="mt-6 text-left">
                <div className="text-[11px] uppercase tracking-wider text-ink-3 font-medium mb-2">
                  Failed ({failed})
                </div>
                <ul className="space-y-1">
                  {batch.items.filter((it) => it.status === "failed").map((it) => (
                    <li key={it.cv.s3_key} className="text-sm text-ink-2 flex items-start gap-2">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-500 mt-2 shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="truncate">{it.cv.filename}</span>
                        {it.error && <span className="text-ink-3"> — {it.error}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          // In-flight: list each item with its phase + queue position.
          <ul className="space-y-2">
            {batch.items.map((it) => {
              const phaseLabel = (() => {
                if (it.status === "done") return "Done";
                if (it.status === "failed") return "Failed";
                if (it.status === "running") return "Processing";
                if (it.status === "queued") {
                  if (it.queuePosition && it.queueSize) {
                    return `In queue · ${it.queuePosition} of ${it.queueSize}`;
                  }
                  return "In queue";
                }
                return "Waiting…";
              })();
              const dotColor =
                it.status === "done" ? "bg-emerald-500" :
                it.status === "failed" ? "bg-red-500" :
                it.status === "running" ? "bg-indigo-500 animate-pulse" :
                it.status === "queued" ? "bg-amber-400" :
                "bg-gray-300";
              return (
                <li key={it.cv.s3_key} className="flex items-center gap-3 text-sm">
                  <span className={`h-2 w-2 rounded-full shrink-0 ${dotColor}`} />
                  <span className="flex-1 min-w-0 truncate text-ink">{it.cv.filename}</span>
                  <span className="text-xs text-ink-2 tabular-nums shrink-0">{phaseLabel}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function MetaStrip({
  model, tokens, durationMs,
}: { model: string | null; tokens: number | null; durationMs: number | null }) {
  return (
    <div className="px-5 py-3 border-t border-line flex items-center justify-between text-[11px] text-ink-3 tabular-nums">
      <span>{model || "—"}</span>
      <span>{tokens?.toLocaleString() ?? "—"} tokens</span>
      <span>{durationMs ? `${(durationMs / 1000).toFixed(1)}s` : "—"}</span>
    </div>
  );
}
