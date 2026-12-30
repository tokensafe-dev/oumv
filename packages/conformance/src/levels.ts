/**
 * Conformance level arithmetic shared by the legacy adapter suite and the
 * fixture-driven runner (spec §10): levels are cumulative, a skipped case is not
 * a pass, and a level must actually be exercised to be claimed.
 */
export type ConformanceLevel = 0 | 1 | 2 | 3;
export type LevelStatus = 'passed' | 'failed' | 'skipped';

export interface LevelInput {
  level: 1 | 2 | 3;
  status: LevelStatus;
}

function bucketByLevel(results: LevelInput[]): Record<1 | 2 | 3, { total: number; failed: number; skipped: number }> {
  const buckets: Record<1 | 2 | 3, { total: number; failed: number; skipped: number }> = {
    1: { total: 0, failed: 0, skipped: 0 },
    2: { total: 0, failed: 0, skipped: 0 },
    3: { total: 0, failed: 0, skipped: 0 },
  };
  for (const r of results) {
    const b = buckets[r.level];
    b.total += 1;
    if (r.status === 'failed') b.failed += 1;
    else if (r.status === 'skipped') b.skipped += 1;
  }
  return buckets;
}

/** Highest cumulative level whose cases (and all lower ones) all passed. */
export function determineConformanceLevel(results: LevelInput[]): ConformanceLevel {
  const buckets = bucketByLevel(results);
  let attained: ConformanceLevel = 0;
  for (const level of [1, 2, 3] as const) {
    const b = buckets[level];
    if (b.total === 0 || b.failed > 0 || b.skipped > 0) break;
    attained = level;
  }
  return attained;
}

/** Per-level verdicts; independent of the cumulative cap above. */
export function summarizeLevels(results: LevelInput[]): Record<1 | 2 | 3, LevelStatus> {
  const buckets = bucketByLevel(results);
  const out = {} as Record<1 | 2 | 3, LevelStatus>;
  for (const level of [1, 2, 3] as const) {
    const b = buckets[level];
    if (b.total === 0) out[level] = 'skipped';
    else if (b.failed > 0) out[level] = 'failed';
    else if (b.skipped > 0) out[level] = 'skipped';
    else out[level] = 'passed';
  }
  return out;
}
