"use client";

/** The org-wide interview log — client interviews beside the people they
 *  belong to (mocks are the internal kind, one pill over). Moved here when
 *  the Candidates surface retired (2026-08-30): one person entity, one home. */
import { useRequirePermission } from "@/lib/permissions";
import { PAGE_SHELL } from "@/components/ui";
import { InterviewsView } from "./_View";

export default function InterviewsPage() {
  useRequirePermission("candidates", "view");
  return (
    <div className={PAGE_SHELL}>
      <InterviewsView />
    </div>
  );
}
