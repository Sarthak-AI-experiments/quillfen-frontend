"use client";
import { ResumeTemplatesView } from "./_View";
import { useRequirePermission } from "@/lib/permissions";

export default function ResumeTemplatesPage() {
  useRequirePermission("resume_templates", "view");
  return <ResumeTemplatesView />;
}
