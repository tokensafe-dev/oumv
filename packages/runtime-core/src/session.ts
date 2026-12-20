import crypto from 'node:crypto';

export const DEFAULT_RATE_LIMIT = 600;
export const DEFAULT_RATE_WINDOW_SECONDS = 60;
export const MAX_RATE_LIMIT_REQUESTS = 10000;

interface SessionState {
  expiresAt: number;
  binding?: string;
  limit: number;
  windowStart: number;
  used: number;
}

/** SHA-256 of the configured auth token; empty tokens map to `''`. */
export function credentialFingerprint(token: string | null | undefined): string {
  const value = String(token ?? '');
  if (!value) return '';
  return crypto.createHash('sha256').update(value, 'utf-8').digest('hex');
}

/** In-memory session registry tracking expiry, credential binding, and per-minute budgets (§3.2). */
export class SessionRegistry {
  private readonly sessions = new Map<string, SessionState>();
  readonly ttlSeconds: number;

  constructor(ttlSeconds = 3600) {
    this.ttlSeconds = Math.max(Math.floor(ttlSeconds), 1);
  }

  create(): string {
    return this.createGranted(this.ttlSeconds, 0).id;
  }

  createWithTtl(ttlSeconds: number): { id: string; ttlSeconds: number } {
    this.pruneExpired(Date.now());
    const granted = Math.min(Math.max(Math.floor(ttlSeconds), 1), 86400);
    const id = `sess-${crypto.randomBytes(8).toString('hex')}`;
    this.sessions.set(id, {
      expiresAt: Date.now() + granted * 1000,
      limit: DEFAULT_RATE_LIMIT,
      windowStart: Date.now(),
      used: 0,
    });
    return { id, ttlSeconds: granted };
  }

  createGranted(
    ttlSeconds: number,
    requestedLimit = 0,
    binding = ''
  ): { id: string; ttlSeconds: number; limit: number; windowSeconds: number } {
    this.pruneExpired(Date.now());
    const granted = Math.min(Math.max(Math.floor(ttlSeconds), 1), 86400);
    const requested =
      Number.isFinite(requestedLimit) && requestedLimit > 0
        ? Math.min(Math.max(Math.floor(requestedLimit), 1), MAX_RATE_LIMIT_REQUESTS)
        : DEFAULT_RATE_LIMIT;
    const limit = requested;
    const id = `sess-${crypto.randomBytes(8).toString('hex')}`;
    this.sessions.set(id, {
      expiresAt: Date.now() + granted * 1000,
      binding,
      limit,
      windowStart: Date.now(),
      used: 0,
    });
    return { id, ttlSeconds: granted, limit, windowSeconds: DEFAULT_RATE_WINDOW_SECONDS };
  }

  consume(id?: string | null, binding = ''): number | null {
    if (!id) return null;
    const state = this.sessions.get(id);
    if (!state || state.limit <= 0) return null;
    if ((state.binding ?? '') !== binding) return null;
    const now = Date.now();
    if (now > state.expiresAt) {
      this.sessions.delete(id);
      return null;
    }
    if (now - state.windowStart >= DEFAULT_RATE_WINDOW_SECONDS * 1000) {
      state.windowStart = now;
      state.used = 0;
    }
    if (state.used >= state.limit) {
      return Math.max(state.windowStart + DEFAULT_RATE_WINDOW_SECONDS * 1000 - now, 1);
    }
    state.used += 1;
    return null;
  }

  validate(id?: string | null, binding = ''): boolean {
    if (!id) return true;
    const state = this.sessions.get(id);
    if (state === undefined) return false;
    if ((state.binding ?? '') !== binding) {
      return false;
    }
    if (Date.now() > state.expiresAt) {
      this.sessions.delete(id);
      return false;
    }
    return true;
  }

  delete(id?: string | null): boolean {
    if (!id) return false;
    return this.sessions.delete(id);
  }

  pruneExpired(now = Date.now()): number {
    let removed = 0;
    for (const [id, state] of this.sessions) {
      if (now > state.expiresAt) {
        this.sessions.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  count(): number {
    return this.sessions.size;
  }
}
