"use client";

import { useRequirePermission } from "@/lib/permissions";
import { ResumeTemplatesView } from "../../settings/resume-templates/_View";
import { ResumeAnalyserHeader, ResumeAnalyserBody } from "../_Header";

export default function ResumeAnalyserTemplatesPage() {
  useRequirePermission("resume_analyzer", "view");
  return (
    <div>
      <ResumeAnalyserHeader />
      <ResumeAnalyserBody>
        <ResumeTemplatesView embedded />
      </ResumeAnalyserBody>
    </div>
  );
}
