/** Candidate helpers — resume upload that persists as the candidate's document. */
import { api } from "./api";
import type { Candidate } from "./types";

interface RegisteredDoc { id: string; name: string }

/**
 * Upload a resume for a candidate: presign → PUT to S3 → register as a
 * `candidate` document → set the candidate's resume_document_id so it's the
 * canonical resume. Returns the document.
 */
export async function uploadCandidateResume(candidateId: string, file: File): Promise<RegisteredDoc> {
  const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
    "/documents/presign",
    { entity_type: "candidate", entity_id: candidateId, filename: file.name, content_type: file.type },
  );
  const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
  if (!r.ok) throw new Error("Upload to storage failed");
  const doc = await api.post<RegisteredDoc>("/documents", {
    entity_type: "candidate", entity_id: candidateId,
    name: file.name, s3_key: presign.s3_key, content_type: file.type, size_bytes: file.size,
  });
  await api.patch<Candidate>(`/candidates/${candidateId}`, { resume_document_id: doc.id });
  return doc;
}

export async function downloadDocument(docId: string): Promise<void> {
  // Open the tab synchronously on the click, then point it at the signed URL:
  // a `window.open` after an await is a popup to most blockers and gets eaten.
  const tab = window.open("", "_blank", "noopener");
  try {
    const { url } = await api.get<{ url: string }>(`/documents/${docId}/download`);
    if (tab) tab.location.href = url; else window.open(url, "_blank", "noopener");
  } catch (e) {
    tab?.close();
    throw e;
  }
}
