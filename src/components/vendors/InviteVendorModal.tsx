"use client";

/** Invite a vendor to register themselves — one email or a pasted list. */
import { useState } from "react";
import { App, Input, Modal } from "antd";
import { api } from "@/lib/api";
import { VendorDuplicateWhisper, isFreeMail, useVendorDuplicates } from "./VendorDuplicateWhisper";

// The line the inviter usually wants to say — editable, so it never reads as a form letter.
const DEFAULT_NOTE = "Thank you for your time. Please complete your vendor profile so we can start sharing requirements with you — it takes about ten minutes, and you can save and come back.";

export default function InviteVendorModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone?: () => void }) {
  const { message } = App.useApp();
  const [emails, setEmails] = useState("");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [note, setNote] = useState(DEFAULT_NOTE);
  const [busy, setBusy] = useState(false);
  const list = emails.split(/[\s,;]+/).map((e) => e.trim()).filter((e) => /\S+@\S+\.\S+/.test(e));
  const many = list.length > 1;
  const freeMail = list.filter(isFreeMail);
  const dup = useVendorDuplicates({ email: many ? undefined : list[0], name: many ? undefined : company }, open && !many);
  const blocked = freeMail.length > 0 || dup?.verdict === "block";

  async function send() {
    setBusy(true);
    try {
      const r = await api.post<{ id: string }[]>("/vendor-registrations/invite", {
        emails: list, contact_name: many ? undefined : name.trim() || undefined,
        company_hint: many ? undefined : company.trim() || undefined, note: note.trim() || undefined,
      });
      message.success(`Invite sent to ${r.length} vendor${r.length === 1 ? "" : "s"} — link valid 14 days`);
      setEmails(""); setName(""); setCompany(""); setNote(DEFAULT_NOTE);
      onDone?.(); onClose();
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <Modal open={open} title="Invite a vendor to register" okText={many ? `Send ${list.length} invites` : "Send invite"}
      okButtonProps={{ disabled: !list.length || blocked }} confirmLoading={busy} onOk={send} onCancel={onClose}>
      <div className="space-y-3">
        <div>
          <div className="text-xs text-ink-2 mb-1">Contact email{many ? "s" : ""} <span className="text-red-500">*</span></div>
          <Input.TextArea autoSize={{ minRows: 1, maxRows: 5 }} placeholder="priya@vendor.in — or paste several, one per line"
            value={emails} onChange={(e) => setEmails(e.target.value)} />
        </div>
        {many && freeMail.length > 0 && (
          <div className="text-xs text-red-600 dark:text-red-400">Personal mailboxes are not accepted for vendors: {freeMail.join(", ")}. Ask for their company address.</div>
        )}
        {!many && <VendorDuplicateWhisper result={dup} email={list[0]} compact />}
        {!many && (
          <div className="grid grid-cols-2 gap-3">
            <div><div className="text-xs text-ink-2 mb-1">Contact name</div><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Priya Sharma" /></div>
            <div><div className="text-xs text-ink-2 mb-1">Company (as you know it)</div><Input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="NexGen Staffing" /></div>
          </div>
        )}
        <div>
          <div className="text-xs text-ink-2 mb-1 flex items-center justify-between"><span>A line from you</span>{note !== DEFAULT_NOTE && <a className="text-[11px]" onClick={() => setNote(DEFAULT_NOTE)}>reset to default</a>}</div>
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 5 }} value={note} onChange={(e) => setNote(e.target.value)}
            placeholder="Good speaking today. Please complete your profile so we can start sharing requirements." />
          <div className="text-[11px] text-ink-3 mt-1">Shown at the top of their form and quoted in the email under your name. Edit it, or clear it to send none.</div>
        </div>
        <div className="text-xs text-ink-2 rounded-md border border-line bg-surface-2 px-3 py-2">
          They get a link valid for <b>14 days</b>, with the date in the email. They can save and come back. You&rsquo;re told when they submit, and the vendor is created only when someone here approves. You can resend a fresh link any time.
        </div>
      </div>
    </Modal>
  );
}
