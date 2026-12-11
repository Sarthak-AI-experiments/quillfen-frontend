"use client";

/**
 * Prepare / edit / issue an offer. One screen: who → role → compensation, three
 * fields to a row; the right rail shows the headline number the candidate will read,
 * what is still missing before Generate works, and the annexure (sample until a real
 * CTC is typed). Generate issues the letter (reference number, PDF); Preview renders
 * the current draft without issuing; Send emails it to the candidate on demand.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Alert, Button, DatePicker, Drawer, Dropdown, Input, InputNumber, Modal, Popconfirm, Segmented, Select, Switch, Tag, Tooltip } from "antd";
import { CommentThread } from "@/components/CommentThread";
import { ApprovalActions, ApprovalTag, useApprovalSettings } from "@/components/offers/ApprovalBar";
import { useDrawer } from "@/store/drawer";
import { L, H, RAIL_H, TermsPicker, AnnexureTable, BigTotal, Checklist, missingText, splitVariables, type Fact } from "@/components/offers/DrawerBits";
import { DownloadOutlined, EyeOutlined, FileDoneOutlined, FileTextOutlined, PlusOutlined, DeleteOutlined, SendOutlined, LinkOutlined, DownOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { api, downloadAuthed, fetchBlob, postBlob, ApiError } from "@/lib/api";
import { useFileViewer } from "@/components/ui/FileViewer";
const DECISION_WORD: Record<string, string> = { proceed: "Move forward", hold: "Second look", reject: "Not now" };
import {
  offersApi, INR_INPUT, DATE_FMT, inr, STATUS_TONE,
  type Offer, type OfferIn, type LegalEntity, type SalaryTemplate, type SalaryComponent, type Annexure, type VariableComponent, type JoiningBonus, type WorkLocation, type AgreementParticulars,
} from "@/lib/offers";

interface CandidateLite { id: string; full_name: string; primary_email: string | null; location?: string | null }
interface ScreenedRow { id: string; candidate_id: string; candidate_name: string | null; candidate_email: string | null; jd_id: string | null; jd_title: string | null; status: string; overall_score: number | null; recommendation: string | null; created_at: string; decision?: { status: string; recommendation: string | null } | null }
type CandSource = "existing" | "new" | "screened";

const CADENCES = [{ value: "monthly", label: "monthly" }, { value: "quarterly", label: "quarterly" }, { value: "half_yearly", label: "half-yearly" }, { value: "annually", label: "annually" }, { value: "on_completion", label: "on completion" }];
const CLAWBACKS = [{ value: 12, label: "12 months" }, { value: 18, label: "18 months" }];
/** Fixed-term hires: the contract is the trial — no probation, one notice period throughout, completion bonus as retention. */
const FIXED_TERM_TERMS = { probation: 0, noticeProb: 60, notice: 60 };
const SCHEDULES = [
  { value: "first_payroll", label: "With the first payroll" }, { value: "split", label: "Split across the first N payrolls" },
  { value: "on_joining", label: "On the joining day" },
];

/** The agreement particulars as the API takes them: trimmed, empty → null, and null overall when nothing is filled in. */
function agreementBody(a: AgreementParticulars): AgreementParticulars | null {
  const t = (v?: string | null) => (v || "").trim() || null;
  const out: AgreementParticulars = { father_name: t(a.father_name), date_of_birth: a.date_of_birth || null, address: t(a.address), phone: t(a.phone),
    onboarding_months: a.onboarding_months || null, lock_in_months: a.lock_in_months || null };
  return Object.values(out).some((v) => v != null) ? out : null;
}

