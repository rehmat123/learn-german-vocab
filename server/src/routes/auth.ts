import { Router, type Request } from "express";
import { z } from "zod";
import { getUser, prisma } from "../db.js";
import {
  clearSessionCookie,
  getAuth,
  hashPassword,
  hashToken,
  issueSession,
  requestToken,
  requireAuth,
  verifyPassword,
} from "../lib/auth.js";
import { createCatalogForNewUser, seedWordsForUser } from "../lib/catalog.js";
import { deliversEmail, getMailer, passwordResetLink } from "../lib/mailer.js";
import { consumeResetToken, createResetToken } from "../lib/passwordReset.js";
import { clear, hit, HOUR, MINUTE, release, TooManyRequestsError } from "../lib/rateLimit.js";

export const authRouter = Router();

const LEGACY_USER_ID = 1;

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Username must be at least 3 characters")
  .max(32, "Username must be at most 32 characters")
  .regex(/^[a-z0-9._-]+$/, "Username may only contain letters, digits, dot, underscore and dash");

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters");

/** Stored lowercased, so uniqueness is case-insensitive. */
export const emailSchema = z.string().trim().toLowerCase().email("Please enter a valid email address").max(254);

const clientSchema = z.enum(["web", "app"]).default("web");

const registerInput = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
  client: clientSchema,
});
/** An existing password being checked (login, current password): no strength rules, only sane bounds. */
const existingPasswordSchema = z.string().min(1).max(128);
const loginInput = z.object({
  username: z.string().trim().toLowerCase().min(1).max(64),
  password: existingPasswordSchema,
  client: clientSchema,
});
const passwordInput = z.object({ currentPassword: existingPasswordSchema, newPassword: passwordSchema });
const emailInput = z.object({ email: emailSchema, currentPassword: existingPasswordSchema });
const resetRequestInput = z.object({ login: z.string().trim().toLowerCase().min(1).max(254) });
const resetConfirmInput = z.object({
  token: z.string().trim().min(1).max(256),
  newPassword: passwordSchema,
  client: clientSchema,
});

// Rate limits (see lib/rateLimit.ts for why there is no `trust proxy`).
const LOGIN_FAILS_PER_USERNAME = 10; // per 15 minutes, failed attempts only
const LOGIN_FAILS_PER_IP = 50; // per hour, failed attempts only
const REGISTER_PER_IP = 20; // per hour
const RESET_PER_IP = 20; // per hour
const RESET_PER_ACCOUNT = 3; // per hour, by login and by user id
const CONFIRM_PER_IP = 20; // per hour
const CURRENT_PASSWORD_FAILS_PER_USER = 10; // per hour, wrong current password only (email and password change)

/** Counts a hit and throws 429 once the limit is exceeded. */
function limit(key: string, max: number, windowMs: number) {
  if (!hit(key, max, windowMs)) throw new TooManyRequestsError();
}

type Reservation = { key: string; max: number; windowMs: number };

/**
 * Failure-only limits: reserves one attempt on every key *before* the slow password check, so a burst of
 * concurrent requests cannot all pass a check that only sees earlier, already finished failures. Throws 429
 * (and gives back what it reserved) when any key is used up. The caller releases or clears the keys when
 * the attempt succeeds, so successful attempts do not count.
 */
function reserveAttempt(reservations: Reservation[]) {
  const taken: string[] = [];
  for (const { key, max, windowMs } of reservations) {
    taken.push(key);
    if (!hit(key, max, windowMs)) {
      for (const k of taken) release(k);
      throw new TooManyRequestsError();
    }
  }
}

/**
 * Checks the current password for email and password changes. Both share one failure budget per user, so
 * a stolen session cannot guess the password through either endpoint. Returns false when it is wrong.
 */
async function checkCurrentPassword(user: { id: number; passwordHash: string }, currentPassword: string) {
  const key = `password:user:${user.id}`;
  reserveAttempt([{ key, max: CURRENT_PASSWORD_FAILS_PER_USER, windowMs: HOUR }]);
  const ok = await verifyPassword(currentPassword, user.passwordHash);
  if (ok) release(key);
  return ok;
}

