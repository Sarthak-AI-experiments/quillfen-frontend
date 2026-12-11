"use client";

/**
 * PersonDrawer — the unified Person detail, shown in a slide-over drawer.
 *
 * Mirrors the tabs from the (now drawer-driven) /admin/people detail view:
 *   • Overview   — contact, employment, identity (masked), education
 *   • Documents  — onboarding documents the person has uploaded
 *   • Access     — profile + permission sets + manager hierarchy
 *   • Onboarding — checklist summary
 *
 * Driven by the global drawer store (kind "person"); the people list opens it
 * with openDrawer("person", id). Keeping detail in a drawer avoids per-id
 * static pages, which the `output: export` build can't generate.
 */
import { useState } from "react";
import { App, Button, Dropdown, Tabs, Tag } from "antd";
import { MoreOutlined, UserOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Drawer } from "antd";
import { peopleApi, type LifecycleStage } from "@/lib/people";
import { PersonOverviewTab } from "@/components/people/PersonOverviewTab";
import { PersonAccessTab } from "@/components/people/PersonAccessTab";
import { PersonOnboardingTab } from "@/components/people/PersonOnboardingTab";
import { StageTransitionModal } from "@/components/people/StageTransitionModal";
import { Loading } from "@/components/ui";

const STAGE_COLOURS: Record<LifecycleStage, string> = {
  candidate:   "default",
  onboarding:  "purple",
  active:      "green",
  offboarding: "gold",
  alumni:      "default",
  rejected:    "red",
  withdrawn:   "default",
  dropped:     "default",
  terminated:  "red",
};

// Valid transitions per the backend's state machine (kept in sync with
// app/routers/people.py::transition_stage).
const VALID_TRANSITIONS: Record<LifecycleStage, LifecycleStage[]> = {
  candidate:   ["onboarding", "rejected", "withdrawn"],
  onboarding:  ["active", "dropped", "withdrawn"],
  active:      ["offboarding", "terminated"],
  offboarding: ["alumni"],
  alumni:      [],
  rejected:    [],
  withdrawn:   [],
  dropped:     [],
  terminated:  [],
};

const STAGE_LABELS: Record<LifecycleStage, string> = {
  candidate:   "Candidate",
  onboarding:  "Onboarding",
  active:      "Active",
  offboarding: "Offboarding",
  alumni:      "Alumni",
  rejected:    "Rejected",
  withdrawn:   "Withdrawn",
  dropped:     "Dropped",
  terminated:  "Terminated",
};

interface Props {
  personId: string | null;
  onClose: () => void;
}

export function PersonDrawer({ personId, onClose }: Props) {
  const qc = useQueryClient();
  const { message } = App.useApp();

  const { data: person, isLoading } = useQuery({
    queryKey: ["person", personId],
    queryFn: () => peopleApi.get(personId!),
    enabled: !!personId,
  });

  function refresh() {
    qc.invalidateQueries({ queryKey: ["person", personId] });
  }

  // Transitions that need inputs/confirmation open a guided modal; the rest
  // fire immediately.
  const GUIDED: LifecycleStage[] = ["offboarding", "terminated", "rejected", "withdrawn", "dropped", "active"];
  const [stageTarget, setStageTarget] = useState<LifecycleStage | null>(null);

  function onPickStage(to: LifecycleStage) {
    // Activation only needs the modal when coming from onboarding (doc check);
    // every other GUIDED target always does.
    const needsModal =
      GUIDED.includes(to) && !(to === "active" && person?.lifecycle_stage !== "onboarding");
    if (needsModal) {
      setStageTarget(to);
    } else {
      void transition(to);
    }
  }

  async function transition(to: LifecycleStage) {
    if (!personId) return;
    try {
      await peopleApi.transition(personId, { to });
      message.success(`Stage → ${STAGE_LABELS[to]}`);
      refresh();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  const nextStages = person ? VALID_TRANSITIONS[person.lifecycle_stage] ?? [] : [];

  return (
    <Drawer
      open={!!personId}
      onClose={onClose}
      width={720}
      destroyOnClose
      title={
        person ? (
          <div className="flex items-center justify-between gap-3 pr-6">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-surface-2 flex items-center justify-center text-ink-2 shrink-0">
                <UserOutlined style={{ fontSize: 18 }} />
              </div>
              <div className="min-w-0">
                <div className="font-semibold truncate">{person.name}</div>
                <div className="text-xs text-ink-2 truncate">{person.email}</div>
              </div>
              <Tag color={STAGE_COLOURS[person.lifecycle_stage] ?? "default"}>
                {STAGE_LABELS[person.lifecycle_stage] ?? person.lifecycle_stage}
              </Tag>
            </div>
            {nextStages.length > 0 && (
              <Dropdown
                menu={{
                  items: nextStages.map((s) => ({
                    key: s,
                    label: `Move to ${STAGE_LABELS[s]}`,
                    onClick: () => onPickStage(s),
                  })),
                }}
                trigger={["click"]}
              >
                <Button size="small" icon={<MoreOutlined />}>Change stage</Button>
              </Dropdown>
            )}
          </div>
        ) : (
          "Person"
        )
      }
    >
      {isLoading || !person ? (
        <Loading />
      ) : (
        <Tabs
          defaultActiveKey="overview"
          items={[
            {
              key: "overview",
              label: "Overview",
              children: <PersonOverviewTab person={person} onChanged={refresh} />,
            },
            {
              key: "access",
              label: "Access",
              children: <PersonAccessTab person={person} onChanged={refresh} />,
            },
            {
              key: "onboarding",
              // The full document checklist (upload/sign/BGV/KYC) lives here —
              // it's this person's document home, onboarding or not.
              label: "Documents",
              children: <PersonOnboardingTab person={person} />,
            },
          ]}
        />
      )}

      {person && (
        <StageTransitionModal
          person={person}
          target={stageTarget}
          onClose={() => setStageTarget(null)}
          onDone={refresh}
        />
      )}
    </Drawer>
  );
}
