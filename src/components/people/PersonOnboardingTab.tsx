"use client";

/**
 * Onboarding tab — the full onboarding experience, inline.
 *
 * Shows a compact summary header per onboarding/offboarding row, then embeds
 * the same checklist UI the legacy /admin/onboarding drawer uses
 * (OnboardingChecklistPanel): documents with Upload / Prepare doc / Share /
 * In-app sign / Approve, BGV status, KYC + face-match, audit history, and the
 * complete/reject/withdraw actions. Everything keys off the onboarding row
 * resolved from this person, so onboarding "lives" on the People page.
 */
import { useState } from "react";
import { App, Button, Card, Empty, Tag } from "antd";
import { FileAddOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { onboardingApi } from "@/lib/onboarding";
import { OnboardingChecklistPanel } from "@/components/onboarding/OnboardingChecklistPanel";
import { peopleApi, type PersonOut } from "@/lib/people";
import { Loading } from "@/components/ui";

interface Props {
  person: PersonOut;
}

const STATUS_COLOURS: Record<string, string> = {
  invited: "default",
  started: "blue",
  docs_in_progress: "blue",
  docs_submitted: "purple",
  bgv_in_progress: "purple",
  bgv_completed: "purple",
  hr_review: "gold",
  completed: "green",
  rejected: "red",
  withdrawn: "default",
};

export function PersonOnboardingTab({ person }: Props) {
  const qc = useQueryClient();
  const { data: allOb, isLoading } = useQuery({
    queryKey: ["onboarding-list-for-people"],
    queryFn: () => onboardingApi.list({ limit: 500 }),
    staleTime: 60_000,
  });

  function onChanged() {
    // The checklist mutated the onboarding row — refresh the list so the
    // summary header (status/BGV) reflects it, plus the person record itself.
    qc.invalidateQueries({ queryKey: ["onboarding-list-for-people"] });
    qc.invalidateQueries({ queryKey: ["person", person.id] });
  }

  if (isLoading) return <Loading />;

  const rows = (allOb ?? []).filter((o) => o.candidate_user_id === person.id);

  if (rows.length === 0) {
    // Pre-existing employees (added with skip_onboarding) have no row, so there
    // is nowhere to store documents. Let HR enable a document container on
    // demand — it's the same checklist UI, just without an invite.
    return (
      <div className="bg-surface border rounded-lg p-6">
        <Empty
          description="No documents are tracked for this person yet."
        >
          <EnableDocumentsButton personId={person.id} onEnabled={onChanged} />
        </Empty>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {rows.map((ob) => {
        const terminal = ["completed", "rejected", "withdrawn"].includes(ob.status);
        return (
          <Card
            key={ob.id}
            size="small"
            title={
              <div className="flex items-center gap-2">
                <span>
                  {ob.kind === "offboarding" ? "Offboarding" : "Onboarding"}
                </span>
                <Tag color={STATUS_COLOURS[ob.status] ?? "default"}>
                  {ob.status.replace(/_/g, " ")}
                </Tag>
                {terminal && <span className="text-xs text-ink-3">read-only</span>}
              </div>
            }
          >
            {/* Full checklist / BGV / KYC / actions, inline — same UI as the
                legacy onboarding drawer. No onClose: there's no drawer to
                close, decisions just refresh in place. Finished onboardings
                render read-only (downloads + history stay, edits hide). */}
            <OnboardingChecklistPanel
              onboardingId={ob.id}
              onChanged={onChanged}
              editable={!terminal}
            />
          </Card>
        );
      })}
    </div>
  );
}

function EnableDocumentsButton({
  personId, onEnabled,
}: { personId: string; onEnabled: () => void }) {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);

  async function enable() {
    setLoading(true);
    try {
      await peopleApi.ensureOnboarding(personId);
      message.success("Document tracking enabled");
      onEnabled();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button type="primary" icon={<FileAddOutlined />} loading={loading} onClick={enable}>
      Enable documents
    </Button>
  );
}
