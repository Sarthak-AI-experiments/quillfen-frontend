"use client";

import { useRouter } from "next/navigation";
import { useRequirePermission } from "@/lib/permissions";
import { MyRunsTab } from "../MyRunsTab";
import { ResumeAnalyserHeader, ResumeAnalyserBody } from "../_Header";

export default function MyRunsPage() {
  useRequirePermission("resume_analyzer", "view");
  const router = useRouter();
  return (
    <div>
      <ResumeAnalyserHeader />
      <ResumeAnalyserBody>
        <MyRunsTab onAnalyse={() => router.push("/admin/resume-analyzer")} />
      </ResumeAnalyserBody>
    </div>
  );
}
