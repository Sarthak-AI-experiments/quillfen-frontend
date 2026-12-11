"use client";

/** Rich editing for one contract clause.
 *
 *  Deliberately NOT the LMS RichTextEditor: that one brings headings, lists,
 *  code blocks, tables and image upload, and every one of those would let
 *  someone create structure a .docx paragraph cannot represent. A clause needs
 *  three marks — bold for a defined term, italic for a reference, underline —
 *  and nothing else.
 *
 *  Placeholders are an atom rather than text. In a plain contenteditable a
 *  user can bold half a token into `{{ ven<strong>dor</strong>_name }}`, which
 *  looks right and silently fails the server's parse; as a node it selects,
 *  moves and deletes whole, and cannot be split at all.
 */
import { useEffect } from "react";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import { Node, mergeAttributes } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import Bold from "@tiptap/extension-bold";
import Italic from "@tiptap/extension-italic";
import Underline from "@tiptap/extension-underline";
import History from "@tiptap/extension-history";
// Aliased: `Placeholder` below is OUR `{{ x }}` node, not TipTap's empty hint.
import EmptyHint from "@tiptap/extension-placeholder";

/** `{{ vendor_name }}` as a single indivisible node. */
export const Placeholder = Node.create({
  name: "placeholder",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      name: {
        default: "",
        parseHTML: (el) => (el as HTMLElement).getAttribute("data-name") || "",
        renderHTML: (attrs) => ({ "data-name": attrs.name }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-placeholder-token]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-placeholder-token": "",
        class: "tpl-token",
      }),
      `{{ ${node.attrs.name} }}`,
    ];
  },

  renderText({ node }) {
    return `{{ ${node.attrs.name} }}`;
  },
});

/** A clause's inline HTML is a single paragraph — no block wrapper. */
const ClauseDoc = Document.extend({ content: "paragraph" });

const TOKEN_RE = /\{\{\s*([\w.]+)\s*\}\}/g;

/** Turn raw `{{ x }}` text into token spans TipTap will parse as atoms. */
export function tokensToHtml(html: string): string {
  return html.replace(
    TOKEN_RE,
    (_m, name) => `<span data-placeholder-token data-name="${name}"></span>`,
  );
}

/** Reverse: token spans back to the `{{ x }}` the server stores. */
export function htmlToTokens(html: string): string {
  return html
    .replace(
      /<span[^>]*data-placeholder-token[^>]*data-name="([^"]*)"[^>]*>.*?<\/span>/g,
      (_m, name) => `{{ ${name} }}`,
    )
    .replace(
      /<span[^>]*data-name="([^"]*)"[^>]*data-placeholder-token[^>]*>.*?<\/span>/g,
      (_m, name) => `{{ ${name} }}`,
    )
    // TipTap wraps content in <p>; the server wants the inline run only.
    .replace(/^<p[^>]*>/, "")
    .replace(/<\/p>$/, "");
}

export const CLAUSE_EXTENSIONS = [
  ClauseDoc, Paragraph, Text, Bold, Italic, Underline, History, Placeholder,
  // Drives the "New clause — start typing" hint on an empty added clause.
  EmptyHint.configure({ placeholder: "" }),
];

export function useClauseEditor({
  html, onChange, onFocus, autoFocus,
}: {
  html: string;
  onChange: (html: string) => void;
  onFocus?: () => void;
  autoFocus?: boolean;
}) {
  const editor = useEditor({
    extensions: CLAUSE_EXTENSIONS,
    content: `<p>${tokensToHtml(html)}</p>`,
    // Required under the App Router — SSR-ing ProseMirror hydrates mismatched.
    immediatelyRender: false,
    autofocus: autoFocus ? "end" : false,
    onUpdate: ({ editor: e }) => onChange(htmlToTokens(e.getHTML())),
    onFocus,
  });

  // Follow external changes (a discarded draft, a reload) without stealing the
  // caret while someone is mid-sentence.
  useEffect(() => {
    if (!editor) return;
    const current = htmlToTokens(editor.getHTML());
    if (current !== html && !editor.isFocused) {
      // `false` = don't emit an update; re-syncing is not a user edit.
      editor.commands.setContent(`<p>${tokensToHtml(html)}</p>`, false);
    }
  }, [html, editor]);

  return editor;
}

export function ClauseContent({ editor, className }: { editor: Editor | null; className?: string }) {
  return <EditorContent editor={editor} className={className} />;
}
