import { api } from "@/lib/api";

/**
 * Generic file uploads (S3) + helpers for rich-text images.
 *
 * Files land under `attachments/` via a presigned PUT. They're private, so
 * they're served through short-lived presigned GET URLs fetched on demand —
 * which is why rich-text images are stored by their S3 key (`data-s3-key`)
 * and their `src` is resolved fresh at render time (see resolveS3Images).
 */
export const uploadsApi = {
  presign: (filename: string, content_type?: string) =>
    api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
      "/uploads/presign",
      { filename, content_type },
    ),
  assetUrl: (key: string) =>
    api.get<{ url: string }>(`/uploads/asset-url?key=${encodeURIComponent(key)}`),
};

/** Upload a file to S3 (presign → PUT). Resolves to the stored S3 key. */
export async function uploadFileToS3(file: File): Promise<string> {
  const p = await uploadsApi.presign(file.name, file.type);
  const r = await fetch(p.upload_url, { method: "PUT", headers: p.headers, body: file });
  if (!r.ok) throw new Error("Upload failed");
  return p.s3_key;
}

/**
 * Rewrite `<img data-s3-key="…">` elements to point at freshly presigned URLs.
 * Browser-only (uses DOMParser). No-ops quickly when there are no S3 images.
 * A failed lookup leaves the image as-is so its alt text still shows.
 */
export async function resolveS3Images(html: string): Promise<string> {
  if (typeof window === "undefined" || !html.includes("data-s3-key")) return html;

  const doc = new DOMParser().parseFromString(html, "text/html");
  const imgs = Array.from(doc.querySelectorAll("img[data-s3-key]"));
  if (!imgs.length) return html;

  const keys = Array.from(
    new Set(imgs.map((i) => i.getAttribute("data-s3-key") || "").filter(Boolean)),
  );
  const urlByKey = new Map<string, string>();
  await Promise.all(
    keys.map(async (k) => {
      try {
        const { url } = await uploadsApi.assetUrl(k);
        urlByKey.set(k, url);
      } catch {
        /* leave broken — alt text will show */
      }
    }),
  );

  imgs.forEach((img) => {
    const url = urlByKey.get(img.getAttribute("data-s3-key") || "");
    if (url) img.setAttribute("src", url);
  });
  return doc.body.innerHTML;
}
