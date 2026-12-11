/**
 * Shared helpers for the LMS rich-text (WYSIWYG) editor and its renderer.
 *
 * Lesson bodies are stored as HTML in the existing `body` Text column. Older
 * lessons were authored as plain text / loose markdown, so we treat non-HTML
 * values as plain text and convert them to paragraphs on the way into the
 * editor and the learner-facing renderer.
 */

/** Cheap heuristic: does this string already contain HTML tags? */
export function isProbablyHtml(value: string): boolean {
  return /<\/?[a-z][\s\S]*>/i.test(value);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Convert legacy plain text to HTML, preserving paragraph and line breaks. */
export function plainTextToHtml(value: string): string {
  return value
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/**
 * Normalise any stored body value to HTML suitable for the editor / renderer.
 * HTML passes through unchanged; plain text is wrapped into paragraphs.
 */
export function toRichHtml(value?: string | null): string {
  if (!value) return "";
  return isProbablyHtml(value) ? value : plainTextToHtml(value);
}

/**
 * Class applied to both the editor's editable surface and the learner
 * renderer so authoring looks identical to what learners see. Styling lives
 * in components/richtext.css (imported by both components).
 */
export const RTE_CLASS = "rte";
