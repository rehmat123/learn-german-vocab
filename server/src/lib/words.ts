import type { Progress, Word } from "@prisma/client";
import { prisma } from "../db.js";
import { searchImages } from "./unsplash.js";
import { cleanSentence, displayWord } from "./quiz.js";

export function wordKey(german: string, article: string | null | undefined): string {
  return (article ? `${article} ${german}` : german).trim().toLowerCase();
}

/** Shape sent to the client: brackets removed from the sentence, display form added. */
export function toDto(w: Word & { progress?: Progress | null }) {
  return {
    id: w.id,
    german: w.german,
    article: w.article,
    display: displayWord(w),
    english: w.english,
    partOfSpeech: w.partOfSpeech,
    level: w.level,
    topic: w.topic,
    sentenceDe: cleanSentence(w.sentenceDe),
    sentenceEn: w.sentenceEn,
    imageQuery: w.imageQuery,
    imageUrl: w.imageUrl,
    imageCredit: w.imageCredit,
    imageCreditUrl: w.imageCreditUrl,
    source: w.source,
    progress: w.progress
      ? {
          introducedAt: w.progress.introducedAt,
          dueAt: w.progress.dueAt,
          intervalDays: w.progress.intervalDays,
          correctCount: w.progress.correctCount,
          wrongCount: w.progress.wrongCount,
        }
      : null,
  };
}

/** Looks up and caches an image for words that don't have one yet. */
export async function ensureImage(word: Word): Promise<Word> {
  if (word.imageUrl) return word;
  const [img] = await searchImages(word.imageQuery, 1, 1);
  if (!img) return word;
  return prisma.word.update({
    where: { id: word.id },
    data: { imageUrl: img.url, imageCredit: img.credit, imageCreditUrl: img.creditUrl },
  });
}
