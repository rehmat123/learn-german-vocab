import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/db.js";
import { setAiClient } from "../src/lib/ai.js";
import { hashPassword } from "../src/lib/auth.js";
import { loadSeedRows } from "../src/lib/catalog.js";
import type { MailerMode, PasswordResetMessage } from "../src/lib/mailer.js";
import * as rateLimit from "../src/lib/rateLimit.js";
import { wordKey } from "../src/lib/words.js";

export const LEGACY_USER_ID = 1;

/**
 * Recording mailer installed by setup.ts. Tests may switch `mode` (e.g. to "unavailable")
 * or spy on `sendPasswordReset`; resetDb() restores mode "smtp" and empties `sent`.
 */
export const fakeMailer: {
  mode: MailerMode;
  sent: PasswordResetMessage[];
  sendPasswordReset(msg: PasswordResetMessage): Promise<void>;
} = {
  mode: "smtp",
  sent: [],
  async sendPasswordReset(msg) {
    fakeMailer.sent.push(msg);
  },
};

/**
 * Empties every table in FK order, restarts the id counters, re-inserts the unclaimed legacy user 1
 * (as the users_and_sessions migration leaves it), and resets the rate limiter and the fake mailer.
 */
export async function resetDb() {
  await prisma.$transaction([
    prisma.reviewLog.deleteMany(),
    prisma.progress.deleteMany(),
    prisma.word.deleteMany(),
    prisma.passwordResetToken.deleteMany(),
    prisma.session.deleteMany(),
    prisma.user.deleteMany(),
  ]);
  await prisma.$executeRaw`DELETE FROM sqlite_sequence`;
  await prisma.user.create({ data: { id: LEGACY_USER_ID, username: "learner", passwordHash: "" } });
  rateLimit.reset();
  fakeMailer.sent.length = 0;
  fakeMailer.mode = "smtp";
  setAiClient(undefined);
}

/**
 * Gives the legacy user data to claim: one catalog word with progress and two review logs,
 * one custom word, and newWordsPerDay = 7.
 */
export async function seedLegacyFixture() {
  const [row] = loadSeedRows();
  const seedWord = await prisma.word.create({ data: { ...row, userId: LEGACY_USER_ID, source: "seed" } });
  await prisma.progress.create({
    data: { wordId: seedWord.id, dueAt: new Date(), intervalDays: 6, repetitions: 2, correctCount: 2 },
  });
  await prisma.reviewLog.createMany({
    data: [
      { wordId: seedWord.id, quality: 4, quizType: "picture", correct: true },
      { wordId: seedWord.id, quality: 5, quizType: "meaning", correct: true },
    ],
  });
  const customWord = await prisma.word.create({
    data: {
      userId: LEGACY_USER_ID,
      german: "Testwort",
      article: "das",
      english: "test word",
      partOfSpeech: "noun",
      topic: "my words",
      sentenceDe: "Das ist ein [Testwort].",
      sentenceEn: "This is a test word.",
      imageQuery: "test",
      source: "custom",
      key: wordKey("Testwort", "das"),
    },
  });
  await prisma.user.update({ where: { id: LEGACY_USER_ID }, data: { newWordsPerDay: 7 } });
  return { seedWord, customWord };
}

export const newAgent = () => request.agent(app);

export type RegisterBody = { username: string; email: string; password: string; client?: "web" | "app" };

/** Registers through the API (web client by default, so the agent keeps the session cookie). */
export async function registerUser(agent = newAgent(), overrides: Partial<RegisterBody> = {}, prefix = "/api") {
  const body: RegisterBody = { username: "anna", email: "anna@example.com", password: "correct-horse", ...overrides };
  const res = await agent.post(`${prefix}/auth/register`).send(body);
  return { agent, res, body };
}

/** Creates a user directly in the DB (no catalog), e.g. an older account with `email: null`. */
export async function createUserDirect(username: string, password: string, email: string | null = null) {
  return prisma.user.create({ data: { username, email, passwordHash: await hashPassword(password) } });
}

/** The Set-Cookie headers of a supertest response, always as an array. */
export function setCookies(res: { headers: Record<string, unknown> }): string[] {
  const raw = res.headers["set-cookie"];
  if (!raw) return [];
  return Array.isArray(raw) ? (raw as string[]) : [String(raw)];
}

/** Logs in as an app client and returns the response (body has `token` and `expiresAt`). */
export function loginApp(username: string, password: string, prefix = "/api") {
  return request(app).post(`${prefix}/auth/login`).send({ username, password, client: "app" });
}