const ip = (req: Request) => req.ip ?? "unknown";

const publicUser = (u: { id: number; username: string; email: string | null }) => ({
  id: u.id,
  username: u.username,
  email: u.email,
});

// Hash compared against when the user is unknown, so login timing does not reveal which usernames exist.
const dummyHash = hashPassword("not-a-real-password");

authRouter.post("/auth/register", async (req, res) => {
  limit(`register:${ip(req)}`, REGISTER_PER_IP, HOUR);
  const { username, email, password, client } = registerInput.parse(req.body);
  if (await prisma.user.findUnique({ where: { username } })) {
    return res.status(409).json({ error: "That username is taken" });
  }
  if (await prisma.user.findUnique({ where: { email } })) {
    return res.status(409).json({ error: "That email is already in use" });
  }
  // Slow scrypt runs outside the transaction so it does not hold SQLite's write lock.
  const passwordHash = await hashPassword(password);

  const body = await prisma.$transaction(
    async (tx) => {
      // First statement is a write: takes the write lock immediately; only one registration can claim.
      const claim = await tx.user.updateMany({
        where: { id: LEGACY_USER_ID, passwordHash: "" },
        data: { username, email, passwordHash },
      });
      let userId: number;
      if (claim.count === 1) {
        userId = LEGACY_USER_ID;
        await seedWordsForUser(userId, tx);
      } else {
        userId = (await tx.user.create({ data: { username, email, passwordHash } })).id;
        await createCatalogForNewUser(userId, tx);
      }
      const session = await issueSession(res, userId, client, tx);
      return { user: publicUser({ id: userId, username, email }), ...session };
    },
    { maxWait: 5000, timeout: 15000 },
  );

  res.status(201).json(body);
});

authRouter.post("/auth/login", async (req, res) => {
  const { username, password, client } = loginInput.parse(req.body);
  const userKey = `login:${ip(req)}:${username}`;
  const ipKey = `login:${ip(req)}`;
  // Reserved before any await; a failed attempt simply keeps its reservation.
  reserveAttempt([
    { key: userKey, max: LOGIN_FAILS_PER_USERNAME, windowMs: 15 * MINUTE },
    { key: ipKey, max: LOGIN_FAILS_PER_IP, windowMs: HOUR },
  ]);

  const user = await prisma.user.findUnique({ where: { username } });
  // Always run scrypt; an empty hash (unclaimed legacy user) never logs in.
  const ok = await verifyPassword(password, user?.passwordHash || (await dummyHash));
  if (!user || !user.passwordHash || !ok) {
    return res.status(401).json({ error: "Wrong username or password" });
  }
  clear(userKey);
  release(ipKey);
  const session = await issueSession(res, user.id, client);
  res.json({ user: publicUser(user), ...session });
});

/** Ends the current session only (cookie or bearer). */
authRouter.post("/auth/logout", async (req, res) => {
  const found = requestToken(req);
  if (found) await prisma.session.deleteMany({ where: { id: hashToken(found.token) } });
  if (!found || found.via === "cookie") clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get("/auth/me", requireAuth, async (req, res) => {
  const user = await getUser(getAuth(req).userId);
  res.json(publicUser(user));
});

/**
 * Set or change the own email. Needs the current password, so a stolen session cannot redirect
 * password reset mail to an attacker. The email cannot be cleared.
 */
authRouter.patch("/auth/me", requireAuth, async (req, res) => {
  const { userId } = getAuth(req);
  const { email, currentPassword } = emailInput.parse(req.body);
  const user = await getUser(userId);

  // 400, not 401: a 401 would make the client treat the user as logged out.
  if (!(await checkCurrentPassword(user, currentPassword))) {
    return res.status(400).json({ error: "Current password is wrong" });
  }
  if (email === user.email) return res.json(publicUser(user));

  const other = await prisma.user.findUnique({ where: { email } });
  if (other && other.id !== userId) return res.status(409).json({ error: "That email is already in use" });

  // A race with another account taking the same email ends as P2002 → 409 in the error handler.
  const updated = await prisma.user.update({ where: { id: userId }, data: { email } });
  res.json(publicUser(updated));
});

/**
 * Change own password. On success all sessions of the user are ended and this device gets a fresh one:
 * a cookie (204) for web sessions, or `{ token, expiresAt }` (200) for bearer callers.
 */
authRouter.post("/auth/password", requireAuth, async (req, res) => {
  const { userId, authVia } = getAuth(req);
  const { currentPassword, newPassword } = passwordInput.parse(req.body);
  const user = await getUser(userId);

  // 400, not 401: a 401 would make the client treat the user as logged out.
  if (!(await checkCurrentPassword(user, currentPassword))) {
    return res.status(400).json({ error: "Current password is wrong" });
  }
  if (newPassword === currentPassword) return res.status(400).json({ error: "New password must be different" });

  const passwordHash = await hashPassword(newPassword);
  const client = authVia === "bearer" ? "app" : "web";
  const session = await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await tx.session.deleteMany({ where: { userId } });
    return issueSession(res, userId, client, tx);
  });

  if (client === "app") return res.json(session);
  res.status(204).end();
});

