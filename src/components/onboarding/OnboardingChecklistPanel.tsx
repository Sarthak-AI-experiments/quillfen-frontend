"use client";

/**
 * Drawer-agnostic onboarding review UI.
 *
 * This is the exact content that used to live inside the `<Drawer>` of the
 * legacy /admin/onboarding page's `ReviewDrawer`, extracted verbatim so it can
 * be embedded inline (e.g. inside the People page's PersonOnboardingTab) as
 * well as inside the legacy drawer. No behavior changes.
 */
import { useEffect, useState } from "react";
import {
  Card, Button, Modal, Input, Select, App, Tag,
  DatePicker, Upload, Empty, Tooltip, Alert,
} from "antd";
import { Loading, ProgressBar, SkeletonRows } from "@/components/ui";
import {
  UploadOutlined, DownloadOutlined, CheckOutlined, CloseOutlined,
  HistoryOutlined, VideoCameraOutlined, ReloadOutlined,
  ThunderboltOutlined, EditOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { onboardingApi } from "@/lib/onboarding";
import type {
  ChecklistItem, BgvStatus, OnboardingStep, OnboardingDocument,
  KycVideo, FaceMatchResult,
  OnboardingDocTemplate, SigningInputsOut, SigningFieldSchema,
} from "@/lib/types";

// Shared with the legacy page's status-tag column; re-imported there.
export const STATUS_COLORS: Record<string, string> = {
  invited: "default", started: "blue", docs_in_progress: "blue",
  docs_submitted: "purple", bgv_in_progress: "purple",
  bgv_completed: "purple", hr_review: "gold",
  completed: "green", rejected: "red", withdrawn: "default",
};
const DOC_STATUS_COLORS: Record<string, string> = {
  pending_review: "gold", approved: "green",
  rejected: "red", resubmit_requested: "orange", superseded: "default",
};

// Friendly labels for audit step rows. Anything not listed falls back to
// the raw `snake_case` token capitalised so unknown steps still render.
const STEP_LABELS: Record<string, string> = {
  created: "Onboarding created",
  invited: "Invite sent",
  started: "Candidate started",
  doc_uploaded: "Document uploaded",
  doc_approved: "Document approved",
  doc_rejected: "Document rejected",
  resubmit_requested: "Document resubmit requested",
  docs_in_progress: "Documents in progress",
  docs_submitted: "All documents submitted",
  bgv_status_changed: "BGV status changed",
  hr_review: "HR review",
  completed: "Onboarding completed",
  rejected: "Onboarding rejected",
  withdrawn: "Onboarding withdrawn",
  edited: "Edited",
  reopened: "Reopened by admin",
  completion_bypass: "Completion bypass (forced)",
};

function humanizeStepName(step: string): string {
  const label = STEP_LABELS[step];
  if (label) return label;
  // Fallback: turn snake_case into Sentence case.
  return step
    .replace(/_/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

export function OnboardingChecklistPanel({
  onboardingId, onChanged, onClose, editable: editableProp,
}: {
  onboardingId: string | null;
  onChanged?: () => void;
  onClose?: () => void;
  /** When false, hide all mutating actions (upload/prepare/share/sign, BGV
   * edit, complete/withdraw/reject) and render a read-only view — used for
   * completed/rejected/withdrawn onboardings. Defaults to deriving from status. */
  editable?: boolean;
}) {
  const { message, modal } = App.useApp();
  const open = !!onboardingId;
  const qc = useQueryClient();

  // Bypass-completion modal state. Held here (rather than via modal.confirm)
  // because we need a controlled textarea — modal.confirm only takes static
  // JSX and can't read a value from the user.
  const [bypass, setBypass] = useState<null | { problems: string[] }>(null);
  const [bypassReason, setBypassReason] = useState("");
  const [bypassSubmitting, setBypassSubmitting] = useState(false);

  const { data: ob } = useQuery({
    queryKey: ["onboarding", onboardingId],
    queryFn: () => onboardingApi.get(onboardingId!),
    enabled: open,
  });
  const { data: items } = useQuery({
    queryKey: ["onboarding-checklist", onboardingId],
    queryFn: () => onboardingApi.checklist(onboardingId!),
    enabled: open,
  });
  const { data: steps } = useQuery({
    queryKey: ["onboarding-steps", onboardingId],
    queryFn: () => onboardingApi.steps(onboardingId!),
    enabled: open,
  });

  function refetchAll() {
    qc.invalidateQueries({ queryKey: ["onboarding", onboardingId] });
    qc.invalidateQueries({ queryKey: ["onboarding-checklist", onboardingId] });
    qc.invalidateQueries({ queryKey: ["onboarding-steps", onboardingId] });
    onChanged?.();
  }

  async function setBgv(bgv_status: BgvStatus) {
    if (!ob) return;
    try {
      await onboardingApi.setBgv(ob.id, { bgv_status });
      message.success("BGV updated");
      refetchAll();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  async function decide(action: "complete" | "reject" | "withdraw" | "reopen") {
    if (!ob) return;
    let note: string | undefined;
    if (action !== "complete") {
      note = await promptNote(modal, action === "reject" ? "Reject reason" : action === "withdraw" ? "Withdraw reason" : "Reopen reason");
      if (note === undefined) return;
    }
    try {
      await onboardingApi.decide(ob.id, { action, note });
      message.success("Done");
      refetchAll();
      if (action !== "reopen") onClose?.();
    } catch (e) {
      // Soft completion guardrail: server returns a 400 with a multi-line
      // detail listing missing preconditions (KYC approval, face-match
      // override). Offer an explicit force-confirm so HR can proceed and
      // the bypass is captured in the audit log.
      const detail = (e as Error).message || "";
      const looksLikePrecondition =
        action === "complete" && /Cannot complete onboarding:/i.test(detail);
      if (!looksLikePrecondition) {
        message.error(detail);
        return;
      }
      const bullets = detail
        .split(/\r?\n/)
        .map((l) => l.trim().replace(/^•\s*/, ""))
        .filter((l) => l && !/^cannot complete/i.test(l) && !/force=true/i.test(l));

      setBypass({ problems: bullets });
      setBypassReason("");
    }
  }

  async function submitBypass() {
    if (!ob || !bypass) return;
    if (!bypassReason.trim()) {
      message.error("Please add a reason for the bypass.");
      return;
    }
    setBypassSubmitting(true);
    try {
      // Pipe the reason through as the decide note so it lands on the
      // `completed` step row AND alongside the `completion_bypass` step
      // (whose diff captures the actual unmet preconditions).
      await onboardingApi.decide(ob.id, {
        action: "complete",
        note: `[BYPASS] ${bypassReason.trim()}`,
        force: true,
      });
      message.success("Onboarding completed (bypass recorded)");
      setBypass(null); setBypassReason("");
      refetchAll();
      onClose?.();
    } catch (err) {
      message.error((err as Error).message);
    } finally {
      setBypassSubmitting(false);
    }
  }

  // A finished onboarding is read-mostly: keep downloads/history visible but
  // hide the mutating actions. Callers can force it via the `editable` prop;
  // otherwise derive from status.
  const isTerminal = !!ob && ["completed", "rejected", "withdrawn"].includes(ob.status);
  const editable = editableProp ?? !isTerminal;

  return (
    <>
      {!ob ? <Loading /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Tag color={STATUS_COLORS[ob.status]}>{ob.status.replace(/_/g, " ")}</Tag>
            <span className="text-sm text-ink-2">
              {ob.role_title}
              {ob.department ? ` • ${ob.department}` : ""}
              {ob.location ? ` • ${ob.location}` : ""}
            </span>
            {ob.phone && (
              <span className="text-xs text-ink-2 inline-flex items-center gap-1">
                <span className="text-ink-3">·</span> {ob.phone}
              </span>
            )}
            {ob.due_date && <span className="text-xs text-ink-2">Due {dayjs(ob.due_date).format("MMM D, YYYY")}</span>}
          </div>

          {/* BGV */}
          <Card size="small" title="BGV">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-ink-2">Status:</span>
              <Select
                value={ob.bgv_status}
                style={{ width: 200 }}
                disabled={!editable}
                onChange={(v) => setBgv(v as BgvStatus)}
                options={[
                  { value: "not_started", label: "Not started" },
                  { value: "initiated", label: "Initiated" },
                  { value: "in_progress", label: "In progress" },
                  { value: "cleared", label: "Cleared" },
                  { value: "discrepancy", label: "Discrepancy" },
                  { value: "failed", label: "Failed" },
                ]}
              />
            </div>
          </Card>

          {/* Documents */}
          <Card size="small" title="Documents">
            {!items ? <SkeletonRows rows={3} cols={2} /> : (items.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No checklist items assigned yet." />
            ) : (
              <div className="space-y-2">
                {items.map((it) => (
                  <DocReviewRow key={it.template.id} item={it} onboardingId={ob.id} onChanged={refetchAll} editable={editable} />
                ))}
              </div>
            ))}
          </Card>

          {/* Identity verification (KYC + face-match) */}
          <IdentityVerificationPanel onboardingId={ob.id} onChanged={refetchAll} editable={editable} />

          {/* Audit */}
          <Card size="small" title={<><HistoryOutlined /> Audit history</>}>
            <div className="space-y-1 max-h-60 overflow-y-auto">
              {(steps || []).length === 0 && <span className="text-sm text-ink-3">No history yet.</span>}
              {(steps || []).map((s: OnboardingStep) => (
                <div key={s.id} className="text-sm py-1 border-b last:border-b-0">
                  <span className="font-medium">{humanizeStepName(s.step)}</span>
                  <span className="text-ink-2 ml-2 text-xs">{dayjs(s.created_at).format("MMM D, YYYY, HH:mm")}</span>
                  {s.note && <div className="text-ink">{s.note}</div>}
                </div>
              ))}
            </div>
          </Card>

          {/* Actions */}
          <div className="flex flex-wrap gap-2">
            {editable && !isTerminal && (
              <>
                <Button type="primary" icon={<CheckOutlined />} onClick={() => decide("complete")}>Mark complete</Button>
                <Button icon={<CloseOutlined />} onClick={() => decide("withdraw")}>Withdraw</Button>
                <Button danger onClick={() => decide("reject")}>Reject</Button>
              </>
            )}
            {isTerminal && (
              <Button onClick={() => decide("reopen")}>Reopen (admin)</Button>
            )}
          </div>
        </div>
      )}

      {/* Bypass modal — surfaces when the soft completion guardrail blocks
          a "complete" decision. HR must explain WHY they're overriding, and
          the reason is piped through as the decide note so it lands on the
          `completed` audit row alongside the `completion_bypass` diff. */}
      <Modal
        open={!!bypass}
        title="Complete without identity verification?"
        width={560}
        onCancel={() => { setBypass(null); setBypassReason(""); }}
        onOk={submitBypass}
        confirmLoading={bypassSubmitting}
        okText="Complete anyway"
        okButtonProps={{ danger: true, disabled: !bypassReason.trim() }}
        cancelText="Go back"
        destroyOnHidden
      >
        <div className="space-y-3">
          <p className="text-sm text-ink">
            The following identity checks aren't satisfied:
          </p>
          <ul className="list-disc pl-5 text-sm text-amber-700 dark:text-amber-400">
            {(bypass?.problems || []).map((b, i) => <li key={i}>{b}</li>)}
          </ul>
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-ink-2 mb-1">
              Reason for bypass <span className="text-red-500">*</span>
            </div>
            <Input.TextArea
              rows={3}
              value={bypassReason}
              onChange={(e) => setBypassReason(e.target.value)}
              placeholder="e.g. verified Aadhaar in person at the office; KYC video tooling failed for this candidate."
              maxLength={500}
            />
          </div>
          <p className="text-xs text-ink-2">
            Recorded in the audit log as a <code>completion_bypass</code> step with the unmet checks
            and your reason. Only do this if you have verified the candidate's identity through
            another channel.
          </p>
        </div>
      </Modal>
    </>
  );
}

function DocReviewRow({
  item, onboardingId, onChanged, editable = true,
}: { item: ChecklistItem; onboardingId: string; onChanged: () => void; editable?: boolean }) {
  const { message } = App.useApp();
  const t = item.template;
  const cur = item.current_document;
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewAction, setReviewAction] = useState<"approve" | "reject" | "request_resubmit" | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  // "Prepare doc" modal for in-app signables that need HR-filled inputs.
  const [prepareOpen, setPrepareOpen] = useState(false);

  async function uploadHr(file: File) {
    try {
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/uploads/presign", { filename: file.name, content_type: file.type },
      );
      const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
      if (!r.ok) throw new Error("Upload to storage failed");
      await onboardingApi.registerDocument(onboardingId, {
        template_id: t.id, s3_key: presign.s3_key,
        filename: file.name, content_type: file.type, size: file.size,
      });
      message.success("Uploaded");
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    }
    return false;
  }

  async function download(d: OnboardingDocument) {
    const r = await onboardingApi.downloadUrl(d.id);
    window.open(r.url, "_blank");
  }

  async function submitReview() {
    if (!cur || !reviewAction) return;
    try {
      await onboardingApi.reviewDocument(cur.id, { action: reviewAction, note: reviewNote || undefined });
      setReviewOpen(false);
      setReviewNote("");
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  function open(action: "approve" | "reject" | "request_resubmit") {
    setReviewAction(action);
    setReviewNote("");
    setReviewOpen(true);
  }

  return (
    <div className="border rounded p-2 bg-surface">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{t.name}</span>
            {t.required && <Tag color="red">Required</Tag>}
            {t.hr_uploaded && <Tag>HR uploads</Tag>}
            {t.outbound && <Tag color="blue">Outbound</Tag>}
            {t.inapp_signable && <Tag color="gold">In-app sign</Tag>}
            {t.inapp_signable && (
              item.ready_to_sign
                ? <Tag color="green">Ready for candidate</Tag>
                : <Tag color="orange">Awaiting HR inputs</Tag>
            )}
            {cur && <Tag color={DOC_STATUS_COLORS[cur.status]}>{cur.status.replace(/_/g, " ")}</Tag>}
          </div>
          {t.inapp_signable && !item.ready_to_sign && item.missing_required.length > 0 && (
            <div className="text-xs text-orange-600 dark:text-orange-400 mt-1">
              Missing: {item.missing_required.join(", ")}
            </div>
          )}
          {cur ? (
            <div className="text-xs text-ink-2 mt-1 flex items-center gap-2">
              <span>v{cur.version} • {cur.filename}</span>
              <Button size="small" type="link" icon={<DownloadOutlined />} onClick={() => download(cur)}>Download</Button>
              {item.history.length > 0 && (
                <Tooltip title={`${item.history.length} previous version(s)`}>
                  <span className="text-ink-3">+{item.history.length} old</span>
                </Tooltip>
              )}
            </div>
          ) : <div className="text-xs text-ink-3 mt-1">Not uploaded yet</div>}
          {cur?.candidate_note && <div className="text-xs text-ink-2 mt-1">Candidate: "{cur.candidate_note}"</div>}
          {cur?.review_note && <div className="text-xs text-amber-700 dark:text-amber-400 mt-1">Reviewer: "{cur.review_note}"</div>}
        </div>
        <div className="flex flex-col items-end gap-1">
          {/* Upload button for any file-based doc. In-app signables use the
              "Prepare doc" flow instead of a file upload, so they're excluded.
              For plain candidate-fill docs (Aadhaar, PAN, photo, etc.) HR can
              upload on the candidate's behalf — the backend allows admin/manager
              to register any non-hr_uploaded template. */}
          {editable && !t.inapp_signable && (
            <Upload beforeUpload={uploadHr} showUploadList={false} maxCount={1}>
              <Button size="small" icon={<UploadOutlined />}>
                {t.hr_uploaded ? "Upload" : t.outbound ? "Share" : cur ? "Replace" : "Upload"}
              </Button>
            </Upload>
          )}
          {/* HR-fills-form button for Jinja-rendered signables. Primary-styled
              when inputs are missing, neutral once they're complete. */}
          {editable && t.inapp_signable && (
            <Button
              size="small"
              type={item.ready_to_sign ? "default" : "primary"}
              icon={<EditOutlined />}
              onClick={() => setPrepareOpen(true)}
            >
              {item.ready_to_sign ? "Edit details" : "Prepare doc"}
            </Button>
          )}
          {editable && cur?.status === "pending_review" && (
            <div className="flex gap-1">
              <Button size="small" type="primary" icon={<CheckOutlined />} onClick={() => open("approve")}>Approve</Button>
              <Button size="small" onClick={() => open("request_resubmit")}>Resubmit</Button>
              <Button size="small" danger icon={<CloseOutlined />} onClick={() => open("reject")}>Reject</Button>
            </div>
          )}
        </div>
      </div>

      <Modal
        open={reviewOpen} title={reviewAction === "approve" ? "Approve document" : reviewAction === "reject" ? "Reject document" : "Request resubmit"}
        onCancel={() => setReviewOpen(false)} onOk={submitReview} destroyOnHidden
      >
        <Input.TextArea rows={3} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)}
          placeholder={reviewAction === "approve" ? "Optional approval note" : "Tell the candidate what to fix"} />
      </Modal>

      {t.inapp_signable && (
        <SigningInputsModal
          open={prepareOpen}
          onClose={() => setPrepareOpen(false)}
          onboardingId={onboardingId}
          template={t}
          onSaved={() => { setPrepareOpen(false); onChanged(); }}
        />
      )}
    </div>
  );
}


/* ─── HR fills the per-candidate inputs for a Jinja-rendered signable PDF.
 *
 * Schema-driven: we fetch the field schema from the server (single source of
 * truth lives in app/services/signing_templates.py), render an input for each
 * field with type-aware components, pre-fill from defaults on first open, and
 * submit a partial PATCH on save. Server validates against the same schema
 * before persisting.
 */
function SigningInputsModal({
  open, onClose, onboardingId, template, onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onboardingId: string;
  template: OnboardingDocTemplate;
  onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [data, setData] = useState<SigningInputsOut | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [values, setValues] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    onboardingApi.getSigningInputs(onboardingId, template.code)
      .then((r) => {
        setData(r);
        // First-open: pre-fill defaults; subsequent opens preserve saved
        // values. Merge defaults under saved so HR's edits win.
        setValues({ ...(r.defaults || {}), ...(r.inputs || {}) });
      })
      .catch((e: Error) => { message.error(e.message); onClose(); })
      .finally(() => setLoading(false));
  }, [open, onboardingId, template.code]);  // eslint-disable-line react-hooks/exhaustive-deps

  async function submit() {
    if (!data) return;
    setSubmitting(true);
    try {
      await onboardingApi.updateSigningInputs(onboardingId, template.code, values);
      message.success("Saved");
      onSaved();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  function setField(name: string, v: unknown) {
    setValues((prev) => ({ ...prev, [name]: v }));
  }

  return (
    <Modal
      open={open}
      title={`Prepare: ${template.name}`}
      width={560}
      onCancel={onClose}
      onOk={submit}
      okText="Save"
      confirmLoading={submitting}
      destroyOnHidden
    >
      {loading || !data ? (
        <Loading className="h-40" />
      ) : (
        <div className="space-y-3">
          <Alert
            type="info" showIcon
            message="Fill in the per-candidate fields. The candidate will counter-sign the rendered PDF in their portal."
          />
          {Object.entries(data.schema_fields).map(([name, field]) => (
            <SigningInputField
              key={name}
              name={name}
              field={field}
              value={values[name]}
              onChange={(v) => setField(name, v)}
            />
          ))}
        </div>
      )}
    </Modal>
  );
}


function SigningInputField({
  name, field, value, onChange,
}: {
  name: string;
  field: SigningFieldSchema;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const label = field.label || name;
  const labelEl = (
    <div className="text-xs font-medium uppercase tracking-wide text-ink-2 mb-1">
      {label}{field.required && <span className="text-red-500"> *</span>}
    </div>
  );

  // Type-aware renderer. Date → DatePicker; enum → Select; integer → InputNumber;
  // everything else → Input. Date values flow as ISO date strings ("YYYY-MM-DD")
  // so the JSONB column doesn't store timezone-aware payloads.
  let control: React.ReactNode;
  if (field.type === "enum") {
    control = (
      <Select
        value={(value as string) ?? undefined}
        onChange={(v) => onChange(v)}
        options={(field.enum || []).map((opt) => ({ value: opt, label: opt }))}
        className="w-full"
        allowClear
        placeholder={field.placeholder}
      />
    );
  } else if (field.type === "date") {
    const dv = value ? dayjs(value as string) : null;
    control = (
      <DatePicker
        value={dv && dv.isValid() ? dv : null}
        onChange={(d) => onChange(d ? d.format("YYYY-MM-DD") : null)}
        className="w-full"
      />
    );
  } else if (field.type === "integer" || field.type === "number") {
    control = (
      <Input
        type="number"
        value={value as string | number | undefined ?? ""}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === "") { onChange(null); return; }
          const n = Number(raw);
          onChange(Number.isFinite(n) ? n : raw);
        }}
        min={field.min}
        max={field.max}
        placeholder={field.placeholder}
      />
    );
  } else {
    control = (
      <Input
        value={(value as string | undefined) ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
        maxLength={500}
      />
    );
  }

  return (
    <div>
      {labelEl}
      {control}
      {field.description && (
        <div className="text-[11px] text-ink-2 mt-1">{field.description}</div>
      )}
    </div>
  );
}

function promptNote(modal: ReturnType<typeof App.useApp>["modal"], title: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    let value = "";
    modal.confirm({
      title,
      content: <Input.TextArea rows={3} onChange={(e) => { value = e.target.value; }} />,
      onOk: () => resolve(value || undefined),
      onCancel: () => resolve(undefined),
    });
  });
}


