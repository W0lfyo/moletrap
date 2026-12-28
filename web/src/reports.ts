// The reports of this browser. The mask is the only key to an answer, so it survives a closed page.
// It is a trace on this computer: it stays until the visitor deletes it or starts again.
import type { Hex } from 'viem';

export type KeptReport = { trapId: number; mask: Hex; maskHandle: Hex; paidInZec: boolean };
const KEY = 'moletrap-reports';

export function keptReports(): KeptReport[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}

export const keepReport = (report: KeptReport) => write([...keptReports(), report]);

/** Forgets the reports about one trap, or all of them. */
export const forgetReports = (trapId?: number) =>
  write(trapId === undefined ? [] : keptReports().filter((kept) => kept.trapId !== trapId));

function write(reports: KeptReport[]) {
  try {
    if (reports.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(reports));
  } catch {
    // A browser that refuses storage still shows the answer, as long as the page stays open.
  }
}
