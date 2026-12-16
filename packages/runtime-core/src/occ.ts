import crypto from 'node:crypto';

/** Canonical OCC version hash over exact file bytes (`sha256:<hex>`). */
export function computeContentVersion(data: string | Buffer): string {
  return 'sha256:' + crypto.createHash('sha256').update(data).digest('hex');
}

export interface OccConflictDiff {
  changedLines: number[];
  compactDiff: string;
}

/**
 * Build a compact 1-based line diff summary for OCC `-32001` error payloads,
 * capped at `maxLines` lines and 2048 characters so conflicts stay actionable
 * without inflating agent context.
 */
export function computeOccConflictDiff(
  expectedText: string,
  actualText: string,
  maxLines = 20
): OccConflictDiff {
  const expectedLines = expectedText.split(/\r?\n/);
  const actualLines = actualText.split(/\r?\n/);
  const limit = Math.max(expectedLines.length, actualLines.length);
  const changedLines: number[] = [];
  const diffLines: string[] = [];

  for (let i = 0; i < limit; i += 1) {
    const exp = expectedLines[i];
    const act = actualLines[i];
    if (exp === act) continue;
    const lineNo = i + 1;
    changedLines.push(lineNo);
    if (diffLines.length < maxLines) {
      if (exp !== undefined && act !== undefined) {
        diffLines.push(`L${lineNo}: -${exp.slice(0, 120)} | +${act.slice(0, 120)}`);
      } else if (exp === undefined && act !== undefined) {
        diffLines.push(`L${lineNo}: +${act.slice(0, 120)}`);
      } else if (exp !== undefined) {
        diffLines.push(`L${lineNo}: -${exp.slice(0, 120)}`);
      }
    }
  }

  let compactDiff = diffLines.join('\n');
  if (compactDiff.length > 2048) {
    compactDiff = compactDiff.slice(0, 2033) + '\n...(truncated)';
  }
  return { changedLines, compactDiff };
}
