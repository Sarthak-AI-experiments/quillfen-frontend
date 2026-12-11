"use client";

/**
 * AI screenings conducted against THIS requirement.
 *
 * Non-intrusive by design: the block renders nothing at all when nobody has
 * been screened on the requirement, so a recruiter who doesn't use the
 * screener never sees a trace of it. When screens do exist it is a collapsed
 * one-line summary — the requirement is still about profiles, not interviews.
 *
 * Reads the existing `GET /screenings?jd_id=` filter; screening_sessions has
 * carried jd_id (and an index on it) since the module shipped, so this is a
 * pure read-through with no new tables and no duplicated state.
 *
 * The verdict is advisory only — a human decides. The wording here says so,
 * and nothing in this block changes a candidate's status on the requirement.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Tooltip } from "antd";
import { RightOutlined, FileTextOutlined, AudioOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { Avatar } from "@/components/ui";
import { STATUS_PILL, REC_TONE, Pill } from "@/components/screener/pills";
import { downloadDocument } from "@/lib/candidates";

type Screen = {
  id: string;
  candidate_id: string;
  candidate_name?: string | null;
  candidate_email?: string | null;
  status: string;
  overall_score?: number | null;
  recommendation?: string | null;
  summary?: string | null;
  scheduled_at?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  duration_sec?: number | null;
  resume_document_id?: string | null;
  created_at: string;
};

/** Finished screens carry a verdict worth reading; the rest are in flight. */
const DONE = new Set(["completed", "inconclusive"]);

export function ScreeningsBlock({ jdId }: { jdId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["jd-screenings", jdId],
    queryFn: () => api.get<Screen[]>(`/screenings?jd_id=${jdId}`),
    staleTime: 30_000,
  });

  // Nothing to say → say nothing: no empty state, no CTA, no header, and no
  // reserved space while loading. A team that doesn't screen never sees this.
  if (isLoading) return null;
  const rows = data || [];
  if (rows.length === 0) return null;

  const done = rows.filter((r) => DONE.has(r.status));
  const live = rows.filter((r) => !DONE.has(r.status));
  const scored = done.filter((r) => r.overall_score != null);
  const avg = scored.length
    ? scored.reduce((a, r) => a + (r.overall_score || 0), 0) / scored.length
    : null;

  return (
    <div className="rounded-lg border border-line bg-surface-2/40">
      {/* Collapsed summary — one line, click to expand. */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-surface-2 rounded-lg transition-colors"
      >
        <AudioOutlined className="!text-ink-3 !text-[12px]" />
        <span className="text-[12.5px] font-medium">
          AI screening · {rows.length}
        </span>
        <span className="text-xs text-ink-3 truncate">
          {[
            done.length ? `${done.length} with a verdict` : null,
            live.length ? `${live.length} in flight` : null,
            avg != null ? `avg ${avg.toFixed(1)}/10` : null,
          ].filter(Boolean).join(" · ")}
        </span>
        <span className="flex-1" />
        <RightOutlined
          className={`!text-[10px] !text-ink-3 transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>

      {open && (
        <div className="px-1.5 pb-1.5">
          <div className="rounded-md bg-surface-1 border border-line">
            {rows.map((r, i) => {
              const pill = STATUS_PILL[r.status] || { label: r.status, tone: "neutral" as const };
              const when = r.ended_at || r.started_at || r.scheduled_at || r.created_at;
              return (
                <div
                  key={r.id}
                  className={`flex items-center gap-2.5 px-2.5 py-2 ${i ? "border-t border-line" : ""}`}
                >
                  <Avatar name={r.candidate_name || "?"} size={26} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[13px] font-medium truncate">
                        {r.candidate_name || "Candidate"}
                      </span>
                      <Pill tone={pill.tone}>{pill.label}</Pill>
                      {r.recommendation && (
                        <Pill tone={REC_TONE[r.recommendation] || "neutral"}>
                          {r.recommendation}
                        </Pill>
                      )}
                    </div>
                    <div className="text-[11.5px] text-ink-3 truncate">
                      {[
                        r.overall_score != null ? `${r.overall_score.toFixed(1)}/10` : null,
                        r.duration_sec ? `${Math.round(r.duration_sec / 60)} min` : null,
                        when ? dayjs(when).format("MMM D") : null,
                      ].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  {/* The resume the screen was planned from — the reason this
                      block exists is to see the CV next to the verdict. */}
                  {r.resume_document_id && (
                    <Tooltip title="Resume used for this screening">
                      <Button
                        type="text"
                        size="small"
                        className="!px-1 !text-ink-3"
                        icon={<FileTextOutlined />}
                        onClick={() => void downloadDocument(r.resume_document_id!)}
                      />
                    </Tooltip>
                  )}
                  {DONE.has(r.status) && (
                    <Button
                      size="small"
                      type="text"
                      className="!px-1.5 !text-indigo-600 dark:!text-indigo-400"
                      onClick={() => router.push(`/admin/screener/view?id=${r.id}`)}
                    >
                      Report
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
          <div className="px-1.5 pt-1.5 text-[11px] text-ink-3">
            AI verdicts are advisory — a human makes the call.
          </div>
        </div>
      )}
    </div>
  );
}
