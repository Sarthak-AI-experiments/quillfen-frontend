/**
 * Callers for a practice call: one row per person, typed in or read from a
 * CSV (name, email, phone). Pure — no React, no antd — so it can be checked
 * on its own.
 */
export interface CallerRow { key: number; name: string; email: string; phone: string; error?: string | null }

export const EMAIL_RE = /^\S+@\S+\.\S+$/;
let nextKey = 1;
export const blankRow = (): CallerRow => ({ key: nextKey++, name: "", email: "", phone: "" });
export const rowOk = (r: CallerRow) => r.name.trim().length > 1 && EMAIL_RE.test(r.email.trim());

/** One CSV line → cells. Handles quoted cells with commas and doubled quotes. */
function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const PHONE_RE = /^[+\d][\d\s().-]{7,}$/;

/** CSV text → caller rows. A header row (name / email / phone, any order) is
 *  honoured; without one the columns are name, email, phone — and the email
 *  and phone cells are also found by shape, so "email, name" still works. */
export function parseCallersCsv(text: string): CallerRow[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const first = lines[0];
  const delim = [",", "\t", ";"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const head = splitCsvLine(first, delim).map((h) => h.toLowerCase());
  const col = (names: string[]) => head.findIndex((h) => names.some((n) => h.includes(n)));
  const hasHeader = col(["email", "e-mail", "mail"]) >= 0 || col(["name"]) >= 0 || col(["phone", "mobile", "contact"]) >= 0;
  const iName = hasHeader ? col(["name"]) : -1;
  const iEmail = hasHeader ? col(["email", "e-mail", "mail"]) : -1;
  const iPhone = hasHeader ? col(["phone", "mobile", "contact", "whatsapp"]) : -1;
  const rows: CallerRow[] = [];
  for (const line of hasHeader ? lines.slice(1) : lines) {
    const cells = splitCsvLine(line, delim);
    if (!cells.some(Boolean)) continue;
    const at = (i: number) => (i >= 0 ? cells[i] || "" : "");
    // header column first; otherwise the cell that looks like an email / a phone
    const email = EMAIL_RE.test(at(iEmail)) ? at(iEmail) : cells.find((c) => EMAIL_RE.test(c)) || at(iEmail);
    const phone = at(iPhone) && at(iPhone) !== email ? at(iPhone) : cells.find((c) => c !== email && PHONE_RE.test(c)) || "";
    const name = at(iName) && at(iName) !== email && at(iName) !== phone ? at(iName)
      : cells.find((c) => c && c !== email && c !== phone) || "";
    rows.push({ key: nextKey++, name, email, phone });
  }
  return rows;
}
