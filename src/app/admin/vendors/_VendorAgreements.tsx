"use client";

/** NDA and MSA on a vendor record.
 *
 *  Every vendor signs both before work starts, and the papers are a hierarchy:
 *  the NDA gates sharing requirements at all, the MSA governs the Statements
 *  of Work that follow per deployment. So the warnings are STAGED rather than
 *  one blanket banner — telling someone about the MSA before they have an NDA
 *  is noise.
 *
 *  It warns, it never blocks (Satish, 2026-08-29). Work sometimes moves before
 *  paperwork, and blocking a float would push people back to personal email
 *  where nothing is tracked at all.
 */
import { useState } from "react";
import {
  Alert, App, Button, Checkbox, Input, Modal, Popconfirm, Tag, Tooltip, Upload,
} from "antd";
import {
  CheckCircleFilled, FileSearchOutlined, SendOutlined, UploadOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useFileViewer } from "@/components/ui/FileViewer";
import { api } from "@/lib/api";
import { jdApi, type VendorAgreement } from "@/lib/jds";
import { SkeletonRows } from "@/components/ui";

const LABEL: Record<string, string> = { nda: "NDA", msa: "MSA" };

/** Open a filed document in a new tab. The reviewer has to SEE the file —
 *  approving on the strength of a filename is the failure this step exists
 *  to catch. */
async function openDocument(viewer: ReturnType<typeof useFileViewer>, documentId: string, name: string | null | undefined): Promise<string | null> {
  try {
    const { url } = await api.get<{ url: string }>(`/documents/${documentId}/download?inline=true`);
    viewer.open({ title: name || "Document", filename: name || "document", url,
      download: async () => { const d = await api.get<{ url: string }>(`/documents/${documentId}/download`); window.location.href = d.url; } });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "Could not open that document";
  }
}

export function VendorAgreements({ vendorId }: { vendorId: string }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<null | "nda" | "msa">(null);
  const [rejecting, setRejecting] =
    useState<{ kind: "nda" | "msa"; documentId: string } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["vendor-agreements", vendorId],
    queryFn: () => jdApi.vendorAgreements(vendorId),
    enabled: !!vendorId,
  });

  const send = useMutation({
    mutationFn: (kind: "nda" | "msa") => jdApi.sendVendorAgreement(vendorId, kind),
    onSuccess: (_d, kind) => {
      message.success(
        `${LABEL[kind]} emailed — it files itself when they reply with the signed copy`,
      );
      qc.invalidateQueries({ queryKey: ["vendor-agreements", vendorId] });
      qc.invalidateQueries({ queryKey: ["vendor-timeline", vendorId] });
    },
    onError: (e: unknown) =>
      message.error(e instanceof Error ? e.message : "Could not send that agreement"),
    onSettled: () => setBusy(null),
  });

  const upload = useMutation({
    mutationFn: async ({ kind, file }: { kind: "nda" | "msa"; file: File }) => {
      // Same presign → PUT → register flow the Documents tab uses; the only
      // difference is that this one records what KIND of agreement it is.
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/documents/presign",
        { entity_type: "company", entity_id: vendorId, filename: file.name, content_type: file.type || undefined },
      );
      const put = await fetch(presign.upload_url, {
        method: "PUT", body: file, headers: presign.headers || {},
      });
      if (!put.ok) throw new Error("Upload failed");
      return jdApi.registerVendorAgreement(vendorId, {
        kind, name: file.name, s3_key: presign.s3_key, content_type: file.type || undefined,
      });
    },
    onSuccess: (_d, v) => {
      message.success(`${LABEL[v.kind]} saved`);
      qc.invalidateQueries({ queryKey: ["vendor-agreements", vendorId] });
      qc.invalidateQueries({ queryKey: ["vendor-timeline", vendorId] });
      qc.invalidateQueries({ queryKey: ["documents", "company", vendorId] });
    },
    onError: (e: unknown) =>
      message.error(e instanceof Error ? e.message : "Could not save that file"),
    onSettled: () => setBusy(null),
  });

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ["vendor-agreements", vendorId] });
    qc.invalidateQueries({ queryKey: ["vendor-timeline", vendorId] });
    qc.invalidateQueries({ queryKey: ["documents", "company", vendorId] });
  };

  const approve = useMutation({
    mutationFn: ({ documentId }: { kind: "nda" | "msa"; documentId: string }) =>
      jdApi.approveVendorAgreement(vendorId, documentId),
    onSuccess: (_d, v) => { message.success(`${LABEL[v.kind]} confirmed signed`); refreshAll(); },
    onError: (e: unknown) =>
      message.error(e instanceof Error ? e.message : "Could not confirm that"),
    onSettled: () => setBusy(null),
  });

  const reject = useMutation({
    mutationFn: async ({ documentId, reason, alsoResend, kind }: {
      kind: "nda" | "msa"; documentId: string; reason?: string; alsoResend: boolean;
    }) => {
      const out = await jdApi.rejectVendorAgreement(vendorId, documentId, reason);
      // One gesture, two steps: rejecting and asking again are almost always
      // the same decision, but not always — sometimes you phone them instead.
      if (alsoResend) return jdApi.requestAgreementResend(vendorId, kind, reason);
      return out;
    },
    onSuccess: (_d, v) => {
      message.success(v.alsoResend
        ? `Not accepted — ${LABEL[v.kind]} sent again`
        : `${LABEL[v.kind]} marked as not accepted`);
      refreshAll();
    },
    onError: (e: unknown) =>
      message.error(e instanceof Error ? e.message : "Could not reject that"),
    onSettled: () => { setBusy(null); setRejecting(null); },
  });

  if (isLoading) return <SkeletonRows rows={2} cols={2} />;
  if (!data) return null;

  return (
    <div className="space-y-2">
      {data.warnings.map((w) => (
        <Alert key={w} type="warning" showIcon message={w} />
      ))}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {([data.nda, data.msa] as VendorAgreement[]).map((a) => (
          <AgreementCard
            key={a.kind}
            agreement={a}
            busy={busy === a.kind}
            onPick={(file) => { setBusy(a.kind); upload.mutate({ kind: a.kind, file }); }}
            onSend={() => { setBusy(a.kind); send.mutate(a.kind); }}
            onApprove={(documentId) => {
              setBusy(a.kind); approve.mutate({ kind: a.kind, documentId });
            }}
            onReject={(documentId) => setRejecting({ kind: a.kind, documentId })}
          />
        ))}
      </div>

      <RejectModal
        target={rejecting}
        pending={reject.isPending}
        onCancel={() => setRejecting(null)}
        onConfirm={(reason, alsoResend) => {
          if (!rejecting) return;
          setBusy(rejecting.kind);
          reject.mutate({ ...rejecting, reason, alsoResend });
        }}
      />

      <TemplateChoice vendorId={vendorId} />
    </div>
  );
}

