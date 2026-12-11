"use client";

/** Public certificate verification — no auth. */
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircleFilled, CloseCircleFilled, TrophyOutlined, LinkedinFilled } from "@ant-design/icons";
import dayjs from "dayjs";
import { lmsApi } from "@/lib/lms";
import { Loading } from "@/components/ui";

function VerifyCertInner() {
  const searchParams = useSearchParams();
  const code = searchParams.get("code") || "";
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{ valid: boolean; user_name?: string; course_title?: string; issued_at?: string } | null>(null);

  useEffect(() => {
    if (!code) { setLoading(false); setData({ valid: false }); return; }
    lmsApi.verifyCertificate(code).then(setData).catch(() => setData({ valid: false })).finally(() => setLoading(false));
  }, [code]);

  const shareUrl = typeof window !== "undefined" ? window.location.href : "";

  return (
    <div className="min-h-screen relative overflow-hidden bg-gradient-to-br from-indigo-50 via-white to-violet-50">
      {/* Decorative blobs */}
      <div className="absolute -top-32 -left-32 h-80 w-80 rounded-full bg-indigo-200 dark:bg-indigo-800/50 opacity-40 blur-3xl" />
      <div className="absolute -bottom-32 -right-32 h-80 w-80 rounded-full bg-violet-200 dark:bg-violet-800/50 opacity-40 blur-3xl" />

      <div className="relative min-h-screen flex flex-col items-center justify-center p-4">
        <div className="flex items-center gap-2 mb-6">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-indigo-600 text-white font-bold">B</span>
          <span className="font-semibold tracking-tight text-ink">Acme</span>
        </div>

        {loading ? (
          <Loading />
        ) : !data || !data.valid ? (
          <div className="max-w-md w-full rounded-2xl bg-surface border border-red-100 dark:border-red-800 shadow-lg p-8 text-center">
            <div className="mx-auto h-16 w-16 rounded-full bg-red-50 dark:bg-red-900/25 flex items-center justify-center mb-4">
              <CloseCircleFilled className="!text-red-500" style={{ fontSize: 36 }} />
            </div>
            <h2 className="text-xl font-semibold">Invalid certificate</h2>
            <p className="text-ink-2 mt-1 text-sm">No certificate matches this code. It may have been revoked or never issued.</p>
            {code && <p className="text-xs text-ink-3 mt-4 font-mono break-all">code: {code}</p>}
          </div>
        ) : (
          <div className="max-w-lg w-full">
            {/* Verified ribbon */}
            <div className="flex justify-center mb-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-900/25 text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200 dark:ring-emerald-800 px-3 py-1 text-xs font-semibold uppercase tracking-wide">
                <CheckCircleFilled /> Verified
              </span>
            </div>

            {/* Certificate render */}
            <div className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-indigo-600 via-indigo-500 to-violet-600 text-white p-1 shadow-2xl">
              <div className="rounded-xl bg-surface/[0.08] backdrop-blur ring-1 ring-white/20 p-8 text-center">
                <div className="absolute inset-0 opacity-10" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)", backgroundSize: "16px 16px" }} />
                <div className="relative">
                  <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full bg-surface/15 ring-1 ring-white/30">
                    <TrophyOutlined style={{ fontSize: 28 }} />
                  </div>
                  <div className="mt-4 text-[11px] uppercase tracking-[0.2em] text-indigo-100 font-medium">Certificate of Completion</div>
                  <div className="mt-3 text-xs text-indigo-100">This is to certify that</div>
                  <h1 className="text-3xl md:text-4xl font-serif font-bold tracking-tight mt-1">{data.user_name}</h1>
                  <div className="mt-3 text-xs text-indigo-100">has successfully completed</div>
                  <h2 className="text-xl md:text-2xl font-semibold mt-1.5">{data.course_title}</h2>
                  {data.issued_at && (
                    <div className="mt-5 text-sm text-indigo-100">
                      Issued on <span className="text-white font-medium">{dayjs(data.issued_at).format("MMMM D, YYYY")}</span>
                    </div>
                  )}
                  <div className="mt-6 pt-5 border-t border-white/20 flex items-center justify-center gap-3">
                    <span className="text-[10px] uppercase tracking-widest text-indigo-100">Verification</span>
                    <code className="text-[11px] font-mono text-white/90 bg-surface/10 px-2 py-0.5 rounded">{code}</code>
                  </div>
                </div>
              </div>
            </div>

            {/* Share */}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <a
                href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`}
                target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A66C2] hover:bg-[#0a5cb0] text-white px-3 py-1.5 text-sm font-medium transition"
              >
                <LinkedinFilled /> Share on LinkedIn
              </a>
              <button
                onClick={() => navigator.clipboard.writeText(shareUrl)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-surface border border-line hover:border-indigo-300 dark:hover:border-indigo-700 px-3 py-1.5 text-sm text-ink transition"
              >
                Copy link
              </button>
            </div>

            <p className="text-center text-xs text-ink-3 mt-6">
              This certificate was issued by Acme and can be independently verified at this URL.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function VerifyCertPage() {
  return (
    <Suspense fallback={<Loading full />}>
      <VerifyCertInner />
    </Suspense>
  );
}
