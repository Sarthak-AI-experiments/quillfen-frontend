"use client";

import { StatusChip, PAGE_SHELL } from "@/components/ui";
import { useMyRuns } from "./MyRunsTab";

/** In-flight strip for the Resume Analyser sub-pages. The page H1 + subtitle
 *  were dropped (Satish, 2026-08-27) — the header pills already name each
 *  section — but queued/running jobs are live status worth keeping, so this
 *  renders a single slim line and nothing at all when the queue is empty. */
export function ResumeAnalyserHeader() {
  const { data: myRuns } = useMyRuns();
  const inFlight = (myRuns || []).filter((r) => r.status === "queued" || r.status === "running").length;
  if (inFlight === 0) return null;
  return (
    <div className="px-4 md:px-6 pt-4">
      <StatusChip status={`${inFlight} in progress`} tone="warning" size="md" />
    </div>
  );
}

/** Body container shared by the sub-pages (matches My Timesheet). */
export function ResumeAnalyserBody({ children }: { children: React.ReactNode }) {
  return <div className={PAGE_SHELL}>{children}</div>;
}
