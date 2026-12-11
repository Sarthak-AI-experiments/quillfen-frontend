"use client";

/** Candidate-facing onboarding dashboard.
 * Shows the document checklist with upload, status, reviewer notes. */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Card, Button, Tag, App, Empty, Upload, Tooltip, Input, Modal, Alert, Checkbox, Popconfirm,
  Form, DatePicker, Select,
} from "antd";
import {
  UploadOutlined, CheckCircleOutlined,
  DownloadOutlined, MessageOutlined, LogoutOutlined, EditOutlined,
  VideoCameraOutlined, ArrowRightOutlined, DeleteOutlined, PlusOutlined,
  ClockCircleOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { clearTokens, isAuthenticated } from "@/lib/auth";
import { onboardingApi } from "@/lib/onboarding";
import type { ChecklistItem, Me, Onboarding } from "@/lib/types";
import { Loading, ProgressBar, StatusChip, Avatar } from "@/components/ui";
import { SignaturePad } from "@/components/SignaturePad";

/** "2026-05-15" → "May 15, 2026". Falls back to the raw string if the date
 *  is unparseable, so we never crash the dashboard over a bad value. */
function formatNiceDate(s: string): string {
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

const STATUS_COLORS: Record<string, string> = {
  invited: "default", started: "blue", docs_in_progress: "blue",
  docs_submitted: "purple", bgv_in_progress: "purple",
  bgv_completed: "purple", hr_review: "gold",
  completed: "green", rejected: "red", withdrawn: "default",
};

const DOC_STATUS_COLORS: Record<string, string> = {
  pending_review: "gold", approved: "green",
  rejected: "red", resubmit_requested: "orange", superseded: "default",
};

export default function CandidateOnboardingPage() {
  const router = useRouter();
  const { message } = App.useApp();
  const qc = useQueryClient();

  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    if (!isAuthenticated()) { router.replace("/login"); return; }
    api.get<Me>("/auth/me")
      .then((m) => {
        setMe(m);
        if (!m.is_candidate) {
          // Non-candidate landed here — bounce to admin.
          router.replace("/admin");
        }
      })
      .catch(() => { clearTokens(); router.replace("/login"); });
  }, [router]);

  const { data: ob, isLoading } = useQuery({
    queryKey: ["my-onboarding"],
    queryFn: () => onboardingApi.myOnboarding(),
    enabled: !!me && me.is_candidate,
  });
  const { data: items, isLoading: loadingChecklist } = useQuery({
    queryKey: ["my-checklist", ob?.id],
    queryFn: () => onboardingApi.checklist(ob!.id),
    enabled: !!ob,
  });
  const { data: kycStatus } = useQuery({
    queryKey: ["my-kyc-status", ob?.id],
    queryFn: () => onboardingApi.myKycStatus(ob!.id),
    enabled: !!ob,
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["my-checklist", ob?.id] }); }
  function logout() { clearTokens(); router.replace("/login"); }

  if (!me || isLoading) return <Loading full />;
  if (!ob) {
    return (
      <FullPageMessage title="No onboarding found"
        body="Please contact HR — your onboarding hasn't been set up yet."
        onLogout={logout} />
    );
  }
  if (ob.status === "rejected" || ob.status === "withdrawn") {
    return (
      <FullPageMessage title={`Your onboarding is ${ob.status}`}
        body="Please reach out to HR for next steps." onLogout={logout} />
    );
  }
  if (ob.status === "completed") {
    return (
      <FullPageMessage title="🎉 You're all set!"
        body="Onboarding complete. You can now sign in to your full Acme account."
        onLogout={logout} />
    );
  }

  const list = items || [];
  const total = list.length;
  const approved = list.filter((i) => i.current_document?.status === "approved").length;
  const submitted = list.filter((i) => i.current_document && i.current_document.status !== "rejected" && i.current_document.status !== "resubmit_requested").length;
  const pct = total ? Math.round((approved / total) * 100) : 0;

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-50/40 to-gray-50">
      <header className="h-14 bg-white border-b border-gray-200 flex items-center justify-between px-4 md:px-8 sticky top-0 z-10">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-indigo-600 text-white font-bold text-sm">B</span>
          <span className="font-semibold tracking-tight">Acme Onboarding</span>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <Avatar name={me.name} email={me.email} size={28} />
          <span className="text-gray-600 hidden sm:inline">{me.name}</span>
          <Button size="small" icon={<LogoutOutlined />} onClick={logout}>Sign out</Button>
        </div>
      </header>

      <div className="p-4 md:p-8 max-w-4xl mx-auto">
        {/* Hero */}
        <div className="relative overflow-hidden rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-600 via-indigo-500 to-violet-500 text-white p-6 md:p-7 mb-6">
          <div className="absolute inset-0 opacity-10" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)", backgroundSize: "16px 16px" }} />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-widest text-indigo-100/90 font-medium">Welcome aboard</div>
              <h1 className="text-2xl md:text-3xl font-bold mt-1">Hi {me.name.split(" ")[0]} 👋</h1>
              <div className="text-indigo-100 mt-1 text-sm">
                {ob.role_title || "New hire"}{ob.department ? ` • ${ob.department}` : ""}
                {ob.start_date ? ` • Starts ${formatNiceDate(ob.start_date)}` : ""}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <StatusChip status={ob.status} domain="onboarding" size="md" className="bg-white/20 ring-white/30 text-white" />
              {ob.bgv_status !== "not_started" && (
                <StatusChip status={`BGV ${ob.bgv_status}`} size="md" className="bg-white/20 ring-white/30 text-white" />
              )}
            </div>
          </div>
          {/* Progress */}
          <div className="relative mt-5">
            <div className="flex items-center justify-between text-xs text-indigo-100 mb-1.5">
              <span>{approved} of {total} approved · {submitted} submitted</span>
              <span className="font-semibold text-white">{pct}%</span>
            </div>
            <ProgressBar pct={pct} color="#fff" trackClassName="bg-white/20" ariaLabel="Documents approved" />
            {ob.due_date && (
              <div className="mt-2 text-xs text-indigo-100">Docs due by {formatNiceDate(ob.due_date)}</div>
            )}
          </div>
        </div>

        {/* HR contact strip — prefer the assigned HR owner; fall back to the
            shared mailbox if no owner is set. */}
        {(() => {
          const hrName = ob.hr_owner_name || "HR Team";
          const hrEmail = ob.hr_owner_email || "hr@example.com";
          return (
            <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 mb-6">
              <Avatar name={hrName} email={ob.hr_owner_email || undefined} size={36} />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium">
                  Need help? {ob.hr_owner_name && <span className="font-normal text-gray-500">— {ob.hr_owner_name}</span>}
                </div>
                <div className="text-xs text-gray-500">
                  Email <a className="text-indigo-600 hover:underline" href={`mailto:${hrEmail}`}>{hrEmail}</a> — we usually reply within a few hours.
                </div>
              </div>
              <Button size="small" icon={<MessageOutlined />} href={`mailto:${hrEmail}`}>Message HR</Button>
            </div>
          );
        })()}

        {/* Video KYC tile — runs parallel to the doc checklist */}
        <KycTile
          status={kycStatus?.status ?? null}
          note={kycStatus?.review_note ?? null}
          onStart={() => router.push("/onboarding/kyc")}
        />

        {/* Checklist */}
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Your checklist</h2>
          <span className="text-xs text-gray-500">{approved}/{total} done</span>
        </div>
        {loadingChecklist ? <Loading /> : (
          <div className="space-y-3">
            {list.map((it, idx) => (
              <ChecklistRow key={it.template.id} item={it} index={idx + 1} onboardingId={ob.id} onChanged={refetch} />
            ))}
            {list.length === 0 && <Empty description="No documents requested." />}
          </div>
        )}
      </div>
    </div>
  );
}

