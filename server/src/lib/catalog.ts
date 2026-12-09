import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { wordKey } from "./words.js";

type Row = [string, string | null, string, "n" | "v" | "adj", string, string, string];

const POS = { n: "noun", v: "verb", adj: "adjective" } as const;

const CATALOG_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/words.b1.json");

export type SeedRow = {
  key: string;
  german: string;
  article: string | null;
  english: string;
  partOfSpeech: string;
  topic: string;
  sentenceDe: string;
  sentenceEn: string;
  imageQuery: string;
  level: string;
};

/** The B1 catalog as word content. Keys starting with "_" (comments) are skipped. */
export function loadSeedRows(file = CATALOG_FILE): SeedRow[] {
  const data = JSON.parse(readFileSync(file, "utf8")) as Record<string, Row[] | string>;
  const rows: SeedRow[] = [];
  for (const [topic, entries] of Object.entries(data)) {
    if (topic.startsWith("_") || !Array.isArray(entries)) continue;
    for (const [german, article, english, pos, sentenceDe, sentenceEn, imageQuery] of entries) {
      rows.push({
        key: wordKey(german, article),
        german,
        article,
        english,
        partOfSpeech: POS[pos],
        topic,
        sentenceDe,
        sentenceEn,
        imageQuery,
        level: "B1",
      });
    }
  }
  return rows;
}

type CachedImage = { imageUrl: string | null; imageCredit: string | null; imageCreditUrl: string | null };

/** Images already fetched for the given keys by other users, so copies don't spend Unsplash calls. */
async function cachedImages(db: Prisma.TransactionClient, keys: string[], excludeUserId: number) {
  const found = await db.word.findMany({
    where: { key: { in: keys }, imageUrl: { not: null }, userId: { not: excludeUserId } },
    select: { key: true, imageUrl: true, imageCredit: true, imageCreditUrl: true },
    orderBy: { id: "asc" },
  });
  const map = new Map<string, CachedImage>();
  for (const { key, ...img } of found) if (!map.has(key)) map.set(key, img);
  return map;
}

/**
 * Upserts the catalog for one user: updates the text of existing rows (keeps their image and progress),
 * creates missing ones. Used by the seed script and the one-time legacy claim.
 */
export async function seedWordsForUser(userId: number, db: Prisma.TransactionClient = prisma) {
  const rows = loadSeedRows();
  const images = await cachedImages(db, rows.map((r) => r.key), userId);
  let created = 0;
  let updated = 0;
  for (const { key, ...content } of rows) {
    const existing = await db.word.findUnique({ where: { userId_key: { userId, key } } });
    const img = images.get(key);
    if (existing) {
      const data = existing.imageUrl || !img ? content : { ...content, ...img };
      await db.word.update({ where: { id: existing.id }, data });
      updated++;
    } else {
      await db.word.create({ data: { ...content, ...img, key, userId, source: "seed" } });
      created++;
    }
  }
  return { created, updated };
}

/** Fast path for a brand-new user: one image lookup + one createMany. */
export async function createCatalogForNewUser(userId: number, db: Prisma.TransactionClient) {
  const rows = loadSeedRows();
  const images = await cachedImages(db, rows.map((r) => r.key), userId);
  const { count } = await db.word.createMany({
    data: rows.map((r) => ({ ...r, ...images.get(r.key), userId, source: "seed" })),
  });
  return count;
}