/** Why it wasn't accepted, and whether to ask the vendor again.
 *
 *  The reason is optional and goes to the VENDOR verbatim, so it is worth
 *  writing — "this is the unsigned original" saves a phone call.
 */
function RejectModal({
  target, pending, onCancel, onConfirm,
}: {
  target: { kind: "nda" | "msa"; documentId: string } | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (reason: string, alsoResend: boolean) => void;
}) {
  const [reason, setReason] = useState("");
  const [alsoResend, setAlsoResend] = useState(true);

  return (
    <Modal
      open={!!target}
      title={target ? `${LABEL[target.kind]} — not the signed document?` : ""}
      okText={alsoResend ? "Reject and ask again" : "Reject"}
      okButtonProps={{ danger: true, loading: pending }}
      onOk={() => onConfirm(reason.trim(), alsoResend)}
      onCancel={onCancel}
      afterClose={() => { setReason(""); setAlsoResend(true); }}
      destroyOnHidden
    >
      <p className="text-sm text-ink-2 !mt-2 !mb-2">
        The file stays on the vendor&apos;s record so there is a trace of what arrived.
      </p>
      <Input.TextArea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        autoSize={{ minRows: 2, maxRows: 5 }}
        maxLength={1000}
        placeholder="What was wrong with it? e.g. this is the unsigned original"
      />
      <Checkbox
        className="!mt-3"
        checked={alsoResend}
        onChange={(e) => setAlsoResend(e.target.checked)}
      >
        Email them the agreement again, with this reason
      </Checkbox>
    </Modal>
  );
}

/** Which blank each of this vendor's documents is generated from.
 *
 *  One line per kind, no version numbers: the standard one unless someone has
 *  given this vendor their own. Customising never touches the standard, so
 *  "use the standard again" is always available and always safe.
 */
