import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from './fs-atomic.js';
import { computeContentVersion, computeOccConflictDiff } from './occ.js';

export const MAX_BATCH_ITEMS = 16;

const ERR_CONFLICT = -32001;
const ERR_SYNTAX = -32002;
const ERR_SECURITY = -32003;
const ERR_UNSUPPORTED = -32006;
const ERR_RESOURCE_NOT_FOUND = -32009;
const ERR_VALIDATION_FAILED = -32011;
const ERR_INVALID_PARAMS = -32602;
const ERR_INTERNAL = -32603;

export interface BatchHunk {
  target: string;
  replacement: string;
  startLine?: number | string;
  endLine?: number | string;
  replaceAll?: boolean;
}

export interface BatchItem {
  path: string;
  filePath?: string;
  mode?: string;
  expectedVersion?: string;
  replacement?: string;
  source?: string;
  hunks?: BatchHunk[];
}

export interface BatchEditRecord {
  path: string;
  newVersion: string;
  created?: boolean;
  hunksApplied?: number;
}

export type BatchPatchOutcome =
  | { ok: true; text: string }
  | { ok: false; code: number; message: string; data?: Record<string, unknown> };

export type BatchEditOutcome =
  | { ok: true; result: { status: 'APPLIED'; edits: BatchEditRecord[] } }
  | { ok: false; code: number; message: string; data?: Record<string, unknown> };

export interface BatchEditOptions {
  rootDir: string;
  edits: unknown[];
  resolvePath: (relPath: string) => string;
  syntaxCheck: (text: string, relPath: string, absolute: string) => void;
  applyPatchHunks: (source: string, hunks: BatchHunk[]) => BatchPatchOutcome;
}

interface StagedItem {
  relPath: string;
  absolute: string;
  mode: 'replace' | 'create' | 'patch';
  text: string;
  existed: boolean;
  previous: string | null;
  hunksApplied?: number;
}

/**
 * Validate and stage all edits in `options.edits`, then write atomically with
 * reverse-order rollback on I/O failure. Enriches `-32001` version mismatches
 * with `changedLines` and `compactDiff`.
 */