/* ─── Identity verification panel (Phase 3 + 4) ────────────────────────
 *
 * Two stacked sub-panels:
 *   • KYC video — latest browser-captured recording. HR plays it back,
 *     reviews still frame, marks approved/rejected/resubmit.
 *   • Face match — Gemini-driven similarity score + decision against the
 *     candidate's Aadhaar/PAN photos. Advisory; HR records a final override.
 */
function IdentityVerificationPanel({
  onboardingId, onChanged, editable = true,
}: { onboardingId: string; onChanged: () => void; editable?: boolean }) {
  const qc = useQueryClient();

  const { data: kyc, isLoading: kycLoading } = useQuery({
    queryKey: ["onboarding-kyc", onboardingId],
    queryFn: () => onboardingApi.listKyc(onboardingId),
  });
  const { data: faceMatch, isLoading: fmLoading } = useQuery({
    queryKey: ["onboarding-face-match", onboardingId],
    queryFn: () => onboardingApi.latestFaceMatch(onboardingId),
  });

  function refetch() {
    qc.invalidateQueries({ queryKey: ["onboarding-kyc", onboardingId] });
    qc.invalidateQueries({ queryKey: ["onboarding-face-match", onboardingId] });
    onChanged();
  }

  const currentKyc = (kyc || []).find((k) => k.current) || (kyc || [])[0] || null;

  return (
    <Card size="small" title="Identity verification">
      <div className="space-y-4">
        <KycReviewSubpanel
          loading={kycLoading}
          kyc={currentKyc}
          onChanged={refetch}
          editable={editable}
        />
        <div className="border-t border-line pt-3">
          <FaceMatchSubpanel
            loading={fmLoading}
            row={faceMatch ?? null}
            onboardingId={onboardingId}
            hasKyc={!!currentKyc}
            onChanged={refetch}
            editable={editable}
          />
        </div>
      </div>
    </Card>
  );
}


