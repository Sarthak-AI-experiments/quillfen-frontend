"use client";

import { useState } from "react";
import { Modal, List, Button, Space, App } from "antd";
import { api, ApiError } from "@/lib/api";
import { StatusPill } from "@/components/grid/cellRenderers";
import type { Lead, LeadDuplicate, LeadDuplicateConflict } from "@/lib/types";

/**
 * Type guard for a POST /leads 409: detail = { message, duplicates: [...] }.
 * Returns the parsed conflict body, or null if the error is something else.
 */
export function asLeadDuplicateConflict(e: unknown): LeadDuplicateConflict | null {
  if (!(e instanceof ApiError) || e.status !== 409) return null;
  const detail = (e.detail as { detail?: unknown })?.detail ?? e.detail;
  if (detail && typeof detail === "object" && Array.isArray((detail as LeadDuplicateConflict).duplicates)) {
    return detail as LeadDuplicateConflict;
  }
  return null;
}

interface Props {
  open: boolean;
  /** The duplicates returned by the 409. */
  duplicates: LeadDuplicate[];
  /** The lead payload that triggered the conflict — resent with force:true. */
  pendingPayload: Record<string, unknown> | null;
  onClose: () => void;
  /** Called after a successful force-create. */
  onCreated?: (row: Lead) => void;
  /** Called after a successful merge — survivorId is the lead kept. */
  onMerged?: (survivorId: string) => void;
}

/**
 * Shown when POST /leads returns 409. Lists the existing duplicate leads and
 * lets the user either "Create anyway" (resend with force:true) or
 * "Merge into" an existing lead. Merge creates the forced lead first, then
 * merges the brand-new lead (loser) into the chosen existing survivor.
 */
export function DuplicateLeadModal({
  open, duplicates, pendingPayload, onClose, onCreated, onMerged,
}: Props) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState<string | null>(null);

  async function createAnyway() {
    if (!pendingPayload) return;
    setBusy("force");
    try {
      const row = await api.post<Lead>("/leads", { ...pendingPayload, force: true });
      message.success("Lead created");
      onCreated?.(row);
      onClose();
    } catch (e: unknown) {
      message.error(e instanceof Error ? e.message : "Create failed");
    } finally {
      setBusy(null);
    }
  }

  async function mergeInto(survivor: LeadDuplicate) {
    if (!pendingPayload) return;
    setBusy(survivor.id);
    try {
      // Create the new lead (force) so we have a loser id, then merge it into
      // the chosen existing lead which survives.
      const created = await api.post<Lead>("/leads", { ...pendingPayload, force: true });
      await api.post(`/leads/${survivor.id}/merge`, { loser_id: created.id });
      message.success(`Merged into ${survivor.full_name}`);
      onMerged?.(survivor.id);
      onClose();
    } catch (e: unknown) {
      message.error(e instanceof Error ? e.message : "Merge failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal
      open={open}
      title="Possible duplicate lead"
      onCancel={onClose}
      width={560}
      footer={
        <Space>
          <Button onClick={onClose} disabled={!!busy}>Cancel</Button>
          <Button type="primary" loading={busy === "force"} onClick={createAnyway}>
            Create anyway
          </Button>
        </Space>
      }
    >
      <p className="text-sm text-ink-2 mb-3">
        We found {duplicates.length} existing lead{duplicates.length === 1 ? "" : "s"} that look like
        a match. Merge into one of them, or create anyway.
      </p>
      <List
        size="small"
        bordered
        dataSource={duplicates}
        renderItem={(d) => (
          <List.Item
            actions={[
              <Button
                key="merge"
                size="small"
                loading={busy === d.id}
                disabled={!!busy && busy !== d.id}
                onClick={() => mergeInto(d)}
              >
                Merge into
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
