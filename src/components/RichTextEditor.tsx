"use client";

/**
 * RichTextEditor — TipTap WYSIWYG editor used for LMS text-lesson bodies.
 *
 * Antd-Form compatible: it reads `value` (HTML string) and emits `onChange`
 * with HTML, so it drops straight into a <Form.Item name="body">. Legacy
 * plain-text bodies are converted to HTML on load (see toRichHtml).
 *
 * Images are uploaded to S3 and stored by key (`data-s3-key`); their `src` is
 * resolved to a fresh presigned URL on load (resolveS3Images) because those
 * URLs expire. Tables are supported and styled in richtext.css.
 */
import { useEffect, useRef, useState } from "react";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import Image from "@tiptap/extension-image";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import { App, Tooltip } from "antd";
import {
  BoldOutlined, ItalicOutlined, UnderlineOutlined, StrikethroughOutlined,
  UnorderedListOutlined, OrderedListOutlined, LinkOutlined, CodeOutlined,
  UndoOutlined, RedoOutlined, ClearOutlined, PictureOutlined, LoadingOutlined,
  TableOutlined, InsertRowRightOutlined, InsertRowBelowOutlined,
  DeleteColumnOutlined, DeleteRowOutlined, DeleteOutlined,
} from "@ant-design/icons";
import { RTE_CLASS, toRichHtml } from "@/lib/richtext";
import { resolveS3Images, uploadFileToS3, uploadsApi } from "@/lib/uploads";
import "./richtext.css";

type Props = {
  value?: string;
  onChange?: (html: string) => void;
  placeholder?: string;
  minHeight?: number;
};

/** Image node extended to persist the S3 key so its src can be re-signed. */
const S3Image = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      "data-s3-key": {
        default: null,
        parseHTML: (el) => el.getAttribute("data-s3-key"),
        renderHTML: (attrs) =>
          attrs["data-s3-key"] ? { "data-s3-key": attrs["data-s3-key"] } : {},
      },
    };
  },
});