function KycReviewSubpanel({
  loading, kyc, onChanged, editable = true,
}: {
  loading: boolean;
  kyc: KycVideo | null;
  onChanged: () => void;
  editable?: boolean;
}) {
  const { message } = App.useApp();
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [snapUrl, setSnapUrl] = useState<string | null>(null);
  const [loadingUrls, setLoadingUrls] = useState(false);
  const [actionOpen, setActionOpen] = useState<null | "approve" | "reject" | "request_resubmit">(null);
  const [note, setNote] = useState("");

  // Resolve the presigned-GET URLs on demand so HR sees them without leaving
  // the drawer. Resolving inline avoids leaking long-lived URLs in any list
  // response.
  useEffect(() => {
    if (!kyc) { setVideoUrl(null); setSnapUrl(null); return; }
    let cancelled = false;
    setLoadingUrls(true);
    (async () => {
      try {
        const v = await onboardingApi.kycDownloadUrl(kyc.id, "video");
        if (!cancelled) setVideoUrl(v.url);
        if (kyc.snapshot_s3_key) {
          const s = await onboardingApi.kycDownloadUrl(kyc.id, "snapshot");
          if (!cancelled) setSnapUrl(s.url);
        } else if (!cancelled) {
          setSnapUrl(null);
        }
      } catch {
        // Treat as no-preview; download links still work via the same call.
      } finally {
        if (!cancelled) setLoadingUrls(false);
      }
    })();
    return () => { cancelled = true; };
  }, [kyc?.id]);  // eslint-disable-line react-hooks/exhaustive-deps

  async function submit() {
    if (!kyc || !actionOpen) return;
    try {
      await onboardingApi.reviewKyc(kyc.id, { action: actionOpen, note: note || undefined });
      message.success("KYC reviewed");
      setActionOpen(null); setNote("");
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  if (loading) return <Loading inline label="Loading KYC…" />;
  if (!kyc) {
    return (
      <div className="flex items-center gap-3 text-sm text-ink-2">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-surface-2 text-ink-2">
          <VideoCameraOutlined />
        </span>
        <div>
          <div className="font-medium text-ink">Video KYC</div>
          <div className="text-xs">Candidate hasn't recorded their KYC video yet.</div>
        </div>
      </div>
    );
  }

  const isTerminal = kyc.status === "approved" || kyc.status === "rejected" || kyc.status === "superseded";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-indigo-50 dark:bg-indigo-900/25 text-indigo-700 dark:text-indigo-400">
          <VideoCameraOutlined />
        </span>
        <span className="font-medium text-ink">Video KYC</span>
        <Tag color={DOC_STATUS_COLORS[kyc.status] || "default"}>{kyc.status.replace(/_/g, " ")}</Tag>
        <span className="text-xs text-ink-2">
          Captured {dayjs(kyc.captured_at).format("MMM D, HH:mm")}
          {kyc.duration_ms ? ` · ${(kyc.duration_ms / 1000).toFixed(1)}s` : ""}
          {kyc.size ? ` · ${(kyc.size / 1024 / 1024).toFixed(2)} MB` : ""}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_140px] gap-3">
        <div>
          {loadingUrls ? (
            <div className="flex h-56 items-center justify-center rounded-md bg-surface-2 border border-line"><Loading /></div>
          ) : videoUrl ? (
            <video
              src={videoUrl}
              controls
              className="w-full max-h-64 rounded-md border border-line bg-black"
            />
          ) : (
            <Alert type="warning" showIcon message="Could not load video preview" />
          )}
        </div>
        <div className="flex flex-col gap-2">
          {snapUrl && (
            <a href={snapUrl} target="_blank" rel="noreferrer" className="block">
              <img src={snapUrl} alt="KYC snapshot" className="w-full rounded-md border border-line" />
              <div className="text-[11px] text-ink-2 mt-1 text-center">Open snapshot</div>
            </a>
          )}
          {videoUrl && (
            <Button size="small" icon={<DownloadOutlined />} href={videoUrl} target="_blank">
              Download .{(kyc.content_type?.split("/")[1] || "webm").split(";")[0]}
            </Button>
          )}
        </div>
      </div>

      {kyc.review_note && (
        <Alert type="info" showIcon className="mt-3"
          message={<span><span className="font-medium">Last review note:</span> {kyc.review_note}</span>}
        />
      )}

      <div className="mt-3 flex flex-wrap gap-1">
        {editable && !isTerminal && (
          <>
            <Button size="small" type="primary" icon={<CheckOutlined />} onClick={() => setActionOpen("approve")}>
              Approve
            </Button>
            <Button size="small" onClick={() => setActionOpen("request_resubmit")}>
              Request resubmit
            </Button>
            <Button size="small" danger icon={<CloseOutlined />} onClick={() => setActionOpen("reject")}>
              Reject
            </Button>
          </>
        )}
      </div>

      <Modal
        open={!!actionOpen}
        title={
          actionOpen === "approve" ? "Approve KYC"
          : actionOpen === "reject" ? "Reject KYC"
          : "Request KYC re-record"
        }
        onCancel={() => { setActionOpen(null); setNote(""); }}
        onOk={submit}
        destroyOnHidden
      >
        <Input.TextArea
          rows={3} value={note} onChange={(e) => setNote(e.target.value)}
          placeholder={actionOpen === "approve" ? "Optional approval note" : "Tell the candidate what to fix"}
        />
      </Modal>
    </div>
  );
}


