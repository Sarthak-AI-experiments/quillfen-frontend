"use client";
/** Approval state + actions for an offer or letter draft. Drafters send for approval; approvers approve or send back. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { App, Button, Input, Modal, Tag } from "antd";
import dayjs from "dayjs";
import { offersApi, type ApprovalSettings } from "@/lib/offers";

export interface Approvable { id: string; status: string; approval_status: "pending" | "approved" | "rejected" | null; approved_by_name: string | null; approved_at: string | null; approval_note: string | null; approval_requested_at: string | null }

export function useApprovalSettings(open: boolean) {
  return useQuery({ queryKey: ["offers", "approvals"], queryFn: () => offersApi.approvals(), enabled: open, staleTime: 5 * 60_000 }).data as ApprovalSettings | undefined;
}

/** Small status tag for the drawer title. */
export function ApprovalTag({ row, settings }: { row: Approvable; settings?: ApprovalSettings }) {
  if (!settings?.enabled || row.status !== "draft") return null;
  if (row.approval_status === "approved") return <Tag color="green" className="!mr-0">Approved{row.approved_by_name ? ` · ${row.approved_by_name}` : ""}</Tag>;
  if (row.approval_status === "pending") return <Tag color="gold" className="!mr-0">Awaiting approval</Tag>;
  if (row.approval_status === "rejected") return <Tag color="red" className="!mr-0">Sent back</Tag>;
  return <Tag className="!mr-0">Needs approval</Tag>;
}

/** Footer actions. `dirty` disables Send for approval until the form is saved. */
export function ApprovalActions({ row, settings, busy, onRequest, onDecide, canSend }: {
  row: Approvable; settings?: ApprovalSettings; busy: boolean; canSend: boolean;
  onRequest: () => Promise<void>; onDecide: (d: "approved" | "rejected", note?: string) => Promise<void>;
}) {
  const { message } = App.useApp();
  const [note, setNote] = useState("");
  if (!settings?.enabled || row.status !== "draft") return null;
  const approver = settings.is_approver;
  const who = settings.approvers.length ? settings.approvers.join(", ") : "an approver";
  return (
    <>
      {row.approval_status === "rejected" && row.approval_note && <span className="text-[12px] text-rose-600 dark:text-rose-400 max-w-[320px] truncate" title={row.approval_note}>Sent back{row.approved_by_name ? ` by ${row.approved_by_name}` : ""}: “{row.approval_note}”</span>}
      {row.approval_status === "pending" && !approver && <span className="text-[12px] text-ink-3">Waiting for {who}{row.approval_requested_at ? ` · sent ${dayjs(row.approval_requested_at).format("D MMM, HH:mm")}` : ""}</span>}
      {approver && row.approval_status !== "approved" && (
        <>
          <Button onClick={() => { setNote(""); Modal.confirm({ title: "Send this back to the drafter?", content: <Input.TextArea rows={3} placeholder="What needs to change" onChange={(e) => setNote(e.target.value)} />, okText: "Send back", okButtonProps: { danger: true }, onOk: async () => { const n = (document.querySelector(".ant-modal textarea") as HTMLTextAreaElement | null)?.value || note; if (!n.trim()) { message.warning("Say what needs to change"); throw new Error("note"); } await onDecide("rejected", n); } }); }} disabled={busy}>Send back</Button>
          <Button className="!text-emerald-700 hover:!border-emerald-500" loading={busy} onClick={() => onDecide("approved")}>Approve</Button>
        </>
      )}
      {!approver && row.approval_status !== "pending" && row.approval_status !== "approved" && (
        <Button type="primary" loading={busy} disabled={!canSend} onClick={onRequest}>Send for approval</Button>
      )}
    </>
  );
}
