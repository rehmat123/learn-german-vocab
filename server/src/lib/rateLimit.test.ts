import { describe, expect, it } from "vitest";
import { clear, hit, HOUR, isLimited, MINUTE, release, reset, size, TooManyRequestsError } from "./rateLimit.js";

// All calls inject `now`, so nothing depends on the real clock. resetDb() (beforeEach) calls reset().
const T0 = 1_000_000;

describe("rateLimit", () => {
  it("allows `limit` hits in a window and blocks the next one", () => {
    for (let i = 0; i < 3; i++) expect(hit("k", 3, MINUTE, T0 + i)).toBe(true);
    expect(hit("k", 3, MINUTE, T0 + 10)).toBe(false);
    expect(hit("k", 3, MINUTE, T0 + 20)).toBe(false);
  });

  it("starts a new window once the old one has ended", () => {
    for (let i = 0; i < 4; i++) hit("k", 3, MINUTE, T0);
    expect(hit("k", 3, MINUTE, T0 + MINUTE - 1)).toBe(false);
    expect(hit("k", 3, MINUTE, T0 + MINUTE)).toBe(true);
  });

  it("counts keys independently", () => {
    for (let i = 0; i < 3; i++) hit("a", 3, HOUR, T0);
    expect(hit("a", 3, HOUR, T0)).toBe(false);
    expect(hit("b", 3, HOUR, T0)).toBe(true);
  });

  it("clear(key) forgets only that key", () => {
    for (let i = 0; i < 4; i++) {
      hit("a", 3, HOUR, T0);
      hit("b", 3, HOUR, T0);
    }
    clear("a");
    expect(hit("a", 3, HOUR, T0)).toBe(true);
    expect(hit("b", 3, HOUR, T0)).toBe(false);
  });

  it("release(key) gives back one hit of that key only", () => {
    for (let i = 0; i < 3; i++) {
      hit("a", 3, HOUR, T0);
      hit("b", 3, HOUR, T0);
    }
    expect(isLimited("a", 3, T0)).toBe(true);
    release("a");
    expect(isLimited("a", 3, T0)).toBe(false);
    expect(isLimited("b", 3, T0)).toBe(true);
    expect(hit("a", 3, HOUR, T0)).toBe(true);
    expect(hit("a", 3, HOUR, T0)).toBe(false);
  });

  it("release(key) removes an entry that drops to zero and ignores unknown keys", () => {
    hit("a", 3, HOUR, T0);
    release("a");
    expect(size()).toBe(0);
    release("a");
    release("unknown");
    expect(size()).toBe(0);
    expect(hit("a", 1, HOUR, T0)).toBe(true);
    expect(hit("a", 1, HOUR, T0)).toBe(false);
  });

  it("reset() forgets every key", () => {
    hit("a", 1, HOUR, T0);
    hit("b", 1, HOUR, T0);
    reset();
    expect(size()).toBe(0);
    expect(hit("a", 1, HOUR, T0)).toBe(true);
  });

  it("isLimited reports a used-up key without counting a hit", () => {
    hit("k", 2, HOUR, T0);
    expect(isLimited("k", 2, T0)).toBe(false);
    expect(isLimited("k", 2, T0)).toBe(false);
    hit("k", 2, HOUR, T0);
    expect(isLimited("k", 2, T0)).toBe(true);
    expect(isLimited("unknown", 2, T0)).toBe(false);
  });

  it("isLimited is false again after the window ends", () => {
    hit("k", 1, MINUTE, T0);
    expect(isLimited("k", 1, T0)).toBe(true);
    expect(isLimited("k", 1, T0 + MINUTE)).toBe(false);
  });

  it("prunes expired entries on access", () => {
    hit("short-1", 5, MINUTE, T0);
    hit("short-2", 5, MINUTE, T0);
    hit("long", 5, HOUR, T0);
    expect(size()).toBe(3);

    isLimited("anything", 5, T0 + MINUTE);
    expect(size()).toBe(1);
  });

  it("TooManyRequestsError has a user-facing default message", () => {
    const err = new TooManyRequestsError();
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("TooManyRequestsError");
    expect(err.message).toMatch(/Too many attempts/);
  });
});
