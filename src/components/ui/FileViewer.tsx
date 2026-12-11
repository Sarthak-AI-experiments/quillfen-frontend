"use client";
/** The in-app file viewer (2026-09-22). One drawer for every document in the app — SOWs, filed documents,
 *  vendor agreements, comment and email attachments, offer and appointment letters. The file renders in
 *  place (PDFs and images natively; Word/Excel through Office's viewer when the link is public, else a
 *  download prompt); Download and Open-in-tab stay one click away for anyone who still wants the file.
 *
 *  Two ways to feed it: a URL (a presigned S3 link served inline) or a fetcher that returns a Blob
 *  (authenticated API routes that stream the PDF). Both end up as an <iframe> src. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Button, Drawer, Tooltip } from "antd";
import { DownloadOutlined, ExportOutlined, LockOutlined } from "@ant-design/icons";
import { Loading } from "@/components/ui/Loading";

export interface FileToView {
  /** Shown in the header */
  title: string;
  /** Filename used for Download */
  filename: string;
  /** Presigned URL (inline) — or leave undefined and pass `fetchBlob` */
  url?: string;
  /** Authenticated fetch that resolves to the file bytes */
  fetchBlob?: () => Promise<Blob>;
  contentType?: string | null;
  /** Small caption under the title, e.g. "Confidential · every open is logged" */
  note?: string;
  confidential?: boolean;
  /** Download from a separate authenticated route (when the view URL is inline-only) */
  download?: () => Promise<unknown> | void;
}

const Ctx = createContext<{ open: (f: FileToView) => void }>({ open: () => {} });
export const useFileViewer = () => useContext(Ctx);

const OFFICE = /\.(docx?|xlsx?|pptx?)$/i;
const IMAGE = /^image\//;

export function FileViewerProvider({ children }: { children: React.ReactNode }) {
  const [file, setFile] = useState<FileToView | null>(null);
  const open = useCallback((f: FileToView) => setFile(f), []);
  const value = useMemo(() => ({ open }), [open]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <FileViewerDrawer file={file} onClose={() => setFile(null)} />
    </Ctx.Provider>
  );
}

function FileViewerDrawer({ file, onClose }: { file: FileToView | null; onClose: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const isOffice = !!file && OFFICE.test(file.filename) && !(file.contentType || "").includes("pdf");
  const isImage = !!file && (IMAGE.test(file.contentType || "") || /\.(png|jpe?g|gif|webp)$/i.test(file.filename));

  useEffect(() => {
    let cancelled = false; setSrc(null); setError(null);
    if (!file) return;
    if (file.url) {
      // Office files: the public viewer needs a URL it can fetch — presigned links qualify
      setSrc(isOffice ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(file.url)}` : file.url);
      return;
    }
    if (file.fetchBlob) {
      setLoading(true);
      file.fetchBlob().then((b) => { if (cancelled) return; const u = URL.createObjectURL(b); setBlobUrl(u); setSrc(u); })
        .catch((e) => !cancelled && setError((e as Error).message || "Could not load the file"))
        .finally(() => !cancelled && setLoading(false));
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);
  useEffect(() => () => { if (blobUrl) URL.revokeObjectURL(blobUrl); }, [blobUrl]);

  async function download() {
    if (!file) return;
    if (file.download) { await file.download(); return; }
    const href = blobUrl || file.url; if (!href) return;
    const a = document.createElement("a"); a.href = href; a.download = file.filename; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
  }
  function openTab() { const href = blobUrl || file?.url; if (href) window.open(href, "_blank", "noopener"); }

  return (
    <Drawer open={!!file} onClose={onClose} width="min(1100px, 96vw)" destroyOnHidden
      styles={{ body: { padding: 0, display: "flex", flexDirection: "column" } }}
      title={file && (
        <div className="flex items-center gap-2 min-w-0">
          {file.confidential && <LockOutlined className="text-amber-600 dark:text-amber-400" />}
          <span className="truncate">{file.title}</span>
          {file.note && <span className="text-[12px] font-normal text-ink-3 truncate">· {file.note}</span>}
        </div>
      )}
      extra={file && (
        <div className="flex items-center gap-2">
          <Tooltip title="Open in a new tab"><Button icon={<ExportOutlined />} onClick={openTab} disabled={!src && !blobUrl} /></Tooltip>
          <Button icon={<DownloadOutlined />} onClick={download}>Download</Button>
        </div>
      )}>
      {loading && <Loading label="Loading the file…" />}
      {error && <div className="p-6 text-[13px] text-rose-600 dark:text-rose-400">{error}</div>}
      {src && !loading && (isImage
        ? <div className="flex-1 overflow-auto p-4 bg-surface-2 grid place-items-start"><img src={src} alt={file?.filename} className="max-w-full h-auto rounded border border-line bg-surface" /></div>
        : <iframe title={file?.title} src={src} className="flex-1 w-full border-0 bg-surface" style={{ minHeight: "calc(100vh - 56px)" }} />)}
    </Drawer>
  );
}
