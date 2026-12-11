"use client";

import { useState } from "react";
import { App, Button, Select, Input, Switch, Divider, Modal, List, Space, Tag } from "antd";
import { api } from "@/lib/api";
import { StatusPill } from "@/components/grid/cellRenderers";
import { formatDateTime } from "@/lib/datetime";
import type { Lead, LeadState, LeadDuplicate } from "@/lib/types";

const ALL_STATES: LeadState[] = [
  "NEW", "QUALIFIED", "CONTACTED", "IN_FOLLOW_UP", "ENGAGED",
  "MEETING_SCHEDULED", "PROPOSAL_SENT", "NEGOTIATION", "PARKED",
  "CLOSED_WON", "CLOSED_LOST", "DISQUALIFIED",
];

interface Props {
  lead: Lead;
  /** Called after a successful qualification toggle, transition, or merge. */
  onChanged: () => void;
}

/**
 * Lifecycle + qualification controls for an existing lead:
 *  - read-only State pill, lead_score and parked_until
 *  - 3 qualification Switches → PATCH /leads/{id}/qualification (gate NEW→QUALIFIED)
 *  - a Transition control (target state + reason) → POST /leads/{id}/transition,
 *    surfacing the 422 detail string on an illegal transition
 *  - "Find duplicates / Merge" → GET /duplicates + POST /merge
 */
export function LeadQualificationSection({ lead, onChanged }: Props) {
  const { message } = App.useApp();
  const [toState, setToState] = useState<LeadState | undefined>(undefined);
  const [reason, setReason] = useState("");
  const [transitioning, setTransitioning] = useState(false);
  const [qualBusy, setQualBusy] = useState(false);
  const [dupOpen, setDupOpen] = useState(false);

  async function setQual(
    field: "qual_need" | "qual_authority" | "qual_uses_contract_staffing",
    checked: boolean,
  ) {
    setQualBusy(true);
    try {
      await api.patch(`/leads/${lead.id}/qualification`, { [field]: checked });
      onChanged();
    } catch (e: unknown) {
      message.error((e as Error)?.message || "Failed to update qualification");
    } finally {
      setQualBusy(false);
    }
  }

  async function doTransition() {
    if (!toState) return;
    setTransitioning(true);
    try {
      await api.post(`/leads/${lead.id}/transition`, {
        to_state: toState,
        reason: reason.trim() || undefined,
      });
      message.success(`Moved to ${toState}`);
      setToState(undefined);
      setReason("");
      onChanged();
    } catch (e: unknown) {
      // 422 detail is a plain string describing the illegal transition.
      message.error((e as Error)?.message || "Transition failed");
    } finally {
      setTransitioning(false);
    }
  }

  // qual_need / qual_authority are stored as strings on the Lead but behave as
  // booleans for the 3-toggle gate — treat any truthy value as "on".
  const needOn = !!lead.qual_need;
  const authorityOn = !!lead.qual_authority;
  const contractOn = !!lead.qual_uses_contract_staffing;

  return (
    <div className="mb-4 rounded-lg border border-line bg-surface-2 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-ink-2">State</span>
          <StatusPill value={lead.state} />
          {lead.lead_score != null && (
            <Tag color="blue">Score {lead.lead_score}</Tag>
          )}
        </div>
        <Button size="small" onClick={() => setDupOpen(true)}>Find duplicates</Button>
      </div>

      {lead.parked_until && (
        <div className="mt-1 text-xs text-ink-2">
          Parked until {formatDateTime(lead.parked_until)}
        </div>
      )}
      {lead.disqualify_reason && (
        <div className="mt-1 text-xs text-red-500">
          Disqualified: {lead.disqualify_reason}
        </div>
      )}

      <Divider className="my-3" orientation="left" plain>Qualification</Divider>
      <div className="space-y-2">
        <QualRow label="Has need" checked={needOn} disabled={qualBusy}
          onChange={(c) => setQual("qual_need", c)} />
        <QualRow label="Has authority" checked={authorityOn} disabled={qualBusy}
          onChange={(c) => setQual("qual_authority", c)} />
        <QualRow label="Uses contract staffing" checked={contractOn} disabled={qualBusy}
          onChange={(c) => setQual("qual_uses_contract_staffing", c)} />
      </div>
      <div className="mt-1 text-[11px] text-ink-3">
        All three gate the NEW → QUALIFIED transition.
      </div>

      <Divider className="my-3" orientation="left" plain>Transition</Divider>
      <div className="flex flex-col gap-2">
        <Select
          placeholder="Move to state…"
          value={toState}
          onChange={(v) => setToState(v)}
          options={ALL_STATES.filter((s) => s !== lead.state).map((s) => ({ value: s, label: s }))}
          allowClear
        />
        <Input
          placeholder="Reason (optional)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <Button
          type="primary"
          size="small"
          disabled={!toState}
          loading={transitioning}
          onClick={doTransition}
          className="self-start"
        >
          Apply transition
        </Button>
      </div>

      <FindDuplicatesModal
        leadId={lead.id}
        leadName={lead.full_name}
        open={dupOpen}
        onClose={() => setDupOpen(false)}
        onMerged={() => { setDupOpen(false); onChanged(); }}
      />
    </div>
  );
}

