import type { Tone } from "@/components/screener/pills";

/** The coaching verdict. Stored on the engine's recommendation column as
 *  proceed / hold / reject so every shared list keeps working; the practice
 *  UI shows these words instead. */
export const READINESS: Record<string, { label: string; tone: Tone }> = {
  ready: { label: "Ready to call", tone: "success" },
  practise_more: { label: "Practise more", tone: "warning" },
  not_yet: { label: "Not yet", tone: "danger" },
};
export const REC_TO_READINESS: Record<string, string> = { proceed: "ready", hold: "practise_more", reject: "not_yet" };
