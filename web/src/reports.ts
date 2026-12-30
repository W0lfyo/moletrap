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

/**
 * What a witness who comes back must see, from its reports, the oldest first, and the answer of each one that is on chain.
 * `results`: the last answer, then every older one that won the words, the newest first.
 * `late`: the payments that have not arrived, the newest first. A free report that is missing never left, and a later answer
 * about the same trap replaces an older payment.
 */
export function whatToShow<A extends { trapId: number; words: string | undefined }>(
  reports: Pick<KeptReport, 'trapId' | 'paidInZec'>[],
  answers: (A | undefined)[],
) {
  const arrived = answers.filter((answer) => answer !== undefined);
  const late = reports.filter(
    ({ trapId, paidInZec }, i) => paidInZec && answers[i] === undefined && !answers.slice(i + 1).some((answer) => answer?.trapId === trapId),
  );
  return {
    results: arrived.filter(({ words }, i) => words !== undefined || i === arrived.length - 1).reverse(),
    late: [...new Set(late.reverse().map(({ trapId }) => trapId))],
    /** True when the witness probably comes back for a payment that is still missing. */
    lateFirst: late.length > 0 && late[0] === reports.at(-1),
  };
}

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
