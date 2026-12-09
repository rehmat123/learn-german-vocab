import { Router } from "express";
import { z } from "zod";
import { getUser, prisma } from "../db.js";
import { getAuth } from "../lib/auth.js";
import { addDays, startOfDay } from "../lib/dates.js";
import { buildQuestion, correctAnswer, isCorrect, QUIZ_TYPES, type QuizWord } from "../lib/quiz.js";
import { qualityFrom, schedule } from "../lib/sm2.js";
import { ensureImage, toDto } from "../lib/words.js";

export const sessionRouter = Router();

async function quizPool(userId: number): Promise<QuizWord[]> {
  return prisma.word.findMany({ where: { userId } });
}

/** Due reviews + today's remaining new words. */
sessionRouter.get("/session/today", async (req, res) => {
  const { userId } = getAuth(req);
  const now = new Date();
  const user = await getUser(userId);

  const dueProgress = await prisma.progress.findMany({
    where: { dueAt: { lte: now }, word: { userId } },
    include: { word: true },
    orderBy: { dueAt: "asc" },
  });
  const introducedToday = await prisma.progress.count({
    where: { introducedAt: { gte: startOfDay(now) }, word: { userId } },
  });
  const remainingNew = Math.max(0, user.newWordsPerDay - introducedToday);

  const newWords = remainingNew
    ? await prisma.word.findMany({ where: { userId, progress: null }, orderBy: { id: "asc" }, take: remainingNew })
    : [];

  // Both lists were loaded with a userId filter, so ensureImage only touches this user's rows.
  const withImages = await Promise.all(newWords.map(ensureImage));
  const dueWords = await Promise.all(dueProgress.map((p) => ensureImage(p.word)));

  const pool = await quizPool(userId);
  const due = dueWords.map((w) => buildQuestion(w, pool));

  res.json({ due, newWords: withImages.map((w) => toDto(w)), introducedToday, newWordsPerDay: user.newWordsPerDay });
});

/** Mark a new word as learned: it enters the SRS, first review tomorrow. */
sessionRouter.post("/words/:id/learn", async (req, res) => {
  const { userId } = getAuth(req);
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || !(await prisma.word.findFirst({ where: { id, userId }, select: { id: true } }))) {
    return res.status(404).json({ error: "Word not found" });
  }
  const now = new Date();
  const progress = await prisma.progress.upsert({
    where: { wordId: id },
    update: {},
    create: { wordId: id, introducedAt: now, dueAt: addDays(now, 1) },
  });
  res.json(progress);
});

/** Quick-check questions for words just learned (practice, not scheduled). */
sessionRouter.get("/quiz/new", async (req, res) => {
  const { userId } = getAuth(req);
  const ids = String(req.query.ids ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const words = await prisma.word.findMany({ where: { id: { in: ids }, userId } });
  const pool = await quizPool(userId);
  res.json(words.map((w) => buildQuestion(w, pool, w.imageUrl ? "picture" : undefined)));
});

const reviewSchema = z.object({
  wordId: z.number().int().positive(),
  quizType: z.enum(QUIZ_TYPES as [string, ...string[]]),
  choice: z.string(),
  responseMs: z.number().nonnegative(),
  /** "review" updates the schedule; "retry" (missed word re-asked) and "practice" (quick check) only log. */
  mode: z.enum(["review", "retry", "practice"]).default("review"),
});

sessionRouter.post("/reviews", async (req, res) => {
  const { userId } = getAuth(req);
  const body = reviewSchema.parse(req.body);
  const word = await prisma.word.findFirst({ where: { id: body.wordId, userId }, include: { progress: true } });
  if (!word) return res.status(404).json({ error: "Word not found" });

  const type = body.quizType as (typeof QUIZ_TYPES)[number];
  const correct = isCorrect(word, type, body.choice);
  const quality = qualityFrom(correct, body.responseMs);

  let nextDue: Date | null = word.progress?.dueAt ?? null;
  if (word.progress) {
    const counts = correct ? { correctCount: { increment: 1 } } : { wrongCount: { increment: 1 } };
    const srs = body.mode === "review" ? schedule(word.progress, quality) : null;
    const updated = await prisma.progress.update({
      where: { wordId: word.id },
      data: { ...counts, lastReviewedAt: new Date(), ...(srs ?? {}) },
    });
    nextDue = updated.dueAt;
  }

  await prisma.reviewLog.create({ data: { wordId: word.id, quality, quizType: type, correct } });

  res.json({ correct, correctAnswer: correctAnswer(word, type), nextDue, word: toDto(word) });
});
