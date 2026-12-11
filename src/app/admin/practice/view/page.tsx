"use client";

/**
 * Call Practice — the coaching report for one call. Reads the same session
 * and turns the screener reads, but renders a coaching sheet: readiness, the
 * three fixes, facts covered/missed, each objection with a "say it like this",
 * the asks, the close, and the transcript. Recording + proctoring stay on the
 * screener's full report, one click away.
 */
import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Button, Card, Skeleton, Tag, Tooltip } from "antd";
import { ArrowLeftOutlined, CheckCircleFilled, CloseCircleFilled, MinusCircleFilled, AudioOutlined } from "@ant-design/icons";
import { api } from "@/lib/api";
import { useRequirePermission } from "@/lib/permissions";
import { Avatar, PAGE_SHELL } from "@/components/ui";
import { Pill } from "@/components/screener/pills";
import { READINESS } from "@/components/practice/readiness";

interface Coaching {
  readiness: string; scenario?: string | null;
  persona?: { name?: string; role?: string; temperament?: string } | null;
  pitch_points: { key: string; text: string; covered: boolean; accurate: boolean; evidence: string; note: string }[];
  objections: { key: string; label: string; raised: boolean; score: number; what_worked: string; what_to_fix: string; say_it_like_this: string; evidence: string }[];
  asks: { key: string; text: string; made: boolean; evidence: string }[];
  closing: { next_step_named?: boolean; polite?: boolean; note?: string };
  unsupported_claims?: { quote: string; why: string }[];
  red_flags?: { key: string; label?: string; severity: "fail" | "major" | "minor"; quote: string; why: string }[];
  verdict?: { status: "not_ready" | "retry" | "pass_with_notes" | "pass"; rule: string; fail: number; major: number; minor: number };
  category_scores?: { group: string; raised: number; avg_score: number; red_flags: number }[];
  rounds?: { key: string; label: string; scenes_raised: number; scene_avg: number | null; score: number | null;
             verdict: "not_ready" | "retry" | "pass_with_notes" | "pass" | "not_reached"; red_flags: { fail: number; major: number; minor: number };
             summary: string; top_fixes: string[] }[];
  top_fixes: string[];
  facts_covered: number; facts_total: number; objections_raised: number; objections_handled: number; asks_made: number; asks_total: number;
}
interface Session {
  id: string; candidate_name: string | null; jd_title: string | null; status: string; attempt_no: number;
  overall_score: number | null; recommendation: string | null; summary: string | null; outcome_reason: string | null;
  duration_sec: number | null; ended_at: string | null;
  report: { coaching?: Coaching; strengths?: string[];
            communication?: { assessment?: { score: number; summary: string } | null } | null } | null;
  blueprint?: { language?: string } | null;
}
interface Turn { seq: number; question_text: string | null; answer_text: string | null }

export default function PracticeViewPage() {
  return <Suspense fallback={<div className={PAGE_SHELL}><Skeleton active paragraph={{ rows: 8 }} /></div>}><Inner /></Suspense>;
}

function Yes({ ok, partial }: { ok: boolean; partial?: boolean }) {
  if (ok) return <CheckCircleFilled className="text-emerald-500 !text-[15px]" />;
  if (partial) return <MinusCircleFilled className="text-amber-500 !text-[15px]" />;
  return <CloseCircleFilled className="text-red-500 !text-[15px]" />;
}

const SEVERITY: Record<string, { label: string; cls: string }> = {
  fail: { label: "Fail", cls: "bg-red-600 text-white" },
  major: { label: "Major", cls: "bg-amber-500 text-white" },
  minor: { label: "Minor", cls: "bg-slate-400 text-white" },
};
const VERDICT: Record<string, { label: string; tone: "danger" | "warning" | "success" | "neutral" }> = {
  not_ready: { label: "Not ready — fail-severity never-say", tone: "danger" },
  retry: { label: "Do this round again", tone: "warning" },
  pass_with_notes: { label: "Passed, with notes", tone: "success" },
  pass: { label: "Passed", tone: "success" },
};

