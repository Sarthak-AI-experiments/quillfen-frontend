"use client";

/** My runs — per-user history of analyser jobs.
 *
 * Decouples the user from holding the analyser tab open: auto-polls every 20s
 * while anything is queued/running (and stops once everything settles), plus
 * refetch on window focus. No manual Refresh button — it was a no-op in every
 * case the poller already covers (Satish, 2026-08-28). */
import { useEffect, useMemo, useState } from "react";
import { App, Button, Input, Segmented, Tooltip } from "antd";
import {
  DownloadOutlined, ThunderboltOutlined, RightOutlined, FileTextOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { resumeApi } from "@/lib/resume";
import type { ResumeRun } from "@/lib/types";
import { StatusChip, SkeletonRows } from "@/components/ui";
import { EmptyState } from "@/components/EmptyState";

/** Status → shared StatusChip label/tone (no per-page Tag colour maps). */
const RUN_STATUS: Record<string, { label: string; tone: "warning" | "info" | "success" | "danger" }> = {
  queued:    { label: "In queue",   tone: "warning" },
  running:   { label: "Processing", tone: "info" },
  succeeded: { label: "Done",       tone: "success" },
  failed:    { label: "Failed",     tone: "danger" },
};

function statusChip(s: ResumeRun["status"]) {
  const m = RUN_STATUS[s];
  return m ? <StatusChip status={m.label} tone={m.tone} /> : <StatusChip status={s} />;
}

/** My runs list — shared with the hub so the tab badge and the list use one
 *  request. Polls while anything is queued/running; refreshes on focus. */
export function useMyRuns(limit = 50) {
  return useQuery({
    queryKey: ["my-resume-runs", limit],
    queryFn: () => resumeApi.listRuns({ actor_id: "me", limit }),
    placeholderData: (prev) => prev,  // keep rows on screen while loading more
    refetchInterval: (q) => {
      const rows = (q.state.data as ResumeRun[] | undefined) || [];
      const inFlight = rows.some((r) => r.status === "queued" || r.status === "running");
      return inFlight ? 20000 : false;
    },
    refetchOnWindowFocus: true,
  });
}

type Quick = "all" | "inflight" | "done" | "failed";

function fmtAgo(iso: string): string {
  const t = new Date(iso).getTime();
  if (!t) return "";
  const diff = Date.now() - t;
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

/** Roughly ¾ of runs use the default template — showing it on every row is
 *  noise. It stays visible in the expanded detail. */
const DEFAULT_TEMPLATE = "House — Plain";

/** Strip the extension and the noise recruiters' downloads collect
 *  ("Naukri_", "(1)", underscores, a trailing "Resume") so the title reads
 *  as a person, not a file. */
function cleanName(f?: string | null): string | null {
  if (!f) return null;
  return f
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/^Naukri[_-]/i, "")
    .replace(/\s*\(\d+\)\s*$/, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s(resume|cv)$/i, "")
    .trim() || null;
}

/** Row title: what was analysed → what it was measured against. Falls back
 *  through candidate → CV file → output file so a row is never nameless. */
function runTitle(r: ResumeRun): { main: string; against: string | null } {
  const cv = cleanName(r.source_cv_filename);
  const main =
    (r.candidate_name && r.candidate_name !== "Ad-hoc" ? r.candidate_name : null) ||
    cv ||
    cleanName(r.output_filename) ||
    "Resume run";
  return { main, against: cleanName(r.jd_filename) };
}

/** Score colouring — quality has to be scannable straight down the column. */
function scoreTone(pct: number): { text: string; ring: string } {
  if (pct >= 90) return { text: "text-emerald-700 dark:text-emerald-400", ring: "bg-emerald-50 dark:bg-emerald-900/25 border-emerald-200 dark:border-emerald-800" };
  if (pct >= 75) return { text: "text-amber-700 dark:text-amber-400", ring: "bg-amber-50 dark:bg-amber-900/25 border-amber-200 dark:border-amber-800" };
  return { text: "text-ink-2", ring: "bg-surface-2 border-line" };
}

/** Day buckets so a long history reads as a timeline, not a wall of "2h ago". */
function dayBucket(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(); y.setDate(y.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, today)) return "Today";
  if (same(d, y)) return "Yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year:
    d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

async function downloadRun(runId: string, filename: string | null | undefined) {
  const { url } = await resumeApi.downloadRun(runId);
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const blob = await r.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = filename || "resume";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(blobUrl);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

export function MyRunsTab({ onAnalyse }: { onAnalyse?: () => void }) {
  const { message } = App.useApp();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [quick, setQuick] = useState<Quick>("all");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);

  const { data: runs, isFetching, isLoading } = useMyRuns(limit);

  // Per-row queue-position lookup. Only fetched while there are queued rows.
  const [queueInfo, setQueueInfo] = useState<Record<string, { position?: number | null; size?: number | null }>>({});
  const queuedIds = useMemo(
    () => (runs || []).filter((r) => r.status === "queued").map((r) => r.id),
    [runs],
  );
  useEffect(() => {
    if (queuedIds.length === 0) {
      if (Object.keys(queueInfo).length) setQueueInfo({});
      return;
    }
    let cancelled = false;
    (async () => {
      const next: typeof queueInfo = {};
      for (const id of queuedIds) {
        try {
          const s = await resumeApi.analyzeHtmlAsyncStatus(id);
          next[id] = { position: s.queue_position ?? null, size: s.queue_size ?? null };
        } catch { /* ignore individual failures */ }
      }
      if (!cancelled) setQueueInfo(next);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedIds.join("|")]);

  async function onDownload(r: ResumeRun) {
    if (!r.output_s3_key) {
      message.warning("This run has no output to download.");
      return;
    }
    setBusyId(r.id);
    try {
      // Save as the candidate's name, not the server's timestamp filename.
      const ext = r.output_filename?.match(/\.[a-z0-9]{2,5}$/i)?.[0] || ".pdf";
      const nice = cleanName(r.source_cv_filename) || r.candidate_name || null;
      await downloadRun(r.id, nice ? `${nice} – Acme${ext}` : r.output_filename);
    } catch (e) {
      message.error((e as Error).message || "Download failed");
    } finally {
      setBusyId(null);
    }
  }

  const rows = runs || [];
  const inFlightRows = rows.filter((r) => r.status === "queued" || r.status === "running");
  const doneRows = rows.filter((r) => r.status === "succeeded");
  const failedRows = rows.filter((r) => r.status === "failed");
  const byQuick =
    quick === "inflight" ? inFlightRows :
    quick === "done" ? doneRows :
    quick === "failed" ? failedRows : rows;
  const needle = q.trim().toLowerCase();
  const visible = needle
    ? byQuick.filter((r) => {
        const t = runTitle(r);
        return [t.main, t.against, r.template_name, r.output_filename]
          .filter(Boolean)
          .some((s) => String(s).toLowerCase().includes(needle));
      })
    : byQuick;

  // Group by day, then collapse consecutive re-runs of the same CV into one
  // cluster — recruiters tweak-and-re-run, so "Sonali ×4" should read as one
  // candidate with a score trail, not four near-identical rows. The newest
  // run is the face; earlier attempts live in the expanded panel.
  type Cluster = { key: string; latest: ResumeRun; earlier: ResumeRun[] };
  const groups = useMemo(() => {
    const out: { day: string; clusters: Cluster[] }[] = [];
    for (const r of visible) {
      const day = dayBucket(r.created_at);
      let g = out[out.length - 1];
      if (!g || g.day !== day) { g = { day, clusters: [] }; out.push(g); }
      const key = cleanName(r.source_cv_filename) || r.candidate_name || r.output_filename || r.id;
      const last = g.clusters[g.clusters.length - 1];
      if (last && last.key === key) last.earlier.push(r);
      else g.clusters.push({ key, latest: r, earlier: [] });
    }
    return out;
  }, [visible]);

  return (
    <div>
      {/* Triage chips (counts in the label) + refresh — same idiom as Team Timesheets / Requirements. */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Segmented
          value={quick}
          onChange={(v) => setQuick(v as typeof quick)}
          options={([
            ["all", "All", rows.length, ""],
            ["inflight", "In progress", inFlightRows.length, "text-amber-600 dark:text-amber-400"],
            ["done", "Done", doneRows.length, "text-emerald-600 dark:text-emerald-400"],
            ["failed", "Failed", failedRows.length, "text-red-600 dark:text-red-400"],
          ] as const).map(([value, label, count, tone]) => ({
            value,
            label: (
              <span className="inline-flex items-center gap-1.5">
                {label}
                <span className={`tabular-nums ${count > 0 ? tone : "text-ink-3"}`}>{count}</span>
              </span>
            ),
          }))}
        />
        <span className="flex-1" />
        <Input.Search
          allowClear
          size="small"
          placeholder="Search candidate or file…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="!w-[220px]"
        />
      </div>

      <div className="rounded-xl border border-line bg-surface overflow-hidden">
        {isLoading ? (
          <div className="p-4">
            <SkeletonRows rows={6} cols={3} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No analyser runs yet"
            description="Run the analyser on a resume and it shows up here — even if you leave the page while it's processing."
            primaryAction={onAnalyse ? { label: "Analyse a resume", onClick: onAnalyse, icon: <ThunderboltOutlined /> } : undefined}
          />
        ) : visible.length === 0 ? (
          <EmptyState
            size="compact"
            title="No runs match"
            description={needle ? `Nothing matches “${q.trim()}”.` : "Try another filter above."}
            secondaryAction={{
              label: needle ? "Clear search" : "Show all",
              onClick: () => { setQ(""); setQuick("all"); },
            }}
          />
        ) : (
          <div>
            {groups.map((g) => (
              <section key={g.day}>
                <h3 className="sticky top-0 z-[1] bg-surface-2/95 backdrop-blur px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-2 border-b border-line">
                  {g.day} · {g.clusters.reduce((n, c) => n + 1 + c.earlier.length, 0)}
                </h3>
                <ul className="divide-y divide-line">
                  {g.clusters.map((c) => {
                    const r = c.latest;
                    const qi = queueInfo[r.id];
                    const { main, against } = runTitle(r);
                    const done = r.status === "succeeded";
                    const expanded = openId === r.id;
                    const recs = r.recommendations || [];
                    const canExpand = (done && (recs.length > 0 || r.total_tokens != null)) || c.earlier.length > 0;
                    const tone = r.score_pct != null ? scoreTone(r.score_pct) : null;

                    const meta: string[] = [];
                    if (r.status === "queued") {
                      meta.push(qi?.position && qi?.size ? `In queue · ${qi.position} of ${qi.size}` : "In queue");
                    } else if (r.status === "running") {
                      meta.push("Processing on the server…");
                    } else if (r.status === "failed") {
                      meta.push(r.error || "Failed");
                    } else {
                      if (r.attached_jd_title) meta.push(`→ ${r.attached_jd_title}`);
                      if (r.template_name && r.template_name !== DEFAULT_TEMPLATE) meta.push(r.template_name);
                      if (recs.length) meta.push(`${recs.length} recommendation${recs.length === 1 ? "" : "s"}`);
                      if (r.duration_ms) meta.push(`${(r.duration_ms / 1000).toFixed(1)}s`);
                    }
                    if (c.earlier.length) {
                      const first = c.earlier[c.earlier.length - 1];
                      const trail =
                        first.score_pct != null && r.score_pct != null && first.score_pct !== r.score_pct
                          ? ` · ${first.score_pct}→${r.score_pct}%`
                          : "";
                      meta.push(`${c.earlier.length + 1} runs${trail}`);
                    }

                    return (
                      <li key={r.id} className="group">
                        <div
                          className={`flex items-center gap-3 px-4 py-3 ${canExpand ? "cursor-pointer hover:bg-surface-2" : ""}`}
                          onClick={canExpand ? () => setOpenId(expanded ? null : r.id) : undefined}
                        >
                          {/* Score leads — the whole point of a run, scannable down the column. */}
                          {done && r.score_pct != null ? (
                            <span
                              className={`shrink-0 w-12 h-12 rounded-xl border grid place-items-center tabular-nums font-semibold ${tone!.ring} ${tone!.text}`}
                              title={`${r.score_pct}% match to the JD`}
                            >
                              {r.score_pct}
                              <span className="text-[9px] font-medium -mt-1 opacity-70">%</span>
                            </span>
                          ) : (
                            <span className="shrink-0 w-12 h-12 rounded-xl border border-line bg-surface-2 grid place-items-center text-ink-3">
                              <FileTextOutlined />
                            </span>
                          )}

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm font-medium text-ink truncate">{main}</span>
                              {against && (
                                <span className="text-xs text-ink-3 truncate shrink-0 max-w-[45%]">
                                  → {against}
                                </span>
                              )}
                              {!done && statusChip(r.status)}
                            </div>
                            <div className={`text-xs mt-0.5 truncate ${r.status === "failed" ? "text-red-600 dark:text-red-400" : "text-ink-2"}`}>
                              {meta.join(" · ")}
                            </div>
                          </div>

                          <Tooltip title={new Date(r.created_at).toLocaleString()}>
                            <span className="text-xs text-ink-3 tabular-nums shrink-0">{fmtAgo(r.created_at)}</span>
                          </Tooltip>

                          {done && r.output_s3_key && (
                            <Button
                              size="small"
                              icon={<DownloadOutlined />}
                              loading={busyId === r.id}
                              onClick={(e) => { e.stopPropagation(); onDownload(r); }}
                            >
                              Download
                            </Button>
                          )}
                          {canExpand && (
                            <RightOutlined
                              className={`text-[10px] text-ink-3 transition-transform ${expanded ? "rotate-90" : ""}`}
                            />
                          )}
                        </div>

                        {/* What the analyser actually said — previously invisible. */}
                        {expanded && (
                          <div className="px-4 pb-4 pl-[68px] bg-surface-2/60">
                            {r.jd_excerpt && (
                              <div className="text-xs text-ink-2 mb-2 pt-1">
                                <span className="text-[11px] font-semibold uppercase tracking-wide">Scored against</span>{" "}
                                {against ? `${against} — ` : ""}“{r.jd_excerpt}…”
                              </div>
                            )}
                            {recs.length > 0 && (
                              <>
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-2 mb-1.5">
                                  Recommendations
                                </div>
                                <ul className="list-disc pl-4 space-y-1 mb-3">
                                  {recs.map((rec, i) => (
                                    <li key={i} className="text-sm text-ink">{rec}</li>
                                  ))}
                                </ul>
                              </>
                            )}
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
                              {r.template_name && <span>Template: {r.template_name}</span>}
                              {r.model && <span>Model: {r.model}</span>}
                              {r.total_tokens != null && <span>{r.total_tokens.toLocaleString()} tokens</span>}
                              {r.duration_ms != null && <span>{(r.duration_ms / 1000).toFixed(1)}s</span>}
                              {r.source_cv_filename && <span className="truncate">Source: {r.source_cv_filename}</span>}
                            </div>
                            {c.earlier.length > 0 && (
                              <div className="mt-3">
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-2 mb-1">
                                  Earlier attempts
                                </div>
                                <ul className="space-y-1">
                                  {c.earlier.map((e) => (
                                    <li key={e.id} className="flex items-center gap-3 text-xs">
                                      <span className={`font-semibold tabular-nums w-9 ${e.score_pct != null ? scoreTone(e.score_pct).text : "text-ink-3"}`}>
                                        {e.score_pct != null ? `${e.score_pct}%` : "—"}
                                      </span>
                                      <span className="text-ink-2">{fmtAgo(e.created_at)}</span>
                                      {e.status !== "succeeded" && <span className="text-red-500">{e.status}</span>}
                                      {e.status === "succeeded" && e.output_s3_key && (
                                        <button
                                          type="button"
                                          className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-400 font-medium"
                                          onClick={(ev) => { ev.stopPropagation(); onDownload(e); }}
                                        >
                                          download
                                        </button>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {/* Server may hold more than we've fetched — offer the next page. */}
            {rows.length >= limit && (
              <div className="p-3 text-center border-t border-line">
                <Button size="small" loading={isFetching} onClick={() => setLimit((l) => l + 50)}>
                  Load 50 more
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
