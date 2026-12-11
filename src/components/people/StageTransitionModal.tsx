"use client";

/**
 * StageTransitionModal — guided lifecycle transitions for a Person.
 *
 * Some transitions need inputs or a confirmation before they're safe to fire:
 *   • → offboarding  : last working day (exit_date, required by the backend) +
 *                      exit reason. The backend also spins up the exit document
 *                      checklist on this transition.
 *   • → terminated   : exit date + reason (deactivates the user).
 *   • → rejected / withdrawn / dropped : a reason for the audit trail.
 *   • onboarding → active : warn if required documents are still incomplete.
 *
 * Simple moves (candidate → onboarding, offboarding → alumni) don't need this —
 * the caller fires those directly.
 */
import { useEffect, useMemo, useState } from "react";
import { App, DatePicker, Form, Input, Modal, Select, Alert } from "antd";
import dayjs from "dayjs";
import { useQuery } from "@tanstack/react-query";
import { onboardingApi } from "@/lib/onboarding";
import {
  peopleApi,
  type ExitReason,
  type LifecycleStage,
  type PersonOut,
} from "@/lib/people";

const EXIT_REASONS: { value: ExitReason; label: string }[] = [
  { value: "voluntary", label: "Voluntary (resignation)" },
  { value: "involuntary", label: "Involuntary (let go)" },
  { value: "retirement", label: "Retirement" },
  { value: "end_of_contract", label: "End of contract" },
];

const STAGE_LABELS: Record<LifecycleStage, string> = {
  candidate: "Candidate",
  onboarding: "Onboarding",
  active: "Active",
  offboarding: "Offboarding",
  alumni: "Alumni",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  dropped: "Dropped",
  terminated: "Terminated",
};

interface Props {
  person: PersonOut;
  /** The target stage, or null when the modal is closed. */
  target: LifecycleStage | null;
  onClose: () => void;
  onDone: () => void;
}

export function StageTransitionModal({ person, target, onClose, onDone }: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  const needsExitDate = target === "offboarding" || target === "terminated";
  const needsReasonText =
    target === "rejected" || target === "withdrawn" || target === "dropped";
  const isActivation = person.lifecycle_stage === "onboarding" && target === "active";

  // For the activation confirmation, surface how many required documents are
  // still outstanding. Resolve the person's onboarding row, then its checklist.
  const { data: allOb } = useQuery({
    queryKey: ["onboarding-list-for-people"],
    queryFn: () => onboardingApi.list({ limit: 500 }),
    enabled: isActivation && !!target,
    staleTime: 60_000,
  });
  const onboarding = (allOb ?? []).find(
    (o) => o.candidate_user_id === person.id && o.kind === "onboarding",
  );
  const { data: items } = useQuery({
    queryKey: ["onboarding-checklist", onboarding?.id],
    queryFn: () => onboardingApi.checklist(onboarding!.id),
    enabled: isActivation && !!onboarding?.id,
  });

  const incompleteRequired = useMemo(() => {
    if (!isActivation || !items) return [];
    return items
      .filter((it) => it.template.required)
      .filter((it) => (it.current_document?.status ?? "") !== "approved")
      .map((it) => it.template.name);
  }, [isActivation, items]);

  useEffect(() => {
    if (target) form.resetFields();
  }, [target, form]);

  async function submit() {
    if (!target) return;
    let values: Record<string, unknown> = {};
    try {
      values = await form.validateFields();
    } catch {
      return; // antd shows the field errors
    }
    setSubmitting(true);
    try {
      await peopleApi.transition(person.id, {
        to: target,
        exit_date: values.exit_date
          ? dayjs(values.exit_date as dayjs.Dayjs).format("YYYY-MM-DD")
          : undefined,
        exit_reason: (values.exit_reason as ExitReason) || undefined,
        reason: (values.reason as string) || undefined,
      });
      message.success(`Stage → ${STAGE_LABELS[target]}`);
      onDone();
      onClose();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  const title = target ? `Move to ${STAGE_LABELS[target]}` : "Change stage";

  return (
    <Modal
      open={!!target}
      title={title}
      onCancel={onClose}
      onOk={submit}
      confirmLoading={submitting}
      okText={isActivation && incompleteRequired.length > 0 ? "Activate anyway" : "Confirm"}
      okButtonProps={{ danger: needsReasonText || target === "terminated" }}
      destroyOnHidden
    >
      {isActivation && (
        <div className="mb-3">
          {incompleteRequired.length > 0 ? (
            <Alert
              showIcon
              type="warning"
              message="Required documents are not all approved yet"
              description={
                <div className="text-sm">
                  Outstanding: {incompleteRequired.join(", ")}. You can still
                  activate, but the paperwork stays open on their Documents tab.
                </div>
              }
            />
          ) : (
            <Alert
              showIcon
              type="success"
              message="All required documents are approved. Ready to activate."
            />
          )}
        </div>
      )}

      <Form form={form} layout="vertical" requiredMark>
        {needsExitDate && (
          <Form.Item
            name="exit_date"
            label={target === "offboarding" ? "Last working day" : "Exit date"}
            rules={[{ required: true, message: "Pick a date" }]}
          >
            <DatePicker className="w-full" format="DD/MM/YYYY" />
          </Form.Item>
        )}

        {(target === "offboarding" || target === "terminated") && (
          <Form.Item
            name="exit_reason"
            label="Exit reason"
            rules={[{ required: target === "offboarding", message: "Select a reason" }]}
          >
            <Select options={EXIT_REASONS} placeholder="Select a reason" allowClear />
          </Form.Item>
        )}

        {needsReasonText && (
          <Form.Item
            name="reason"
            label="Reason"
            rules={[{ required: true, message: "Add a short reason for the record" }]}
          >
            <Input.TextArea rows={3} maxLength={240} placeholder="Recorded on the person's history." />
          </Form.Item>
        )}

        {target === "offboarding" && (
          <Form.Item name="reason" label="Notes">
            <Input.TextArea rows={2} maxLength={240} placeholder="Optional notes (handover, etc.)" />
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}