function TemplateChoice({ vendorId }: { vendorId: string }) {
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ["vendor-template-status", vendorId],
    queryFn: () => jdApi.vendorTemplateStatus(vendorId),
    enabled: !!vendorId,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["vendor-template-status", vendorId] });
  };

  async function download(kind: string) {
    try {
      const r = await jdApi.templateDownloadUrl(kind, vendorId);
      window.open(r.url, "_blank");
    } catch {
      message.error("No template uploaded yet — add one under Agreement Templates.");
    }
  }

  async function customise(kind: string, file: File) {
    setBusy(kind);
    try {
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/uploads/presign", { filename: file.name, content_type: file.type || undefined },
      );
      const put = await fetch(presign.upload_url, {
        method: "PUT", headers: presign.headers, body: file,
      });
      if (!put.ok) throw new Error("Upload failed");
      const r = await jdApi.registerAgreementTemplate({
        kind: kind as "nda" | "msa" | "sow",
        name: file.name.replace(/\.docx$/i, ""),
        filename: file.name, s3_key: presign.s3_key,
        vendor_company_id: vendorId,
      });
      if (r.lost_placeholders.length) {
        message.warning(
          `Saved, but ${r.lost_placeholders.join(", ")} went missing — those will render blank.`,
        );
      } else {
        message.success("Custom template saved for this vendor");
      }
      refresh();
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Could not save that template");
    } finally {
      setBusy(null);
    }
  }

  async function reset(kind: string) {
    setBusy(kind);
    try {
      await jdApi.resetVendorTemplate(vendorId, kind);
      message.success("Back to the standard template");
      refresh();
    } catch {
      message.error("Could not switch back");
    } finally {
      setBusy(null);
    }
  }

  if (!data) return null;

  return (
    <details className="rounded-lg border border-line px-3 py-2">
      <summary className="text-xs text-ink-2 cursor-pointer select-none">
        Templates these documents are generated from
        {data.some((d) => d.using === "custom") && (
          <Tag color="blue" className="!ml-2 !mr-0 !text-[11px]">customised</Tag>
        )}
      </summary>
      <div className="mt-2 space-y-1.5">
        {data.map((d) => (
          <div key={d.kind} className="flex items-center gap-2 flex-wrap text-xs">
            <span className="font-medium w-10">{LABEL[d.kind] || d.kind.toUpperCase()}</span>
            {d.using === "none" ? (
              <span className="text-amber-600 dark:text-amber-400">No template uploaded yet</span>
            ) : (
              <span className="text-ink-2">
                {d.using === "custom" ? "Custom for this vendor" : "Standard template"}
                {d.name && <span className="text-ink-3"> · {d.name}</span>}
              </span>
            )}
            {d.lost_placeholders.length > 0 && (
              <Tooltip title={`${d.lost_placeholders.join(", ")} will render blank`}>
                <Tag color="warning" className="!mr-0 !text-[11px]">missing fields</Tag>
              </Tooltip>
            )}
            <span className="flex-1" />
            {d.using !== "none" && (
              <Button size="small" type="link" className="!px-1 !h-auto" onClick={() => download(d.kind)}>
                Download
              </Button>
            )}
            <Upload
              accept=".docx"
              showUploadList={false}
              beforeUpload={(f) => {
                if (d.using === "custom") {
                  modal.confirm({
                    title: `Replace ${LABEL[d.kind]}'s custom template?`,
                    content: "Documents generated for this vendor will use the new file from now on.",
                    okText: "Replace",
                    onOk: () => void customise(d.kind, f as File),
                  });
                } else {
                  void customise(d.kind, f as File);
                }
                return false;
              }}
            >
              <Button size="small" type="link" className="!px-1 !h-auto" loading={busy === d.kind}>
                {d.using === "custom" ? "Replace" : "Customise"}
              </Button>
            </Upload>
            {d.using === "custom" && (
              <Button
                size="small" type="link" className="!px-1 !h-auto"
                onClick={() => reset(d.kind)} loading={busy === d.kind}
              >
                Use standard
              </Button>
            )}
          </div>
        ))}
        <p className="text-[11px] text-ink-3 pt-1">
          Download the current one, edit it in Word, and upload it back — the{" "}
          <code>{"{{ placeholders }}"}</code> must survive, and we&apos;ll tell you if any didn&apos;t.
        </p>
      </div>
    </details>
  );
}