export function applyEditBatch(options: BatchEditOptions): BatchEditOutcome {
  const { edits, rootDir } = options;
  if (!Array.isArray(edits) || edits.length === 0) {
    return {
      ok: false,
      code: ERR_VALIDATION_FAILED,
      message: 'VALIDATION_FAILED: edits must be a non-empty array',
      data: { reason: 'edits_required' },
    };
  }
  if (edits.length > MAX_BATCH_ITEMS) {
    return {
      ok: false,
      code: ERR_VALIDATION_FAILED,
      message: `VALIDATION_FAILED: a batch carries at most ${MAX_BATCH_ITEMS} edits, got ${edits.length}`,
      data: { reason: 'batch_too_large' },
    };
  }

  const seen = new Set<string>();
  const staged: StagedItem[] = [];

  for (let index = 0; index < edits.length; index += 1) {
    const raw = (edits[index] ?? {}) as BatchItem;
    const relPath = String(raw.path || raw.filePath || '');
    const itemError = (code: number, message: string, data: Record<string, unknown> = {}) => ({
      ok: false as const,
      code,
      message,
      data: { ...data, editIndex: index, path: relPath },
    });

    if (!relPath) {
      return itemError(ERR_VALIDATION_FAILED, `VALIDATION_FAILED: edit ${index} has no path`, {
        reason: 'path_required',
      });
    }
    const normalizedRel = path.posix.normalize(relPath.replace(/\\/g, '/')).replace(/^\.\//, '');
    if (seen.has(normalizedRel)) {
      return itemError(ERR_VALIDATION_FAILED, `VALIDATION_FAILED: edit ${index} repeats path ${JSON.stringify(relPath)}`, {
        reason: 'duplicate_path',
      });
    }
    seen.add(normalizedRel);

    const mode = String(raw.mode || 'replace').toLowerCase();
    const rawMode = raw.mode === undefined || raw.mode === null ? '' : String(raw.mode).trim();
    const scopedField = String((raw as any).symbol ?? '').trim()
      ? 'symbol'
      : Array.isArray(raw.hunks) && raw.hunks.length > 0
        ? 'hunks'
        : String((raw as any).renameTo ?? '').trim()
          ? 'renameTo'
          : '';
    if (scopedField && (rawMode === '' || mode === 'replace')) {
      return itemError(ERR_INVALID_PARAMS, `INVALID_PARAMS: mode is required when ${scopedField} is present`, {
        reason: `mode_required_with_${scopedField === 'renameTo' ? 'rename_to' : scopedField}`,
      });
    }
    if (mode !== 'replace' && mode !== 'create' && mode !== 'patch') {
      return itemError(ERR_UNSUPPORTED, `UNSUPPORTED_CAPABILITY: batch mode ${JSON.stringify(mode)} is not available`, {
        reason: 'unsupported_mode',
      });
    }

    let absolute: string;
    try {
      absolute = options.resolvePath(relPath);
    } catch (error: any) {
      return itemError(ERR_SECURITY, String(error?.message || error));
    }
    if (seen.has(absolute)) {
      return itemError(ERR_VALIDATION_FAILED, `VALIDATION_FAILED: edit ${index} repeats path ${JSON.stringify(relPath)}`, {
        reason: 'duplicate_path',
      });
    }
    seen.add(absolute);

    const exists = fs.existsSync(absolute);
    if (mode === 'create') {
      const text = String(raw.replacement ?? raw.source ?? '');
      if (!text) {
        return itemError(ERR_VALIDATION_FAILED, `VALIDATION_FAILED: edit ${index} (create) needs replacement`, {
          reason: 'replacement_required',
        });
      }
      if (raw.expectedVersion) {
        return itemError(ERR_VALIDATION_FAILED, `VALIDATION_FAILED: edit ${index} (create) must omit expectedVersion`, {
          reason: 'create_forbids_version',
        });
      }
      if (exists) {
        return itemError(ERR_CONFLICT, `CONFLICT_DETECTED: ${relPath} already exists`, { reason: 'file_exists' });
      }
      try {
        options.syntaxCheck(text, relPath, absolute);
      } catch (error: any) {
        return itemError(ERR_SYNTAX, `SYNTAX_ERROR: pre-flight parse failed for ${relPath}: ${error?.message ?? error}`);
      }
      staged.push({ relPath, absolute, mode, text, existed: false, previous: null });
      continue;
    }

    if (!exists) return itemError(ERR_RESOURCE_NOT_FOUND, `RESOURCE_NOT_FOUND: ${relPath} does not exist`);
    const rawBytes = fs.readFileSync(absolute);
    const previous = rawBytes.toString('utf-8');
    const currentVersion = computeContentVersion(rawBytes);

    let nextText = '';
    let hunksApplied: number | undefined;
    if (mode === 'replace') {
      nextText = String(raw.replacement ?? raw.source ?? '');
      if (!nextText) {
        return itemError(ERR_VALIDATION_FAILED, `VALIDATION_FAILED: edit ${index} (replace) needs replacement`, {
          reason: 'replacement_required',
        });
      }
    } else {
      const hunks = Array.isArray(raw.hunks) ? raw.hunks : [];
      if (hunks.length === 0) {
        return itemError(ERR_VALIDATION_FAILED, `VALIDATION_FAILED: edit ${index} (patch) needs hunks`, {
          reason: 'hunks_required',
        });
      }
      const patched = options.applyPatchHunks(previous, hunks);
      if (!patched.ok) {
        const { hunk, ...rest } = (patched.data ?? {}) as Record<string, unknown>;
        return itemError(patched.code, patched.message, {
          ...rest,
          ...(typeof hunk === 'number' ? { hunkIndex: hunk } : {}),
        });
      }
      nextText = patched.text;
      hunksApplied = hunks.length;
    }

    try {
      options.syntaxCheck(nextText, relPath, absolute);
    } catch (error: any) {
      return itemError(ERR_SYNTAX, `SYNTAX_ERROR: pre-flight parse failed for ${relPath}: ${error?.message ?? error}`);
    }
    if (!raw.expectedVersion || typeof raw.expectedVersion !== 'string') {
      return itemError(ERR_VALIDATION_FAILED, `VALIDATION_FAILED: edit ${index} needs expectedVersion`, {
        reason: 'expected_version_required',
      });
    }
    if (raw.expectedVersion !== currentVersion) {
      const diff = computeOccConflictDiff(nextText, previous);
      return itemError(
        ERR_CONFLICT,
        `CONFLICT_DETECTED: ${relPath} version mismatch: expected ${raw.expectedVersion}, current is ${currentVersion}`,
        {
          reason: 'version_mismatch',
          expectedVersion: raw.expectedVersion,
          actualVersion: currentVersion,
          changedLines: diff.changedLines,
          compactDiff: diff.compactDiff,
        }
      );
    }
    staged.push({
      relPath,
      absolute,
      mode: mode as 'replace' | 'patch',
      text: nextText,
      existed: true,
      previous,
      hunksApplied,
    });
  }

  const written: StagedItem[] = [];
  try {
    for (const item of staged) {
      writeFileAtomic(item.absolute, item.text);
      written.push(item);
    }
  } catch (error: any) {
    for (const item of written.reverse()) {
      try {
        if (item.existed && item.previous !== null) writeFileAtomic(item.absolute, item.previous);
        else fs.rmSync(item.absolute, { force: true });
      } catch {
        // Best-effort rollback on partial I/O failure.
      }
    }
    return {
      ok: false,
      code: ERR_INTERNAL,
      message: `INTERNAL_ERROR: batch write failed: ${error?.message ?? error}`,
      data: { rolledBack: true, restored: written.map((item) => item.relPath) },
    };
  }

  return {
    ok: true,
    result: {
      status: 'APPLIED',
      edits: staged.map((item) => ({
        path: path.relative(rootDir, item.absolute),
        newVersion: computeContentVersion(item.text),
        ...(item.mode === 'create' ? { created: true } : {}),
        ...(item.hunksApplied === undefined ? {} : { hunksApplied: item.hunksApplied }),
      })),
    },
  };
}
