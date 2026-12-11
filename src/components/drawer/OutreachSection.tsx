"use client";

import { useState } from "react";
import {
  App, Button, Space, Modal, Input, Alert, Tooltip, Tag, Divider,
} from "antd";
import {
  PhoneOutlined, LinkedinOutlined, MailOutlined, ClockCircleOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { LocalTimeBadge } from "./ContactsTab";
import { Can } from "@/lib/permissions";
import type {
  Lead, SalesContact, SendWindowCheck, CallOutcome, LinkedinAction, EmailDirection,
} from "@/lib/types";

interface Props {
  lead: Lead;
}

/** Outreach quick-actions for a lead: log a call / LinkedIn touch / email.
 *  Outbound call & outbound email run a send-window check first; if the
 *  contact is outside their window, an override reason is required before the
 *  touch is logged. Shown inside the lead drawer's Details tab. */
export function OutreachSection({ lead }: Props) {
  return (
    <Can module="leads" action="edit">
      <OutreachInner lead={lead} />
    </Can>
  );
}

function OutreachInner({ lead }: Props) {
  const { message } = App.useApp();
  const contactId = lead.contact_id || undefined;

  // Fetch the linked contact (if any) for timezone display + window context.
  const { data: contact } = useQuery({
    queryKey: ["sales-contact", contactId],
    queryFn: () => api.get<SalesContact>(`/contacts/${contactId}`),
    enabled: !!contactId,
  });

  const [busy, setBusy] = useState<string | null>(null);
  // Override modal state: holds the pending touch to retry with a reason.
  const [override, setOverride] = useState<{
    label: string;
    submit: (reason: string) => Promise<void>;
  } | null>(null);
  const [reason, setReason] = useState("");

  async function checkWindow(): Promise<SendWindowCheck | null> {
    if (!contactId) return null;
    try {
      return await api.get<SendWindowCheck>(`/outreach/send-window/check?contact_id=${contactId}`);
    } catch {
      return null;
    }
  }

  /** Run an outreach POST, handling the 422-out-of-window override flow. */
  async function run(
    key: string,
    label: string,
    path: string,
    payload: Record<string, unknown>,
    requiresWindow: boolean,
  ) {
    setBusy(key);
    try {
      if (requiresWindow) {
        const win = await checkWindow();
        if (win && !win.in_window) {
          // Surface the override modal up-front rather than waiting for the 422.
          openOverride(label, path, payload);
          return;
        }
      }
      await api.post(path, payload);
      message.success(`${label} logged`);
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 422 && requiresWindow) {
        openOverride(label, path, payload);
        return;
      }
      message.error((e as { message?: string })?.message || "Failed to log");
    } finally {
      setBusy(null);
    }
  }

  function openOverride(label: string, path: string, payload: Record<string, unknown>) {
    setReason("");
    setOverride({
      label,
      submit: async (r: string) => {
        await api.post(path, { ...payload, override_reason: r });
        message.success(`${label} logged (override recorded)`);
      },
    });
  }

  async function submitOverride() {
    if (!override) return;
    if (!reason.trim()) {
      message.warning("An override reason is required");
      return;
    }
    setBusy("override");
    try {
      await override.submit(reason.trim());
      setOverride(null);
    } catch (e: unknown) {
      message.error((e as { message?: string })?.message || "Failed to log");
    } finally {
      setBusy(null);
    }
  }

  // ── action helpers ──
  function logCall(outcome: CallOutcome) {
    // Every call is an outbound attempt, so it's subject to the send-window check.
    run(`call-${outcome}`, `Call (${outcome.replace("_", " ")})`, "/outreach/call", {
      lead_id: lead.id,
      outcome,
      contact_id: contactId,
    }, true);
  }

  function logLinkedin(action: LinkedinAction) {
    run(`li-${action}`, `LinkedIn (${action.replace("_", " ")})`, "/outreach/linkedin", {
      lead_id: lead.id,
      action,
      contact_id: contactId,
    }, false);
  }

  function logEmail(direction: EmailDirection) {
    run(`email-${direction}`, `Email (${direction})`, "/outreach/email", {
      lead_id: lead.id,
      direction,
      contact_id: contactId,
    }, direction === "outbound");
  }

  return (
    <div className="mb-4 rounded-lg border border-line bg-surface-2 p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-semibold text-ink">Log outreach</span>
        {contact?.timezone && (
          <Tooltip title={`${contact.full_name}'s local time`}>
            <span><LocalTimeBadge timezone={contact.timezone} /></span>
          </Tooltip>
        )}
      </div>
      {!contactId && (
        <div className="text-xs text-ink-3 mb-2 flex items-center gap-1">
          <ClockCircleOutlined /> No linked contact — send-window checks are skipped.
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-ink-2 w-16"><PhoneOutlined /> Call</span>
          <Space size={4} wrap>
            <Button size="small" loading={busy === "call-connected"} onClick={() => logCall("connected")}>Connected</Button>
            <Button size="small" loading={busy === "call-voicemail"} onClick={() => logCall("voicemail")}>Voicemail</Button>
            <Button size="small" loading={busy === "call-no_answer"} onClick={() => logCall("no_answer")}>No answer</Button>
          </Space>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-ink-2 w-16"><LinkedinOutlined /> LinkedIn</span>
          <Space size={4} wrap>
            <Button size="small" loading={busy === "li-request_sent"} onClick={() => logLinkedin("request_sent")}>Request sent</Button>
            <Button size="small" loading={busy === "li-accepted"} onClick={() => logLinkedin("accepted")}>Accepted</Button>
            <Button size="small" loading={busy === "li-message_sent"} onClick={() => logLinkedin("message_sent")}>Message sent</Button>
          </Space>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-ink-2 w-16"><MailOutlined /> Email</span>
          <Space size={4} wrap>
            <Button size="small" loading={busy === "email-outbound"} onClick={() => logEmail("outbound")}>Outbound</Button>
            <Button size="small" loading={busy === "email-inbound"} onClick={() => logEmail("inbound")}>Inbound</Button>
          </Space>
        </div>
      </div>

      <Modal
        open={!!override}
        title="Outside send window"
        okText="Log with override"
        confirmLoading={busy === "override"}
        onOk={submitOverride}
        onCancel={() => setOverride(null)}
        destroyOnClose
      >
        <Alert
          type="warning"
          showIcon
          className="mb-3"
          message="This contact is outside their allowed contact window."
          description={override ? `${override.label} requires an override reason to proceed.` : undefined}
        />
        {contact?.timezone && (
          <div className="mb-2">
            <Tag>{contact.timezone}</Tag>
            <LocalTimeBadge timezone={contact.timezone} />
          </div>
        )}
        <Input.TextArea
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Why are you reaching out now? (required)"
        />
      </Modal>

      <Divider className="mt-3 mb-0" />
    </div>
  );
}
