import { describe, expect, it } from "vitest";
import { prisma } from "../db.js";
import { createUserDirect } from "../../test/helpers.js";
import { hashToken } from "./auth.js";
import { consumeResetToken, createResetToken, RESET_TOKEN_MINUTES } from "./passwordReset.js";

const MIN = 60 * 1000;
const T0 = new Date("2026-01-15T10:00:00.000Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * MIN);

describe("createResetToken", () => {
  it("returns a 64-hex token and stores only its SHA-256 hash, valid for 30 minutes", async () => {
    const user = await createUserDirect("anna", "correct-horse", "anna@example.com");
    const token = await createResetToken(user.id, prisma, T0);

    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const rows = await prisma.passwordResetToken.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(hashToken(token));
    expect(rows[0].id).not.toBe(token);
    expect(rows[0].userId).toBe(user.id);
    expect(rows[0].usedAt).toBeNull();
    expect(rows[0].expiresAt.getTime()).toBe(at(RESET_TOKEN_MINUTES).getTime());
    expect(RESET_TOKEN_MINUTES).toBe(30);
  });

  it("invalidates the user's earlier tokens, so only the newest link works", async () => {
    const user = await createUserDirect("anna", "correct-horse", "anna@example.com");
    const first = await createResetToken(user.id, prisma, T0);
    const second = await createResetToken(user.id, prisma, T0);

    expect(await prisma.passwordResetToken.count()).toBe(1);
    expect(await consumeResetToken(first, prisma, at(1))).toBeNull();
    expect(await consumeResetToken(second, prisma, at(1))).toBe(user.id);
  });

  it("deletes expired and used tokens of every user but keeps other users' valid tokens", async () => {
    const anna = await createUserDirect("anna", "correct-horse", "anna@example.com");
    const ben = await createUserDirect("ben", "correct-horse", "ben@example.com");
    const carl = await createUserDirect("carl", "correct-horse", "carl@example.com");
    const dora = await createUserDirect("dora", "correct-horse", "dora@example.com");
    await prisma.passwordResetToken.createMany({
      data: [
        { id: "ben-expired", userId: ben.id, expiresAt: at(-1) },
        { id: "carl-used", userId: carl.id, expiresAt: at(20), usedAt: at(-5) },
        { id: "dora-valid", userId: dora.id, expiresAt: at(20) },
      ],
    });

    await createResetToken(anna.id, prisma, T0);

    const rows = await prisma.passwordResetToken.findMany({ orderBy: { userId: "asc" } });
    expect(rows.map((r) => r.userId)).toEqual([anna.id, dora.id]);
    expect(rows.map((r) => r.id)).toContain("dora-valid");
  });
});

describe("consumeResetToken", () => {
  it("returns the user id once, then null (single use)", async () => {
    const user = await createUserDirect("anna", "correct-horse", "anna@example.com");
    const token = await createResetToken(user.id, prisma, T0);

    expect(await consumeResetToken(token, prisma, at(5))).toBe(user.id);
    expect(await consumeResetToken(token, prisma, at(6))).toBeNull();
    const row = await prisma.passwordResetToken.findUniqueOrThrow({ where: { id: hashToken(token) } });
    expect(row.usedAt?.getTime()).toBe(at(5).getTime());
  });

  it("accepts a token just before expiry and rejects it at and after expiry", async () => {
    const user = await createUserDirect("anna", "correct-horse", "anna@example.com");
    const a = await createResetToken(user.id, prisma, T0);
    expect(await consumeResetToken(a, prisma, at(29.99))).toBe(user.id);

    const b = await createResetToken(user.id, prisma, T0);
    expect(await consumeResetToken(b, prisma, at(30))).toBeNull();

    const c = await createResetToken(user.id, prisma, T0);
    expect(await consumeResetToken(c, prisma, at(31))).toBeNull();
    // A rejected (expired) token is not marked as used.
    const row = await prisma.passwordResetToken.findUniqueOrThrow({ where: { id: hashToken(c) } });
    expect(row.usedAt).toBeNull();
  });

  it("returns null for an unknown, empty or hash-instead-of-token value", async () => {
    const user = await createUserDirect("anna", "correct-horse", "anna@example.com");
    const token = await createResetToken(user.id, prisma, T0);

    expect(await consumeResetToken("f".repeat(64), prisma, at(1))).toBeNull();
    expect(await consumeResetToken("", prisma, at(1))).toBeNull();
    // Someone who can read the DB only sees the hash; the hash itself is not a valid token.
    expect(await consumeResetToken(hashToken(token), prisma, at(1))).toBeNull();
    expect(await consumeResetToken(token, prisma, at(1))).toBe(user.id);
  });

  it("lets exactly one of two concurrent calls with the same token succeed", async () => {
    const user = await createUserDirect("anna", "correct-horse", "anna@example.com");
    const token = await createResetToken(user.id);

    const results = await Promise.all([consumeResetToken(token), consumeResetToken(token)]);

    expect(results.filter((r) => r === user.id)).toHaveLength(1);
    expect(results.filter((r) => r === null)).toHaveLength(1);
  });

  it("lets exactly one of many concurrent calls succeed", async () => {
    const user = await createUserDirect("anna", "correct-horse", "anna@example.com");
    const token = await createResetToken(user.id);

    const results = await Promise.all(Array.from({ length: 8 }, () => consumeResetToken(token)));

    expect(results.filter((r) => r === user.id)).toHaveLength(1);
    expect(results.filter((r) => r === null)).toHaveLength(7);
  });
});
