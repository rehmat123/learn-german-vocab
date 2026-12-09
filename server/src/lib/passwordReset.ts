import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { hashToken, newSessionToken } from "./auth.js";

export const RESET_TOKEN_MINUTES = 30;
const RESET_TOKEN_MS = RESET_TOKEN_MINUTES * 60 * 1000;

/**
 * Creates a single-use reset token for the user and returns the plain token (only its SHA-256 is stored).
 * Deletes all of the user's earlier tokens, so only the newest link works, plus every expired or used
 * token of any user (cheap cleanup).
 */
export async function createResetToken(
  userId: number,
  db: Prisma.TransactionClient = prisma,
  now = new Date(),
): Promise<string> {
  await db.passwordResetToken.deleteMany({
    where: { OR: [{ userId }, { usedAt: { not: null } }, { expiresAt: { lte: now } }] },
  });
  const token = newSessionToken();
  await db.passwordResetToken.create({
    data: { id: hashToken(token), userId, expiresAt: new Date(now.getTime() + RESET_TOKEN_MS) },
  });
  return token;
}

/**
 * Marks the token as used and returns its user id, or null if it is unknown, expired or already used.
 * The conditional updateMany is atomic, so of two concurrent calls with the same token exactly one wins.
 */
export async function consumeResetToken(
  token: string,
  db: Prisma.TransactionClient = prisma,
  now = new Date(),
): Promise<number | null> {
  if (!token) return null;
  const id = hashToken(token);
  const { count } = await db.passwordResetToken.updateMany({
    where: { id, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (count !== 1) return null;
  const row = await db.passwordResetToken.findUnique({ where: { id }, select: { userId: true } });
  return row?.userId ?? null;
}
