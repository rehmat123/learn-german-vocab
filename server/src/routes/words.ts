import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db.js";
import { getAuth } from "../lib/auth.js";
import { ensureImage, toDto, wordKey } from "../lib/words.js";
import { searchImages, unsplashConfigured } from "../lib/unsplash.js";
import { AiNotConfiguredError, DEFAULT_TOPIC, suggestWord } from "../lib/ai.js";
import { hit, HOUR, release, TooManyRequestsError } from "../lib/rateLimit.js";

/** Each AI fill is a paid request; limit confirmed by the user. */
const AI_PER_USER_PER_HOUR = 30;
/** Enough existing topics for Claude to reuse one without bloating the prompt. */
const MAX_TOPICS_IN_PROMPT = 50;

export const wordsRouter = Router();

/**
 * The word with this id if it belongs to the user, else null (→ 404).
 * Every route that changes a word, or passes it to ensureImage, must load it through this first.
 */
async function findOwnWord(rawId: string, userId: number) {
  const id = Number(rawId);
  if (!Number.isInteger(id)) return null;
  return prisma.word.findFirst({ where: { id, userId }, include: { progress: true } });
}

wordsRouter.get("/words", async (req, res) => {
  const { userId } = getAuth(req);
  const status = String(req.query.status ?? "all");
  const q = String(req.query.q ?? "").trim();
  const topic = String(req.query.topic ?? "").trim();

  const where: Prisma.WordWhereInput = { userId };
  if (status === "learned") where.progress = { isNot: null };
  if (status === "new") where.progress = null;
  if (topic) where.topic = topic;
  if (q) where.OR = [{ german: { contains: q } }, { english: { contains: q } }];

  const words = await prisma.word.findMany({
    where,
    include: { progress: true },
    orderBy: status === "learned" ? { progress: { dueAt: "asc" } } : { id: "asc" },
  });
  res.json(words.map(toDto));
});

wordsRouter.get("/words/:id", async (req, res) => {
  const word = await findOwnWord(req.params.id, getAuth(req).userId);
  if (!word) return res.status(404).json({ error: "Word not found" });
  res.json(toDto(word));
});

wordsRouter.get("/topics", async (req, res) => {
  const { userId } = getAuth(req);
  const rows = await prisma.word.findMany({
    where: { userId },
    select: { topic: true },
    distinct: ["topic"],
    orderBy: { topic: "asc" },
  });
  res.json(rows.map((r) => r.topic));
});

const article = z.enum(["der", "die", "das"]).nullable();
const wordInput = z.object({
  german: z.string().trim().min(1),
  article: article.default(null),
  english: z.string().trim().min(1),
  partOfSpeech: z.enum(["noun", "verb", "adjective", "other"]),
  topic: z.string().trim().min(1).default(DEFAULT_TOPIC),
  sentenceDe: z.string().trim().min(1),
  sentenceEn: z.string().trim().min(1),
  imageQuery: z.string().trim().optional(),
  imageUrl: z.string().url().nullable().optional(),
  imageCredit: z.string().nullable().optional(),
  imageCreditUrl: z.string().url().nullable().optional(),
});

wordsRouter.post("/words", async (req, res) => {
  const { userId } = getAuth(req);
  const body = wordInput.parse(req.body);
  const key = wordKey(body.german, body.article);
  if (await prisma.word.findUnique({ where: { userId_key: { userId, key } } })) {
    return res.status(409).json({ error: `"${body.article ?? ""} ${body.german}" already exists` });
  }
  const word = await prisma.word.create({
    data: { ...body, imageQuery: body.imageQuery || body.english, key, userId, source: "custom" },
    include: { progress: true },
  });
  res.status(201).json(toDto(word));
});

const suggestInput = z.object({
  german: z.string().trim().min(1).max(60),
  // null (web form) and missing (apps) both mean "not chosen".
  article: article.optional(),
  english: z.string().trim().max(300).optional(),
  partOfSpeech: z.enum(["noun", "verb", "adjective", "other"]).optional(),
  topic: z.string().trim().max(300).optional(),
  sentenceDe: z.string().trim().max(300).optional(),
  sentenceEn: z.string().trim().max(300).optional(),
});

/** AI suggestion for the add-word form. Saves nothing; the learner checks the values and then POSTs /words. */
wordsRouter.post("/words/suggest", async (req, res) => {
  const { userId } = getAuth(req);
  const body = suggestInput.parse(req.body);
  const key = `ai:user:${userId}`;
  if (!hit(key, AI_PER_USER_PER_HOUR, HOUR)) throw new TooManyRequestsError("Too many AI requests. Please wait a while.");
  const rows = await prisma.word.findMany({
    where: { userId },
    select: { topic: true },
    distinct: ["topic"],
    orderBy: { topic: "asc" },
    take: MAX_TOPICS_IN_PROMPT,
  });
  try {
    res.json(await suggestWord(body, rows.map((r) => r.topic)));
  } catch (err) {
    // A server without a key never reaches Claude, so it should not use up the learner's quota.
    if (err instanceof AiNotConfiguredError) release(key);
    throw err;
  }
});

wordsRouter.patch("/words/:id", async (req, res) => {
  const body = wordInput.partial().parse(req.body);
  const existing = await findOwnWord(req.params.id, getAuth(req).userId);
  if (!existing) return res.status(404).json({ error: "Word not found" });

  const german = body.german ?? existing.german;
  const art = body.article !== undefined ? body.article : existing.article;
  const word = await prisma.word.update({
    where: { id: existing.id },
    data: { ...body, key: wordKey(german, art) },
    include: { progress: true },
  });
  res.json(toDto(word));
});

wordsRouter.delete("/words/:id", async (req, res) => {
  const { userId } = getAuth(req);
  const id = Number(req.params.id);
  const { count } = Number.isInteger(id) ? await prisma.word.deleteMany({ where: { id, userId } }) : { count: 0 };
  if (count === 0) return res.status(404).json({ error: "Word not found" });
  res.status(204).end();
});

/** Restart learning a word from scratch. */
wordsRouter.post("/words/:id/reset", async (req, res) => {
  const { userId } = getAuth(req);
  const word = await findOwnWord(req.params.id, userId);
  if (!word) return res.status(404).json({ error: "Word not found" });
  await prisma.progress.deleteMany({ where: { wordId: word.id, word: { userId } } });
  res.status(204).end();
});

wordsRouter.get("/words/:id/image", async (req, res) => {
  const word = await findOwnWord(req.params.id, getAuth(req).userId);
  if (!word) return res.status(404).json({ error: "Word not found" });
  const w = await ensureImage(word);
  res.json({ imageUrl: w.imageUrl, imageCredit: w.imageCredit, imageCreditUrl: w.imageCreditUrl });
});

wordsRouter.get("/images/search", async (req, res) => {
  const q = String(req.query.q ?? "").trim();
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  if (!q) return res.json({ configured: unsplashConfigured(), results: [] });
  res.json({ configured: unsplashConfigured(), results: await searchImages(q, page, 4) });
});
