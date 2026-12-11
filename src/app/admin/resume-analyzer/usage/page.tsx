"use client";

import { useRequirePermission } from "@/lib/permissions";
import { ResumeUsageView } from "./_View";
import { ResumeAnalyserHeader, ResumeAnalyserBody } from "../_Header";

export default function ResumeAnalyserUsagePage() {
  useRequirePermission("resume_analyzer", "view");
  return (
    <div>
      <ResumeAnalyserHeader />
      <ResumeAnalyserBody>
        <ResumeUsageView />
      </ResumeAnalyserBody>
    </div>
  );
}
