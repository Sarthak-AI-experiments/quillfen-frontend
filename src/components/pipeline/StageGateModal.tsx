"use client";

import { Modal, Form, Select, Input } from "antd";
import { LOSS_REASONS } from "@/lib/pipeline";

/** Extra fields a transition may require before it's allowed through the
 *  stage-gate. Collected up-front; the 422 path still backstops these. */
export interface StageGateValues {
  reason?: string;
  loss_reason?: string;
  requirement_summary?: string;
}

interface Props {
  open: boolean;
  /** The state we're attempting to move the card into. */
  toState: string | null;
  /** True when moving an opportunity (vs a lead) — controls which gates apply. */
  isOpp: boolean;
  onCancel: () => void;
  onConfirm: (values: StageGateValues) => void;
}

/** A small modal shown before submitting a state transition that a known
 *  stage-gate requires fields for: CLOSED_LOST needs loss_reason, an opp moving
 *  to PROPOSAL_SENT may need requirement_summary. */
export function StageGateModal({ open, toState, isOpp, onCancel, onConfirm }: Props) {
  const [form] = Form.useForm<StageGateValues>();

  const needsLoss = toState === "CLOSED_LOST";
  const needsRequirement = isOpp && toState === "PROPOSAL_SENT";

  async function ok() {
    try {
      const v = await form.validateFields();
      onConfirm(v);
      form.resetFields();
    } catch {
      /* validation messages already rendered */
    }
  }

  return (
    <Modal
      open={open}
      title={`Move to ${toState ?? ""}`}
      onCancel={() => { form.resetFields(); onCancel(); }}
      onOk={ok}
      okText="Confirm move"
      destroyOnClose
    >
      <Form form={form} layout="vertical">
        {needsLoss && (
          <Form.Item
            name="loss_reason"
            label="Loss reason"
            rules={[{ required: true, message: "Pick a loss reason" }]}
          >
            <Select options={LOSS_REASONS} placeholder="Why was this lost?" />
          </Form.Item>
        )}
        {needsRequirement && (
          <Form.Item
            name="requirement_summary"
            label="Requirement summary"
            rules={[{ required: true, message: "Summarise the requirement before sending a proposal" }]}
          >
            <Input.TextArea rows={3} placeholder="What does the client need?" />
          </Form.Item>
        )}
        <Form.Item name="reason" label="Note (optional)">
          <Input.TextArea rows={2} placeholder="Context for this move" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
