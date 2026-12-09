import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { Request, RequestHandler, Response } from "express";
import { prisma } from "../db.js";

export const SESSION_COOKIE = "sid";
export const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;
const KEY_LEN = 64;

declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth. Read through getAuth(req), never directly. */
      userId?: number;
      /** Token hash (= Session.id) of the current session. Set by requireAuth. */
      sessionId?: string;
      /** How the session token arrived. Set by requireAuth. */
      authVia?: AuthVia;
    }
  }
}

/** "web" gets the session as an httpOnly cookie; "app" (mobile and other non-browser clients) gets it in the body. */
export type AuthClient = "web" | "app";
export type AuthVia = "cookie" | "bearer";

function scryptAsync(password: string, salt: Buffer, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, keylen, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/** Returns "scrypt$<salt hex>$<hash hex>" with a random 16-byte salt. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEY_LEN);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

/** Constant-time check. Returns false (never throws) for an empty or malformed stored hash. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, saltHex, hashHex] = parts;
  if (!/^[0-9a-f]+$/.test(saltHex) || !/^[0-9a-f]+$/.test(hashHex) || hashHex.length !== KEY_LEN * 2) return false;
  const expected = Buffer.from(hashHex, "hex");
  try {
    const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), KEY_LEN);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Random cookie token: 32 bytes as 64 hex chars. Only its hash is stored. */
export function newSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Minimal Cookie header parser (no cookie-parser dependency). */
export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (!name) continue;
    const raw = part.slice(eq + 1).trim();
    let value = raw;
    try {
      value = decodeURIComponent(raw);
    } catch {
      // keep the raw value if it is not valid URI encoding
    }
    out[name] = value;
  }
  return out;
}

/**
 * Creates a session row and returns the plain token (only its hash is stored).
 * Also deletes the user's expired sessions, a cheap cleanup so the table does not grow forever.
 */
export async function createSession(
  userId: number,
  db: Prisma.TransactionClient = prisma,
): Promise<{ token: string; expiresAt: Date }> {
  const now = new Date();
  await db.session.deleteMany({ where: { userId, expiresAt: { lte: now } } });
  const token = newSessionToken();
  const expiresAt = new Date(now.getTime() + SESSION_MS);
  await db.session.create({ data: { id: hashToken(token), userId, expiresAt } });
  return { token, expiresAt };
}

/**
 * Creates a session and hands it to the client: web clients get the cookie (the token never appears in the
 * body), app clients get `{ token, expiresAt }` to send back as `Authorization: Bearer <token>` (no cookie).
 * Returns the fields to spread into the JSON response.
 */
export async function issueSession(
  res: Response,
  userId: number,
  client: AuthClient,
  db: Prisma.TransactionClient = prisma,
): Promise<{ token?: string; expiresAt?: string }> {
  const { token, expiresAt } = await createSession(userId, db);
  if (client === "app") return { token, expiresAt: expiresAt.toISOString() };
  setSessionCookie(res, token);
  return {};
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.COOKIE_SECURE === "true",
  };
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_MS });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}

/** Token from the request's session cookie, if any. */
export function sessionToken(req: Pick<Request, "headers">): string | undefined {
  return parseCookies(req.headers.cookie)[SESSION_COOKIE] || undefined;
}

/** Token from an `Authorization: Bearer <token>` header (scheme case-insensitive), if any. */
export function bearerToken(req: Pick<Request, "headers">): string | undefined {
  const header = req.headers.authorization;
  if (!header) return undefined;
  const match = /^\s*bearer\s+(\S+)\s*$/i.exec(header);
  return match ? match[1] : undefined;
}

/**
 * The session token of a request: the bearer header wins over the cookie, so an app that also happens
 * to carry a cookie is always authenticated as the token's user.
 */
export function requestToken(req: Pick<Request, "headers">): { token: string; via: AuthVia } | undefined {
  const bearer = bearerToken(req);
  if (bearer) return { token: bearer, via: "bearer" };
  const cookie = sessionToken(req);
  if (cookie) return { token: cookie, via: "cookie" };
  return undefined;
}

/**
 * Rejects requests without a valid, unexpired session with 401. Accepts the `sid` cookie or a bearer token.
 * Sets req.userId, req.sessionId and req.authVia.
 */
export const requireAuth: RequestHandler = async (req, res, next) => {
  const found = requestToken(req);
  if (!found) return void res.status(401).json({ error: "Please log in" });

  const id = hashToken(found.token);
  const session = await prisma.session.findUnique({ where: { id } });
  if (!session) return void res.status(401).json({ error: "Please log in" });
  if (session.expiresAt <= new Date()) {
    await prisma.session.deleteMany({ where: { id } });
    return void res.status(401).json({ error: "Please log in" });
  }

  req.userId = session.userId;
  req.sessionId = session.id;
  req.authVia = found.via;
  next();
};

/**
 * The authenticated user of a request. Only valid behind requireAuth; throws (→ 500) otherwise,
 * so a missing id can never silently turn into an unfiltered query such as `id: { not: undefined }`.
 */
export function getAuth(req: Request): { userId: number; sessionId: string; authVia: AuthVia } {
  const { userId, sessionId, authVia } = req;
  if (typeof userId !== "number" || typeof sessionId !== "string" || !sessionId || !authVia) {
    throw new Error("getAuth() called on a request without an authenticated session");
  }
  return { userId, sessionId, authVia };
}
