import { describe, expect, it } from "vitest";
import { MIN_EASE, qualityFrom, schedule } from "./sm2.js";

const fresh = { easeFactor: 2.5, intervalDays: 0, repetitions: 0 };
const now = new Date(2026, 11, 4, 15, 30);

describe("schedule (SM-2)", () => {
  it("grows intervals 1 → 6 → ~16 days on three perfect answers", () => {
    const r1 = schedule(fresh, 5, now);
    const r2 = schedule(r1, 5, now);
    const r3 = schedule(r2, 5, now);
    expect([r1.intervalDays, r2.intervalDays, r3.intervalDays]).toEqual([1, 6, 16]);
    expect(r3.repetitions).toBe(3);
    expect(r3.easeFactor).toBeCloseTo(2.8);
  });

  it("resets on a wrong answer and lowers ease", () => {
    const learned = { easeFactor: 2.5, intervalDays: 16, repetitions: 3 };
    const r = schedule(learned, 1, now);
    expect(r.repetitions).toBe(0);
    expect(r.intervalDays).toBe(1);
    expect(r.easeFactor).toBeLessThan(2.5);
  });

  it("never drops ease below the minimum", () => {
    let s = { ...fresh };
    for (let i = 0; i < 10; i++) s = schedule(s, 0, now);
    expect(s.easeFactor).toBe(MIN_EASE);
  });

  it("puts the due date on local midnight N days later", () => {
    const r = schedule(fresh, 5, now);
    expect(r.dueAt).toEqual(new Date(2026, 11, 5, 0, 0, 0, 0));
  });
});

describe("qualityFrom", () => {
  it("maps answers to SM-2 quality", () => {
    expect(qualityFrom(false, 1000)).toBe(1);
    expect(qualityFrom(true, 2000)).toBe(5);
    expect(qualityFrom(true, 9000)).toBe(4);
  });
});
