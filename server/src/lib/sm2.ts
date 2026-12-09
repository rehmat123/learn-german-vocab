import { addDays } from "./dates.js";

export interface SrsState {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
}

export interface SrsResult extends SrsState {
  dueAt: Date;
}

export const MIN_EASE = 1.3;

/**
 * SM-2 scheduling. `quality` is 0–5 (>= 3 means recalled).
 * Due dates land on local midnight so a word is "due" for the whole day.
 */
export function schedule(state: SrsState, quality: number, now: Date = new Date()): SrsResult {
  const q = Math.max(0, Math.min(5, Math.round(quality)));
  let { easeFactor, intervalDays, repetitions } = state;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    repetitions += 1;
    if (repetitions === 1) intervalDays = 1;
    else if (repetitions === 2) intervalDays = 6;
    else intervalDays = Math.max(1, Math.round(intervalDays * easeFactor));
  }

  easeFactor = Math.max(MIN_EASE, easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  easeFactor = Math.round(easeFactor * 100) / 100;

  return { easeFactor, intervalDays, repetitions, dueAt: addDays(now, intervalDays) };
}

/** Multiple-choice grading: wrong = 1, correct but slow = 4, correct and quick = 5. */
export function qualityFrom(correct: boolean, responseMs: number): number {
  if (!correct) return 1;
  return responseMs < 5000 ? 5 : 4;
}