function AgreementCard({
  agreement: a, busy, onPick, onSend, onApprove, onReject,
}: {
  agreement: VendorAgreement;
  busy: boolean;
  onPick: (file: File) => void;
  onSend: () => void;
  onApprove: (documentId: string) => void;
  onReject: (documentId: string) => void;
}) {
  const { message, modal } = App.useApp();
  const signed = a.status === "signed";
  // Something is back from the vendor that nobody has confirmed. Shown even
  // when a signed copy already exists — a second reply must not be invisible.
  const viewer = useFileViewer();
  const pendingId = a.pending_document_id;
  return (
    <div
      className={`rounded-lg border px-3 py-2.5 ${
        pendingId ? "border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-900/25"
          : signed ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-900/25"
          : "border-amber-200 dark:border-amber-800 bg-amber-50/30 dark:bg-amber-900/25"
      }`}
    >
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-medium text-sm">{LABEL[a.kind]}</span>
        {signed ? (
          <Tag color="green" icon={<CheckCircleFilled />} className="!mr-0">Signed</Tag>
        ) : a.status === "pending_review" ? (
          <Tag color="processing" className="!mr-0">Received — needs checking</Tag>
        ) : a.status === "rejected" ? (
          <Tag color="error" className="!mr-0">Not accepted — ask again</Tag>
        ) : a.status === "sent" ? (
          <Tag color="blue" className="!mr-0">Sent — awaiting signature</Tag>
        ) : (
          <Tag color="warning" className="!mr-0">Not signed</Tag>
        )}
        {/* A pending item alongside an already-signed agreement. */}
        {pendingId && signed && (
          <Tag color="processing" className="!mr-0">a newer copy needs checking</Tag>
        )}
      </div>

      <div className="text-xs text-ink-2 mt-1 min-h-[18px] truncate">
        {signed && a.name ? (
          <Tooltip title={a.name}>
            <span>
              {a.name}
              {a.signed_at && ` · ${dayjs(a.signed_at).format("MMM D, YYYY")}`}
              {a.uploaded_by_name && ` · ${a.uploaded_by_name}`}
            </span>
          </Tooltip>
        ) : (
          <span className="text-ink-3">
            {a.kind === "nda"
              ? "Needed before sharing requirements"
              : "Needed before the first placement"}
          </span>
        )}
      </div>

      {pendingId && (
        // Open the file BEFORE deciding — approving without looking is how a
        // wrong document becomes a signed agreement, which is what this whole
        // step exists to prevent. So it leads, and it is the primary button.
        <div className="mt-2 rounded-md border border-blue-200 dark:border-blue-800 bg-surface/70 px-2.5 py-2">
          <div className="text-xs text-ink-2 mb-1.5">
            {a.pending_name || "A document"} arrived
            {a.pending_received_at && ` on ${dayjs(a.pending_received_at).format("MMM D, YYYY")}`}.
            Open it and check it is the signed {LABEL[a.kind]}.
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <Button
              size="small" type="primary" icon={<FileSearchOutlined />}
              onClick={async () => {
                const err = await openDocument(viewer, pendingId, a.pending_name);
                if (err) message.error(err);
              }}
            >
              Open document
            </Button>
            <Popconfirm
              title={`Confirm this is the signed ${LABEL[a.kind]}?`}
              description={
                a.kind === "msa"
                  ? "It will count as signed and SOWs can be generated."
                  : "It will count as signed and requirements can be shared."
              }
              okText="Confirm"
              onConfirm={() => onApprove(pendingId)}
            >
              <Button size="small" loading={busy}>Approve</Button>
            </Popconfirm>
            <Button size="small" danger type="text" loading={busy}
                    onClick={() => onReject(pendingId)}>
              Reject
            </Button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
        {!signed && !pendingId && (
          <Tooltip title="Emails the agreement from the app. They reply with the signed copy and it files itself.">
            <Button size="small" type="primary" icon={<SendOutlined />} loading={busy} onClick={onSend}>
              {a.status === "sent" ? "Send again"
                : a.status === "rejected" ? "Ask them to send it again"
                : "Send for signature"}
            </Button>
          </Tooltip>
        )}
        <Upload
          accept=".pdf,.doc,.docx"
          showUploadList={false}
          beforeUpload={(file) => {
            // Replacing a SIGNED legal agreement had less friction than
            // tidying a list row. A fresh upload stays one step.
            if (signed) {
              modal.confirm({
                title: `Replace the signed ${LABEL[a.kind]}?`,
                content: `${file.name} becomes the ${LABEL[a.kind]} on record. The current copy stays in the document history.`,
                okText: "Replace",
                onOk: () => onPick(file as File),
              });
            } else {
              onPick(file as File);
            }
            return false;
          }}
        >
          {/* Still here for paper signings and anything that came back
              outside the app. */}
          <Button size="small" icon={<UploadOutlined />} loading={busy}>
            {signed ? "Replace with a newer copy" : "Upload instead"}
          </Button>
        </Upload>
      </div>
    </div>
  );
}
