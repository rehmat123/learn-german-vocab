import type { Request } from "express";
import { describe, expect, it } from "vitest";
import { prisma } from "../db.js";
import { createUserDirect } from "../../test/helpers.js";
import {
  bearerToken,
  createSession,
  getAuth,
  hashPassword,
  hashToken,
  newSessionToken,
  parseCookies,
  requestToken,
  verifyPassword,
} from "./auth.js";

const withAuth = (authorization?: string, cookie?: string) => ({ headers: { authorization, cookie } });

describe("hashPassword / verifyPassword", () => {
  it("accepts the password a hash was made from", async () => {
    const hash = await hashPassword("correct-horse");
    expect(await verifyPassword("correct-horse", hash)).toBe(true);
  });

  it("rejects a wrong password", async () => {
    const hash = await hashPassword("correct-horse");
    expect(await verifyPassword("correct-horsE", hash)).toBe(false);
  });

  it("uses a random salt, so the same password gives different hashes", async () => {
    const [a, b] = await Promise.all([hashPassword("same-password"), hashPassword("same-password")]);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  });

  it.each([
    ["empty (unclaimed legacy user)", ""],
    ["wrong scheme", "bcrypt$abcd$abcd"],
    ["too few parts", "scrypt$abcd"],
    ["non-hex salt", `scrypt$zz$${"a".repeat(128)}`],
    ["hash of wrong length", "scrypt$abcd$abcd"],
  ])("returns false (never throws) for a %s stored hash", async (_label, stored) => {
    expect(await verifyPassword("anything", stored)).toBe(false);
  });
});

describe("tokens", () => {
  it("newSessionToken returns 64 hex chars and differs per call", () => {
    const a = newSessionToken();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(newSessionToken()).not.toBe(a);
  });

  it("hashToken is a deterministic SHA-256 hex digest that differs from the token", () => {
    const token = newSessionToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toBe(token);
  });
});

describe("bearerToken", () => {
  it.each([
    ["Bearer abc123", "abc123"],
    ["bearer abc123", "abc123"],
    ["BEARER abc123", "abc123"],
    ["Bearer    abc123   ", "abc123"],
    ["  Bearer abc123", "abc123"],
  ])("parses %j", (header, expected) => {
    expect(bearerToken(withAuth(header))).toBe(expected);
  });

  it.each([
    ["missing header", undefined],
    ["empty header", ""],
    ["scheme only", "Bearer"],
    ["empty token", "Bearer   "],
    ["Basic scheme", "Basic dXNlcjpwYXNz"],
    ["two tokens", "Bearer abc def"],
    ["no space after scheme", "Bearerabc"],
  ])("returns undefined for %s", (_label, header) => {
    expect(bearerToken(withAuth(header))).toBeUndefined();
  });
});

describe("parseCookies", () => {
  it("returns an empty object for a missing header", () => {
    expect(parseCookies(undefined)).toEqual({});
    expect(parseCookies("")).toEqual({});
  });

  it("parses several cookies and trims whitespace", () => {
    expect(parseCookies("a=1;  sid=abc ; b=2")).toEqual({ a: "1", sid: "abc", b: "2" });
  });

  it("skips parts without '=' or without a name", () => {
    expect(parseCookies("junk; =value; sid=abc")).toEqual({ sid: "abc" });
  });

  it("keeps '=' inside the value", () => {
    expect(parseCookies("x=a=b=c")).toEqual({ x: "a=b=c" });
  });

  it("URI-decodes values and keeps malformed encodings raw", () => {
    expect(parseCookies("x=hello%20world; y=%E0%A4%A")).toEqual({ x: "hello world", y: "%E0%A4%A" });
  });
});

describe("requestToken", () => {
  it("prefers the bearer header over the cookie", () => {
    expect(requestToken(withAuth("Bearer from-header", "sid=from-cookie"))).toEqual({
      token: "from-header",
      via: "bearer",
    });
  });

  it("falls back to the sid cookie", () => {
    expect(requestToken(withAuth(undefined, "other=1; sid=from-cookie"))).toEqual({
      token: "from-cookie",
      via: "cookie",
    });
  });

  it("falls back to the cookie when the authorization header is not a bearer token", () => {
    expect(requestToken(withAuth("Basic abc", "sid=from-cookie"))?.via).toBe("cookie");
  });

  it("returns undefined without a token, including an empty sid cookie", () => {
    expect(requestToken(withAuth())).toBeUndefined();
    expect(requestToken(withAuth(undefined, "sid="))).toBeUndefined();
  });
});

describe("getAuth", () => {
  it("throws on a request that did not pass requireAuth", () => {
    expect(() => getAuth({} as Request)).toThrow(/without an authenticated session/);
  });

  it("returns the auth context set by requireAuth", () => {
    const req = { userId: 2, sessionId: "abc", authVia: "bearer" } as unknown as Request;
    expect(getAuth(req)).toEqual({ userId: 2, sessionId: "abc", authVia: "bearer" });
  });
});

describe("createSession", () => {
  it("stores only the token hash and a 30-day expiry", async () => {
    const user = await createUserDirect("anna", "correct-horse");
    const before = Date.now();
    const { token, expiresAt } = await createSession(user.id);

    const rows = await prisma.session.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(hashToken(token));
    expect(rows[0].id).not.toBe(token);
    const days = (expiresAt.getTime() - before) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(29.99);
    expect(days).toBeLessThanOrEqual(30.01);
  });

  it("deletes the user's expired sessions but not other users' or unexpired ones", async () => {
    const anna = await createUserDirect("anna", "correct-horse");
    const ben = await createUserDirect("ben", "correct-horse");
    const past = new Date(Date.now() - 1000);
    const future = new Date(Date.now() + 60 * 60 * 1000);
    await prisma.session.createMany({
      data: [
        { id: "anna-expired", userId: anna.id, expiresAt: past },
        { id: "anna-valid", userId: anna.id, expiresAt: future },
        { id: "ben-expired", userId: ben.id, expiresAt: past },
      ],
    });

    await createSession(anna.id);

    const ids = (await prisma.session.findMany({ select: { id: true } })).map((s) => s.id);
    expect(ids).not.toContain("anna-expired");
    expect(ids).toContain("anna-valid");
    expect(ids).toContain("ben-expired");
  });
});