function ToolbarButton({
  onClick, active, disabled, title, children,
}: {
  onClick: () => void; active?: boolean; disabled?: boolean;
  title: string; children: React.ReactNode;
}) {
  return (
    <Tooltip title={title} mouseEnterDelay={0.4}>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()} // keep editor selection
        onClick={onClick}
        disabled={disabled}
        className={[
          "inline-flex h-8 min-w-8 items-center justify-center rounded px-1.5 text-sm transition-colors",
          disabled ? "cursor-not-allowed text-ink-3" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
          active ? "bg-gray-900/5 text-ink" : "",
        ].join(" ")}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function Divider() {
  return <span className="mx-1 h-5 w-px bg-surface-2" />;
}

function Toolbar({ editor }: { editor: Editor }) {
  const { message } = App.useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const inTable = editor.isActive("table");

  function setLink() {
    if (editor.isActive("link")) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    if (typeof window === "undefined") return;
    const prev = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("Link URL", prev || "https://");
    if (url === null) return; // cancelled
    if (url === "") {
      editor.chain().focus().unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
  }

  async function onPickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file
    if (!file) return;
    setUploading(true);
    try {
      const key = await uploadFileToS3(file);
      const { url } = await uploadsApi.assetUrl(key);
      editor.chain().focus().insertContent({
        type: "image",
        attrs: { src: url, "data-s3-key": key, alt: file.name },
      }).run();
    } catch (err) {
      message.error((err as Error).message || "Image upload failed");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-line bg-surface-2/60 px-2 py-1.5">
      <ToolbarButton title="Bold" active={editor.isActive("bold")}
        onClick={() => editor.chain().focus().toggleBold().run()}>
        <BoldOutlined />
      </ToolbarButton>
      <ToolbarButton title="Italic" active={editor.isActive("italic")}
        onClick={() => editor.chain().focus().toggleItalic().run()}>
        <ItalicOutlined />
      </ToolbarButton>
      <ToolbarButton title="Underline" active={editor.isActive("underline")}
        onClick={() => editor.chain().focus().toggleUnderline().run()}>
        <UnderlineOutlined />
      </ToolbarButton>
      <ToolbarButton title="Strikethrough" active={editor.isActive("strike")}
        onClick={() => editor.chain().focus().toggleStrike().run()}>
        <StrikethroughOutlined />
      </ToolbarButton>

      <Divider />

      {([1, 2, 3] as const).map((level) => (
        <ToolbarButton key={level} title={`Heading ${level}`} active={editor.isActive("heading", { level })}
          onClick={() => editor.chain().focus().toggleHeading({ level }).run()}>
          <span className="text-[13px] font-semibold">H{level}</span>
        </ToolbarButton>
      ))}

      <Divider />

      <ToolbarButton title="Bulleted list" active={editor.isActive("bulletList")}
        onClick={() => editor.chain().focus().toggleBulletList().run()}>
        <UnorderedListOutlined />
      </ToolbarButton>
      <ToolbarButton title="Numbered list" active={editor.isActive("orderedList")}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}>
        <OrderedListOutlined />
      </ToolbarButton>
      <ToolbarButton title="Quote" active={editor.isActive("blockquote")}
        onClick={() => editor.chain().focus().toggleBlockquote().run()}>
        <span className="text-[15px] leading-none">&ldquo;</span>
      </ToolbarButton>
      <ToolbarButton title="Code block" active={editor.isActive("codeBlock")}
        onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
        <CodeOutlined />
      </ToolbarButton>
      <ToolbarButton title="Link" active={editor.isActive("link")} onClick={setLink}>
        <LinkOutlined />
      </ToolbarButton>

      <Divider />

      <ToolbarButton title={uploading ? "Uploading…" : "Insert image"} disabled={uploading}
        onClick={() => fileRef.current?.click()}>
        {uploading ? <LoadingOutlined /> : <PictureOutlined />}
      </ToolbarButton>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPickImage} />

      <ToolbarButton title="Insert table"
        onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
        <TableOutlined />
      </ToolbarButton>

      {inTable && (
        <>
          <ToolbarButton title="Add column" onClick={() => editor.chain().focus().addColumnAfter().run()}>
            <InsertRowRightOutlined />
          </ToolbarButton>
          <ToolbarButton title="Delete column" onClick={() => editor.chain().focus().deleteColumn().run()}>
            <DeleteColumnOutlined />
          </ToolbarButton>
          <ToolbarButton title="Add row" onClick={() => editor.chain().focus().addRowAfter().run()}>
            <InsertRowBelowOutlined />
          </ToolbarButton>
          <ToolbarButton title="Delete row" onClick={() => editor.chain().focus().deleteRow().run()}>
            <DeleteRowOutlined />
          </ToolbarButton>
          <ToolbarButton title="Delete table" onClick={() => editor.chain().focus().deleteTable().run()}>
            <DeleteOutlined />
          </ToolbarButton>
        </>
      )}

      <Divider />

      <ToolbarButton title="Clear formatting"
        onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}>
        <ClearOutlined />
      </ToolbarButton>
      <ToolbarButton title="Undo" disabled={!editor.can().undo()}
        onClick={() => editor.chain().focus().undo().run()}>
        <UndoOutlined />
      </ToolbarButton>
      <ToolbarButton title="Redo" disabled={!editor.can().redo()}
        onClick={() => editor.chain().focus().redo().run()}>
        <RedoOutlined />
      </ToolbarButton>
    </div>
  );
}

/** Initial content: skip images (which need re-signing) so the sync effect
 *  resolves them; plain content loads immediately to avoid a flash. */
function initialContent(value?: string): string {
  const html = toRichHtml(value);
  return html.includes("data-s3-key") ? "" : html;
}

// Ignore img src when comparing, since presigned URLs differ on every resolve.
const stripSrc = (s: string) => s.replace(/\ssrc="[^"]*"/g, "");

export default function RichTextEditor({ value, onChange, placeholder, minHeight = 220 }: Props) {
  const editor = useEditor({
    immediatelyRender: false, // required for Next.js SSR (avoids hydration mismatch)
    extensions: [
      StarterKit,
      Underline,
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" },
      }),
      Placeholder.configure({ placeholder: placeholder || "Write the lesson content…" }),
      S3Image,
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: initialContent(value),
    editorProps: {
      attributes: {
        class: `${RTE_CLASS} px-4 py-3`,
        style: `min-height:${minHeight}px`,
      },
    },
    onUpdate: ({ editor }) => {
      onChange?.(editor.isEmpty ? "" : editor.getHTML());
    },
  });

  // Sync external value changes (e.g. antd Form.resetFields when switching
  // lessons) and resolve S3 image URLs. Guarded so our own onChange doesn't
  // cause a cursor-resetting loop: comparison ignores volatile img src values.
  useEffect(() => {
    if (!editor) return;
    let cancelled = false;
    const incoming = toRichHtml(value);
    const bothEmpty = editor.isEmpty && (incoming === "" || incoming === "<p></p>");
    if (bothEmpty || stripSrc(incoming) === stripSrc(editor.getHTML())) return;
    (async () => {
      const resolved = await resolveS3Images(incoming);
      if (!cancelled && !editor.isDestroyed) editor.commands.setContent(resolved, false);
    })();
    return () => { cancelled = true; };
  }, [value, editor]);

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100">
      {editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  );
}
