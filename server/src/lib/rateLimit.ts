/**
 * Tiny in-memory fixed-window rate limiter (no dependency). Per process only, so limits reset on restart.
 * No `trust proxy`: behind the Vite dev proxy every LAN device shares one IP, so per-account and
 * per-username keys are the main protection and per-IP limits are deliberately loose.
 */

type Entry = { count: number; resetAt: number };

const entries = new Map<string, Entry>();

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;

/** Thrown by route handlers when a limit is hit; the central error handler answers 429. */
export class TooManyRequestsError extends Error {
  constructor(message = "Too many attempts. Please wait a while and try again.") {
    super(message);
    this.name = "TooManyRequestsError";
  }
}

/** Drops every entry whose window has ended. The map stays small, so a full sweep per access is cheap. */
function prune(now: number) {
  for (const [key, entry] of entries) if (entry.resetAt <= now) entries.delete(key);
}

/** Counts one hit for `key`. Returns true while the count is within `limit` for the current window. */
export function hit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  prune(now);
  let entry = entries.get(key);
  if (!entry) {
    entry = { count: 0, resetAt: now + windowMs };
    entries.set(key, entry);
  }
  entry.count++;
  return entry.count <= limit;
}

/** True when `key` has already used up `limit` hits in its current window. Does not count a hit. */
export function isLimited(key: string, limit: number, now = Date.now()): boolean {
  prune(now);
  const entry = entries.get(key);
  return entry !== undefined && entry.count >= limit;
}

/**
 * Gives back one hit counted by `hit` (e.g. an attempt reserved before slow work that turned out to succeed).
 * Never goes below zero; an entry that drops to zero is removed.
 */
export function release(key: string) {
  const entry = entries.get(key);
  if (!entry) return;
  entry.count--;
  if (entry.count <= 0) entries.delete(key);
}

/** Forgets one key, e.g. after a successful login. */
export function clear(key: string) {
  entries.delete(key);
}

/** Forgets everything (tests). */
export function reset() {
  entries.clear();
}

/** Number of tracked keys (tests, diagnostics). */
export function size(): number {
  return entries.size;
}
