/** §14.3 — run the build/test command and return structured diagnostics (optional extension, capability `verify.build`). */

import type { OumvCommonParams } from './envelope.js';

export interface BuildDiagnostic {
  severity: 'error' | 'warning' | 'info';
  source: 'build' | 'test' | 'hmr' | 'tool';
  message: string;
  file?: string;
  line?: number;
  tool?: string;
  reason?: string;
  ts?: number;
}

export interface BuildParams extends OumvCommonParams {
  command?: string;
  target?: string;
}

export interface BuildResult {
  status: 'passed' | 'failed' | 'skipped';
  command: string;
  /** §14.3 revision v1.39: whose command ran; `none` on a skip for an undeclared command. */
  commandSource?: 'client' | 'option' | 'policy' | 'project' | 'fallback' | 'none';
  diagnostics: BuildDiagnostic[];
  durationMs?: number;
  truncated?: boolean;
  /** Required when status is "skipped". */
  skipReason?: string;
}
