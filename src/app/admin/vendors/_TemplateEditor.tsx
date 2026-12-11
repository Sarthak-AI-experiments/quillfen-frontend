"use client";

/** Editing a template's words, with the variables that fill it alongside.
 *
 *  Editing here changes the TEXT and INLINE MARKS inside the existing
 *  document — bold, italic, underline. Its styles, numbering, image and table
 *  layout are untouched. That is narrower than Word on purpose: an uploaded
 *  .docx brings its own styles and numbering, which is how these placeholders
 *  got mangled the first time round.
 *
 *  The surface deliberately looks like the document it edits — serif, on a
 *  page, with the clause numbers Word will render. Editing a contract in a
 *  stack of grey textareas hides exactly what matters: whether you are
 *  rewording clause 4.2 or a loose paragraph.
 *
 *  Saving overwrites one working draft. Publishing is what mints a version,
 *  so the history means something rather than recording every keystroke.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, App, Button, Modal, Popconfirm, Segmented, Tag, Tooltip,
} from "antd";
import {
  BoldOutlined, DeleteOutlined, ItalicOutlined, PlusOutlined,
  UnderlineOutlined, RedoOutlined, UndoOutlined,
} from "@ant-design/icons";
import type { Editor } from "@tiptap/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { jdApi } from "@/lib/jds";
import { SkeletonRows } from "@/components/ui";
import { ClauseContent, useClauseEditor } from "./_ClauseEditor";
import "./template-editor.css";

type Block = {
  kind: string;
  /** Which paragraph in the stored .docx this is; null on one just added. */
  index: number | null;
  /** Stable key for React and for identifying a row that has no index yet. */
  uid: string;
  new?: boolean;
  text?: string | null; html?: string | null;
  style?: string | null; heading: boolean; list_level?: number;
  rows?: string[][] | null;
};

let uidSeq = 0;
const nextUid = () => `b${++uidSeq}`;