function QualRow({
  label, checked, disabled, onChange,
}: { label: string; checked: boolean; disabled: boolean; onChange: (c: boolean) => void }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm">{label}</span>
      <Switch size="small" checked={checked} disabled={disabled} onChange={onChange} />
    </div>
  );
}

/**
 * Lists existing duplicates of a lead (GET /leads/{id}/duplicates) and lets the
 * user merge one of them INTO this lead (this lead is the survivor; the chosen
 * row is the loser).
 */
function FindDuplicatesModal({
  leadId, leadName, open, onClose, onMerged,
}: { leadId: string; leadName: string; open: boolean; onClose: () => void; onMerged: () => void }) {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<LeadDuplicate[]>([]);
  const [mergingId, setMergingId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const data = await api.get<LeadDuplicate[]>(`/leads/${leadId}/duplicates`);
      setRows(data);
      setLoaded(true);
    } catch (e: unknown) {
      message.error((e as Error)?.message || "Failed to load duplicates");
    } finally {
      setLoading(false);
    }
  }

  async function merge(loser: LeadDuplicate) {
    setMergingId(loser.id);
    try {
      await api.post(`/leads/${leadId}/merge`, { loser_id: loser.id });
      message.success(`Merged ${loser.full_name} into ${leadName}`);
      onMerged();
    } catch (e: unknown) {
      message.error((e as Error)?.message || "Merge failed");
    } finally {
      setMergingId(null);
    }
  }

  return (
    <Modal
      open={open}
      title="Duplicates of this lead"
      onCancel={onClose}
      afterOpenChange={(o) => { if (o && !loaded) void load(); }}
      footer={<Button onClick={onClose}>Close</Button>}
      width={560}
    >
      <Space className="mb-3">
        <Button size="small" loading={loading} onClick={load}>Refresh</Button>
      </Space>
      <List
        size="small"
        bordered
        loading={loading}
        dataSource={rows}
        locale={{ emptyText: loaded ? "No duplicates found" : "Loading…" }}
        renderItem={(d) => (
          <List.Item
            actions={[
              <Button
                key="merge"
                size="small"
                loading={mergingId === d.id}
                disabled={!!mergingId && mergingId !== d.id}
                onClick={() => merge(d)}
              >
                Merge into this
              </Button>,
            ]}
          >
            <List.Item.Meta
              title={
                <span className="flex items-center gap-2">
                  {d.full_name}
                  <StatusPill value={d.state} />
                </span>
              }
              description={d.primary_email || <span className="text-ink-3">no email</span>}
            />
          </List.Item>
        )}
      />
    </Modal>
  );
}
