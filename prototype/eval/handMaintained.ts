// Hand-maintained parts of eval/RESULTS.md (e.g. results of a separate model run) survive regeneration:
// everything between HAND_START and HAND_END is copied from the old file into the new one, after the summary table.
export const HAND_START = '<!-- hand-maintained:start (kept by eval/run.ts when it regenerates this file) -->';
export const HAND_END = '<!-- hand-maintained:end -->';

/** All hand-maintained blocks of a RESULTS.md text, markers included, joined by a blank line ('' if none). */
export function handMaintainedBlocks(text: string): string {
  const blocks: string[] = [];
  let from = 0;
  for (;;) {
    const s = text.indexOf(HAND_START, from);
    if (s < 0) break;
    const e = text.indexOf(HAND_END, s + HAND_START.length);
    if (e < 0) break;
    blocks.push(text.slice(s, e + HAND_END.length));
    from = e + HAND_END.length;
  }
  return blocks.join('\n\n');
}
