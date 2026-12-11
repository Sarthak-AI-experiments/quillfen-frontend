/** Tiny, safe renderer for the plain-text-with-a-little-markdown that JD
 *  descriptions are pasted as: escapes HTML, bolds **text**, turns leading
 *  "- " / "* " into bullets. Shared by the admin drawer and the careers page
 *  so a description reads the same in both. */
export function mdLite(text: string): string {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/^\s*[-*]\s+/gm, "•&nbsp;");
}
