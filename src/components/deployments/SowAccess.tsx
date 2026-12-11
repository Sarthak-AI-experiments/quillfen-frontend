"use client";
/** Confidential SOWs (2026-09-22): only allow-listed people see the button; the first open in a session asks
 *  for a one-time code emailed to them, then downloads work for the unlock window. The unlock token lives in
 *  sessionStorage so a new tab asks again. */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { App, Button, Input, Modal, Tooltip } from "antd";
import { LockOutlined, EyeOutlined } from "@ant-design/icons";
import { api, downloadAuthed } from "@/lib/api";
import { useFileViewer } from "@/components/ui/FileViewer";

const KEY = "app.sow_unlock";
function stored(): { token: string; exp: number } | null {
  try { const v = JSON.parse(sessionStorage.getItem(KEY) || "null"); return v && v.exp > Date.now() ? v : null; } catch { return null; }
}

export function useSowAccess() {
  const q = useQuery({ queryKey: ["sow-access-me"], queryFn: () => api.get<{ allowed: boolean; unlock_minutes: number }>("/deployments/sow-access/me"), staleTime: 5 * 60_000 });
  return { allowed: !!q.data?.allowed, minutes: q.data?.unlock_minutes ?? 30 };
}

export function SowDownloadButton({ deploymentId, filename, label = "SOW" }: { deploymentId: string; filename: string; label?: string }) {
  const { message } = App.useApp();
  const viewer = useFileViewer();
  const { allowed, minutes } = useSowAccess();
  const [open, setOpen] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!open) { setSentTo(null); setCode(""); setErr(null); } }, [open]);
  if (!allowed) return null;

  async function download(token: string) {
    // opens in the in-app viewer; Download inside it fetches the attachment variant of the same gated route
    try {
      const r = await api.get<{ url: string; filename: string }>(`/deployments/${deploymentId}/sow/download?unlock=${encodeURIComponent(token)}&inline=true`);
      viewer.open({ title: r.filename || filename, filename: r.filename || filename, url: r.url, confidential: true, note: "Confidential · every open is logged",
        download: () => downloadAuthed(`/deployments/${deploymentId}/sow/download?unlock=${encodeURIComponent(token)}`, r.filename || filename) });
    } catch (e) { const m = (e as Error).message || ""; if (/423|access code/i.test(m)) { sessionStorage.removeItem(KEY); setOpen(true); } else message.error(m); }
  }
  async function start() { const s = stored(); if (s) return download(s.token); setOpen(true); }
  async function sendCode() {
    setBusy(true); setErr(null);
    try { const r = await api.post<{ sent_to: string }>("/deployments/sow-access/send-code", { deployment_id: deploymentId }); setSentTo(r.sent_to); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function unlock() {
    setBusy(true); setErr(null);
    try {
      const r = await api.post<{ token: string; expires_at: string }>("/deployments/sow-access/unlock", { code: code.trim(), deployment_id: deploymentId });
      sessionStorage.setItem(KEY, JSON.stringify({ token: r.token, exp: new Date(r.expires_at).getTime() }));
      setOpen(false); message.success(`SOWs unlocked for ${minutes} minutes`); await download(r.token);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <>
      <Tooltip title={stored() ? "Confidential — unlocked for this session" : "Confidential — an access code is emailed to you first"}>
        <Button size="small" icon={stored() ? <EyeOutlined /> : <LockOutlined />} onClick={start}>{label}</Button>
      </Tooltip>
      <Modal open={open} onCancel={() => setOpen(false)} footer={null} title={<span className="flex items-center gap-2"><LockOutlined /> Confidential document</span>} width={440} destroyOnHidden>
        <p className="text-[13px] text-ink-2 mt-1">Client SOWs are limited to the resource-management team. To open one, confirm it is you with a code sent to your email. The unlock lasts {minutes} minutes and every open is logged.</p>
        {!sentTo ? (
          <div className="mt-4 flex items-center gap-3">
            <Button type="primary" loading={busy} onClick={sendCode}>Email me a code</Button>
            <span className="text-[12px] text-ink-3">6 digits, valid 10 minutes</span>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="text-[12.5px] text-ink-2">Code sent to <b className="text-ink">{sentTo}</b>. <button type="button" className="underline text-ink-3" disabled={busy} onClick={sendCode}>Send again</button></div>
            <div className="flex gap-2">
              <Input className="!w-[170px] !text-[18px] !tracking-[0.3em] font-mono" inputMode="numeric" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} onPressEnter={() => code.length === 6 && unlock()} placeholder="••••••" />
              <Button type="primary" loading={busy} disabled={code.length !== 6} onClick={unlock}>Unlock and open</Button>
            </div>
          </div>
        )}
        {err && <div className="mt-3 text-[12.5px] text-rose-600 dark:text-rose-400">{err}</div>}
      </Modal>
    </>
  );
}
