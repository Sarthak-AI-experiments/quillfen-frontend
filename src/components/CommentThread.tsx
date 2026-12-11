"use client";

import { useState } from "react";
import { App, Avatar, Button, Empty, Input, Popconfirm, Select, Tag, Tooltip, Upload } from "antd";
import { DeleteOutlined, EditOutlined, PaperClipOutlined, UserOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import type { Me, UserRow } from "@/lib/types";
import { Loading, useFileViewer } from "@/components/ui";

interface CommentAttachment {
  id: string;
  name: string;
  content_type?: string | null;
  size_bytes?: number | null;
}

type CommentKind = "note" | "question" | "feedback";

interface Comment {
  id: string;
  entity_type: string;
  entity_id: string;
  author_id: string | null;
  body: string;
  kind?: CommentKind;
  subject_candidate_id?: string | null;
  subject_candidate_name?: string | null;
  attachments?: CommentAttachment[];
  created_at: string;
  updated_at: string;
}

const KIND_META: Record<CommentKind, { label: string; color: string }> = {
  note: { label: "Note", color: "default" },
  question: { label: "Question", color: "blue" },
  feedback: { label: "Feedback", color: "gold" },
};

interface CommentListResponse {
  rows: Comment[];
  total: number;
}

/** Any entity that supports comment threads (server-side ENTITY_TYPES). */
type ThreadEntity = "lead" | "task" | "interview" | "jd" | "screening" | "offer" | "letter";

/** A candidate/profile a post can be scoped to (JD discussions). */
export interface CommentSubject {
  id: string;
  name: string;
}

interface Props {
  entityType: ThreadEntity;
  entityId: string;
  /** Candidates available to tag a post to. When non-empty, shows the
   * "For" picker on the composer and a filter above the thread. */
  subjects?: CommentSubject[];
}

export function CommentThread({ entityType, entityId, subjects }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const hasSubjects = !!subjects && subjects.length > 0;
  const subjectOptions = (subjects || []).map((s) => ({ value: s.id, label: s.name }));
  // The thread filter ("Show: …"); undefined = all posts.
  const [filterSubject, setFilterSubject] = useState<string | undefined>();
  const baseKey = ["comments", entityType, entityId];
  const queryKey = [...baseKey, filterSubject ?? "all"];

  const { data: me } = useQuery({
    queryKey: ["me"], queryFn: () => api.get<Me>("/auth/me"),
  });
  const { data: users } = useQuery({
    queryKey: ["users"], queryFn: () => api.get<UserRow[]>("/users"),
  });
  const usersById = new Map((users || []).map((u) => [u.id, u]));

  const { data, isLoading } = useQuery({
    queryKey,
    queryFn: () => api.get<CommentListResponse>(
      `/comments/${entityType}/${entityId}${filterSubject ? `?subject_candidate_id=${filterSubject}` : ""}`,
    ),
  });

  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [kind, setKind] = useState<CommentKind>("note");
  const [subjectId, setSubjectId] = useState<string | undefined>();
  const [posting, setPosting] = useState(false);

  async function uploadToComment(file: File, commentId: string) {
    const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
      "/documents/presign",
      { entity_type: entityType, entity_id: entityId, filename: file.name, content_type: file.type },
    );
    const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
    if (!r.ok) throw new Error("Upload to storage failed");
    await api.post("/documents", {
      entity_type: entityType, entity_id: entityId, comment_id: commentId,
      name: file.name, s3_key: presign.s3_key, content_type: file.type, size_bytes: file.size,
    });
  }

  async function post() {
    const text = body.trim();
    if ((!text && files.length === 0) || posting) return;
    setPosting(true);
    try {
      const c = await api.post<Comment>(`/comments/${entityType}/${entityId}`, {
        body: text || (files.length ? "(attachment)" : ""),
        kind,
        subject_candidate_id: subjectId || undefined,
      });
      for (const f of files) {
        try { await uploadToComment(f, c.id); }
        catch { message.error(`Failed to attach ${f.name}`); }
      }
      setBody(""); setFiles([]); setKind("note"); setSubjectId(undefined);
      qc.invalidateQueries({ queryKey: baseKey });
    } catch (e: any) {
      message.error(e?.detail?.detail || "Failed to post");
    } finally {
      setPosting(false);
    }
  }

  const comments = data?.rows || [];

  return (
    <div className="flex flex-col gap-3">
      {/* Filter — scope the thread to a single candidate */}
      {hasSubjects && (
        <div className="flex items-center justify-end gap-2">
          <span className="text-xs text-ink-2">Show:</span>
          <Select
            size="small"
            value={filterSubject}
            onChange={setFilterSubject}
            allowClear
            placeholder="All posts"
            style={{ minWidth: 180 }}
            options={subjectOptions}
          />
        </div>
      )}

      {/* Composer at the top */}
      <div className="border border-line rounded-lg p-2.5 bg-surface focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100 transition-all">
        <Input.TextArea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write an update… (Cmd/Ctrl+Enter to post)"
          autoSize={{ minRows: 2, maxRows: 8 }}
          variant="borderless"
          onPressEnter={(e) => {
            if (e.metaKey || e.ctrlKey) { e.preventDefault(); post(); }
          }}
        />
        {files.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {files.map((f, idx) => (
              <span key={idx} className="inline-flex items-center gap-1 text-xs bg-surface-2 rounded px-2 py-0.5">
                <PaperClipOutlined /> {f.name}
                <DeleteOutlined className="cursor-pointer" onClick={() => setFiles(files.filter((_, i) => i !== idx))} />
              </span>
            ))}
          </div>
        )}
        <div className="flex justify-between items-center mt-1.5">
          <div className="flex items-center gap-1">
            <Upload
              multiple
              showUploadList={false}
              beforeUpload={(file) => { setFiles((prev) => [...prev, file as unknown as File]); return false; }}
            >
              <Button size="small" type="text" icon={<PaperClipOutlined />}>Attach</Button>
            </Upload>
            <Select
              size="small"
              value={kind}
              onChange={setKind}
              style={{ width: 130 }}
              options={[
                { value: "note", label: "Note" },
                { value: "question", label: "Question" },
                { value: "feedback", label: "Feedback" },
              ]}
            />
            {hasSubjects && (
              <Select
                size="small"
                value={subjectId}
                onChange={setSubjectId}
                allowClear
                placeholder="For: Whole JD"
                style={{ minWidth: 150, maxWidth: 200 }}
                options={subjectOptions}
              />
            )}
          </div>
          <Button
            type="primary"
            size="small"
            loading={posting}
            disabled={!body.trim() && files.length === 0}
            onClick={post}
          >
            Post update
          </Button>
        </div>
      </div>

      {/* Thread */}
      {isLoading ? (
        <Loading />
      ) : comments.length === 0 ? (
        <Empty
          description="No updates yet. Be the first to post one."
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : (
        <ul className="space-y-2">
          {comments.map((c) => (
            <CommentItem
              key={c.id}
              comment={c}
              authorName={c.author_id ? usersById.get(c.author_id)?.name : null}
              isAuthor={!!me && c.author_id === me.id}
              isAdmin={!!me?.is_admin}
              onChange={() => qc.invalidateQueries({ queryKey: baseKey })}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function CommentItem({
  comment, authorName, isAuthor, isAdmin, onChange,
}: {
  comment: Comment;
  authorName: string | null | undefined;
  isAuthor: boolean;
  isAdmin: boolean;
  onChange: () => void;
}) {
  const { message } = App.useApp();
  const viewer = useFileViewer();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [busy, setBusy] = useState(false);

  async function save() {
    const text = draft.trim();
    if (!text || text === comment.body) { setEditing(false); return; }
    setBusy(true);
    try {
      await api.patch(`/comments/${comment.id}`, { body: text });
      setEditing(false);
      onChange();
    } catch (e: any) {
      message.error(e?.detail?.detail || "Failed to save");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api.delete(`/comments/${comment.id}`);
      onChange();
    } catch (e: any) {
      message.error(e?.detail?.detail || "Failed to delete");
    } finally {
      setBusy(false);
    }
  }

  const initials = (authorName || "?").split(" ").map((p) => p[0]).slice(0, 2).join("");
  const edited = comment.updated_at !== comment.created_at;

  return (
    <li className="group bg-surface border border-line rounded-lg p-3">
      <div className="flex items-start gap-3">
        <Avatar size={32}>{initials.toUpperCase()}</Avatar>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="font-medium text-sm text-ink">
              {authorName || "Unknown"}
            </span>
            {comment.kind && comment.kind !== "note" && (
              <Tag color={KIND_META[comment.kind].color}>{KIND_META[comment.kind].label}</Tag>
            )}
            {comment.subject_candidate_name && (
              <Tag icon={<UserOutlined />} color="purple">{comment.subject_candidate_name}</Tag>
            )}
            <Tooltip title={relTime(comment.created_at)}>
              <span className="text-xs text-ink-2">
                {dayjs(comment.created_at).format("MMM D, YYYY, h:mm A")}
              </span>
            </Tooltip>
            {edited && <span className="text-[10px] text-ink-3">(edited)</span>}
          </div>
          {editing ? (
            <div>
              <Input.TextArea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                autoSize={{ minRows: 2, maxRows: 8 }}
                disabled={busy}
              />
              <div className="flex justify-end gap-2 mt-1.5">
                <Button size="small" onClick={() => { setEditing(false); setDraft(comment.body); }}>
                  Cancel
                </Button>
                <Button size="small" type="primary" loading={busy} onClick={save}>
                  Save
                </Button>
              </div>
            </div>
          ) : (
            <div className="text-sm text-ink whitespace-pre-wrap break-words">
              {comment.body}
            </div>
          )}
          {!editing && (comment.attachments?.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {comment.attachments!.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/25 rounded px-2 py-0.5 hover:bg-blue-100 dark:hover:bg-blue-900/40"
                  onClick={async () => {
                    try {
                      const { url } = await api.get<{ url: string }>(`/documents/${a.id}/download?inline=true`);
                      viewer.open({ title: a.name, filename: a.name, url, contentType: a.content_type,
                        download: async () => { const d = await api.get<{ url: string }>(`/documents/${a.id}/download`); window.location.href = d.url; } });
                    } catch { /* ignore */ }
                  }}
                >
                  <PaperClipOutlined /> {a.name}
                </button>
              ))}
            </div>
          )}
        </div>
        {!editing && (isAuthor || isAdmin) && (
          <div className="flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            {isAuthor && (
              <Tooltip title="Edit">
                <Button
                  type="text" size="small" icon={<EditOutlined />}
                  onClick={() => setEditing(true)}
                />
              </Tooltip>
            )}
            <Popconfirm
              title="Delete this comment?"
              onConfirm={remove}
              okText="Delete" okButtonProps={{ danger: true }}
            >
              <Tooltip title="Delete">
                <Button type="text" size="small" danger icon={<DeleteOutlined />} />
              </Tooltip>
            </Popconfirm>
          </div>
        )}
      </div>
    </li>
  );
}

function relTime(iso: string): string {
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return d.toLocaleDateString();
}
