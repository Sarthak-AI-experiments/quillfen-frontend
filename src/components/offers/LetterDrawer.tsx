"use client";
/**
 * One drawer for the four HR letters, two states. A draft is a compact form (three
 * fields to a row) that starts from the accepted offer or the employee record, with a
 * rail that shows the headline number, what is still missing and the live annexure.
 * An issued letter is a document: facts, delivery timeline, the annexure as issued
 * (frozen at generate — never recomputed), comments. Preview overlays the form on the
 * server without saving; Generate allocates the ref, assigns the employee code
 * (appointment), stores the PDF and (pay letters) writes the compensation record.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Alert, Button, DatePicker, Drawer, Input, InputNumber, Popconfirm, Segmented, Select, Switch, Tag, Tooltip } from "antd";
import { DownloadOutlined, EyeOutlined, FileDoneOutlined, PlusOutlined, DeleteOutlined, CopyOutlined, SendOutlined, LinkOutlined } from "@ant-design/icons";
import { CommentThread } from "@/components/CommentThread";
import { ApprovalActions, ApprovalTag, useApprovalSettings } from "@/components/offers/ApprovalBar";
import { useDrawer } from "@/store/drawer";
import { L, H, RAIL_H, Pill, TermsPicker, AnnexureTable, BigTotal, Checklist, missingText, splitVariables, termsLabel, type Fact } from "@/components/offers/DrawerBits";
import dayjs, { type Dayjs } from "dayjs";
import { api, downloadAuthed, fetchBlob, postBlob } from "@/lib/api";
import { useFileViewer } from "@/components/ui/FileViewer";
import { offersApi, inr, INR_INPUT, DATE_FMT, type LegalEntity, type SalaryComponent, type Annexure, type VariableComponent, type WorkLocation } from "@/lib/offers";
import { lettersApi, KIND_LABEL, type Letter, type LetterKind, type LetterPayload, type Employee, type SubjectIn } from "@/lib/letters";

const D = (v?: string | null) => (v ? dayjs(v) : null);
const S = (d: Dayjs | null) => (d ? d.format("YYYY-MM-DD") : null);
type SubjectKind = "employee" | "candidate" | "name";
interface CandidateLite { id: string; full_name: string; primary_email: string | null }

export function LetterDrawer({ letterId, kind, prefill, open, onClose, onChanged }: {
  letterId: string | null; kind: LetterKind; prefill?: { offer_id?: string; user_id?: string; candidate_id?: string } | null;
  open: boolean; onClose: () => void; onChanged: () => void;
}) {
  const { message } = App.useApp();
  const viewer = useFileViewer();
  const qc = useQueryClient();
  const isNew = !letterId;
  const { data: existing } = useQuery({ queryKey: ["letter", letterId], queryFn: () => lettersApi.get(letterId!), enabled: open && !!letterId });
  const { data: entities } = useQuery({ queryKey: ["legal-entities"], queryFn: () => offersApi.entities(), enabled: open });
  const { data: components } = useQuery({ queryKey: ["salary-components"], queryFn: () => offersApi.components(), enabled: open });
  const { data: pre } = useQuery({ queryKey: ["letter-prefill", kind, prefill], queryFn: () => lettersApi.prefill(kind, prefill!), enabled: open && isNew && !!prefill && !!(prefill.offer_id || prefill.user_id || prefill.candidate_id) });

  const [entityId, setEntityId] = useState<string | undefined>();
  const [subjectKind, setSubjectKind] = useState<SubjectKind>("employee");
  const [subject, setSubject] = useState<SubjectIn>({});
  const [empQ, setEmpQ] = useState(""); const [candQ, setCandQ] = useState("");
  const [employeeCode, setEmployeeCode] = useState("");
  const [letterDate, setLetterDate] = useState<Dayjs | null>(null);
  const [p, setP] = useState<LetterPayload>({});
  const [preview, setPreview] = useState<Annexure | null>(null);
  const [busy, setBusy] = useState(false);
  const [compNote, setCompNote] = useState<string | null>(null);
  const set = (patch: Partial<LetterPayload>) => setP((x) => ({ ...x, ...patch }));

  const { data: emps } = useQuery({ queryKey: ["letter-emps", empQ], queryFn: () => lettersApi.employees(empQ), enabled: open && subjectKind === "employee" });
  const { data: cands } = useQuery({ queryKey: ["letter-cands", candQ], queryFn: () => api.post<{ rows?: CandidateLite[] } | CandidateLite[]>("/candidates/list", { q: candQ, limit: 20 }), enabled: open && subjectKind === "candidate" && candQ.length >= 2 });
  const candRows = useMemo(() => (Array.isArray(cands) ? cands : cands?.rows || []), [cands]);
  const entity = (entities || []).find((e) => e.id === entityId) as LegalEntity | undefined;
  const { data: templates } = useQuery({ queryKey: ["salary-templates", entityId], queryFn: () => offersApi.templates(entityId), enabled: open && !!entityId });
  const variableComps = (components || []).filter((c) => c.variable && c.active) as SalaryComponent[];
  const isPay = kind === "appointment" || kind === "increment";

  // reset + load
  useEffect(() => {
    if (!open) return;
    setPreview(null); setCompNote(null);
    if (existing) {
      setEntityId(existing.entity_id); setEmployeeCode(existing.employee_code || ""); setLetterDate(D(existing.letter_date)); setP(existing.payload || {});
      setSubjectKind(existing.subject_user_id ? "employee" : existing.subject_candidate_id ? "candidate" : "name");
      setSubject({ user_id: existing.subject_user_id, candidate_id: existing.subject_candidate_id, name: existing.subject_name, email: existing.subject_email });
    } else if (isNew && !pre) {
      setEntityId((entities || []).find((e) => e.offers_enabled)?.id); setEmployeeCode(""); setLetterDate(null); setSubject({}); setP(kind === "increment" ? { reason: "annual_review", epf: true } : kind === "relieving" ? { notice: "served", fnf: "within_30_days" } : kind === "experience" ? { conduct: "satisfactory" } : kind === "relocation_consent" ? {} : { employment_type: "permanent", epf: true, probation_months: 6, notice_probation_days: 30, notice_days: 90 });
      setSubjectKind(kind === "appointment" ? "candidate" : "employee");
    }
  }, [open, existing, isNew, kind, entities, pre]);
  useEffect(() => {
    if (!open || !isNew || !pre) return;
    if (pre.entity_id) setEntityId(pre.entity_id);
    if (pre.employee_code) setEmployeeCode((c) => c || pre.employee_code!);
    setSubject(pre.subject || {}); setSubjectKind(pre.subject?.user_id ? "employee" : pre.subject?.candidate_id ? "candidate" : "name");
    setP((x) => ({ ...x, ...pre.payload, ...(kind === "increment" && pre.payload.old_ctc_annual ? { new_ctc_annual: pre.payload.old_ctc_annual } : {}) }));
    if (pre.compensation) setCompNote(`On record: ${inr(pre.compensation.ctc_annual)} from ${dayjs(pre.compensation.effective_date).format("D MMM YYYY")} (${pre.compensation.source_kind})`);
  }, [open, isNew, pre, kind]);

  // live annexure for pay letters
  const ctcForEngine = kind === "increment" ? p.new_ctc_annual : p.ctc_annual;
  const templateId = p.template_id || (templates || []).find((t) => t.is_default)?.id || (templates || [])[0]?.id;
  useEffect(() => {
    if (!isPay || !templateId || !ctcForEngine || ctcForEngine < 100000) { setPreview(null); return; }
    const t = setTimeout(() => { offersApi.compute(templateId, ctcForEngine, p.epf !== false).then(setPreview).catch(() => setPreview(null)); }, 350);
    return () => clearTimeout(t);
  }, [isPay, templateId, ctcForEngine, p.epf]);
  const variableTotal = (p.variable_components || []).reduce((a, v) => a + (v.amount || 0), 0);
  // the code the appointment letter will print if HR leaves Employee ID blank (assigned at generate; continues the Zoho series)
  const { data: nextCode } = useQuery({ queryKey: ["next-employee-code"], queryFn: () => lettersApi.nextEmployeeCode(), enabled: open && kind === "appointment" && (!existing || existing.status === "draft") });

  const readOnly = existing?.status === "generated";
  const openDrawer = useDrawer((st) => st.openDrawer);
  const approvalSettings = useApprovalSettings(open);
  const needsApproval = !!approvalSettings?.enabled && !approvalSettings.is_approver && !!existing && existing.status === "draft" && existing.approval_status !== "approved";
  async function requestApproval() {
    const l = await save(); if (!l) return;
    setBusy(true);
    try { await lettersApi.requestApproval(l.id); message.success(`Sent to ${(approvalSettings?.approvers || []).join(", ") || "the approver"} for approval`); qc.invalidateQueries({ queryKey: ["letters"] }); qc.invalidateQueries({ queryKey: ["letter", l.id] }); onChanged(); }
    catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  async function decideApproval(d: "approved" | "rejected", note?: string) {
    if (!existing) return;
    setBusy(true);
    try { await lettersApi.approve(existing.id, d, note); message.success(d === "approved" ? "Approved — the drafter can generate it now" : "Sent back to the drafter"); qc.invalidateQueries({ queryKey: ["letters"] }); qc.invalidateQueries({ queryKey: ["letter", existing.id] }); onChanged(); }
    catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  async function copyAckLink() {
    if (!existing) return;
    try { const { link } = await lettersApi.ackLink(existing.id); await navigator.clipboard.writeText(link); message.success("Acknowledgement link copied"); }
    catch (e) { message.error((e as Error).message); }
  }
  async function sendLetter() {
    if (!existing) return;
    setBusy(true);
    try { await lettersApi.send(existing.id); message.success(`Emailed to ${existing.subject_email}`); qc.invalidateQueries({ queryKey: ["letters"] }); qc.invalidateQueries({ queryKey: ["letter", existing.id] }); onChanged(); }
    catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  const subjectOk = !!(subject.user_id || subject.candidate_id || (subject.name || "").trim());
  const valid = !!entityId && subjectOk && (
    kind === "appointment" ? !!(p.designation && p.joining_date && (p.ctc_annual || 0) >= 100000) :
    kind === "increment" ? !!(p.current_designation && p.effective_date && (p.new_ctc_annual || 0) >= 100000) :
    kind === "relieving" ? !!(p.designation && p.joining_date && p.resignation_date && p.last_working_day) :
    kind === "relocation_consent" ? !!p.designation :
    !!(p.designation && p.joining_date && p.last_working_day));
  const body = () => ({ entity_id: entityId!, subject, employee_code: employeeCode.trim() || null, letter_date: S(letterDate), payload: { ...p, template_id: templateId || null, ctc_annual: kind === "increment" ? p.new_ctc_annual : p.ctc_annual } });

  async function save(): Promise<Letter | null> {
    if (!valid) { message.warning("Fill the highlighted facts first"); return null; }
    setBusy(true);
    try {
      const l = existing ? await lettersApi.patch(existing.id, body()) : await lettersApi.create({ kind, offer_id: prefill?.offer_id || null, ...body() });
      qc.invalidateQueries({ queryKey: ["letters"] }); qc.invalidateQueries({ queryKey: ["letter", l.id] }); onChanged(); return l;
    } catch (e) { message.error((e as Error).message); return null; }
    finally { setBusy(false); }
  }
  async function previewPdf() {
    setBusy(true);
    try {
      let l: Letter | null | undefined = existing; if (!l) { l = await save(); if (!l) return; }
      const blob = await postBlob(`/letters/${l.id}/preview.pdf`, readOnly ? {} : body());
      viewer.open({ title: `${l.ref_no || "Letter"} · preview`, filename: `${(l.ref_no || "letter").replace(/\//g, "-")}.pdf`, contentType: "application/pdf", fetchBlob: async () => blob, note: readOnly ? undefined : "Draft with your unsaved edits" });
    } catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  async function generate() {
    const l = await save(); if (!l) return;
    setBusy(true);
    try { const g = await lettersApi.generate(l.id); message.success(`Issued ${g.ref_no}`); qc.invalidateQueries({ queryKey: ["letters"] }); qc.invalidateQueries({ queryKey: ["letter", l.id] }); onChanged(); if (isNew) onClose(); }
    catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  function view() {
    if (!existing?.pdf_s3_key) return;
    const fn = `${(existing.ref_no || "letter").replace(/\//g, "-")}.pdf`;
    viewer.open({ title: existing.ref_no || "Letter", filename: fn, contentType: "application/pdf", fetchBlob: () => fetchBlob(`/letters/${existing.id}/download?inline=true`), download: () => downloadAuthed(`/letters/${existing.id}/download`, fn) });
  }
  async function download() { if (!existing) return; try { await downloadAuthed(`/letters/${existing.id}/download`, `${(existing.ref_no || "letter").replace(/\//g, "-")}.pdf`); } catch (e) { message.error((e as Error).message); } }
  async function duplicate() { if (!existing) return; try { const d = await lettersApi.duplicate(existing.id); message.success("Draft copied"); qc.invalidateQueries({ queryKey: ["letters"] }); onChanged(); onClose(); void d; } catch (e) { message.error((e as Error).message); } }

  const workLocValue = p.work_location ? (p.work_location.kind === "office" ? p.work_location.label : p.work_location.kind) : undefined;
  const setWorkLoc = (v: string) => { const office = (entity?.work_locations || []).find((w) => w.label === v); set({ work_location: office ? office : v === "remote" ? { label: "Remote", address: null, kind: "remote" } : { label: "Client site", address: p.work_location?.kind === "client" ? p.work_location.address : "", kind: "client" } as WorkLocation }); };
  const vars = p.variable_components || [];
  const setVars = (v: VariableComponent[]) => set({ variable_components: v });
  const { retTotal, incTotal } = splitVariables(vars);
  const fixedLive = (ctcForEngine || 0) >= 100000 ? (ctcForEngine || 0) + retTotal : 0;
  const who = kind === "appointment" ? "Joiner" : "Employee";
  const facts: Fact[] = [
    { label: `${who}`, ok: subjectOk }, { label: "Company", ok: !!entityId },
    ...(kind === "appointment" ? [
      { label: "Designation", ok: !!p.designation }, { label: p.employment_type === "fixed_term" ? "Date of joining and term end" : "Date of joining", ok: !!p.joining_date && (p.employment_type !== "fixed_term" || !!p.fixed_term_end) },
      { label: "Fixed CTC of at least ₹1,00,000", ok: (p.ctc_annual || 0) >= 100000 },
      ...(p.work_location?.kind === "client" ? [{ label: "Client site address", ok: !!(p.work_location.address || "").trim() }] : [])] :
      kind === "increment" ? [
      { label: "Current designation", ok: !!p.current_designation }, { label: "Effective date", ok: !!p.effective_date },
      { label: "Revised fixed CTC of at least ₹1,00,000", ok: (p.new_ctc_annual || 0) >= 100000 }] :
      kind === "relieving" ? [
      { label: "Designation at exit", ok: !!p.designation }, { label: "Date of joining", ok: !!p.joining_date },
      { label: "Resignation date", ok: !!p.resignation_date }, { label: "Last working day", ok: !!p.last_working_day }] :
      kind === "relocation_consent" ? [{ label: "Designation", ok: !!p.designation }] : [
      { label: "Designation", ok: !!p.designation }, { label: "Date of joining", ok: !!p.joining_date }, { label: "Last working day", ok: !!p.last_working_day }]),
  ];
  const missing = missingText(facts);
  const terms = { probation: p.probation_months ?? 6, noticeProb: p.notice_probation_days ?? 30, notice: p.notice_days ?? 90 };
  const fromOffer = existing?.offer_id ? { id: existing.offer_id, ref_no: existing.offer_ref, candidate_name: existing.subject_name, decided_at: null as string | null } : pre?.offer || null;
  const ackWord = kind === "appointment" ? "Accepted" : "Acknowledged";
  const fmt = (d?: string | null) => (d ? dayjs(d).format("D MMM YYYY") : "—");
  const empLine = `${p.employment_type === "fixed_term" ? `fixed term${p.fixed_term_end ? ` until ${fmt(p.fixed_term_end)}` : ""}` : "permanent"} · ${termsLabel(terms, p.employment_type).replace(" months", " mo probation").replace("No probation", "no probation").replace(" days", " d notice")}`;
  const openRecord = (subject.user_id || subject.candidate_id) && <Button size="small" onClick={() => openDrawer(subject.user_id ? "person" : "candidate", (subject.user_id || subject.candidate_id)!)}>Open {subject.user_id ? "employee" : "candidate"} record</Button>;

  return (
    <Drawer open={open} onClose={onClose} width="min(1320px, 96vw)" destroyOnHidden
      title={<div className="flex items-center gap-2 whitespace-nowrap min-w-0">{existing ? <><span className="truncate">{existing.ref_no || `${KIND_LABEL[existing.kind]} · draft`}</span>{existing.status === "generated" && <Tag color="blue" className="!mr-0">Issued</Tag>}{existing.acknowledged_at && <Pill tone="good">{existing.kind === "appointment" ? "Accepted online" : "Acknowledged"}</Pill>}<ApprovalTag row={existing} settings={approvalSettings} /></> : <>New {KIND_LABEL[kind].toLowerCase()}<Pill>Draft</Pill></>}</div>}
      extra={existing ? <div className="flex items-center gap-2">
        <Tooltip title="Preview the letter as it stands"><Button icon={<EyeOutlined />} loading={busy} onClick={previewPdf} /></Tooltip>
        {existing.pdf_s3_key && <Button icon={<EyeOutlined />} onClick={view}>View PDF</Button>}
        {existing.pdf_s3_key && <Tooltip title="Download PDF"><Button icon={<DownloadOutlined />} onClick={download} /></Tooltip>}
        {existing.status === "generated" && <Popconfirm title={existing.sent_at ? `Resend to ${existing.subject_email}?` : `Email the letter to ${existing.subject_email || "—"}?`} description="PDF attached, HR copied. Nothing is sent automatically." onConfirm={sendLetter} disabled={!existing.subject_email}>
          <Button type="primary" icon={<SendOutlined />} disabled={!existing.subject_email}>{existing.sent_at ? "Resend" : "Email to employee"}</Button></Popconfirm>}
        {existing.status === "generated" && (existing.kind === "appointment" || existing.kind === "increment") && <Tooltip title="Copy the acknowledgement link"><Button icon={<LinkOutlined />} onClick={copyAckLink} /></Tooltip>}
        {existing.status === "generated" && <Popconfirm title="Copy into a new draft?" description="The way to correct an issued letter: the copy gets its own ref when generated." onConfirm={duplicate}><Button icon={<CopyOutlined />}>Duplicate</Button></Popconfirm>}
      </div> : <Tooltip title={valid ? "Preview the letter — saves the draft first" : "Preview needs the missing facts first"}><Button icon={<EyeOutlined />} loading={busy} disabled={!valid} onClick={previewPdf} /></Tooltip>}
      footer={readOnly ? <div className="flex items-center gap-2"><span className="text-[12px] text-ink-3">Issued letters do not change. Duplicate makes a corrected draft with a new reference.</span><span className="flex-1" /><Button onClick={onClose}>Close</Button></div> : <div className="flex items-center gap-2">
        <span className="text-[12px] text-ink-3">{missing ?? `Everything needed is here. Generate allocates the reference${kind === "appointment" && !employeeCode.trim() ? ` and Employee ID ${nextCode?.code || ""}` : ""}, stores the PDF${isPay ? " and records the compensation" : ""}.`}</span><span className="flex-1" />
        <Button onClick={onClose}>Close</Button>
        <Button loading={busy} disabled={!valid} onClick={() => save().then((l) => l && message.success("Draft saved"))}>Save draft</Button>
        {existing && <ApprovalActions row={existing} settings={approvalSettings} busy={busy} canSend={!!valid} onRequest={requestApproval} onDecide={decideApproval} />}
        {!needsApproval && <Button type="primary" icon={<FileDoneOutlined />} loading={busy} disabled={!valid || !!preview?.warnings.length} onClick={generate}>Generate letter</Button>}
        {!existing && approvalSettings?.enabled && !approvalSettings.is_approver && <span className="text-[12px] text-ink-3">Save the draft, then send it for approval.</span>}
      </div>}>

      {readOnly && existing ? (
        /* ── issued: a document, not a disabled form ── */
        <div className="grid grid-cols-[1fr_380px] gap-8">
          <div className="space-y-7">
            <section>
              <H>{KIND_LABEL[existing.kind]}</H>
              <dl className="grid grid-cols-[130px_1fr] gap-x-4 gap-y-1.5 text-[13px]">
                <dt className="text-ink-3">To</dt><dd className="text-ink">{existing.subject_name}{existing.subject_email ? <span className="text-ink-2"> · {existing.subject_email}</span> : null}{existing.employee_code ? <span className="text-ink-2"> · ID {existing.employee_code}</span> : null}</dd>
                <dt className="text-ink-3">Company</dt><dd className="text-ink">{entity?.legal_name || existing.entity_name || "—"}</dd>
                {existing.kind === "increment" ? <>
                  <dt className="text-ink-3">Designation</dt><dd className="text-ink">{[p.current_designation, p.new_designation].filter(Boolean).join(" → ") || "—"}{p.department ? <span className="text-ink-2"> · {p.department}</span> : null}</dd>
                  <dt className="text-ink-3">Effective</dt><dd className="text-ink">{fmt(p.effective_date)}<span className="text-ink-2"> · {p.reason === "promotion" ? "promotion" : p.reason === "retention" ? "retention" : "annual review"}</span></dd>
                  <dt className="text-ink-3">Compensation</dt><dd className="text-ink tabular-nums">{p.old_ctc_annual ? `${inr(p.old_ctc_annual)} → ` : ""}{inr((p.ctc_annual || 0) + variableTotal)}{p.old_ctc_annual ? <span className="text-ink-2"> ({((((p.ctc_annual || 0) + variableTotal) / p.old_ctc_annual - 1) * 100).toFixed(1)}%)</span> : null}</dd>
                </> : <>
                  <dt className="text-ink-3">Designation</dt><dd className="text-ink">{p.designation || "—"}{p.department ? <span className="text-ink-2"> · {p.department}</span> : null}</dd>
                  {p.reporting_manager && <><dt className="text-ink-3">Reports to</dt><dd className="text-ink">{p.reporting_manager}</dd></>}
                </>}
                {existing.kind === "appointment" && <>
                  <dt className="text-ink-3">Place of work</dt><dd className="text-ink">{p.work_location ? (p.work_location.kind === "remote" ? "Remote" : p.work_location.kind === "client" ? p.work_location.address || "Client site" : p.work_location.label) : p.place_of_posting || "—"}</dd>
                  <dt className="text-ink-3">Joining</dt><dd className="text-ink">{fmt(p.joining_date)}<span className="text-ink-2"> · {empLine}</span></dd>
                </>}
                {(existing.kind === "relieving" || existing.kind === "experience") && <>
                  <dt className="text-ink-3">Tenure</dt><dd className="text-ink">{fmt(p.joining_date)} → {fmt(p.last_working_day)}</dd>
                  {existing.kind === "relieving" && <><dt className="text-ink-3">Notice</dt><dd className="text-ink">Resigned {fmt(p.resignation_date)}<span className="text-ink-2"> · {p.notice === "pay_in_lieu" ? "shortfall settled by pay in lieu" : p.notice === "waived" ? "balance waived" : "served in full"} · F&amp;F {p.fnf === "processed_on" ? `processed ${fmt(p.fnf_date)}` : "within 30 days"}</span></dd></>}
                  {existing.kind === "experience" && (p.designations || []).length > 0 && <><dt className="text-ink-3">Designations</dt><dd className="text-ink">{(p.designations || []).map((d) => `${d.title}${d.from || d.to ? ` (${fmt(d.from)} – ${fmt(d.to)})` : ""}`).join("; ")}</dd></>}
                </>}
                <dt className="text-ink-3">Letter date</dt><dd className="text-ink">{fmt(existing.letter_date)}</dd>
                {fromOffer && <><dt className="text-ink-3">From offer</dt><dd><a className="text-indigo-600 dark:text-indigo-400 hover:underline" href={`/admin/offers?id=${fromOffer.id}`}>{fromOffer.ref_no || "offer"}</a>{openRecord ? <span className="text-ink-3"> · </span> : null}{openRecord}</dd></>}
                {!fromOffer && openRecord && <><dt className="text-ink-3">Record</dt><dd>{openRecord}</dd></>}
              </dl>
              {p.letter_note && <div className="mt-3 text-[12.5px] text-ink-2 border-l-2 border-line pl-3">“{p.letter_note}”</div>}
            </section>
            {isPay && (
              <section>
                <H right={<span className="text-[12px] text-ink-3">as issued</span>}>Compensation · Annexure A</H>
                {existing.annexure ? <>
                  <div className="text-[12.5px] text-ink-2 mb-2 tabular-nums"><span className="text-ink font-semibold text-[15px]">{inr(existing.annexure.ctc_annual + retTotal + incTotal)}</span> total · fixed {inr(existing.annexure.ctc_annual + retTotal)}{incTotal > 0 ? ` · variable up to ${inr(incTotal)}` : ""}</div>
                  <div className="max-w-[640px]"><AnnexureTable annexure={existing.annexure} variables={vars} /></div>
                </> : <div className="text-[12.5px] text-ink-3">No annexure was stored with this letter.</div>}
              </section>
            )}
            <section className="border-t border-line pt-5">
              <H>Comments</H>
              <CommentThread entityType="letter" entityId={existing.id} />
            </section>
          </div>
          <aside className="border border-line rounded-xl bg-surface-2/40 p-4 self-start sticky top-0">
            <RAIL_H>Timeline</RAIL_H>
            <ol className="space-y-1.5 text-[12px]">
              {([
                [existing.created_at, `Drafted${existing.created_by_name ? ` by ${existing.created_by_name}` : ""}`],
                [existing.approval_requested_at, "Sent for approval"],
                [existing.approved_at, `${existing.approval_status === "rejected" ? "Sent back" : "Approved"}${existing.approved_by_name ? ` by ${existing.approved_by_name}` : ""}`],
                [existing.generated_at, `Issued as ${existing.ref_no || "—"}`],
                [existing.sent_at, `Emailed to ${existing.sent_to || existing.subject_email || "—"}`],
                [existing.opened_at, `Opened by ${(existing.subject_name || "").split(" ")[0] || "the employee"}`],
                [existing.acknowledged_at, `${ackWord} online${existing.ack_response?.typed_name ? ` as “${existing.ack_response.typed_name}”` : ""}`],
              ] as [string | null | undefined, string][]).filter(([t]) => !!t).sort((a, b) => dayjs(a[0]!).valueOf() - dayjs(b[0]!).valueOf()).map(([t, label], i) => (
                <li key={i} className="flex gap-2"><span className="text-ink-3 tabular-nums shrink-0 w-[92px]">{dayjs(t!).format("D MMM, HH:mm")}</span><span className="text-ink-2">{label}</span></li>
              ))}
            </ol>
            {existing.status === "generated" && !existing.acknowledged_at && (existing.kind === "appointment" || existing.kind === "increment") && (
              <div className="mt-3 text-[12px] text-ink-3">{existing.sent_at ? `Awaiting ${ackWord.toLowerCase()} — the link in the email records it.` : "Not emailed yet. Email to employee attaches the PDF and a link to " + (existing.kind === "appointment" ? "accept" : "acknowledge") + " it."}</div>
            )}
            {existing.ack_response?.ip && <div className="mt-1 text-[11.5px] text-ink-3">via the emailed link · {existing.ack_response.ip}</div>}
          </aside>
        </div>
      ) : (
        /* ── draft: a compact form ── */
        <div className="grid grid-cols-[1fr_380px] gap-8">
          <div className="space-y-7">
            {fromOffer && (
              <div className="flex items-center gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/5 px-3 py-2 text-[12.5px]">
                <span className="text-ink-2">From offer</span><span className="font-medium text-ink">{fromOffer.ref_no || "draft"}</span>
                <span className="text-ink-3 truncate">· {fromOffer.candidate_name || subject.name}{fromOffer.decided_at ? ` · accepted ${dayjs(fromOffer.decided_at).format("D MMM")}` : ""}</span>
                <a className="ml-auto text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap" href={`/admin/offers?id=${fromOffer.id}`}>Open offer</a>
              </div>
            )}
            <section>
              <H n={1}>Who</H>
              <Segmented size="small" className="mb-2.5" value={subjectKind} onChange={(v) => { setSubjectKind(v as SubjectKind); setSubject({}); }} options={[{ label: "Employee", value: "employee" }, { label: "Candidate", value: "candidate" }, { label: "Type a name", value: "name" }]} />
              <div className="grid grid-cols-3 gap-3">
                {subjectKind === "employee" ? (
                  <div className="col-span-2"><L>{who}</L><Select showSearch className="!w-full" placeholder="Search employees…" filterOption={false} onSearch={setEmpQ} value={subject.user_id || undefined}
                    options={[...(subject.user_id && !(emps || []).some((e: Employee) => e.id === subject.user_id) ? [{ value: subject.user_id, label: <span>{subject.name}{subject.email ? <span className="text-ink-3 text-[12px]"> · {subject.email}</span> : null}</span>, e: null as unknown as Employee }] : []), ...(emps || []).map((e: Employee) => ({ value: e.id, label: <span>{e.name} <span className="text-ink-3 text-[12px]">· {e.designation || "—"}{e.hire_date ? ` · since ${dayjs(e.hire_date).format("MMM YYYY")}` : ""}{!e.active ? " · exited" : ""}</span></span>, e }))]}
                    onChange={(_v, opt) => { const { e } = opt as { e: Employee | null }; if (!e) return; setSubject({ user_id: e.id, name: e.name, email: e.email }); setP((x) => ({ ...x, designation: x.designation || e.designation, current_designation: x.current_designation || e.designation, department: x.department || e.department, joining_date: x.joining_date || e.hire_date, last_working_day: x.last_working_day || e.exit_date })); }} /></div>
                ) : subjectKind === "candidate" ? (
                  <div className="col-span-2"><L>{who}</L><Select showSearch className="!w-full" placeholder="Type a name or email…" filterOption={false} onSearch={setCandQ} value={subject.candidate_id || undefined}
                    options={[...(subject.candidate_id && !candRows.some((c) => c.id === subject.candidate_id) ? [{ value: subject.candidate_id, label: `${subject.name || ""}${subject.email ? ` · ${subject.email}` : ""}`, c: null as unknown as CandidateLite }] : []), ...candRows.map((c) => ({ value: c.id, label: `${c.full_name}${c.primary_email ? ` · ${c.primary_email}` : ""}`, c }))]} notFoundContent={candQ.length < 2 ? "Type at least 2 characters" : "No candidates"}
                    onChange={(_v, opt) => { const { c } = opt as { c: CandidateLite | null }; if (!c) return; setSubject({ candidate_id: c.id, name: c.full_name, email: c.primary_email }); }} /></div>
                ) : (<>
                  <div><L>Full name</L><Input value={subject.name || ""} onChange={(e) => setSubject({ ...subject, name: e.target.value })} placeholder="Full name" /></div>
                  <div><L hint="optional">Email</L><Input value={subject.email || ""} onChange={(e) => setSubject({ ...subject, email: e.target.value })} placeholder="name@example.com" /></div>
                </>)}
                <div><L hint={kind === "appointment" ? "blank = next in series" : "optional"}>Employee ID</L><Input value={employeeCode} onChange={(e) => setEmployeeCode(e.target.value)} placeholder={kind === "appointment" && nextCode?.code ? `${nextCode.code} on generate` : undefined} /></div>
                <div><L>Company</L><Select className="!w-full" value={entityId} onChange={(v) => { setEntityId(v); set({ template_id: null }); }} options={(entities || []).map((e) => ({ value: e.id, label: e.legal_name }))} /></div>
                <div><L hint="blank = issue date">Letter date</L><DatePicker className="!w-full" format={DATE_FMT} value={letterDate} onChange={setLetterDate} /></div>
                {(compNote || openRecord) && <div className="flex items-end gap-3 pb-1 text-[12px] text-ink-2 min-w-0"><span className="truncate">{compNote}</span>{openRecord}</div>}
              </div>
            </section>

            {kind === "appointment" && <section>
              <H n={2}>Appointment</H>
              <div className="grid grid-cols-3 gap-3">
                <div><L>Designation</L><Input value={p.designation || ""} onChange={(e) => set({ designation: e.target.value })} /></div>
                <div><L hint="optional">Department</L><Input value={p.department || ""} onChange={(e) => set({ department: e.target.value })} /></div>
                <div><L hint="optional">Reporting manager</L><Input value={p.reporting_manager || ""} onChange={(e) => set({ reporting_manager: e.target.value })} /></div>
                <div><L>Place of work</L><Select className="!w-full" value={workLocValue} onChange={setWorkLoc} options={[...(entity?.work_locations || []).filter((w) => w.kind === "office").map((w) => ({ value: w.label, label: w.label })), { value: "client", label: "Client site" }, { value: "remote", label: "Remote" }]} /></div>
                <div><L>Employment</L><Segmented block value={p.employment_type || "permanent"} onChange={(v) => set({ employment_type: v as "permanent" | "fixed_term", ...(v === "fixed_term" ? { probation_months: 0, notice_probation_days: 60, notice_days: 60 } : { probation_months: 6, notice_probation_days: 30, notice_days: 90 }) })} options={[{ label: "Permanent", value: "permanent" }, { label: "Fixed term", value: "fixed_term" }]} /></div>
                <div><L>Date of joining</L><DatePicker className="!w-full" format={DATE_FMT} value={D(p.joining_date)} onChange={(d) => set({ joining_date: S(d) })} /></div>
                {p.work_location?.kind === "client" && <div className="col-span-3"><L hint="client name and full address">Client site</L><Input value={p.work_location.address || ""} onChange={(e) => set({ work_location: { ...p.work_location!, address: e.target.value } })} /></div>}
                <TermsPicker value={terms} onChange={(t) => set({ probation_months: t.probation, notice_probation_days: t.noticeProb, notice_days: t.notice })} empType={p.employment_type} />
                {p.employment_type === "fixed_term" && <div><L>Term ends</L><DatePicker className="!w-full" format={DATE_FMT} value={D(p.fixed_term_end)} onChange={(d) => set({ fixed_term_end: S(d) })} /></div>}
              </div>
              <div className="mt-4"><L hint="Annexure A; anything left blank prints as a line to fill by hand">Employment agreement</L>
                <div className="grid grid-cols-3 gap-3">
                  <div><L hint="optional">Father's name</L><Input value={p.father_name || ""} onChange={(e) => set({ father_name: e.target.value })} placeholder="Mr. …" /></div>
                  <div><L hint="optional">Date of birth</L><DatePicker className="!w-full" format={DATE_FMT} value={D(p.date_of_birth)} onChange={(d) => set({ date_of_birth: S(d) })} /></div>
                  <div><L hint="optional">Mobile</L><Input value={p.phone || ""} onChange={(e) => set({ phone: e.target.value })} /></div>
                  <div className="col-span-3"><L hint="optional">Residential address</L><Input value={p.address || ""} onChange={(e) => set({ address: e.target.value })} /></div>
                  <div><L hint="months">Onboarding period</L><InputNumber className="!w-full" value={p.onboarding_months ?? undefined} min={0} max={24} onChange={(v) => set({ onboarding_months: v ?? null })} /></div>
                  <div><L hint="months, including onboarding">Lock-in period</L><InputNumber className="!w-full" value={p.lock_in_months ?? undefined} min={0} max={60} onChange={(v) => set({ lock_in_months: v ?? null })} /></div>
                </div></div>
            </section>}

            {kind === "increment" && <section>
              <H n={2}>Revision</H>
              <div className="grid grid-cols-3 gap-3">
                <div><L>Reason</L><Select className="!w-full" value={p.reason || "annual_review"} onChange={(v) => set({ reason: v })} options={[{ value: "annual_review", label: "Annual review" }, { value: "promotion", label: "Promotion" }, { value: "retention", label: "Retention" }]} /></div>
                <div><L>Effective from</L><DatePicker className="!w-full" format={DATE_FMT} value={D(p.effective_date)} onChange={(d) => set({ effective_date: S(d) })} /></div>
                <div><L hint="from the salary record">Current annual CTC</L><InputNumber className="!w-full" value={p.old_ctc_annual || undefined} min={0} step={50000} addonBefore="₹" {...INR_INPUT} onChange={(v) => set({ old_ctc_annual: v || 0 })} /></div>
                <div><L>Current designation</L><Input value={p.current_designation || ""} onChange={(e) => set({ current_designation: e.target.value })} /></div>
                <div><L hint={p.reason === "promotion" ? "new title" : "optional"}>New designation</L><Input value={p.new_designation || ""} onChange={(e) => set({ new_designation: e.target.value })} /></div>
                <div><L hint="optional">Department</L><Input value={p.department || ""} onChange={(e) => set({ department: e.target.value })} /></div>
              </div>
            </section>}

            {isPay && <section>
              <H n={3}>Compensation</H>
              <div className="grid grid-cols-3 gap-3 items-start">
                <div><L hint="annual">{kind === "increment" ? "Revised fixed CTC" : "Fixed CTC"}</L>
                  <InputNumber className="!w-full" value={ctcForEngine || undefined} min={0} step={50000} addonBefore="₹" {...INR_INPUT} onChange={(v) => set(kind === "increment" ? { new_ctc_annual: v || 0 } : { ctc_annual: v || 0 })} /></div>
                <div><L>Salary template</L><Select className="!w-full" value={templateId} onChange={(v) => set({ template_id: v })} options={(templates || []).map((t) => ({ value: t.id, label: `${t.name}${t.is_default ? " (default)" : ""}` }))} /></div>
                <div><L>EPF</L><div className="flex items-center gap-2 h-8"><Switch size="small" checked={p.epf !== false} onChange={(v) => set({ epf: v })} disabled={!entity?.epf_registered} /><span className="text-[12px] text-ink-3 truncate">{p.epf !== false ? "employer share inside CTC" : "not covered"}</span></div></div>
              </div>
              {fromOffer && kind === "appointment" && <div className="mt-2 text-[12px] text-ink-3">Carried from the offer; edit only if the terms changed.</div>}
              <div className="mt-4"><L hint="counted in Total CTC">Variable pay</L>
                <div className="space-y-2">
                  {vars.map((v, i) => (
                    <div key={i} className="grid grid-cols-[1fr_150px_150px_auto] gap-2">
                      <Select value={v.name} options={variableComps.map((c) => ({ value: c.name, label: c.name }))}
                        onChange={(name) => { const c = variableComps.find((c) => c.name === name); setVars(vars.map((x, k) => k === i ? { ...x, name, code: c?.code || null, cadence: c?.default_cadence || "annually", retention_months: c?.letter_text?.includes("{months}") ? (x.retention_months || 18) : null } : x)); }} />
                      <InputNumber className="!w-full" value={v.amount} min={0} step={10000} addonBefore="₹" {...INR_INPUT} onChange={(n) => setVars(vars.map((x, k) => k === i ? { ...x, amount: n || 0 } : x))} />
                      {variableComps.find((c) => c.code === v.code)?.letter_text?.includes("{months}")
                        ? <Select value={v.retention_months || 18} options={[{ value: 12, label: "12 months" }, { value: 15, label: "15 months" }, { value: 18, label: "18 months" }]} onChange={(m) => setVars(vars.map((x, k) => k === i ? { ...x, retention_months: m } : x))} />
                        : <Select value={v.cadence || "annually"} options={[{ value: "monthly", label: "monthly" }, { value: "quarterly", label: "quarterly" }, { value: "half_yearly", label: "half-yearly" }, { value: "annually", label: "annually" }, { value: "on_completion", label: "on completion" }]} onChange={(c) => setVars(vars.map((x, k) => k === i ? { ...x, cadence: c } : x))} />}
                      <Button type="text" danger icon={<DeleteOutlined />} onClick={() => setVars(vars.filter((_, k) => k !== i))} />
                    </div>))}
                  <div className="flex items-center gap-3">
                    {variableComps.length > 0 && <Button size="small" icon={<PlusOutlined />} onClick={() => setVars([...vars, { name: variableComps[0].name, code: variableComps[0].code, amount: 0, cadence: variableComps[0].default_cadence || "annually", retention_months: variableComps[0].letter_text?.includes("{months}") ? 18 : null }])}>Add component</Button>}
                    <span className="text-[12px] text-ink-3">Retention Bonus prints as fixed monthly pay; incentives as “up to”.</span>
                  </div>
                </div></div>
              <div className="mt-3"><L hint="one extra sentence, optional">Note</L><Input.TextArea rows={2} value={p.letter_note || ""} onChange={(e) => set({ letter_note: e.target.value })} maxLength={600} /></div>
            </section>}

            {kind === "relieving" && <section>
              <H n={2}>Exit</H>
              <div className="grid grid-cols-3 gap-3">
                <div><L>Designation at exit</L><Input value={p.designation || ""} onChange={(e) => set({ designation: e.target.value })} /></div>
                <div><L hint="optional">Department</L><Input value={p.department || ""} onChange={(e) => set({ department: e.target.value })} /></div>
                <div><L>Date of joining</L><DatePicker className="!w-full" format={DATE_FMT} value={D(p.joining_date)} onChange={(d) => set({ joining_date: S(d) })} /></div>
                <div><L>Resignation date</L><DatePicker className="!w-full" format={DATE_FMT} value={D(p.resignation_date)} onChange={(d) => set({ resignation_date: S(d) })} /></div>
                <div><L>Last working day</L><DatePicker className="!w-full" format={DATE_FMT} value={D(p.last_working_day)} onChange={(d) => set({ last_working_day: S(d) })} /></div>
                <div><L>Notice period</L><Select className="!w-full" value={p.notice || "served"} onChange={(v) => set({ notice: v })} options={[{ value: "served", label: "Served in full" }, { value: "pay_in_lieu", label: "Shortfall settled by pay in lieu" }, { value: "waived", label: "Balance waived by the company" }]} /></div>
                <div className="col-span-2"><L>Full and final settlement</L><Select className="!w-full" value={p.fnf || "within_30_days"} onChange={(v) => set({ fnf: v })} options={[{ value: "within_30_days", label: "Within 30 days of the last working day" }, { value: "processed_on", label: "Already processed on…" }]} /></div>
                {p.fnf === "processed_on" && <div><L>Processed on</L><DatePicker className="!w-full" format={DATE_FMT} value={D(p.fnf_date)} onChange={(d) => set({ fnf_date: S(d) })} /></div>}
              </div>
              <Alert className="!mt-3 !py-1.5" type="info" showIcon message="The letter states facts only: dates, notice, clearance and settlement. Reasons for leaving and remarks on performance are never printed." />
            </section>}

            {kind === "relocation_consent" && <section>
              <H n={2}>Consent</H>
              <div className="grid grid-cols-3 gap-3">
                <div><L>Designation</L><Input value={p.designation || ""} onChange={(e) => set({ designation: e.target.value })} /></div>
                <div><L hint="optional">Department</L><Input value={p.department || ""} onChange={(e) => set({ department: e.target.value })} /></div>
              </div>
              <div className="mt-2 text-[12px] text-ink-3">The consent wording is fixed. The employee signs the printed copy; there is no company signature on it.</div>
            </section>}

            {kind === "experience" && <section>
              <H n={2}>Service</H>
              <div className="grid grid-cols-3 gap-3">
                <div><L>Designation at exit</L><Input value={p.designation || ""} onChange={(e) => set({ designation: e.target.value })} /></div>
                <div><L hint="optional">Department</L><Input value={p.department || ""} onChange={(e) => set({ department: e.target.value })} /></div>
                <div><L>Conduct line</L><Select className="!w-full" value={p.conduct || "satisfactory"} onChange={(v) => set({ conduct: v })} options={[{ value: "satisfactory", label: "Conduct and performance were satisfactory" }, { value: "omit", label: "Omit the conduct line" }]} /></div>
                <div><L>Date of joining</L><DatePicker className="!w-full" format={DATE_FMT} value={D(p.joining_date)} onChange={(d) => set({ joining_date: S(d) })} /></div>
                <div><L>Last working day</L><DatePicker className="!w-full" format={DATE_FMT} value={D(p.last_working_day)} onChange={(d) => set({ last_working_day: S(d) })} /></div>
                <div className="col-span-3"><L hint="one per line: Title | from | to — leave empty if there was one role">Designations held</L>
                  <Input.TextArea rows={3} value={(p.designations || []).map((d) => `${d.title} | ${d.from || ""} | ${d.to || ""}`).join("\n")} placeholder="Software Engineer | 2024-03-04 | 2025-09-30"
                    onChange={(e) => set({ designations: e.target.value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [title, from, to] = l.split("|").map((x) => x.trim()); return { title, from: from || null, to: to || null }; }) })} /></div>
                <div className="col-span-3"><L hint="two or three sentences on responsibilities, engagements or technologies; optional">Role summary</L><Input.TextArea rows={3} value={p.role_summary || ""} onChange={(e) => set({ role_summary: e.target.value })} maxLength={800} /></div>
              </div>
            </section>}
          </div>

          <aside className="border border-line rounded-xl bg-surface-2/40 p-4 self-start sticky top-0">
            <RAIL_H>Letter summary</RAIL_H>
            {isPay ? <BigTotal fixed={fixedLive} variable={incTotal} empty={kind === "increment" ? "Enter the revised fixed CTC" : "Enter the fixed CTC to see the headline number"} /> : (
              <div className="mb-3 text-[13px] text-ink">{subject.name || <span className="text-ink-3">Employee</span>}<div className="text-[12px] text-ink-2 mt-0.5">{kind === "relocation_consent" ? `${p.designation || "—"} · consent to deployment and relocation across India` : `${p.designation || "—"} · ${fmt(p.joining_date)} → ${fmt(p.last_working_day)}`}</div></div>
            )}
            {kind === "increment" && p.old_ctc_annual && fixedLive ? <div className="-mt-1 mb-3 text-[12px] text-ink-2 tabular-nums">{inr(p.old_ctc_annual)} → {inr(fixedLive + incTotal)} · {(((fixedLive + incTotal) / p.old_ctc_annual - 1) * 100).toFixed(1)}%</div> : null}
            <Checklist facts={facts} />
            <div className="text-[12px] text-ink-3 mb-3">Ref {existing?.ref_no || "allocated on generate"}{kind === "appointment" ? ` · Employee ID ${employeeCode.trim() || (nextCode?.code ? `${nextCode.code} on generate` : "next in series")}` : ""}{letterDate ? "" : " · letter date = issue date"}</div>
            {isPay && <>
              <RAIL_H right={<span className="text-[11px] rounded-full px-2 py-0.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">live</span>}>Annexure A</RAIL_H>
              {!preview ? <div className="text-[12.5px] text-ink-3">Enter the CTC to see the table.</div> : <AnnexureTable annexure={preview} variables={vars} foot={<>
                {preview.warnings.map((w) => <Alert key={w} type="error" showIcon className="!mt-2 !py-1" message={w} />)}
              </>} />}
            </>}
          </aside>
        </div>
      )}
      {existing && !readOnly && (
        <section className="mt-8 border-t border-line pt-5">
          <H>Comments</H>
          <CommentThread entityType="letter" entityId={existing.id} />
        </section>
      )}
    </Drawer>
  );
}