export function TemplateEditor({
  kind, onClose,
}: {
  kind: "nda" | "msa" | "sow" | null;
  onClose: () => void;
}) {
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [dirty, setDirty] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  // The editor of whichever clause has the caret — what the toolbar drives.
  const activeEditor = useRef<Editor | null>(null);
  const [, forceToolbar] = useState(0);

  const { data, isLoading } = useQuery({
    queryKey: ["template-content", kind],
    queryFn: () => jdApi.templateContent(kind!),
    enabled: !!kind,
  });

  // Variables come from the preview endpoint — same list, same sample values,
  // so the editor and the preview never disagree about what is available.
  const { data: preview } = useQuery({
    queryKey: ["agreement-template-preview", kind],
    queryFn: () => jdApi.previewAgreementTemplate(kind!),
    enabled: !!kind,
  });

  useEffect(() => {
    if (data) {
      setBlocks((data.blocks as Block[]).map((b) => ({ ...b, uid: nextUid() })));
      setDirty(false);
    }
  }, [data]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["template-content", kind] });
    qc.invalidateQueries({ queryKey: ["agreement-template-preview", kind] });
    qc.invalidateQueries({ queryKey: ["agreement-templates"] });
  };

  const save = useMutation({
    // `uid` is ours for keying rows; the server addresses blocks by index.
    mutationFn: () =>
      jdApi.saveTemplateDraft(
        kind!,
        blocks.map(({ uid: _uid, ...b }) => b),
      ),
    onSuccess: () => { message.success("Draft saved"); setDirty(false); refresh(); },
    onError: (e: unknown) =>
      message.error(e instanceof Error ? e.message : "Could not save"),
  });

  const publish = useMutation({
    mutationFn: () => jdApi.publishTemplate(kind!),
    onSuccess: () => {
      message.success("Published — new documents use this version");
      setDirty(false);
      refresh(); onClose();
    },
    onError: (e: unknown) =>
      message.error(e instanceof Error ? e.message : "Could not publish"),
  });

  const discard = useMutation({
    mutationFn: () => jdApi.discardTemplateDraft(kind!),
    onSuccess: () => { message.success("Draft discarded"); setDirty(false); refresh(); onClose(); },
    onError: () => message.error("Could not discard"),
  });

  /** Unsaved edits to a legal document are not something to lose silently. */
  const requestClose = useCallback(() => {
    if (!dirty) { onClose(); return; }
    modal.confirm({
      title: "Close without saving?",
      content: "Your changes to this draft will be lost.",
      okText: "Discard changes",
      okButtonProps: { danger: true },
      cancelText: "Keep editing",
      onOk: onClose,
    });
  }, [dirty, modal, onClose]);

  const setHtml = useCallback((uid: string, html: string) => {
    setBlocks((prev) => prev.map((b) => (b.uid === uid ? { ...b, html } : b)));
    setDirty(true);
  }, []);

  /** Add a clause below this one, matching its level so it joins the same
   *  numbered run — a new clause between 4.1 and 4.2 should be 4.2.
   *
   *  The level comes from the nearest paragraph with words in it, not
   *  necessarily the row clicked: a .docx keeps blank spacer paragraphs
   *  between clauses, and the NDA's sits right after its last clause. Adding
   *  there copied the spacer's "not numbered" and the new clause came out
   *  unnumbered, below clause 18 rather than as clause 19.
   */
  const addAfter = useCallback((uid: string) => {
    setBlocks((prev) => {
      const at = prev.findIndex((b) => b.uid === uid);
      if (at < 0) return prev;
      let donor = prev[at];
      for (let i = at; i >= 0; i--) {
        const b = prev[i];
        if (b.kind !== "paragraph") continue;
        if ((b.html ?? b.text ?? "").replace(/<[^>]*>/g, "").trim()) { donor = b; break; }
      }
      const fresh: Block = {
        kind: "paragraph", index: null, uid: nextUid(), new: true,
        html: "", heading: false,
        // A heading's level shouldn't make the new row a heading, but its
        // numbering run is the right one to join.
        list_level: donor.list_level ?? -1,
      };
      const next = [...prev];
      next.splice(at + 1, 0, fresh);
      return next;
    });
    setDirty(true);
  }, []);

  /** The way back from an emptied template. */
  const addFirst = useCallback(() => {
    setBlocks([{
      kind: "paragraph", index: null, uid: nextUid(), new: true,
      html: "", heading: false, list_level: -1,
    }]);
    setDirty(true);
  }, []);

  const removeBlock = useCallback((uid: string) => {
    setBlocks((prev) => prev.filter((b) => b.uid !== uid));
    setDirty(true);
    // The removed clause's editor is going away with it.
    activeEditor.current = null;
    setFocused(null);
  }, []);

  function setCell(tUid: string, r: number, c: number, text: string) {
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.uid !== tUid || !b.rows) return b;
        const rows = b.rows.map((row, ri) =>
          ri === r ? row.map((cell, ci) => (ci === c ? text : cell)) : row,
        );
        return { ...b, rows };
      }),
    );
    setDirty(true);
  }

  /** Drop a placeholder in at the caret — typing `{{ vendor_name }}` by hand
   *  is how it gets misspelled. */
  function insert(name: string) {
    const ed = activeEditor.current;
    if (!ed) {
      message.info("Click into a paragraph first, then choose a variable");
      return;
    }
    ed.chain().focus().insertContent({ type: "placeholder", attrs: { name } }).run();
  }

  const dropped = data?.dropped_placeholders || [];
  const numbers = useMemo(
    () => clauseNumbers(blocks.filter((b) => b.kind === "paragraph")),
    [blocks],
  );

  /** Stable across renders, so the clause editors don't detach and reattach
   *  their listeners on every keystroke. */
  const handleFocusEditor = useCallback((ed: Editor | null, uid: string) => {
    activeEditor.current = ed;
    setFocused(uid);
    forceToolbar((n) => n + 1);
  }, []);

  return (
    <Modal
      open={!!kind}
      onCancel={requestClose}
      centered
      width="min(1200px, 95vw)"
      styles={{ body: { padding: 0, height: "calc(100vh - 160px)", overflow: "hidden" } }}
      title={
        kind ? (
          <span className="flex items-center gap-2">
            {kind.toUpperCase()}
            {data?.has_draft ? (
              <Tag color="orange" className="!mr-0">unpublished draft</Tag>
            ) : (
              <Tag className="!mr-0">v{data?.version} published</Tag>
            )}
            <Segmented
              size="small"
              value={tab}
              onChange={(v) => setTab(v as "edit" | "preview")}
              options={[{ label: "Edit", value: "edit" }, { label: "Preview", value: "preview" }]}
            />
          </span>
        ) : ""
      }
      footer={
        <div className="flex items-center gap-2">
          {data?.has_draft && (
            <Popconfirm
              title="Discard this draft?"
              description="What's published stays as it is."
              onConfirm={() => discard.mutate()}
              okText="Discard"
              okButtonProps={{ danger: true }}
            >
              <Button danger type="text" loading={discard.isPending}>Discard draft</Button>
            </Popconfirm>
          )}
          <span className="flex-1" />
          <Button onClick={requestClose}>Close</Button>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty}>
            Save draft
          </Button>
          <Tooltip title={!data?.has_draft ? "Save a draft first — there's nothing new to publish" : undefined}>
            <span>
              <Popconfirm
                title="Publish this version?"
                description="New documents will be generated from it. Earlier versions are kept."
                onConfirm={() => publish.mutate()}
                okText="Publish"
                disabled={!data?.has_draft}
              >
                <Button type="primary" loading={publish.isPending} disabled={!data?.has_draft}>
                  Publish
                </Button>
              </Popconfirm>
            </span>
          </Tooltip>
        </div>
      }
      destroyOnHidden
    >
      {isLoading ? (
        <div className="p-6"><SkeletonRows rows={10} cols={1} /></div>
      ) : tab === "preview" ? (
        <PreviewPane kind={kind!} dirty={dirty} />
      ) : (
        <div className="flex h-full min-h-0 flex-col">
          <Toolbar editor={activeEditor.current} onCommand={() => forceToolbar((n) => n + 1)} />

          <div className="flex flex-1 min-h-0">
            <div className="flex-1 min-w-0 overflow-y-auto bg-surface-2 px-6 py-6 border-r border-line">
              {dropped.length > 0 && (
                <Alert
                  type="warning"
                  showIcon
                  className="!mb-3 mx-auto max-w-[46rem]"
                  message="This draft has lost some variables"
                  description={
                    <>
                      <code>{dropped.join(", ")}</code> are no longer in the template, so
                      they&apos;d come out blank on every document. Put them back before publishing.
                    </>
                  }
                />
              )}
              {/* A page, not a form: same sheet, margins and type as the
                  preview, so what you edit looks like what is generated. */}
              <div className="mx-auto max-w-[46rem] bg-surface shadow-sm rounded-sm px-12 py-10">
                {blocks.length === 0 && (
                  // Every clause deleted: without this there is nothing left to
                  // hover, and so no way to get a paragraph back.
                  <div className="text-center py-8">
                    <p className="text-sm text-ink-3 mb-3">This template is empty.</p>
                    <Button size="small" icon={<PlusOutlined />} onClick={() => addFirst()}>
                      Add a paragraph
                    </Button>
                  </div>
                )}
                <div className="doc-preview tpl-edit">
                  {blocks.map((b) =>
                    b.kind === "paragraph" ? (
                      <ClauseRow
                        key={b.uid}
                        block={b}
                        number={numbers.get(b.uid) ?? null}
                        onChange={setHtml}
                        onFocusEditor={handleFocusEditor}
                        onAddAfter={addAfter}
                        onRemove={removeBlock}
                        active={focused === b.uid}
                      />
                    ) : (
                      <table key={b.uid}>
                        <tbody>
                          {(b.rows || []).map((row, ri) => (
                            <tr key={ri}>
                              {row.map((cell, ci) => (
                                <td key={ci}>
                                  <div
                                    className="tpl-cell"
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(e) =>
                                      setCell(b.uid, ri, ci, e.currentTarget.innerText)
                                    }
                                  >
                                    {cell}
                                  </div>
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ),
                  )}
                </div>
              </div>
            </div>

            <div className="w-[300px] flex-none overflow-y-auto bg-surface-2/60 px-4 py-4">
              <div className="text-[11px] uppercase tracking-wide font-semibold text-ink-2 mb-2">
                Variables
              </div>
              <div className="space-y-1">
                {(preview?.variables || []).map((v) => (
                  <Tooltip key={v.name} title={`${v.label} — e.g. ${v.sample || "—"}`} placement="left">
                    <button
                      type="button"
                      onClick={() => insert(v.name)}
                      className="w-full text-left rounded-md border border-line bg-surface px-2 py-1 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50/40 dark:hover:bg-indigo-900/25"
                    >
                      <code className="text-[11px] text-indigo-700 dark:text-indigo-400 truncate block">{v.name}</code>
                      <div className="text-[11px] text-ink-3 truncate">{v.sample}</div>
                    </button>
                  </Tooltip>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** The clause number Word will render against each paragraph index.
 *
 *  Word stores the number as a definition, never as text, so it exists nowhere
 *  in the content — but an editor that cannot show "4.2" leaves someone unable
 *  to tell which clause they are rewording.
 *
 *  Computed for the whole document at once: per-paragraph it would be O(n²),
 *  and the MSA has 93 of them.
 */
function clauseNumbers(paragraphs: Block[]): Map<string, string> {
  const out = new Map<string, string>();
  const counters: number[] = [];
  for (const p of paragraphs) {
    const lvl = p.list_level ?? -1;
    if (lvl < 0) continue;
    // Deeper than anything seen so far: the levels above have no paragraph of
    // their own — the MSA's clauses all sit at depth 1 under a heading Word
    // never numbers — so their counters start at 1, as Word renders them,
    // rather than at 0 and printing "0.1".
    while (counters.length < lvl + 1) counters.push(counters.length === lvl ? 0 : 1);
    if (lvl < counters.length - 1) counters.length = lvl + 1;
    counters[lvl] += 1;
    out.set(p.uid, counters.slice(0, lvl + 1).join("."));
  }
  return out;
}

const ClauseRow = memo(function ClauseRow({
  block, number, onChange, onFocusEditor, onAddAfter, onRemove, active,
}: {
  block: Block;
  number: string | null;
  onChange: (uid: string, html: string) => void;
  onFocusEditor: (ed: Editor | null, uid: string) => void;
  onAddAfter: (uid: string) => void;
  onRemove: (uid: string) => void;
  active: boolean;
}) {
  const uid = block.uid;
  const handleChange = useCallback(
    (html: string) => onChange(uid, html),
    [onChange, uid],
  );
  const editor = useClauseEditor({
    html: block.html ?? block.text ?? "",
    onChange: handleChange,
    // A clause added just now should be ready to type into.
    autoFocus: block.new,
  });

  useEffect(() => {
    if (!editor) return;
    const handler = () => onFocusEditor(editor, uid);
    editor.on("focus", handler);
    editor.on("selectionUpdate", handler);
    return () => {
      editor.off("focus", handler);
      editor.off("selectionUpdate", handler);
    };
  }, [editor, onFocusEditor, uid]);

  const Tag = block.heading
    ? (block.style?.includes("1") || block.style?.toLowerCase().includes("title") ? "h1" : "h2")
    : "p";

  const isEmpty = !(block.html ?? block.text ?? "").replace(/<[^>]*>/g, "").trim();
  // An empty row that came from the document is its spacing, not a clause
  // someone is midway through writing.
  const isSpacer = isEmpty && !block.new;

  return (
    <div className={`tpl-row ${active ? "is-active" : ""} ${number ? "is-clause" : ""} ${
      isSpacer ? "is-spacer" : ""
    }`}>
      {number && <span className="tpl-num">{number}</span>}
      <ClauseContent editor={editor} className={`tpl-body tpl-as-${Tag}`} />
      <span className="tpl-actions">
        <Tooltip title={number ? "Add a clause below" : "Add a paragraph below"}>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onAddAfter(uid)}
            className="tpl-act"
            aria-label="Add below"
          >
            <PlusOutlined />
          </button>
        </Tooltip>
        {/* An empty clause has nothing to lose, so it goes without a prompt;
            one with words in it is a piece of a contract. */}
        {isEmpty ? (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onRemove(uid)}
            className="tpl-act tpl-act-danger"
            aria-label="Delete"
          >
            <DeleteOutlined />
          </button>
        ) : (
          <Popconfirm
            title={number ? `Delete clause ${number}?` : "Delete this paragraph?"}
            description="The clauses after it will renumber."
            okText="Delete"
            okButtonProps={{ danger: true }}
            onConfirm={() => onRemove(uid)}
          >
            <Tooltip title="Delete">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                className="tpl-act tpl-act-danger"
                aria-label="Delete"
              >
                <DeleteOutlined />
              </button>
            </Tooltip>
          </Popconfirm>
        )}
      </span>
    </div>
  );
}, (a, b) =>
  // Typing in one clause re-creates every block object, but each editor owns
  // its own content — so re-render only when something it actually displays
  // changed. Without this, a keystroke re-renders all 93 MSA clauses.
  a.block.html === b.block.html &&
  a.block.text === b.block.text &&
  a.block.heading === b.block.heading &&
  a.block.style === b.block.style &&
  a.block.uid === b.block.uid &&
  a.block.new === b.block.new &&
  a.number === b.number &&
  a.active === b.active &&
  a.onChange === b.onChange &&
  a.onFocusEditor === b.onFocusEditor &&
  a.onAddAfter === b.onAddAfter &&
  a.onRemove === b.onRemove,
);

function ToolbarButton({
  icon, title, active, disabled, onClick,
}: {
  icon: React.ReactNode; title: string;
  active?: boolean; disabled?: boolean; onClick: () => void;
}) {
  return (
    <Tooltip title={title}>
      <button
        type="button"
        // Keep the clause's selection alive — a plain click would blur it
        // first and the command would land nowhere.
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
        disabled={disabled}
        className={`h-7 w-7 rounded flex items-center justify-center text-sm transition-colors ${
          disabled
            ? "text-ink-3 cursor-not-allowed"
            : active
              ? "bg-indigo-50 dark:bg-indigo-900/25 text-indigo-600 dark:text-indigo-400"
              : "text-ink-2 hover:bg-surface-2"
        }`}
      >
        {icon}
      </button>
    </Tooltip>
  );
}

function Toolbar({ editor, onCommand }: { editor: Editor | null; onCommand: () => void }) {
  const run = (fn: (e: Editor) => void) => () => {
    if (!editor) return;
    fn(editor);
    onCommand();
  };
  const off = !editor;
  return (
    <div className="flex items-center gap-0.5 border-b border-line bg-surface px-3 py-1.5">
      <ToolbarButton
        icon={<BoldOutlined />} title="Bold" disabled={off}
        active={editor?.isActive("bold")}
        onClick={run((e) => e.chain().focus().toggleBold().run())}
      />
      <ToolbarButton
        icon={<ItalicOutlined />} title="Italic" disabled={off}
        active={editor?.isActive("italic")}
        onClick={run((e) => e.chain().focus().toggleItalic().run())}
      />
      <ToolbarButton
        icon={<UnderlineOutlined />} title="Underline" disabled={off}
        active={editor?.isActive("underline")}
        onClick={run((e) => e.chain().focus().toggleUnderline().run())}
      />
      <span className="mx-1 h-4 w-px bg-surface-2" />
      <ToolbarButton
        icon={<UndoOutlined />} title="Undo" disabled={off}
        onClick={run((e) => e.chain().focus().undo().run())}
      />
      <ToolbarButton
        icon={<RedoOutlined />} title="Redo" disabled={off}
        onClick={run((e) => e.chain().focus().redo().run())}
      />
      <span className="flex-1" />
      <span className="text-[11px] text-ink-3">
        {off ? "Click into a clause to format it" : "Wording and emphasis only — layout stays as it is"}
      </span>
    </div>
  );
}

/** The draft rendered as a document, so an edit can be checked without
 *  leaving the editor and losing your place. */
function PreviewPane({ kind, dirty }: { kind: string; dirty: boolean }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["agreement-template-preview", kind],
    queryFn: () => jdApi.previewAgreementTemplate(kind),
  });

  if (isLoading) return <div className="p-6"><SkeletonRows rows={10} cols={1} /></div>;
  if (isError || !data) {
    return <Alert className="m-6" type="error" showIcon message="Could not render this template" />;
  }
  return (
    <div className="h-full overflow-y-auto bg-surface-2 px-6 py-6">
      {dirty && (
        <Alert
          type="info" showIcon className="!mb-3 mx-auto max-w-[46rem]"
          message="Showing the last saved draft — save to see your latest edits here."
        />
      )}
      <div className="mx-auto max-w-[46rem] bg-surface shadow-sm rounded-sm px-12 py-10">
        <div className="doc-preview" dangerouslySetInnerHTML={{ __html: data.html }} />
      </div>
    </div>
  );
}
