import fs from 'node:fs';
import path from 'node:path';
import { withDescriptorLockSync } from './file-lock.js';
import {
  getCanonicalWorkspaceRoot,
  getTokensafeHomeDir,
  getWorkspaceRuntimeId,
  writeFileAtomic,
} from './fs-atomic.js';

export type RuntimeDescriptorProfile = 'frontend' | 'backend';

export interface DescriptorOptions {
  env?: Record<string, string | undefined>;
  fallbackHome?: string;
}

/** Global per-workspace runtime descriptor file under `$TOKENSAFE_HOME/runtimes/<id>.json`. */
export function getGlobalRuntimeDescriptorPath(rootDir: string, options: DescriptorOptions = {}): string {
  return path.join(
    getTokensafeHomeDir(options.env, options.fallbackHome),
    'runtimes',
    `${getWorkspaceRuntimeId(rootDir)}.json`
  );
}

/** Global per-workspace contracts descriptor path under `$TOKENSAFE_HOME/contracts/<id>.json`. */
export function getGlobalContractsPath(rootDir: string, options: DescriptorOptions = {}): string {
  return path.join(
    getTokensafeHomeDir(options.env, options.fallbackHome),
    'contracts',
    `${getWorkspaceRuntimeId(rootDir)}.json`
  );
}

/**
 * True only when `.gitignore` explicitly excludes `.tokensafe/` so session tokens
 * are never written inside tracked worktrees.
 */
function tokensafeIgnoredByFile(filePath: string): boolean | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const content = fs.readFileSync(filePath, 'utf-8');
    let matched: boolean | null = null;
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.replace(/#.*$/, '').trim();
      if (!line) continue;
      if (/^!\/?\.tokensafe\/?(?:\*\*|\*)?$/.test(line)) {
        matched = false;
      } else if (/^\/?\.tokensafe(?:\/(?:\*\*|\*)?)?$/.test(line)) {
        matched = true;
      }
    }
    return matched;
  } catch {
    return null;
  }
}

export function isTokensafeIgnoredInRepo(rootDir: string): boolean {
  const gitignore = tokensafeIgnoredByFile(path.join(rootDir, '.gitignore'));
  if (gitignore !== null) return gitignore;
  const exclude = tokensafeIgnoredByFile(path.join(rootDir, '.git', 'info', 'exclude'));
  return exclude === true;
}

function updateJsonDescriptorFile(
  filePath: string,
  updater: (existing: Record<string, any>) => Record<string, any> | null
): void {
  try {
    withDescriptorLockSync(filePath, () => {
      let existing: Record<string, any> = {};
      if (fs.existsSync(filePath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) existing = parsed;
        } catch {
          existing = {};
        }
      }
      const next = updater(existing);
      if (next === null) {
        if (fs.existsSync(filePath)) {
          fs.rmSync(filePath, { force: true });
        }
        return;
      }
      writeFileAtomic(filePath, JSON.stringify(next, null, 2) + '\n', 0o600);
    });
  } catch {
    // Descriptor registration failures are non-fatal for dev server startup.
  }
}

/** Write or update one profile section (`frontend` or `backend`) with 0600 atomic I/O and PID ownership. */
export function writeWorkspaceRuntimeDescriptor(
  rootDir: string,
  section: RuntimeDescriptorProfile,
  entry: Record<string, unknown>,
  options: DescriptorOptions = {}
): string {
  const canonicalRoot = getCanonicalWorkspaceRoot(rootDir);
  const globalFile = getGlobalRuntimeDescriptorPath(rootDir, options);
  const token =
    typeof entry.authToken === 'string' && entry.authToken
      ? entry.authToken
      : typeof entry.sessionToken === 'string' && entry.sessionToken
        ? entry.sessionToken
        : undefined;
  const enrichedEntry: Record<string, unknown> = {
    ...entry,
    pid: process.pid,
    ...(token ? { authToken: token, sessionToken: token } : {}),
  };
  const updater = (existing: Record<string, any>) => ({
    ...existing,
    workspaceRoot: canonicalRoot,
    pid: process.pid,
    updatedAt: Date.now(),
    [section]: enrichedEntry,
  });

  updateJsonDescriptorFile(globalFile, updater);

  if (isTokensafeIgnoredInRepo(rootDir)) {
    const localFile = path.join(rootDir, '.tokensafe', 'runtime.json');
    updateJsonDescriptorFile(localFile, updater);
  }
  return globalFile;
}

/** Clear only this process's profile section while keeping any sibling profile alive. */
export function clearWorkspaceRuntimeDescriptor(
  rootDir: string,
  section: RuntimeDescriptorProfile,
  options: DescriptorOptions = {}
): void {
  const other: RuntimeDescriptorProfile = section === 'frontend' ? 'backend' : 'frontend';
  const updater = (existing: Record<string, any>) => {
    if (!existing || typeof existing !== 'object' || Object.keys(existing).length === 0) return null;
    const sectionPid = existing[section]?.pid;
    if (sectionPid !== undefined) {
      if (sectionPid !== process.pid) return existing;
    } else if (existing.pid && existing.pid !== process.pid) {
      return existing;
    }
    const copy = { ...existing };
    delete copy[section];
    if (!copy.frontend && !copy.backend) {
      return null;
    }
    if (copy[other]?.pid) {
      copy.pid = copy[other].pid;
    }
    copy.updatedAt = Date.now();
    return copy;
  };

  updateJsonDescriptorFile(getGlobalRuntimeDescriptorPath(rootDir, options), updater);
  const localFile = path.join(rootDir, '.tokensafe', 'runtime.json');
  if (fs.existsSync(localFile)) {
    updateJsonDescriptorFile(localFile, updater);
  }
}
