"use client";
/** Leave Summary moved into Leave → Reports (2026-09-19). */
import { useEffect } from "react";
import { useRouter } from "next/navigation";
export default function LeaveSummaryRedirect() { const r = useRouter(); useEffect(() => { r.replace("/admin/attendance/reports?tab=summary"); }, [r]); return null; }
