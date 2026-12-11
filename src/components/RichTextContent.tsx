"use client";

/**
 * RichTextContent — renders stored rich-text (HTML) safely for learners.
 *
 * S3 image keys are resolved to fresh presigned URLs, then the HTML is
 * sanitized with DOMPurify before rendering. Both steps run only in the
 * browser (DOMPurify needs a DOM; presigning needs an authed request), so the
 * output starts empty and fills after mount — server and first client render
 * agree, avoiding a hydration mismatch. Legacy plain-text bodies are converted
 * to paragraphs via toRichHtml.
 */
import { useEffect, useState } from "react";
import DOMPurify from "dompurify";
import { RTE_CLASS, toRichHtml } from "@/lib/richtext";
import { resolveS3Images } from "@/lib/uploads";

let hookAdded = false;
function ensureHook() {
  if (hookAdded || typeof window === "undefined") return;
  // Force safe link behaviour on every anchor the content contains.
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if ((node as Element).tagName === "A") {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer nofollow");
    }
  });
  hookAdded = true;
}

export default function RichTextContent({
  html, className,
}: { html?: string | null; className?: string }) {
  const [clean, setClean] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (typeof window === "undefined") return;
      ensureHook();
      const resolved = await resolveS3Images(toRichHtml(html));
      if (!cancelled) setClean(DOMPurify.sanitize(resolved));
    })();
    return () => { cancelled = true; };
  }, [html]);

  if (!html) {
    return <span className="text-ink-3 italic">This lesson has no body content.</span>;
  }

  return (
    <div
      className={`${RTE_CLASS} ${className || ""}`}
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
}