function ChecklistRow({
  item, index, onboardingId, onChanged,
}: {
  item: ChecklistItem; index: number; onboardingId: string; onChanged: () => void;
}) {
  const { message } = App.useApp();
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState(item.current_document?.candidate_note || "");

  const t = item.template;
  const cur = item.current_document;
  const isOutbound = t.outbound;
  const isSignable = t.inapp_signable;
  // Multi-file rendering applies only when the template allows it AND it isn't
  // an in-app signable (those have exactly one canonical signed PDF).
  const isMulti = t.multi_file && !isSignable;
  const currents = item.current_documents || (cur ? [cur] : []);
  // For single-file slots, "needs another upload" means rejected/resubmit/no
  // file. For multi-file slots, the candidate can always add more — so the
  // dropzone is always offered.
  const reupload = cur?.status === "rejected" || cur?.status === "resubmit_requested";
  const [signOpen, setSignOpen] = useState(false);

  async function uploadFile(file: File) {
    if (t.max_size_mb && file.size > t.max_size_mb * 1024 * 1024) {
      message.error(`File too large. Max ${t.max_size_mb} MB.`);
      return false;
    }
    try {
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/uploads/presign", { filename: file.name, content_type: file.type },
      );
      const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
      if (!r.ok) throw new Error("Upload to storage failed");
      await onboardingApi.registerDocument(onboardingId, {
        template_id: t.id, s3_key: presign.s3_key,
        filename: file.name, content_type: file.type, size: file.size,
        candidate_note: note || undefined,
      });
      message.success("Uploaded");
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    }
    return false;
  }

  async function download(docId?: string) {
    const id = docId || cur?.id;
    if (!id) return;
    const r = await onboardingApi.downloadUrl(id);
    window.open(r.url, "_blank");
  }

  async function removeOne(docId: string) {
    try {
      await onboardingApi.removeDocument(docId);
      message.success("File removed");
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  // Stepper bullet styling
  const isApproved = cur?.status === "approved";
  const needsAction = !cur || cur.status === "rejected" || cur.status === "resubmit_requested";
  const bullet = isApproved
    ? "bg-emerald-500 text-white"
    : cur && cur.status !== "rejected" && cur.status !== "resubmit_requested"
      ? "bg-indigo-500 text-white"
      : needsAction && cur
        ? "bg-red-500 text-white"
        : "bg-gray-200 text-gray-500";

  const cardBorder = isApproved
    ? "border-emerald-200"
    : cur?.status === "rejected" || cur?.status === "resubmit_requested"
      ? "border-amber-300 bg-amber-50/30"
      : "border-gray-200";

  return (
    <div className={`relative rounded-xl border ${cardBorder} bg-white p-4 transition hover:shadow-sm`}>
      <div className="flex items-start gap-4">
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-semibold text-sm ${bullet}`}>
          {isApproved ? <CheckCircleOutlined /> : index}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="font-medium text-gray-900">{t.name}</span>
            {t.required && <StatusChip status="required" tone="danger" />}
            {isOutbound && <StatusChip status="HR shares" tone="info" />}
            {cur && <StatusChip status={cur.status} tone={
              cur.status === "approved" ? "success"
              : cur.status === "rejected" || cur.status === "resubmit_requested" ? "danger"
              : cur.status === "pending_review" ? "warning"
              : "neutral"
            } />}
          </div>
          {t.description && <div className="text-sm text-gray-600 mb-1.5">{t.description}</div>}

          {/* Multi-file: list every current file with its own status chip and
              a per-file remove (disabled for approved rows — HR has to reject
              first). Single-file: keep the legacy single-row strip. */}
          {isMulti && currents.length > 0 && (
            <ul className="mt-1 space-y-1.5">
              {currents.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center gap-2 rounded-md bg-gray-50 px-2.5 py-1.5 ring-1 ring-inset ring-gray-200"
                >
                  <span className="text-xs text-gray-500 tabular-nums">v{d.version}</span>
                  <span className="text-sm text-gray-800 truncate flex-1 min-w-0">{d.filename}</span>
                  <StatusChip status={d.status} tone={
                    d.status === "approved" ? "success"
                    : d.status === "rejected" || d.status === "resubmit_requested" ? "danger"
                    : d.status === "pending_review" ? "warning"
                    : "neutral"
                  } />
                  <Button
                    size="small" type="link" className="!px-1"
                    icon={<DownloadOutlined />} onClick={() => download(d.id)}
                  >
                    Download
                  </Button>
                  {d.status !== "approved" && (
                    <Popconfirm
                      title="Remove this file?"
                      description="It'll be marked superseded. You can re-upload after."
                      okText="Remove" okButtonProps={{ danger: true }}
                      onConfirm={() => removeOne(d.id)}
                    >
                      <Button size="small" type="text" danger icon={<DeleteOutlined />}>
                        Remove
                      </Button>
                    </Popconfirm>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!isMulti && cur && (
            <div className="text-xs text-gray-500 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-gray-50 px-2 py-0.5 ring-1 ring-inset ring-gray-200">
                v{cur.version} · {cur.filename}
              </span>
              <Button size="small" type="link" className="!px-1" icon={<DownloadOutlined />} onClick={() => download()}>Download</Button>
            </div>
          )}

          {/* HR note from the most-recent reviewed doc — applies to both
              single-file and the latest multi-file submission. */}
          {cur?.review_note && (
            <Alert
              type={cur.status === "rejected" || cur.status === "resubmit_requested" ? "warning" : "info"}
              showIcon className="mt-2"
              message={<span><span className="font-medium">HR note:</span> {cur.review_note}</span>}
            />
          )}
          {item.history.length > 0 && (
            <details className="mt-2 text-xs text-gray-500">
              <summary className="cursor-pointer hover:text-gray-700 select-none">
                {item.history.length === 1
                  ? "Previous version"
                  : `${item.history.length} previous versions`}
              </summary>
              <ul className="mt-1 space-y-0.5 pl-3">
                {item.history.map((h) => (
                  <li key={h.id} className="flex items-center gap-2">
                    <span className="text-gray-400">v{h.version}</span>
                    <span className="truncate flex-1">{h.filename}</span>
                    <span className="text-[10px] uppercase tracking-wide text-gray-400">
                      {h.status.replace(/_/g, " ")}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {/* Upload affordance.
              • Signable templates → in-app sign panel (no file upload).
              • Multi-file templates → always show "Add another" — there's no
                concept of a "filled" slot.
              • Single-file templates → only show the dropzone when nothing is
                attached yet; once filled, the right-column "Replace" button
                handles re-uploads. */}
          {isSignable && !cur && (
            (item.ready_to_sign || item.candidate_can_fill) ? (
              <button
                type="button"
                onClick={() => setSignOpen(true)}
                className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-indigo-300 bg-indigo-50/40 px-4 py-5 text-sm text-indigo-700 hover:border-indigo-500 hover:bg-indigo-50 transition"
              >
                <EditOutlined /> Read &amp; sign this document
              </button>
            ) : (
              <div className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-amber-300 bg-amber-50/40 px-4 py-4 text-sm text-amber-700">
                <ClockCircleOutlined /> Waiting on HR to prepare this document
              </div>
            )
          )}
          {!isSignable && isMulti && (
            <Upload beforeUpload={uploadFile} showUploadList={false} maxCount={1}>
              <div className="mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-gray-300 bg-gray-50/50 px-4 py-3 text-sm text-gray-500 hover:border-indigo-400 hover:bg-indigo-50/40 hover:text-indigo-700 transition">
                <PlusOutlined />
                {currents.length === 0 ? "Drop a file or click to upload" : "Add another"}
                {t.max_size_mb && <span className="text-xs text-gray-400">(max {t.max_size_mb} MB each)</span>}
              </div>
            </Upload>
          )}
          {!isSignable && !isMulti && !cur && (
            <Upload beforeUpload={uploadFile} showUploadList={false} maxCount={1}>
              <div className="mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-gray-300 bg-gray-50/50 px-4 py-5 text-sm text-gray-500 hover:border-indigo-400 hover:bg-indigo-50/40 hover:text-indigo-700 transition">
                <UploadOutlined /> Drop a file here or click to upload
                {t.max_size_mb && <span className="text-xs text-gray-400">(max {t.max_size_mb} MB)</span>}
              </div>
            </Upload>
          )}
        </div>
        {/* Right-column actions. Multi-file rows handle their own per-file
            controls inline, so the right column only renders for single-file
            templates that have a current file (Replace/Re-sign + note). */}
        {!isMulti && cur && (
          <div className="flex flex-col items-end gap-1 shrink-0">
            {isSignable ? (
              <Button
                icon={<EditOutlined />}
                type={reupload ? "primary" : "default"}
                danger={reupload}
                onClick={() => setSignOpen(true)}
              >
                {reupload ? "Re-sign" : "Sign again"}
              </Button>
            ) : (
              <Upload beforeUpload={uploadFile} showUploadList={false} maxCount={1}>
                <Button icon={<UploadOutlined />} type={reupload ? "primary" : "default"} danger={reupload}>
                  {reupload ? "Re-upload" : "Replace"}
                </Button>
              </Upload>
            )}
            {!isSignable && (
              <Button size="small" type="link" icon={<MessageOutlined />} onClick={() => setNoteOpen(true)}>
                {note ? "Edit note" : "Add note"}
              </Button>
            )}
          </div>
        )}
      </div>

      <Modal open={noteOpen} title="Note for HR" onCancel={() => setNoteOpen(false)} onOk={() => setNoteOpen(false)} destroyOnHidden>
        <Input.TextArea rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional context for the reviewer." />
        <p className="text-xs text-gray-500 mt-2">This note attaches to the next document you upload.</p>
      </Modal>

      {isSignable && (
        <SignModal
          open={signOpen}
          onClose={() => setSignOpen(false)}
          onboardingId={onboardingId}
          template={t}
          onSigned={() => { setSignOpen(false); onChanged(); }}
        />
      )}
    </div>
  );
}

type CandidateField = { type: string; label: string; required?: boolean; placeholder?: string; enum?: string[] };

function SignModal({
  open, onClose, onboardingId, template, onSigned,
}: {
  open: boolean;
  onClose: () => void;
  onboardingId: string;
  template: ChecklistItem["template"];
  onSigned: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();

  const [prepared, setPrepared] = useState<{ unsigned_pdf_url: string; unsigned_pdf_sha256: string } | null>(null);
  const [waitingMissing, setWaitingMissing] = useState<string[] | null>(null);
  // candidateFields: fields the candidate can fill themselves before viewing the PDF
  const [candidateFields, setCandidateFields] = useState<Record<string, CandidateField> | null>(null);
  const [loadingPrep, setLoadingPrep] = useState(false);
  const [savingInputs, setSavingInputs] = useState(false);
  const [typedName, setTypedName] = useState("");
  const [signaturePng, setSignaturePng] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [templateCode, setTemplateCode] = useState("");

  function applyPrepareResult(r: {
    ready_to_sign: boolean;
    missing_required: string[];
    unsigned_pdf_url: string;
    unsigned_pdf_sha256: string;
    candidate_fields: Record<string, CandidateField>;
    candidate_inputs: Record<string, unknown>;
    template_code: string;
  }) {
    setTemplateCode(r.template_code);
    if (r.ready_to_sign) {
      setCandidateFields(null);
      setWaitingMissing(null);
      setPrepared({ unsigned_pdf_url: r.unsigned_pdf_url, unsigned_pdf_sha256: r.unsigned_pdf_sha256 });
      return;
    }
    if (r.candidate_fields && Object.keys(r.candidate_fields).length > 0) {
      // Pre-fill form with any already-saved candidate inputs
      const saved = r.candidate_inputs || {};
      const initial: Record<string, unknown> = {};
      for (const [key, field] of Object.entries(r.candidate_fields)) {
        const v = saved[key];
        if (field.type === "date" && v) {
          initial[key] = dayjs(v as string);
        } else {
          initial[key] = v ?? undefined;
        }
      }
      form.setFieldsValue(initial);
      setCandidateFields(r.candidate_fields);
      setWaitingMissing(null);
      setPrepared(null);
    } else {
      setCandidateFields(null);
      setWaitingMissing(r.missing_required || []);
      setPrepared(null);
    }
  }

  useEffect(() => {
    if (!open) {
      setPrepared(null); setWaitingMissing(null); setCandidateFields(null);
      setTypedName(""); setSignaturePng(""); setAcknowledged(false);
      form.resetFields();
      return;
    }
    setLoadingPrep(true);
    onboardingApi.signPrepare(onboardingId, template.id)
      .then(applyPrepareResult)
      .catch((e) => { message.error((e as Error).message); onClose(); })
      .finally(() => setLoadingPrep(false));
  }, [open, onboardingId, template.id]);  // eslint-disable-line react-hooks/exhaustive-deps

  async function saveCandidateInputs() {
    try {
      const values = await form.validateFields();
      const inputs: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(values)) {
        if (val && typeof val === "object" && "toISOString" in val) {
          inputs[key] = (val as unknown as { format: (f: string) => string }).format("YYYY-MM-DD");
        } else {
          inputs[key] = val;
        }
      }
      setSavingInputs(true);
      const r = await onboardingApi.candidateUpdateSigningInputs(onboardingId, templateCode, inputs);
      applyPrepareResult(r);
    } catch (e: unknown) {
      if ((e as { errorFields?: unknown }).errorFields) return;
      message.error((e as Error).message || "Could not save");
    } finally {
      setSavingInputs(false);
    }
  }

  async function submit() {
    if (!typedName.trim()) { message.error("Please type your full legal name."); return; }
    if (!signaturePng) { message.error("Please draw your signature."); return; }
    setSubmitting(true);
    try {
      await onboardingApi.signSubmit(onboardingId, {
        template_id: template.id,
        typed_name: typedName.trim(),
        signature_png_data_url: signaturePng,
      });
      message.success("Signed");
      onSigned();
    } catch (e) {
      message.error((e as Error).message || "Could not sign");
    } finally {
      setSubmitting(false);
    }
  }

  const isWaiting = waitingMissing !== null && candidateFields === null;
  const isCandidateFill = candidateFields !== null;

  return (
    <Modal
      open={open}
      title={`Sign: ${template.name}`}
      width={780}
      onCancel={onClose}
      onOk={isWaiting ? onClose : isCandidateFill ? saveCandidateInputs : submit}
      okText={isWaiting ? "Close" : isCandidateFill ? "Continue" : "I agree & sign"}
      confirmLoading={submitting || savingInputs}
      okButtonProps={
        isWaiting ? {} :
        isCandidateFill ? { loading: savingInputs } :
        { disabled: !typedName.trim() || !signaturePng || !prepared || !acknowledged }
      }
      cancelButtonProps={isWaiting ? { style: { display: "none" } } : {}}
      destroyOnHidden
    >
      {loadingPrep ? (
        <Loading className="h-[460px]" />
      ) : isCandidateFill ? (
        <div>
          <Alert
            type="info" showIcon className="mb-4"
            message="Please fill in your details below. We'll generate your document and you can review and sign it."
          />
          <Form form={form} layout="vertical">
            {Object.entries(candidateFields!).map(([key, field]) => (
              <Form.Item
                key={key}
                name={key}
                label={field.label}
                rules={field.required ? [{ required: true, message: `${field.label} is required` }] : []}
              >
                {field.type === "date" ? (
                  <DatePicker className="w-full" />
                ) : field.type === "enum" && field.enum ? (
                  <Select options={field.enum.map((v) => ({ value: v, label: v }))} />
                ) : (
                  <Input placeholder={field.placeholder} />
                )}
              </Form.Item>
            ))}
          </Form>
        </div>
      ) : isWaiting ? (
        <div className="py-8 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600 mb-4">
            <EditOutlined className="text-2xl" />
          </div>
          <div className="text-base font-semibold text-gray-900">Waiting on HR</div>
          <p className="text-sm text-gray-600 mt-2 max-w-md mx-auto">
            Your <strong>{template.name.toLowerCase()}</strong> is being prepared by HR.
            We&apos;ll notify you the moment it&apos;s ready — usually within a few hours.
          </p>
          {waitingMissing && waitingMissing.length > 0 && (
            <div className="mt-4 inline-block rounded-lg border border-amber-200 bg-amber-50/50 px-4 py-2 text-left">
              <div className="text-[11px] uppercase tracking-wider text-amber-700 font-medium mb-1">
                Still pending from HR
              </div>
              <ul className="text-xs text-amber-800 space-y-0.5">
                {waitingMissing.map((m) => <li key={m}>• {m}</li>)}
              </ul>
            </div>
          )}
        </div>
      ) : prepared ? (
        <div className="space-y-4">
          <Alert
            type="info"
            showIcon
            message="Please read the document below, type your full legal name, and sign in the box. By signing you acknowledge you have read and agreed to the terms."
          />
          <iframe
            src={prepared.unsigned_pdf_url}
            className="w-full rounded-md border border-gray-200"
            style={{ height: 460 }}
            title={template.name}
          />

          <Checkbox
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
          >
            <span className="text-sm">
              I have read this document and I agree to its terms.
            </span>
          </Checkbox>

          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-gray-600 mb-1">Full legal name</div>
            <Input
              value={typedName}
              onChange={(e) => setTypedName(e.target.value)}
              placeholder="As it appears on your Aadhaar"
              maxLength={120}
            />
          </div>
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-gray-600 mb-1">Signature</div>
            <SignaturePad value={signaturePng} onChange={setSignaturePng} />
          </div>
          <div className="text-[11px] text-gray-400">
            Document hash: <code className="text-gray-500">{prepared.unsigned_pdf_sha256.slice(0, 24)}…</code>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

function KycTile({
  status, note, onStart,
}: {
  status: "pending_review" | "approved" | "rejected" | "resubmit_requested" | "superseded" | null;
  note: string | null;
  onStart: () => void;
}) {
  const phase = (() => {
    if (status === "approved") return { tone: "success" as const, label: "Approved", body: "Identity confirmed by HR." };
    if (status === "pending_review") return { tone: "info" as const, label: "Under review", body: "HR is reviewing your video." };
    if (status === "rejected") return { tone: "danger" as const, label: "Rejected", body: note || "Please re-record your verification video." };
    if (status === "resubmit_requested") return { tone: "warning" as const, label: "Re-record requested", body: note || "HR has asked you to re-record." };
    // `superseded` means an older submission that's been replaced. The newer
    // row drives this tile in practice, but if we ever fall through with a
    // superseded latest (edge case) we still surface a useful prompt.
    if (status === "superseded") return { tone: "warning" as const, label: "Re-record required", body: "Your previous KYC was superseded. Please record a new one." };
    return { tone: "neutral" as const, label: "Not started", body: "Record a short verification video so HR can confirm your identity." };
  })();

  const tone = {
    success: "border-emerald-200 bg-emerald-50",
    info: "border-indigo-200 bg-indigo-50",
    danger: "border-red-200 bg-red-50",
    warning: "border-amber-200 bg-amber-50",
    neutral: "border-gray-200 bg-white",
  }[phase.tone];

  const iconTone = {
    success: "bg-emerald-100 text-emerald-700",
    info: "bg-indigo-100 text-indigo-700",
    danger: "bg-red-100 text-red-700",
    warning: "bg-amber-100 text-amber-700",
    neutral: "bg-gray-100 text-gray-600",
  }[phase.tone];

  const canStart = status !== "approved" && status !== "pending_review";

  return (
    <div className={`mb-6 rounded-xl border ${tone} p-4 flex items-center gap-4`}>
      <span className={`inline-flex h-10 w-10 items-center justify-center rounded-lg ${iconTone}`}>
        <VideoCameraOutlined />
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-gray-900">Video KYC</span>
          <StatusChip status={phase.label} tone={phase.tone} />
        </div>
        <div className="text-sm text-gray-600 mt-0.5">{phase.body}</div>
      </div>
      <Button type="primary" icon={<ArrowRightOutlined />} onClick={onStart} disabled={!canStart}>
        {status === "approved" ? "Approved" : status === "pending_review" ? "In review" : "Start KYC"}
      </Button>
    </div>
  );
}


function FullPageMessage({ title, body, onLogout }: { title: string; body: string; onLogout: () => void }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <Card className="max-w-md text-center">
        <div className="text-xl font-semibold mb-2">{title}</div>
        <p className="text-gray-600 mb-4">{body}</p>
        <Button onClick={onLogout}>Sign out</Button>
      </Card>
    </div>
  );
}