/**
 * Request a reset link by username or email. Answers the same 202 for every account state, so it does not
 * reveal which accounts exist; the mail is sent fire-and-forget, so SMTP latency does not reveal it either.
 * Rules:
 * - mailer unavailable (production without SMTP): 503 for every input, before any lookup;
 * - unknown login or unclaimed legacy user: nothing happens;
 * - real email (brevo or smtp) and the account has no email: nothing can be delivered, so no token is
 *   created (warning logged);
 * - otherwise (real email with an address, or the dev console fallback): a token is created and the link is sent.
 * Links and tokens are never logged here.
 */
authRouter.post("/auth/password-reset/request", async (req, res) => {
  const mailer = getMailer();
  if (mailer.mode === "unavailable") {
    console.warn("Password reset requested, but SMTP is not configured and NODE_ENV=production; reset is disabled");
    return res.status(503).json({ error: "Password reset by email is not available on this server" });
  }

  const { login } = resetRequestInput.parse(req.body);
  limit(`reset:${ip(req)}`, RESET_PER_IP, HOUR);
  limit(`reset:account:${login}`, RESET_PER_ACCOUNT, HOUR);

  // Usernames cannot contain "@", so a login matches at most one account.
  const user = await prisma.user.findFirst({ where: { OR: [{ username: login }, { email: login }] } });
  // The per-user limit catches the same account asked for by username and by email. It drops the request
  // silently instead of answering 429, so a 429 never tells an unknown login apart from a known account.
  if (user && user.passwordHash && hit(`reset:user:${user.id}`, RESET_PER_ACCOUNT, HOUR)) {
    if (deliversEmail(mailer.mode) && !user.email) {
      console.warn(`Password reset requested for user ${user.id}, who has no email; nothing sent`);
    } else {
      const token = await createResetToken(user.id);
      void mailer
        .sendPasswordReset({ to: user.email, username: user.username, link: passwordResetLink(token) })
        .catch((e: unknown) => console.error("Password reset mail failed:", e instanceof Error ? e.message : e));
    }
  }

  res.status(202).json({ ok: true });
});

/**
 * Set a new password with a reset token. The password is validated and hashed before the token is touched,
 * so a weak password does not use up the link. On success all sessions and reset tokens of the user are
 * deleted and this device gets a new session.
 */
authRouter.post("/auth/password-reset/confirm", async (req, res) => {
  limit(`confirm:${ip(req)}`, CONFIRM_PER_IP, HOUR);
  const { token, newPassword, client } = resetConfirmInput.parse(req.body);
  // Slow scrypt runs outside the transaction so it does not hold SQLite's write lock.
  const passwordHash = await hashPassword(newPassword);

  const body = await prisma.$transaction(async (tx) => {
    const userId = await consumeResetToken(token, tx);
    if (userId === null) return null;
    const user = await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await tx.session.deleteMany({ where: { userId } });
    await tx.passwordResetToken.deleteMany({ where: { userId } });
    const session = await issueSession(res, userId, client, tx);
    return { user: publicUser(user), ...session };
  });

  if (!body) return res.status(400).json({ error: "This reset link is invalid or has expired" });
  res.json(body);
});
