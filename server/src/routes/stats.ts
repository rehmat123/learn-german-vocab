import { Router } from "express";
import { z } from "zod";
import { getUser, prisma } from "../db.js";
import { getAuth } from "../lib/auth.js";
import { addDays, dayKey, startOfDay } from "../lib/dates.js";

export const statsRouter = Router();

statsRouter.get("/stats", async (req, res) => {
  const { userId } = getAuth(req);
  const own = { word: { userId } };
  const now = new Date();
  const since = addDays(now, -29);

  const [totalWords, learned, dueNow, dueToday, logs, introduced, allTime] = await Promise.all([
    prisma.word.count({ where: { userId } }),
    prisma.progress.count({ where: own }),
    prisma.progress.count({ where: { ...own, dueAt: { lte: now } } }),
    prisma.progress.count({ where: { ...own, dueAt: { lt: addDays(now, 1) } } }),
    prisma.reviewLog.findMany({
      where: { ...own, reviewedAt: { gte: since } },
      select: { reviewedAt: true, correct: true },
    }),
    prisma.progress.findMany({ where: own, select: { introducedAt: true } }),
    prisma.reviewLog.groupBy({ by: ["correct"], where: own, _count: true }),
  ]);

  // Activity per day for the last 30 days
  const days = new Map<string, { date: string; reviews: number; learned: number }>();
  for (let i = 29; i >= 0; i--) {
    const k = dayKey(addDays(now, -i));
    days.set(k, { date: k, reviews: 0, learned: 0 });
  }
  for (const l of logs) {
    const d = days.get(dayKey(l.reviewedAt));
    if (d) d.reviews++;
  }
  const activeDays = new Set<string>(logs.map((l) => dayKey(l.reviewedAt)));
  for (const p of introduced) {
    const k = dayKey(p.introducedAt);
    activeDays.add(k);
    const d = days.get(k);
    if (d) d.learned++;
  }

  // Streak: consecutive active days ending today (or yesterday, if nothing done yet today)
  let streak = 0;
  let cursor = startOfDay(now);
  if (!activeDays.has(dayKey(cursor))) cursor = addDays(cursor, -1);
  while (activeDays.has(dayKey(cursor))) {
    streak++;
    cursor = addDays(cursor, -1);
  }

  const settings = await getUser(userId);
  const introducedToday = introduced.filter((p) => p.introducedAt >= startOfDay(now)).length;
  const newRemaining = Math.min(Math.max(0, settings.newWordsPerDay - introducedToday), totalWords - learned);

  const correct = allTime.find((g) => g.correct)?._count ?? 0;
  const wrong = allTime.find((g) => !g.correct)?._count ?? 0;

  res.json({
    totalWords,
    learned,
    dueNow,
    dueToday,
    streak,
    newRemaining,
    newWordsPerDay: settings.newWordsPerDay,
    activeToday: activeDays.has(dayKey(now)),
    accuracy: correct + wrong ? correct / (correct + wrong) : null,
    history: [...days.values()],
  });
});

statsRouter.get("/settings", async (req, res) => {
  const { newWordsPerDay } = await getUser(getAuth(req).userId);
  res.json({ newWordsPerDay });
});

statsRouter.put("/settings", async (req, res) => {
  const { userId } = getAuth(req);
  const body = z.object({ newWordsPerDay: z.number().int().min(1).max(50) }).parse(req.body);
  const { newWordsPerDay } = await prisma.user.update({ where: { id: userId }, data: body });
  res.json({ newWordsPerDay });
});
