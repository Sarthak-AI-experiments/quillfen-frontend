"use client";
/** Bits shared by the Monthly Reports pages: status chip, note prompt, approve/reject buttons. */
import { App, Button, Input, Space } from "antd";
import { CheckOutlined, CloseOutlined } from "@ant-design/icons";
import { StatusChip } from "@/components/ui";
import { STATUS_LABEL, STATUS_TONE, workReportsApi, type WRDetail, type WRStatus } from "@/lib/workReports";

export function ReportStatus({ status, size }: { status: WRStatus; size?: "sm" | "md" }) {
  return <StatusChip status={STATUS_LABEL[status]} tone={STATUS_TONE[status]} size={size} />;
}

export function promptNote(modal: ReturnType<typeof App.useApp>["modal"], title: string, hint: string, required: boolean, okText: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    let value = "";
    modal.confirm({
      title, okText, icon: null,
      content: <div><Input.TextArea rows={4} autoFocus onChange={(e) => { value = e.target.value; }} placeholder={hint} />
        <div className="text-[11px] text-ink-3 mt-1">{required ? "Required — the employee reads this." : "Optional."}</div></div>,
      onOk: () => { if (required && !value.trim()) return Promise.reject(); resolve(value.trim()); },
      onCancel: () => resolve(undefined),
    });
  });
}

/** Approve / Reject for a report awaiting a decision. Reject always asks for feedback. */
export function DecideButtons({ id, name, onDone, size = "small" }: { id: string; name: string; onDone: (r: WRDetail) => void; size?: "small" | "middle" }) {
  const { message, modal } = App.useApp();
  const approve = async () => {
    const note = await promptNote(modal, `Approve ${name}'s report?`, "A note for the employee (optional)", false, "Approve");
    if (note === undefined) return;
    try { onDone(await workReportsApi.approve(id, note || undefined)); message.success("Approved"); }
    catch (e) { message.error((e as Error).message); }
  };
  const reject = async () => {
    const note = await promptNote(modal, `Reject ${name}'s report`, "What's missing or wrong? e.g. \"20 Oct has no daily update — add the client call.\"", true, "Reject");
    if (!note) return;
    try { onDone(await workReportsApi.reject(id, note)); message.success("Rejected — the employee has your feedback"); }
    catch (e) { message.error((e as Error).message); }
  };
  return (
    <Space size={6} onClick={(e) => e.stopPropagation()}>
      <Button size={size} type="primary" icon={<CheckOutlined />} onClick={approve}>Approve</Button>
      <Button size={size} danger icon={<CloseOutlined />} onClick={reject}>Reject</Button>
    </Space>
  );
}

export const monthLabel = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y, mo - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" });
};
