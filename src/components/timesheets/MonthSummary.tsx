"use client";
/**
 * "Summarize month with AI" — one summary of a person's timesheets for the
 * whole month. Shows the stored summary when there is one, says when it was
 * written and whether any entry in the month changed since (then offers
 * Regenerate). Never calls the model for a month with nothing written, and
 * opening the month only reads what's stored — generation is always a click.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Tooltip } from "antd";
import { ReloadOutlined, ThunderboltOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { monthSummaryApi } from "@/lib/timesheetSummaries";

export function MonthSummary({ month, userId = "me", compact }: { month: string; userId?: string; compact?: boolean }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const key = ["month-summary", userId, month];
  const isFuture = dayjs(`${month}-01`).isAfter(dayjs(), "month");
  const q = useQuery({ queryKey: key, queryFn: () => monthSummaryApi.get(month, userId), retry: false, staleTime: 30_000, enabled: !isFuture });
  const [busy, setBusy] = useState(false);
  const generate = async () => {
    setBusy(true);
    try {
      qc.setQueryData(key, await monthSummaryApi.generate(month, userId));
      qc.invalidateQueries({ queryKey: ["work-report"] });
    } catch (e) { message.error((e as Error).message); } finally { setBusy(false); }
  };

  const s = q.data;
  if (isFuture || q.isLoading || q.isError || !s) return null;
  const label = dayjs(`${month}-01`).format("MMMM YYYY");
  if (s.status === "empty") {
    return <div className="mt-3 rounded-lg border border-line bg-surface px-3 py-2.5 text-[12.5px] text-ink-3">
      <ThunderboltOutlined className="mr-1.5" />AI month summary: nothing written for {label} yet, so there&apos;s nothing to summarise.</div>;
  }
  const sum = s.summary;
  const stub = sum?.provider === "dev_stub";
  const partial = dayjs(`${month}-01`).isSame(dayjs(), "month");
  return (
    <div className={`mt-3 rounded-lg border ${s.status === "stale" ? "border-amber-300/70" : "border-violet-200 dark:border-violet-500/30"} bg-violet-50/40 dark:bg-violet-500/5 px-4 py-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-violet-700 dark:text-violet-300">
          <ThunderboltOutlined /> {label} — AI summary of the month
          {stub && <Tooltip title="No AI service is configured on this machine. This local stand-in only de-duplicates the entries' own lines."><span className="font-normal text-[11px] text-amber-700 dark:text-amber-400">· local stand-in, not AI</span></Tooltip>}
        </span>
        {s.can_generate && (s.status === "none"
          ? <Button size="small" type="primary" ghost icon={<ThunderboltOutlined />} loading={busy} onClick={generate}>Summarize month with AI</Button>
          : s.status === "stale"
            ? <Button size="small" icon={<ReloadOutlined />} loading={busy} onClick={generate}>Regenerate summary</Button>
            : null)}
      </div>
      {sum ? (
        <>
          <p className="mt-2 mb-0 text-[13px] leading-relaxed text-ink">{sum.summary}</p>
          {!compact && sum.points.length > 0 && (
            <>
              <div className="mt-2 text-[11px] uppercase tracking-wide text-ink-3">Main pieces of work</div>
              <ul className="mt-1 mb-0 pl-4 list-disc text-[12.5px] text-ink-2 space-y-0.5">{sum.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
            </>
          )}
          <div className="mt-2 text-[11px] text-ink-3">
            {s.status === "stale" ? <span className="text-amber-700 dark:text-amber-400">Entries changed after this was written — regenerate to include the latest. </span> : null}
            Generated {sum.generated_at ? dayjs(sum.generated_at).format("D MMM, HH:mm") : "—"} from {sum.days_covered} day{sum.days_covered === 1 ? "" : "s"} of updates
            {sum.covers_until ? ` (up to ${dayjs(sum.covers_until).format("D MMM")})` : ""} · AI can misread — the daily entries are the record.
          </div>
        </>
      ) : (
        <div className="mt-1.5 text-[12.5px] text-ink-3">
          {s.days_with_entries} day{s.days_with_entries === 1 ? "" : "s"} of updates in {label}{partial ? " so far" : ""}.{" "}
          {s.can_generate ? "One click turns the whole month into a short summary. Nothing is added beyond what's written." : "Not summarised yet."}
        </div>
      )}
    </div>
  );
}