function FaceMatchSubpanel({
  loading, row, onboardingId, hasKyc, onChanged, editable = true,
}: {
  loading: boolean;
  row: FaceMatchResult | null;
  onboardingId: string;
  hasKyc: boolean;
  onChanged: () => void;
  editable?: boolean;
}) {
  const { message, modal } = App.useApp();
  const [running, setRunning] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideValue, setOverrideValue] = useState<"match" | "mismatch" | "clear" | null>(null);
  const [overrideNote, setOverrideNote] = useState("");

  async function doRun() {
    setRunning(true);
    try {
      await onboardingApi.runFaceMatch(onboardingId);
      message.success("Face-match run complete");
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  function run() {
    // First runs are cheap and obviously useful. Re-runs cost a Gemini call,
    // mark the prior result non-current, and may surprise another reviewer
    // mid-review — so we confirm before firing.
    if (!row) { void doRun(); return; }
    modal.confirm({
      title: "Re-run face match?",
      content: (
        <div className="text-sm space-y-2">
          <p>The current result will be marked as superseded and a fresh Gemini run will start.</p>
          {row.hr_override && (
            <p className="text-amber-600 dark:text-amber-400">
              The current HR override (<strong>{row.hr_override}</strong>) will stay on the
              superseded row for audit, but the new run will start without an override.
            </p>
          )}
        </div>
      ),
      okText: "Re-run",
      cancelText: "Cancel",
      onOk: () => doRun(),
    });
  }

  function openOverride(initial: "match" | "mismatch" | "clear") {
    setOverrideValue(initial);
    setOverrideNote(row?.hr_note || "");
    setOverrideOpen(true);
  }

  async function submitOverride() {
    if (!row || !overrideValue) return;
    try {
      await onboardingApi.overrideFaceMatch(row.id, {
        hr_override: overrideValue === "clear" ? null : overrideValue,
        hr_note: overrideNote || undefined,
      });
      message.success("Override saved");
      setOverrideOpen(false); setOverrideValue(null); setOverrideNote("");
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  const decisionTone: Record<FaceMatchResult["decision"], string> = {
    match: "green", mismatch: "red", indeterminate: "default",
  };
  const sim = row?.similarity_pct;
  const finalDecision = row?.hr_override || row?.decision;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400">
          <ThunderboltOutlined />
        </span>
        <span className="font-medium text-ink">Face match</span>
        {row && <Tag color={decisionTone[row.decision]}>{row.decision}</Tag>}
        {row?.hr_override && (
          <Tag color={row.hr_override === "match" ? "green" : "red"}>
            HR: {row.hr_override}
          </Tag>
        )}
        {row && (
          <span className="text-xs text-ink-2">
            {dayjs(row.created_at).format("MMM D, HH:mm")} · {row.provider}{row.model ? ` (${row.model})` : ""}
          </span>
        )}
      </div>

      {loading ? (
        <Loading inline label="Loading…" />
      ) : !row ? (
        <div className="text-sm text-ink-2 mb-3">
          {hasKyc
            ? "No face-match run yet. Click below to compare the KYC frame against the candidate's Aadhaar + PAN."
            : "Face-match requires a KYC video and the candidate's Aadhaar / PAN to be uploaded first."}
        </div>
      ) : (
        <div className="space-y-2">
          {/* Similarity bar */}
          {sim != null && (
            <div>
              <div className="flex items-center justify-between text-xs text-ink-2 mb-1">
                <span>Similarity</span>
                <span className="font-semibold tabular-nums text-ink">
                  {Math.round(sim)}% <span className="text-ink-3">/ threshold {Math.round(row.threshold_used)}%</span>
                </span>
              </div>
              <ProgressBar pct={sim}
                tone={row.decision === "match" ? "complete" : row.decision === "mismatch" ? "critical" : "attention"}
                ariaLabel="Document similarity" />
            </div>
          )}

          {row.rationale && (
            <Alert
              type={row.decision === "match" ? "success" : row.decision === "mismatch" ? "error" : "warning"}
              showIcon
              message={row.rationale}
            />
          )}
          {row.error && (
            <Alert type="error" showIcon
              message="Face-match run failed" description={row.error}
            />
          )}
          {row.hr_note && (
            <Alert type="info" showIcon
              message={<span><span className="font-medium">HR note:</span> {row.hr_note}</span>}
            />
          )}
          {finalDecision && (
            <div className="text-xs text-ink-2">
              Final decision used at completion: <span className="font-semibold text-ink">{finalDecision}</span>
            </div>
          )}
        </div>
      )}

      {editable && (
        <div className="mt-3 flex flex-wrap gap-1">
          <Tooltip title={!hasKyc ? "Candidate must submit a KYC video first." : ""}>
            <Button
              size="small" icon={<ReloadOutlined />} loading={running}
              onClick={run} disabled={!hasKyc}
            >
              {row ? "Re-run face match" : "Run face match"}
            </Button>
          </Tooltip>
          {row && (
            <>
              <Button size="small" type="primary" icon={<CheckOutlined />} onClick={() => openOverride("match")}>
                Confirm match
              </Button>
              <Button size="small" danger icon={<CloseOutlined />} onClick={() => openOverride("mismatch")}>
                Mark mismatch
              </Button>
              {row.hr_override && (
                <Button size="small" onClick={() => openOverride("clear")}>Clear override</Button>
              )}
            </>
          )}
        </div>
      )}

      <Modal
        open={overrideOpen}
        title={
          overrideValue === "match" ? "Confirm match (HR override)"
          : overrideValue === "mismatch" ? "Mark mismatch (HR override)"
          : "Clear HR override"
        }
        onCancel={() => { setOverrideOpen(false); setOverrideValue(null); setOverrideNote(""); }}
        onOk={submitOverride}
        destroyOnHidden
      >
        <p className="text-sm text-ink-2 mb-2">
          This is the authoritative answer used at completion. The model's score is preserved alongside for audit.
        </p>
        <Input.TextArea
          rows={3} value={overrideNote} onChange={(e) => setOverrideNote(e.target.value)}
          placeholder="Why you're recording this decision (optional)"
        />
      </Modal>
    </div>
  );
}