function Inner() {
  useRequirePermission("interviews");
  const id = useSearchParams().get("id") || "";
  const { data: sess, isLoading } = useQuery({ queryKey: ["practice", id], queryFn: () => api.get<Session>(`/screenings/${id}`), enabled: !!id });
  const { data: turns } = useQuery({ queryKey: ["practice-turns", id], queryFn: () => api.get<Turn[]>(`/screenings/${id}/turns`), enabled: !!id });

  if (isLoading || !sess) return <div className={PAGE_SHELL}><Skeleton active paragraph={{ rows: 8 }} /></div>;
  const c = sess.report?.coaching;
  const rd = c ? READINESS[c.readiness] : null;
  const comm = sess.report?.communication?.assessment;

  return (
    <div className={PAGE_SHELL}>
      <Link href="/admin/practice" className="inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink"><ArrowLeftOutlined className="!text-[11px]" /> All practice calls</Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar name={sess.candidate_name || "?"} size={44} />
          <div className="min-w-0">
            <h1 className="text-[22px] font-semibold tracking-tight text-ink leading-tight truncate">{sess.candidate_name}</h1>
            <div className="text-[13px] text-ink-2 truncate">
              {sess.jd_title || "Practice call"}{sess.attempt_no > 1 ? ` · attempt ${sess.attempt_no}` : ""}
              {c?.persona?.name && <> · spoke with <span className="text-ink">{c.persona.name}</span>{c.persona.role ? `, ${c.persona.role}` : ""}</>}
              {sess.duration_sec ? ` · ${Math.round(sess.duration_sec / 60)} min` : ""}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Tooltip title="Recording, proctoring and the full transcript on the screener report">
            <Link href={`/admin/screener/view?id=${sess.id}`}><Button icon={<AudioOutlined />}>Recording &amp; full report</Button></Link>
          </Tooltip>
        </div>
      </div>

      {!c ? (
        <Card className="mt-6">
          <div className="text-[15px] font-medium text-ink">{sess.status === "inconclusive" ? "Too short to coach" : "No coaching sheet yet"}</div>
          <div className="mt-1 text-[13px] text-ink-2">{sess.outcome_reason || "The call hasn't finished, or scoring is still running."}</div>
        </Card>
      ) : (
        <>
          {/* Verdict strip */}
          <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Readiness</div>
              <div className="mt-1.5">{rd && <Pill tone={rd.tone}>{rd.label}</Pill>}</div>
              {c.verdict && c.verdict.status !== "pass" && (
                <div className={`mt-1.5 text-[11.5px] leading-snug ${c.verdict.status === "not_ready" ? "text-red-600 dark:text-red-400" : c.verdict.status === "retry" ? "text-amber-600 dark:text-amber-400" : "text-ink-3"}`}>
                  {VERDICT[c.verdict.status]?.label}{c.verdict.rule ? ` · ${c.verdict.rule}` : ""}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Pitch score</div>
              <div className="mt-1 text-[24px] font-semibold text-ink leading-none">{sess.overall_score?.toFixed(1) ?? "—"}<span className="text-[13px] text-ink-3 font-normal">/10</span></div>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Facts covered</div>
              <div className="mt-1 text-[24px] font-semibold text-ink leading-none">{c.facts_covered}<span className="text-[13px] text-ink-3 font-normal">/{c.facts_total}</span></div>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Objections handled</div>
              <div className="mt-1 text-[24px] font-semibold text-ink leading-none">{c.objections_handled}<span className="text-[13px] text-ink-3 font-normal">/{c.objections_raised} raised</span></div>
            </div>
          </div>

          {/* Coach's note + fixes */}
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-[1.3fr_1fr] gap-4">
            <Card size="small" title="Coach's note">
              <p className="text-[14px] leading-relaxed text-ink whitespace-pre-wrap !m-0">{sess.summary}</p>
              {(sess.report?.strengths || []).length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">{sess.report!.strengths!.map((s, i) => <Tag key={i} color="green" className="!mr-0 !whitespace-normal">{s}</Tag>)}</div>
              )}
            </Card>
            <Card size="small" title="Fix these three first">
              <ol className="space-y-2.5 !m-0 !pl-0 list-none">
                {c.top_fixes.map((f, i) => (
                  <li key={i} className="flex gap-3 text-[13.5px] text-ink">
                    <span className="flex-none mt-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white text-[11px] font-semibold">{i + 1}</span>
                    <span>{f}</span>
                  </li>
                ))}
              </ol>
            </Card>
          </div>

          {/* A combined call: each round on its own */}
          {(c.rounds || []).length > 0 && (
            <Card size="small" className="mt-4" title={<span>Round by round <span className="font-normal text-ink-3 text-[12px] ml-2">each round scored and coached on its own; a never-say caps only the round it was said in</span></span>}>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {c.rounds!.map((r) => (
                  <div key={r.key} className={`rounded-xl border p-4 ${r.verdict === "not_ready" ? "border-red-300 dark:border-red-800" : r.verdict === "retry" ? "border-amber-300 dark:border-amber-800" : r.verdict === "not_reached" ? "border-dashed border-line opacity-70" : "border-line"}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-[13px] font-semibold text-ink leading-snug">{r.label}</div>
                      <div className="text-[22px] font-semibold text-ink leading-none tabular-nums">{r.score != null ? r.score.toFixed(1) : "—"}<span className="text-[12px] text-ink-3 font-normal">/10</span></div>
                    </div>
                    <div className="mt-1 text-[11.5px] text-ink-3">
                      {r.scenes_raised} scene{r.scenes_raised === 1 ? "" : "s"}{r.scene_avg != null ? ` · avg ${r.scene_avg.toFixed(1)}` : ""}
                      {r.red_flags.fail > 0 && <span className="text-red-600 dark:text-red-400"> · {r.red_flags.fail} fail</span>}
                      {r.red_flags.major > 0 && <span className="text-amber-600 dark:text-amber-400"> · {r.red_flags.major} major</span>}
                      {r.red_flags.minor > 0 && <span> · {r.red_flags.minor} minor</span>}
                    </div>
                    {r.verdict === "not_reached" && <div className="mt-1 text-[11.5px] text-ink-3">Not reached — the call ended before this round</div>}
                    {r.verdict !== "pass" && r.verdict !== "not_reached" && <div className={`mt-1 text-[11.5px] ${r.verdict === "not_ready" ? "text-red-600 dark:text-red-400" : r.verdict === "retry" ? "text-amber-600 dark:text-amber-400" : "text-ink-3"}`}>{VERDICT[r.verdict]?.label}</div>}
                    {r.summary && <p className="mt-2 text-[13px] leading-relaxed text-ink !m-0 !mt-2">{r.summary}</p>}
                    {r.top_fixes.length > 0 && (
                      <ul className="mt-2 !pl-4 !m-0 !mt-2 space-y-1 text-[12.5px] text-ink-2">
                        {r.top_fixes.map((f, i) => <li key={i}>{f}</li>)}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Never-says said — the one place the coach is not kind */}
          {(c.red_flags || []).length > 0 && (
            <Card size="small" className="mt-4" title={<span>Never-say, said <span className="font-normal text-ink-3 text-[12px] ml-2">one Fail = not ready whatever the score · two Majors = round again · Minor = note</span></span>}>
              <div className="space-y-2.5">
                {c.red_flags!.map((f, i) => {
                  const sv = SEVERITY[f.severity] || SEVERITY.major;
                  return (
                    <div key={i} className="flex gap-3 text-[13px]">
                      <span className={`flex-none mt-0.5 inline-flex h-5 items-center rounded px-1.5 text-[10.5px] font-semibold uppercase tracking-wide ${sv.cls}`}>{sv.label}</span>
                      <div className="min-w-0">
                        <div className="text-ink font-medium">{f.label || f.key}</div>
                        <div className="text-ink italic">“{f.quote}”</div>
                        <div className="text-ink-3 text-[12px]">{f.why}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* Category-wise scores over the scenes the call reached */}
          {(c.category_scores || []).length > 0 && (
            <Card size="small" className="mt-4" title={<span>By category <span className="font-normal text-ink-3 text-[12px] ml-2">average over the scenes this call reached</span></span>}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1.5 text-[13px]">
                {c.category_scores!.map((g) => (
                  <div key={g.group} className="flex items-center gap-3">
                    <div className="flex-1 min-w-0 truncate text-ink">{g.group}</div>
                    <div className="w-24 h-1.5 rounded-full bg-surface-2 overflow-hidden flex-none">
                      <div className={`h-full ${g.avg_score >= 6 ? "bg-emerald-500" : g.avg_score >= 4 ? "bg-amber-500" : "bg-red-500"}`} style={{ width: `${Math.round(g.avg_score * 10)}%` }} />
                    </div>
                    <div className="w-16 text-right text-ink-2 tabular-nums flex-none">{g.avg_score.toFixed(1)}<span className="text-ink-3"> · {g.raised}</span></div>
                    {g.red_flags > 0 && <span className="flex-none text-[11px] text-red-600 dark:text-red-400">{g.red_flags} flag{g.red_flags > 1 ? "s" : ""}</span>}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Objections */}
          <Card size="small" className="mt-4" title={<span>Objections <span className="font-normal text-ink-3 text-[12px] ml-2">how each one was handled, and a line to learn</span></span>}>
            <div className="divide-y divide-line">
              {c.objections.map((o) => (
                <div key={o.key} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Yes ok={o.raised && o.score >= 6} partial={o.raised && o.score >= 4} />
                    <span className="font-medium text-ink">{o.label}</span>
                    {o.raised ? <span className="text-[12px] text-ink-3">{o.score.toFixed(0)}/10</span> : <Tag className="!mr-0">not raised this time</Tag>}
                  </div>
                  {o.raised && (
                    <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-[13px]">
                      {o.what_worked && <div><span className="text-emerald-600 dark:text-emerald-400 font-medium">Worked · </span><span className="text-ink-2">{o.what_worked}</span></div>}
                      {o.what_to_fix && <div><span className="text-amber-600 dark:text-amber-400 font-medium">Fix · </span><span className="text-ink-2">{o.what_to_fix}</span></div>}
                      {o.evidence && <div className="md:col-span-2 text-ink-3 italic">“{o.evidence}”</div>}
                    </div>
                  )}
                  {o.say_it_like_this && (
                    <div className="mt-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-900/20 px-3 py-2 text-[13.5px] text-ink">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400 mr-2">Say it like this</span>{o.say_it_like_this}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>

          {(c.unsupported_claims || []).length > 0 && (
            <Card size="small" className="mt-4" title={<span>Said, but not in the brief <span className="font-normal text-ink-3 text-[12px] ml-2">invented numbers and promises are the fastest way to lose a call</span></span>}>
              <div className="space-y-2">
                {c.unsupported_claims!.map((u, i) => (
                  <div key={i} className="flex gap-2.5 text-[13px]"><span className="mt-0.5"><Yes ok={false} /></span>
                    <div><div className="text-ink italic">“{u.quote}”</div><div className="text-ink-3 text-[12px]">{u.why}</div></div></div>
                ))}
              </div>
            </Card>
          )}

          {/* Facts + asks + close */}
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card size="small" title="The facts">
              <div className="space-y-2">
                {c.pitch_points.map((p) => (
                  <div key={p.key} className="flex gap-2.5 text-[13px]">
                    <span className="mt-0.5"><Yes ok={p.covered && p.accurate} partial={p.covered && !p.accurate} /></span>
                    <div className="min-w-0">
                      <div className="text-ink">{p.text}</div>
                      {p.covered && !p.accurate && <div className="text-amber-600 dark:text-amber-400 text-[12px]">said, but not accurately{p.note ? ` — ${p.note}` : ""}</div>}
                      {!p.covered && p.note && <div className="text-ink-3 text-[12px]">missed — {p.note}</div>}
                      {p.evidence && <div className="text-ink-3 text-[12px] italic">“{p.evidence}”</div>}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            <div className="space-y-4">
              <Card size="small" title={<span>The asks <span className="font-normal text-ink-3 text-[12px] ml-2">{c.asks_made}/{c.asks_total} actually asked for</span></span>}>
                <div className="space-y-2">
                  {c.asks.map((a) => (
                    <div key={a.key} className="flex gap-2.5 text-[13px]"><span className="mt-0.5"><Yes ok={a.made} /></span>
                      <div><div className="text-ink">{a.text}</div>{a.evidence && <div className="text-ink-3 text-[12px] italic">“{a.evidence}”</div>}</div></div>
                  ))}
                </div>
              </Card>
              <Card size="small" title="The close">
                <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px]">
                  <span className="inline-flex items-center gap-1.5"><Yes ok={!!c.closing?.next_step_named} /> Concrete next step</span>
                  <span className="inline-flex items-center gap-1.5"><Yes ok={!!c.closing?.polite} /> Polite close</span>
                </div>
                {c.closing?.note && <div className="mt-2 text-[13px] text-ink-2">{c.closing.note}</div>}
                {comm && <div className="mt-2 text-[12px] text-ink-3">Delivery {comm.score.toFixed(1)}/10 · {comm.summary}</div>}
              </Card>
            </div>
          </div>

          {/* Transcript */}
          <Card size="small" className="mt-4" title={<span>Transcript <span className="font-normal text-ink-3 text-[12px] ml-2">{c.persona?.name || "the persona"} on the left, {sess.candidate_name?.split(" ")[0] || "the caller"} on the right</span></span>}>
            <div className="space-y-3">
              {(turns || []).map((t) => (
                <div key={t.seq} className="space-y-1.5">
                  {t.question_text && <div className="max-w-[80%] rounded-xl rounded-tl-sm bg-surface-2 px-3 py-2 text-[13.5px] text-ink">{t.question_text}</div>}
                  {t.answer_text && <div className="max-w-[80%] ml-auto rounded-xl rounded-tr-sm bg-indigo-50 dark:bg-indigo-900/25 px-3 py-2 text-[13.5px] text-ink">{t.answer_text}</div>}
                </div>
              ))}
              {(turns || []).length === 0 && <div className="text-[13px] text-ink-3">No transcript.</div>}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
