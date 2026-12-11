"use client";

/** Resume Analyser — the analyser itself. My runs / Templates / Usage are
 *  sibling routes surfaced as header pills (layout.tsx), not in-page tabs. */
import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Spin } from "antd";
import { useRequirePermission } from "@/lib/permissions";
import { AnalyzerTab } from "./AnalyzerTab";
import { ResumeAnalyserHeader, ResumeAnalyserBody } from "./_Header";
import { SkeletonRows } from "@/components/ui";

/** Old hub deep links (`?tab=…`) → their routes. */
const LEGACY_TABS: Record<string, string> = {
  "my-runs": "/admin/resume-analyzer/runs",
  templates: "/admin/resume-analyzer/templates",
  usage: "/admin/resume-analyzer/usage",
  bench: "/admin/resources",
  interviews: "/admin/resources/interviews",
  jds: "/admin/jds",
};

function AnalyserInner() {
  useRequirePermission("resume_analyzer", "view");
  const router = useRouter();
  const params = useSearchParams();
  const legacy = LEGACY_TABS[params.get("tab") || ""];
  useEffect(() => { if (legacy) router.replace(legacy); }, [legacy, router]);

  return (
    <div>
      <ResumeAnalyserHeader />
      <ResumeAnalyserBody>
        <AnalyzerTab linkJdId={params.get("jd") || undefined} />
      </ResumeAnalyserBody>
    </div>
  );
}

export default function ResumeAnalyzerPage() {
  return (
    <Suspense fallback={<div className="p-6"><SkeletonRows rows={10} cols={4} /></div>}>
      <AnalyserInner />
    </Suspense>
  );
}