export function OfferDrawer({ offerId, candidateId, jdId: jdPrefill, open, onClose, onChanged }: {
  offerId: string | null; candidateId?: string | null; jdId?: string | null; open: boolean; onClose: () => void; onChanged: () => void;
}) {
  const { message } = App.useApp();
  const viewer = useFileViewer();
  const qc = useQueryClient();
  const isNew = !offerId;

  const { data: entities } = useQuery({ queryKey: ["legal-entities"], queryFn: () => offersApi.entities(), enabled: open });
  const { data: components } = useQuery({ queryKey: ["salary-components"], queryFn: () => offersApi.components(), enabled: open });
  const { data: existing } = useQuery({ queryKey: ["offer", offerId], queryFn: () => offersApi.get(offerId!), enabled: open && !!offerId });

  // form state
  const [candidate, setCandidate] = useState<CandidateLite | null>(null);
  const [candQ, setCandQ] = useState("");
  const [candSource, setCandSource] = useState<CandSource>("new");
  const [newCand, setNewCand] = useState({ full_name: "", email: "", phone: "" });
  const [screenQ, setScreenQ] = useState("");
  const [entityId, setEntityId] = useState<string>("");
  const [templateId, setTemplateId] = useState<string | undefined>();
  const [designation, setDesignation] = useState("");
  const [department, setDepartment] = useState("");
  const [manager, setManager] = useState("");
  const [place, setPlace] = useState("");
  const [workLoc, setWorkLoc] = useState<WorkLocation | null>(null);
  const [empType, setEmpType] = useState<"permanent" | "fixed_term">("permanent");
  const [fixedEnd, setFixedEnd] = useState<Dayjs | null>(null);
  const [joining, setJoining] = useState<Dayjs | null>(null);
  const [validity, setValidity] = useState<Dayjs | null>(null);
  const [probation, setProbation] = useState<number>(6);
  const [noticeProb, setNoticeProb] = useState<number>(30);
  const [notice, setNotice] = useState<number>(90);
  const [deputation, setDeputation] = useState(true);
  const [ctc, setCtc] = useState<number>(0);
  const [epf, setEpf] = useState(true);
  const [variables, setVariables] = useState<VariableComponent[]>([]);
  const [bonusOn, setBonusOn] = useState(false);
  const [bonus, setBonus] = useState<JoiningBonus>({ amount: 0, schedule: "first_payroll", installments: 3, clawback_months: 18 });
  const [jdId, setJdId] = useState<string | undefined>();
  const [note, setNote] = useState("");
  const [agr, setAgr] = useState<AgreementParticulars>({});
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Annexure | null>(null);

  const entity = useMemo(() => (entities || []).find((e) => e.id === entityId), [entities, entityId]);
  const { data: templates } = useQuery({ queryKey: ["salary-templates", entityId], queryFn: () => offersApi.templates(entityId), enabled: open && !!entityId });
  const { data: candCtx } = useQuery({ queryKey: ["offer-cand-ctx", candidate?.id], queryFn: () => offersApi.candidateContext(candidate!.id), enabled: open && !!candidate?.id });
  const { data: candResults } = useQuery({
    queryKey: ["offer-cand-search", candQ],
    queryFn: () => api.post<{ rows?: CandidateLite[] } | CandidateLite[]>("/candidates/list", { q: candQ, limit: 20 }),
    enabled: open && isNew && candQ.trim().length >= 2,
  });
  // AI Screener candidates: completed sessions, latest attempt each, newest first
  const { data: screened } = useQuery({ queryKey: ["offer-screened"], queryFn: () => api.get<ScreenedRow[]>("/screenings?status=completed"), enabled: open && isNew && candSource === "screened" });
  const screenedOptions = useMemo(() => {
    const q = screenQ.trim().toLowerCase();
    return (screened || [])
      .filter((s) => !q || `${s.candidate_name || ""} ${s.candidate_email || ""} ${s.jd_title || ""}`.toLowerCase().includes(q))
      .slice(0, 40)
      .map((s) => {
        const word = s.decision?.recommendation ? DECISION_WORD[s.decision.recommendation] || s.decision.recommendation : s.recommendation ? `AI: ${DECISION_WORD[s.recommendation] || s.recommendation}` : null;
        return { value: s.id, s, label: <span className="flex items-center gap-2"><span className="text-ink">{s.candidate_name || s.candidate_email}</span><span className="text-ink-3 text-[12px] truncate">{s.jd_title || "no requirement"}{s.overall_score != null ? ` · ${Math.round(s.overall_score)}/10` : ""}{word ? ` · ${word}` : ""} · ${dayjs(s.created_at).format("D MMM")}</span></span> };
      });
  }, [screened, screenQ]);
  // an external candidate whose email already exists becomes that record (same rule the server applies)
  const newEmailOk = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(newCand.email.trim());
  const { data: emailMatch } = useQuery({ queryKey: ["offer-cand-email", newCand.email.trim().toLowerCase()],
    queryFn: () => api.post<{ rows?: CandidateLite[] } | CandidateLite[]>("/candidates/list", { q: newCand.email.trim().toLowerCase(), limit: 5 }),
    enabled: open && candSource === "new" && newEmailOk });
  const emailExisting = useMemo(() => {
    const rows = Array.isArray(emailMatch) ? emailMatch : emailMatch?.rows || [];
    return rows.find((c) => (c.primary_email || "").toLowerCase() === newCand.email.trim().toLowerCase()) || null;
  }, [emailMatch, newCand.email]);
  useEffect(() => { if (candSource === "new") setCandidate(emailExisting); }, [emailExisting, candSource]);
  const candOptions = useMemo(() => {
    const rows = Array.isArray(candResults) ? candResults : candResults?.rows || [];
    return rows.map((c) => ({ value: c.id, label: `${c.full_name}${c.primary_email ? ` · ${c.primary_email}` : ""}`, c }));
  }, [candResults]);

  // hydrate from an existing offer / entity defaults
  useEffect(() => {
    if (!open) return;
    if (existing) {
      setCandidate({ id: existing.candidate_id, full_name: existing.candidate_name || "", primary_email: existing.candidate_email });
      setEntityId(existing.entity_id); setTemplateId(existing.template_id || undefined);
      setDesignation(existing.designation); setDepartment(existing.department || ""); setManager(existing.reporting_manager || "");
      setPlace(existing.place_of_posting || ""); setWorkLoc(existing.work_location || null); setEmpType(existing.employment_type); setFixedEnd(existing.fixed_term_end ? dayjs(existing.fixed_term_end) : null);
      setJoining(dayjs(existing.joining_date)); setValidity(dayjs(existing.validity_date));
      setProbation(existing.probation_months); setNoticeProb(existing.notice_probation_days); setNotice(existing.notice_days);
      setDeputation(existing.deputation); setCtc(existing.ctc_annual); setEpf(existing.epf);
      setVariables(existing.variable_components || []); setBonusOn(!!existing.joining_bonus?.amount);
      setBonus(existing.joining_bonus || { amount: 0, schedule: "first_payroll", installments: 3, clawback_months: 18 });
      setJdId(existing.jd_id || undefined); setNote(existing.letter_note || ""); setAgr(existing.agreement || {});
      setHydratedFor(existing.id); setBaseline(null);
    } else if (isNew && entities?.length && !entityId) {
      const first = entities.find((e) => e.offers_enabled) || entities[0];
      setEntityId(first.id);
    }
  }, [open, existing, entities, isNew, entityId]);
  useEffect(() => {
    if (!entity || !isNew) return;
    setProbation(entity.default_probation_months); setNoticeProb(entity.default_notice_probation_days); setNotice(entity.default_notice_days);
    setEpf(entity.epf_registered); setPlace((p) => p || entity.city || "");
    setWorkLoc((w) => w || (entity.work_locations || [])[0] || null);
    setValidity((v) => v || dayjs().add(entity.default_validity_days, "day"));
    setBonus((b) => ({ ...b, clawback_months: entity.default_clawback_months }));
  }, [entity, isNew]);
  useEffect(() => { if (templates?.length && !templateId) setTemplateId((templates.find((t) => t.is_default) || templates[0]).id); }, [templates, templateId]);
  useEffect(() => {
    if (candidateId && isNew && !candidate) {
      api.get<{ id: string; full_name: string; primary_email: string | null }>(`/candidates/${candidateId}`).then((c) => setCandidate(c)).catch(() => {});
      if (jdPrefill) setJdId(jdPrefill);
    }
  }, [candidateId, jdPrefill, isNew, candidate]);
  // live annexure
  // until a real CTC is typed, the panel shows the template at a sample ₹10,00,000 so the structure is visible from the start
  const SAMPLE_CTC = 1000000;
  const sample = !ctc || ctc < 100000;
  useEffect(() => {
    if (!templateId) { setPreview(null); return; }
    const t = setTimeout(() => { offersApi.compute(templateId, sample ? SAMPLE_CTC : ctc, epf).then(setPreview).catch(() => setPreview(null)); }, 350);
    return () => clearTimeout(t);
  }, [templateId, ctc, epf, sample]);

  const readOnly = !!existing && !["draft", "generated"].includes(existing.status);
  const openDrawer = useDrawer((st) => st.openDrawer);
  const [baseline, setBaseline] = useState<string | null>(null);
  const [hydratedFor, setHydratedFor] = useState<string | null>(null);
  const approvalSettings = useApprovalSettings(open);
  const needsApproval = !!approvalSettings?.enabled && !approvalSettings.is_approver && existing?.status === "draft" && existing.approval_status !== "approved";
  // body() also feeds dirty-tracking on every render, so it must never throw on an empty form
  const body = (): OfferIn => ({
    candidate_id: candidate?.id || null,
    new_candidate: !candidate && candSource === "new" ? { full_name: newCand.full_name.trim(), email: newCand.email.trim().toLowerCase(), phone: newCand.phone.trim() || null } : null,
    entity_id: entityId, template_id: templateId || null, jd_id: jdId || null,
    designation: designation.trim(), department: department.trim() || null, reporting_manager: manager.trim() || null,
    place_of_posting: place.trim() || null, work_location: workLoc && (workLoc.kind === "remote" || (workLoc.label && workLoc.address)) ? workLoc : null, employment_type: empType, fixed_term_end: empType === "fixed_term" && fixedEnd ? fixedEnd.format("YYYY-MM-DD") : null,
    joining_date: joining ? joining.format("YYYY-MM-DD") : "", validity_date: validity ? validity.format("YYYY-MM-DD") : null,
    probation_months: probation, notice_probation_days: noticeProb, notice_days: notice, deputation,
    ctc_annual: ctc, epf, variable_components: variables.filter((v) => v.name && v.amount > 0),
    joining_bonus: bonusOn && bonus.amount > 0 ? bonus : null, letter_note: note.trim() || null,
    agreement: agreementBody(agr),
  });
  const bodyJson = JSON.stringify(body());
  // the baseline is the form as loaded; Save/Regenerate stay disabled until something differs
  // the baseline is taken one render AFTER hydration lands (hydratedFor flips in the same batch as the field state),
  // otherwise it would capture the empty form and every issued offer would open "dirty"
  useEffect(() => { if (open && existing && hydratedFor === existing.id && baseline === null) setBaseline(bodyJson); }, [open, existing, hydratedFor, baseline, bodyJson]);
  useEffect(() => { if (!open) { setBaseline(null); setHydratedFor(null); } }, [open]);
  const dirty = !existing || baseline === null || baseline !== bodyJson;
  const candidateOk = !!candidate || (candSource === "new" && newCand.full_name.trim().length > 1 && newEmailOk);
  const valid = candidateOk && !!entityId && designation.trim() && joining && ctc >= 100000 && (empType !== "fixed_term" || fixedEnd);

  async function save(): Promise<Offer | null> {
    if (!valid) { message.warning("Candidate, designation, joining date and a CTC of at least ₹1,00,000 are needed"); return null; }
    setBusy(true);
    try {
      const o = existing ? await offersApi.patch(existing.id, body()) : await offersApi.create(body());
      setBaseline(JSON.stringify(body()));
      qc.invalidateQueries({ queryKey: ["offers"] }); qc.invalidateQueries({ queryKey: ["offer", o.id] });
      onChanged();
      return o;
    } catch (e) {
      const err = e as ApiError;
      const d = err instanceof ApiError && err.detail && typeof err.detail === "object" ? (err.detail as { detail?: { message?: string } }).detail : null;
      message.error(d?.message || err.message);
      return null;
    } finally { setBusy(false); }
  }
  async function previewPdf() {
    try {
      let blob: Blob;
      if (existing) {
        // overlay the form on the saved offer server-side — nothing is stored, an issued letter stays issued
        blob = await postBlob(`/offers/${existing.id}/preview.pdf`, readOnly ? {} : body());
      } else {
        const o = await save(); if (!o) return;
        blob = await fetchBlob(`/offers/${o.id}/preview.pdf`);
      }
      const b = blob;
      viewer.open({ title: `Offer preview · ${existing?.candidate_name || candidate?.full_name || "candidate"}`, filename: "offer-preview.pdf", contentType: "application/pdf", fetchBlob: async () => b, note: existing ? "Draft with your unsaved edits" : undefined });
    } catch (e) { message.error((e as Error).message); }
  }
  async function generate() {
    const o = await save(); if (!o) return;
    setBusy(true);
    try { const g = await offersApi.generate(o.id); message.success(`Issued ${g.ref_no}`); qc.invalidateQueries({ queryKey: ["offers"] }); qc.invalidateQueries({ queryKey: ["offer", o.id] }); onChanged(); }
    catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  function issuedFilename() { return `offer-${(existing?.candidate_name || "candidate").replace(/\s+/g, "-").toLowerCase()}.pdf`; }
  function view() {
    if (!existing?.pdf_s3_key) return;
    viewer.open({ title: `${existing.ref_no || "Offer"} · ${existing.candidate_name || ""}`, filename: issuedFilename(), contentType: "application/pdf",
      fetchBlob: () => fetchBlob(`/offers/${existing.id}/download?inline=true`), download: () => downloadAuthed(`/offers/${existing.id}/download`, issuedFilename()) });
  }
  async function download() {
    if (!existing?.pdf_s3_key) return;
    try { await downloadAuthed(`/offers/${existing.id}/download`, issuedFilename()); }
    catch (e) { message.error((e as Error).message); }
  }
  async function decide(d: "accepted" | "declined" | "withdrawn") {
    if (!existing) return;
    try { await offersApi.decide(existing.id, d); message.success(`Marked ${d}`); qc.invalidateQueries({ queryKey: ["offers"] }); qc.invalidateQueries({ queryKey: ["offer", existing.id] }); onChanged(); }
    catch (e) { message.error((e as Error).message); }
  }
  async function sendToCandidate(kind: "offer" | "reminder") {
    if (!existing) return;
    setBusy(true);
    try { await offersApi.send(existing.id, kind); message.success(kind === "reminder" ? `Reminder sent to ${existing.candidate_email}` : `Offer emailed to ${existing.candidate_email}`); qc.invalidateQueries({ queryKey: ["offers"] }); qc.invalidateQueries({ queryKey: ["offer", existing.id] }); onChanged(); }
    catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  async function copyLink() {
    if (!existing) return;
    try { const { link } = await offersApi.acceptLink(existing.id); await navigator.clipboard.writeText(link); message.success("Candidate link copied"); }
    catch (e) { message.error((e as Error).message); }
  }
  async function requestApproval() {
    const o = await save(); if (!o) return;
    setBusy(true);
    try { await offersApi.requestApproval(o.id); message.success(`Sent to ${(approvalSettings?.approvers || []).join(", ") || "the approver"} for approval`); qc.invalidateQueries({ queryKey: ["offers"] }); qc.invalidateQueries({ queryKey: ["offer", o.id] }); onChanged(); }
    catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  async function decideApproval(d: "approved" | "rejected", note?: string) {
    if (!existing) return;
    setBusy(true);
    try { await offersApi.approve(existing.id, d, note); message.success(d === "approved" ? "Approved — the drafter can generate it now" : "Sent back to the drafter"); qc.invalidateQueries({ queryKey: ["offers"] }); qc.invalidateQueries({ queryKey: ["offer", existing.id] }); onChanged(); }
    catch (e) { message.error((e as Error).message); }
    finally { setBusy(false); }
  }
  async function revise() {
    if (!existing) return;
    try { const n = await offersApi.revise(existing.id); message.success(`Revision v${n.version} drafted`); qc.invalidateQueries({ queryKey: ["offers"] }); onChanged(); onClose(); }
    catch (e) { message.error((e as Error).message); }
  }

  const st = existing ? STATUS_TONE[existing.status] : null;
  const variableComps = (components || []).filter((c) => c.variable && c.active);
  /** Terms follow the employment type; a fixed-term hire also gets a completion bonus row (10% of fixed pay) if the component exists. */
  const applyEmpType = (t: "permanent" | "fixed_term") => {
    setEmpType(t);
    if (readOnly) return;
    if (t === "fixed_term") {
      setProbation(FIXED_TERM_TERMS.probation); setNoticeProb(FIXED_TERM_TERMS.noticeProb); setNotice(FIXED_TERM_TERMS.notice);
      const ccb = variableComps.find((c) => c.code === "contract_completion_bonus");
      if (ccb && !variables.some((v) => v.code === ccb.code)) setVariables([...variables, { name: ccb.name, code: ccb.code, amount: Math.round((ctc * 0.1) / 10000) * 10000, cadence: ccb.default_cadence || "on_completion" }]);
    } else {
      setProbation(entity?.default_probation_months ?? 6); setNoticeProb(entity?.default_notice_probation_days ?? 30); setNotice(entity?.default_notice_days ?? 90);
      setVariables(variables.filter((v) => v.code !== "contract_completion_bonus"));
    }
  };
  const variableTotal = variables.reduce((a, v) => a + (v.amount || 0), 0);
  const liveOffer = candCtx?.offers.find((o) => ["draft", "generated"].includes(o.status) && o.id !== existing?.id);

  const { retTotal, incTotal } = splitVariables(variables);
  const fixedLive = ctc >= 100000 ? ctc + retTotal : 0;
  const facts: Fact[] = [
    { label: "Candidate name and email", ok: candidateOk },
    { label: "Company and salary template", ok: !!entityId && !!templateId },
    { label: "Designation", ok: designation.trim().length > 0 },
    { label: empType === "fixed_term" ? "Date of joining and term end" : "Date of joining", ok: !!joining && (empType !== "fixed_term" || !!fixedEnd) },
    { label: "Fixed CTC of at least ₹1,00,000", ok: ctc >= 100000 },
    ...(workLoc?.kind === "client" ? [{ label: "Client site address", ok: !!(workLoc.address || "").trim() }] : []),
  ];
  const missing = missingText(facts);
  const terms = { probation, noticeProb, notice };
  const setTerms = (t: { probation: number; noticeProb: number; notice: number }) => { setProbation(t.probation); setNoticeProb(t.noticeProb); setNotice(t.notice); };
  const pickCandidate = isNew && !candidateId;

  return (
    <Drawer open={open} onClose={onClose} width="min(1320px, 96vw)" destroyOnHidden
      title={<div className="flex items-center gap-2 whitespace-nowrap min-w-0">{existing ? <><span className="truncate">{existing.ref_no || `Draft v${existing.version}`}</span>{st && <Tag color={st.color} className="!mr-0">{st.label}</Tag>}{existing && <ApprovalTag row={existing} settings={approvalSettings} />}{existing.version > 1 && existing.ref_no && <span className="text-[12px] text-ink-3 font-normal">v{existing.version}</span>}</> : "Prepare offer"}</div>}
      extra={existing ? (
        <div className="flex items-center gap-2">
          <Tooltip title="Preview the letter as it stands"><Button icon={<EyeOutlined />} loading={busy} onClick={previewPdf} /></Tooltip>
          {existing.pdf_s3_key && <Button icon={<EyeOutlined />} onClick={view}>View PDF</Button>}
          {existing.pdf_s3_key && <Tooltip title="Download PDF"><Button icon={<DownloadOutlined />} onClick={download} /></Tooltip>}
          {existing.status === "generated" && <>
            <Popconfirm title={existing.sent_at ? `Resend the offer to ${existing.candidate_email}?` : `Email the offer to ${existing.candidate_email}?`}
              description={existing.sent_at ? "Same letter, same link." : "The letter is attached and the candidate gets a link to accept or decline online."} onConfirm={() => sendToCandidate("offer")} disabled={!existing.candidate_email}>
              <Button type="primary" icon={<SendOutlined />} disabled={!existing.candidate_email}>{existing.sent_at ? "Resend" : "Send to candidate"}</Button></Popconfirm>
            <Dropdown trigger={["click"]} menu={{ items: [
              ...(existing.sent_at ? [{ key: "remind", label: "Send a reminder", onClick: () => Modal.confirm({ title: `Send a reminder to ${existing.candidate_email}?`, content: "A short nudge with the same link; the letter is not attached again.", onOk: () => sendToCandidate("reminder") }) }] : []),
              { key: "link", label: "Copy the candidate's link", onClick: copyLink },
              { type: "divider" as const },
              { key: "accepted", label: "Mark accepted", onClick: () => Modal.confirm({ title: "Mark as accepted?", content: "Use this when the candidate accepted outside the link (signed copy, email).", onOk: () => decide("accepted") }) },
              { key: "declined", label: "Mark declined", onClick: () => Modal.confirm({ title: "Mark as declined?", onOk: () => decide("declined") }) },
              { key: "withdrawn", label: "Withdraw offer", danger: true, onClick: () => Modal.confirm({ title: "Withdraw this offer?", okButtonProps: { danger: true }, okText: "Withdraw", onOk: () => decide("withdrawn") }) },
            ] }}><Button icon={<LinkOutlined />}>Respond <DownOutlined className="text-[10px]" /></Button></Dropdown>
          </>}
          {existing.status === "accepted" && <Button icon={<FileTextOutlined />} onClick={() => { window.location.href = `/admin/letters?kind=appointment&from_offer=${existing.id}`; }}>Appointment letter</Button>}
          {["generated", "declined", "expired"].includes(existing.status) && <Popconfirm title="Create a revision?" description="A new draft (v+1) copied from this one; this letter stays on file." onConfirm={revise}><Button>Revise</Button></Popconfirm>}
        </div>
      ) : (
        <Tooltip title={valid ? "Preview the letter — saves the draft first" : "Preview needs the missing facts first"}><Button icon={<EyeOutlined />} loading={busy} disabled={!valid} onClick={previewPdf} /></Tooltip>
      )}
      footer={!readOnly && (
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-ink-3">{existing?.status === "generated" ? (dirty ? "Saving these changes moves the issued letter back to draft until you regenerate it." : "Issued. Change anything to revise it, or use Send to email the candidate.") : (missing ?? "Everything needed is here. Generate issues the letter with its reference number and PDF.")}</span>
          <span className="flex-1" />
          <Button onClick={onClose}>Close</Button>
          {existing?.status === "generated" ? (
            <Popconfirm title="Move this issued offer back to draft?" description={`${existing.ref_no} keeps its number; the letter is re-issued when you regenerate.`} okText="Save changes" onConfirm={() => save().then((o) => o && message.success("Saved — back in draft"))}>
              <Button loading={busy} disabled={!valid || !dirty}>Save changes</Button></Popconfirm>
          ) : <Button loading={busy} disabled={!valid || !dirty} onClick={() => save().then((o) => o && message.success(existing ? "Changes saved" : "Draft saved"))}>{existing ? "Save changes" : "Save draft"}</Button>}
          {existing && <ApprovalActions row={existing} settings={approvalSettings} busy={busy} canSend={!!valid} onRequest={requestApproval} onDecide={decideApproval} />}
          {!(needsApproval) && <Button type="primary" icon={<FileDoneOutlined />} loading={busy} disabled={!valid || !!preview?.warnings.length || (existing?.status === "generated" && !dirty)} onClick={generate}>{existing?.status === "generated" ? "Regenerate" : "Generate letter"}</Button>}
          {!existing && approvalSettings?.enabled && !approvalSettings.is_approver && <span className="text-[12px] text-ink-3">Save the draft, then send it for approval.</span>}
        </div>
      )}>
      <div className="grid grid-cols-[1fr_380px] gap-8">
        <div className="space-y-7">
          {/* 1 · who */}
          <section>
            <H n={1}>Who</H>
            {pickCandidate && <Segmented size="small" className="mb-2.5" value={candSource} onChange={(v) => { setCandSource(v as CandSource); setCandidate(null); setJdId(undefined); }}
              options={[{ label: "New — name & email", value: "new" }, { label: "In the CRM", value: "existing" }, { label: "From AI Screener", value: "screened" }]} />}
            {!pickCandidate ? (
              <div><L>Candidate</L><div className="flex items-center gap-2"><Input value={candidate ? `${candidate.full_name}${candidate.primary_email ? ` · ${candidate.primary_email}` : ""}` : ""} disabled />{candidate && <Button onClick={() => openDrawer("candidate", candidate.id)}>Open record</Button>}</div></div>
            ) : candSource === "existing" ? (
              <div><L>Candidate</L><Select showSearch className="!w-full" placeholder="Type a name or email…" filterOption={false} onSearch={setCandQ} value={candidate?.id}
                options={candOptions} onChange={(_v, opt) => { const o = opt as { c: CandidateLite }; setCandidate(o.c); }} notFoundContent={candQ.length < 2 ? "Type at least 2 characters" : "No candidates"} /></div>
            ) : candSource === "new" ? (
              <div className="grid grid-cols-3 gap-3">
                <div><L>Full name</L><Input value={newCand.full_name} onChange={(e) => setNewCand({ ...newCand, full_name: e.target.value })} placeholder="Full name" /></div>
                <div><L>Email</L><Input value={newCand.email} onChange={(e) => setNewCand({ ...newCand, email: e.target.value })} placeholder="name@example.com" type="email" /></div>
                <div><L hint="optional">Phone</L><Input value={newCand.phone} onChange={(e) => setNewCand({ ...newCand, phone: e.target.value })} placeholder="+91" /></div>
                {emailExisting && <div className="col-span-3 text-[12px] text-ink-2">Already in the CRM as <span className="text-ink">{emailExisting.full_name}</span> — the offer goes on that record.</div>}
              </div>
            ) : (
              <div><L>Completed AI screening</L><Select showSearch className="!w-full" placeholder="Search completed AI screenings by name, email or role…" filterOption={false} onSearch={setScreenQ} value={undefined}
                options={screenedOptions} loading={!screened} notFoundContent={screened ? "No completed screenings match" : "Loading…"}
                onChange={(_v, opt) => { const { s } = opt as { s: ScreenedRow }; setCandidate({ id: s.candidate_id, full_name: s.candidate_name || s.candidate_email || "Candidate", primary_email: s.candidate_email }); if (s.jd_id) setJdId(s.jd_id); if (s.jd_title && !designation) setDesignation(s.jd_title); }} />
                {candidate && <div className="text-[12px] text-ink-2 mt-1">Preparing for <span className="text-ink">{candidate.full_name}</span>{candidate.primary_email ? ` · ${candidate.primary_email}` : ""}</div>}</div>
            )}
            {liveOffer && <Alert type="warning" showIcon className="!mt-2 !py-1" message={`This candidate already has a ${liveOffer.status} offer (${liveOffer.ref_no || "draft"}) — withdraw or revise it before issuing another.`} />}
            {candCtx && candCtx.requirements.length > 0 && (
              <div className="mt-3 grid grid-cols-3 gap-3"><div className="col-span-2"><L hint="prefills the role">Selected on requirement</L>
                <Select allowClear className="!w-full" value={jdId} placeholder="No requirement" onChange={(v) => { setJdId(v); const r = candCtx.requirements.find((x) => x.jd_id === v); if (r && !designation) setDesignation(r.title); }}
                  options={candCtx.requirements.map((r) => ({ value: r.jd_id, label: `${r.code} — ${r.title} (${r.status.replace(/_/g, " ")})` }))} disabled={readOnly} />
              </div></div>
            )}
          </section>

          {/* 2 · role */}
          <section>
            <H n={2}>Role</H>
            <div className="grid grid-cols-3 gap-3">
              <div><L>Company</L><Select className="!w-full" value={entityId} onChange={(v) => { setEntityId(v); setTemplateId(undefined); }} disabled={readOnly || !!existing}
                options={(entities || []).map((e) => ({ value: e.id, label: e.legal_name, disabled: !e.offers_enabled }))} /></div>
              <div><L>Designation</L><Input value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Software Engineer - 1" disabled={readOnly} /></div>
              <div><L hint="optional">Department</L><Input value={department} onChange={(e) => setDepartment(e.target.value)} disabled={readOnly} /></div>
              <div><L hint="optional">Reporting manager</L><Input value={manager} onChange={(e) => setManager(e.target.value)} disabled={readOnly} /></div>
              <div><L hint="printed in the letter">Place of work</L><Select className="!w-full" value={workLoc ? (workLoc.kind === "office" ? workLoc.label : workLoc.kind) : undefined} disabled={readOnly}
                onChange={(v) => {
                  const office = (entity?.work_locations || []).find((w) => w.label === v);
                  setWorkLoc(office ? office : v === "remote" ? { label: "Remote", address: null, kind: "remote" } : { label: "Client site", address: workLoc?.kind === "client" ? workLoc.address : "", kind: "client" });
                }}
                options={[...(entity?.work_locations || []).filter((w) => w.kind === "office").map((w) => ({ value: w.label, label: w.label })), { value: "client", label: "Client site" }, { value: "remote", label: "Remote" }]} /></div>
              <div><L>Employment</L><Segmented block value={empType} onChange={(v) => applyEmpType(v as "permanent" | "fixed_term")} options={[{ label: "Permanent", value: "permanent" }, { label: "Fixed term", value: "fixed_term" }]} disabled={readOnly} /></div>
              {workLoc?.kind === "client" && <div className="col-span-3"><L hint="client name and full address, printed in the letter">Client site</L><Input value={workLoc.address || ""} onChange={(e) => setWorkLoc({ ...workLoc, address: e.target.value })} placeholder="Initrode Retail, 4th Floor, Tower B, Sector 62, Noida 201301" disabled={readOnly} /></div>}
              <div><L>Date of joining</L><DatePicker className="!w-full" value={joining} onChange={setJoining} format={DATE_FMT} disabled={readOnly} /></div>
              {empType === "fixed_term" && <div><L>Term ends</L><DatePicker className="!w-full" value={fixedEnd} onChange={setFixedEnd} format={DATE_FMT} disabled={readOnly} /></div>}
              <div><L hint="lapses after">Offer valid until</L><DatePicker className="!w-full" value={validity} onChange={setValidity} format={DATE_FMT} disabled={readOnly} /></div>
              <TermsPicker value={terms} onChange={setTerms} disabled={readOnly} empType={empType} />
            </div>
          </section>

          {/* 3 · compensation */}
          <section>
            <H n={3}>Compensation</H>
            <div className="grid grid-cols-[1.2fr_1fr_0.9fr_0.9fr] gap-3 items-start">
              <div><L hint="annual">Fixed CTC</L><InputNumber className="!w-full" value={ctc || undefined} min={0} step={50000} onChange={(v) => setCtc(v || 0)} addonBefore="₹" {...INR_INPUT} disabled={readOnly} /></div>
              <div><L>Salary template</L><Select className="!w-full" value={templateId} onChange={setTemplateId} disabled={readOnly} options={(templates || []).map((t) => ({ value: t.id, label: `${t.name}${t.is_default ? " (default)" : ""}` }))} /></div>
              <div><L>EPF</L><Tooltip title={entity?.epf_registered ? "On: employer PF at 12% of Basic capped at ₹15,000/month sits inside the CTC and the letter says PF applies. Off: the letter says the position is not covered — use only where the person opts out." : "This entity is not registered with the EPFO — the letter says the position is not covered."}>
                <div className="flex items-center gap-2 h-8"><Switch size="small" checked={epf} onChange={setEpf} disabled={readOnly || !entity?.epf_registered} /><span className="text-[12px] text-ink-3 truncate">{epf ? "employer share inside CTC" : "not covered"}</span></div></Tooltip></div>
              <div><L>Joining bonus</L><div className="flex items-center gap-2 h-8"><Switch size="small" checked={bonusOn} onChange={setBonusOn} disabled={readOnly} /><span className="text-[12px] text-ink-3 truncate">{bonusOn ? (bonus.amount ? inr(bonus.amount) : "amount below") : "none"}</span></div></div>
            </div>
            {bonusOn && (
              <div className="mt-3 grid grid-cols-[150px_1fr_110px_1fr] gap-2 items-end rounded-lg border border-line bg-surface-2/40 p-3">
                <div><div className="text-[11.5px] text-ink-3 mb-1">Joining bonus</div><InputNumber className="!w-full" value={bonus.amount} min={0} step={10000} addonBefore="₹" {...INR_INPUT} onChange={(n) => setBonus({ ...bonus, amount: n || 0 })} disabled={readOnly} /></div>
                <div><div className="text-[11.5px] text-ink-3 mb-1">Paid</div><Select className="!w-full" value={bonus.schedule} options={SCHEDULES} onChange={(s) => setBonus({ ...bonus, schedule: s })} disabled={readOnly} /></div>
                <div><div className="text-[11.5px] text-ink-3 mb-1">Payrolls</div><InputNumber className="!w-full" value={bonus.installments || 1} min={1} max={6} disabled={readOnly || bonus.schedule !== "split"} onChange={(n) => setBonus({ ...bonus, installments: n || 1 })} /></div>
                {retTotal > 0
                  ? <div><div className="text-[11.5px] text-ink-3 mb-1">Repayable if leaving within</div><div className="text-[12.5px] text-ink-2 pt-1.5">the Retention Bonus period ({variables.find((v) => v.code === "retention_bonus")?.retention_months || 18} months)</div></div>
                  : <div><div className="text-[11.5px] text-ink-3 mb-1">Repayable in full if leaving within</div><Select className="!w-full" value={bonus.clawback_months ?? 18} options={CLAWBACKS} onChange={(n) => setBonus({ ...bonus, clawback_months: n })} disabled={readOnly} /></div>}
              </div>
            )}
            <div className="mt-4">
              <L hint="counted in Total CTC">Variable pay</L>
              <div className="space-y-2">
                {variables.map((v, i) => (
                  <div key={i} className="grid grid-cols-[1fr_190px_150px_auto] gap-2 items-start">
                    <Select value={v.name} onChange={(name) => { const c = variableComps.find((c) => c.name === name); setVariables(variables.map((x, k) => k === i ? { ...x, name, code: c?.code || null, cadence: c?.default_cadence || x.cadence || "annually", retention_months: c?.letter_text?.includes("{months}") ? (x.retention_months || 18) : null } : x)); }}
                      options={variableComps.map((c) => ({ value: c.name, label: c.name }))} disabled={readOnly} />
                    {/* annual "up to" figure — HR once typed a monthly amount here (2026-10-14), so the unit is on the box and the monthly equivalent under it */}
                    <div>
                      <InputNumber className="!w-full" value={v.amount} min={0} step={10000} addonBefore="₹" addonAfter="/ year" {...INR_INPUT} onChange={(n) => setVariables(variables.map((x, k) => k === i ? { ...x, amount: n || 0 } : x))} disabled={readOnly} />
                      {v.amount > 0 && (v.cadence || "annually") === "monthly" && <div className="text-[11px] text-ink-3 mt-0.5">= {inr(Math.round(v.amount / 12))} a month</div>}
                    </div>
                    {variableComps.find((c) => c.code === v.code)?.letter_text?.includes("{months}")
                      ? <Select value={v.retention_months || 18} options={[{ value: 12, label: "12 months" }, { value: 15, label: "15 months" }, { value: 18, label: "18 months" }]} onChange={(m) => setVariables(variables.map((x, k) => k === i ? { ...x, retention_months: m } : x))} disabled={readOnly} />
                      : <Select value={v.cadence || "annually"} options={CADENCES} onChange={(c) => setVariables(variables.map((x, k) => k === i ? { ...x, cadence: c } : x))} disabled={readOnly} />}
                    <Button type="text" danger icon={<DeleteOutlined />} onClick={() => setVariables(variables.filter((_, k) => k !== i))} disabled={readOnly} />
                  </div>
                ))}
                <div className="flex items-center gap-3">
                  {!readOnly && variableComps.length > 0 && (
                    <Button size="small" icon={<PlusOutlined />} onClick={() => setVariables([...variables, { name: variableComps[0].name, code: variableComps[0].code, amount: 0, cadence: variableComps[0].default_cadence || "annually", retention_months: variableComps[0].letter_text?.includes("{months}") ? 18 : null }])}>Add component</Button>
                  )}
                  <span className="text-[12px] text-ink-3">Retention Bonus prints as fixed monthly pay; incentives as “up to”.</span>
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2 text-[13px]"><Switch size="small" checked={deputation} onChange={setDeputation} disabled={readOnly} /><span className="text-ink">Deputation clause</span><span className="text-ink-3">· may be deputed to client premises or projects</span></div>
            <div className="mt-3"><L hint="one extra sentence in the letter, optional">Note</L><Input.TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} disabled={readOnly} /></div>
          </section>
        </div>

        <aside className="border border-line rounded-xl bg-surface-2/40 p-4 self-start sticky top-0">
          {existing && (existing.sent_at || existing.response) && (
            <div className="mb-4 rounded-lg border border-line bg-surface p-3 text-[12.5px] space-y-1">
              <div className="text-[12px] uppercase tracking-wider font-semibold text-ink-3 mb-1">Candidate</div>
              {existing.sent_at && <div className="text-ink">Sent {dayjs(existing.sent_at).format("D MMM, HH:mm")} to {existing.sent_to}{existing.opened_at ? <span className="text-ink-2"> · opened {dayjs(existing.opened_at).format("D MMM, HH:mm")}</span> : <span className="text-ink-3"> · not opened yet</span>}</div>}
              {existing.last_reminder_at && <div className="text-ink-2">Reminded {dayjs(existing.last_reminder_at).format("D MMM, HH:mm")}</div>}
              {existing.response ? (
                <div className={existing.response.decision === "accepted" ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}>
                  {existing.response.decision === "accepted" ? "Accepted online" : "Declined online"} {dayjs(existing.response.at).format("D MMM, HH:mm")}{existing.response.typed_name ? ` as “${existing.response.typed_name}”` : ""}
                  <span className="text-ink-3"> · via the emailed link{existing.response.ip ? ` · ${existing.response.ip}` : ""}</span>
                  {existing.decision_note && <div className="text-ink-2 mt-0.5">“{existing.decision_note}”</div>}
                </div>
              ) : existing.status === "generated" && existing.sent_at ? <div className="text-ink-2">Awaiting response · link works until {dayjs(existing.validity_date).format("D MMM")}</div> : null}
            </div>
          )}
          <RAIL_H>Offer summary</RAIL_H>
          <BigTotal fixed={fixedLive} variable={incTotal} empty="Enter the fixed CTC to see the headline number" />
          {!readOnly && <Checklist facts={facts} />}
          <RAIL_H right={<span className={`text-[11px] rounded-full px-2 py-0.5 ${sample ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"}`}>{sample ? `sample at ${inr(SAMPLE_CTC)}` : "live"}</span>}>Annexure B</RAIL_H>
          {!preview ? <div className="text-[12.5px] text-ink-3">Pick a salary template to see the table.</div> : (
            <AnnexureTable annexure={preview} variables={variables} foot={<>
              <div className="text-[11.5px] text-ink-3 mt-2">Gross {inr(preview.gross_monthly)}/month{preview.deductions.length ? ` · ${preview.deductions.map((d) => d.name).join(", ")} ${inr(preview.employee_deductions_monthly)} (own share, monthly)` : ""}</div>
              {bonusOn && bonus.amount > 0 && <div className="text-[11.5px] text-ink-2">+ joining bonus {inr(bonus.amount)}{bonus.schedule === "split" ? ` in ${bonus.installments} payrolls` : ""}, repayable within {retTotal > 0 ? `the retention period` : `${bonus.clawback_months} months`}</div>}
              {preview.warnings.map((w) => <Alert key={w} type="error" showIcon className="!mt-2 !py-1" message={w} />)}
            </>} />
          )}
          {existing && (
            <div className="mt-4 border-t border-line pt-3">
              <RAIL_H>Activity</RAIL_H>
              <ol className="space-y-1 text-[12px]">
                {([
                  [existing.created_at, `Prepared${existing.created_by_name ? ` by ${existing.created_by_name}` : ""}`],
                  [existing.generated_at, `Issued as ${existing.ref_no || "—"}`],
                  [existing.sent_at, `Sent to ${existing.sent_to || "candidate"}`],
                  [existing.opened_at, "Opened by the candidate"],
                  [existing.last_reminder_at, "Reminder sent"],
                  [existing.response?.at || null, existing.response ? `${existing.response.decision === "accepted" ? "Accepted" : "Declined"} online${existing.response.typed_name ? ` as “${existing.response.typed_name}”` : ""}` : ""],
                  [!existing.response && existing.decided_at ? existing.decided_at : null, existing.status === "expired" ? "Lapsed" : `Marked ${existing.status}${existing.decision_note ? ` — ${existing.decision_note}` : ""}`],
                ] as [string | null, string][]).filter(([t]) => !!t).sort((a, b) => dayjs(a[0]!).valueOf() - dayjs(b[0]!).valueOf()).map(([t, label], i) => (
                  <li key={i} className="flex gap-2"><span className="text-ink-3 tabular-nums shrink-0 w-[92px]">{dayjs(t!).format("D MMM, HH:mm")}</span><span className="text-ink-2">{label}</span></li>
                ))}
              </ol>
              {existing.appointment_letter && <div className="mt-2 text-[12px]"><a className="text-indigo-600 dark:text-indigo-400 hover:underline" href={`/admin/letters?id=${existing.appointment_letter.id}`}>Appointment letter {existing.appointment_letter.ref_no || "(draft)"}</a></div>}
            </div>
          )}
          {entity && <div className="text-[11.5px] text-ink-3 mt-4 border-t border-line pt-2">Take-home is HR’s conversation, not printed. Letterhead: {entity.short_name} · {entity.signatory_title || "Authorised Signatory"} {entity.signatory_name}.</div>}
        </aside>
      </div>
      {existing && (
        <section className="mt-8 border-t border-line pt-5">
          <H>Comments</H>
          <CommentThread entityType="offer" entityId={existing.id} />
        </section>
      )}
    </Drawer>
  );
}
