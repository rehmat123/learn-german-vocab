export type QuizType = "picture" | "meaning" | "gap";
export const QUIZ_TYPES: QuizType[] = ["picture", "meaning", "gap"];

/** The subset of Word fields the quiz logic needs. */
export interface QuizWord {
  id: number;
  german: string;
  article: string | null;
  english: string;
  partOfSpeech: string;
  topic: string;
  sentenceDe: string;
  sentenceEn: string;
  imageUrl: string | null;
  imageCredit: string | null;
  imageCreditUrl: string | null;
}

export interface QuizQuestion {
  wordId: number;
  type: QuizType;
  prompt: {
    /** picture: image of the word */
    imageUrl?: string | null;
    imageCredit?: string | null;
    imageCreditUrl?: string | null;
    /** meaning: the German word shown */
    german?: string;
    /** gap: sentence with ____ in place of the word */
    sentence?: string;
    sentenceEn?: string;
  };
  options: string[];
}

const ARTICLES = ["der", "die", "das"];
const BLANK = "____";

export type Rng = () => number;

/** "die Erfahrung" for nouns, plain word otherwise. */
export function displayWord(w: Pick<QuizWord, "german" | "article">): string {
  return w.article ? `${w.article} ${w.german}` : w.german;
}

/** Sentence with [brackets] removed, for display. */
export function cleanSentence(s: string): string {
  return s.replace(/\[([^\]]+)\]/g, "$1");
}

/**
 * The form of the word as it appears in the sentence. Seed sentences mark it
 * with [brackets]; for custom words we fall back to a case-insensitive search.
 */
export function gapForm(w: Pick<QuizWord, "german" | "sentenceDe">): string | null {
  const m = w.sentenceDe.match(/\[([^\]]+)\]/);
  if (m) return m[1];
  const idx = w.sentenceDe.toLowerCase().indexOf(w.german.toLowerCase());
  return idx >= 0 ? w.sentenceDe.slice(idx, idx + w.german.length) : null;
}

export function gapSentence(w: Pick<QuizWord, "german" | "sentenceDe">): string | null {
  if (/\[[^\]]+\]/.test(w.sentenceDe)) {
    return w.sentenceDe.replace(/\[[^\]]+\]/, BLANK).replace(/\[([^\]]+)\]/g, "$1");
  }
  const form = gapForm(w);
  if (!form) return null;
  const idx = w.sentenceDe.toLowerCase().indexOf(form.toLowerCase());
  return w.sentenceDe.slice(0, idx) + BLANK + w.sentenceDe.slice(idx + form.length);
}

export function correctAnswer(w: QuizWord, type: QuizType): string {
  switch (type) {
    case "picture":
      return displayWord(w);
    case "meaning":
      return w.english;
    case "gap":
      return gapForm(w) ?? w.german;
  }
}

/** Answer comparison: ignore case and surrounding/multiple whitespace. */
export function isCorrect(w: QuizWord, type: QuizType, choice: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  return norm(choice) === norm(correctAnswer(w, type));
}

function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Which quiz types are possible for this word. */
export function availableTypes(w: QuizWord): QuizType[] {
  const types: QuizType[] = ["meaning"];
  if (w.imageUrl) types.push("picture");
  if (gapSentence(w)) types.push("gap");
  return types;
}

/**
 * Builds a 4-option multiple-choice question. Distractors prefer the same
 * topic + part of speech, then the same part of speech, then anything.
 * For nouns in "picture" questions one distractor is the same noun with a
 * wrong article, to train der/die/das.
 */
export function buildQuestion(
  word: QuizWord,
  pool: QuizWord[],
  type?: QuizType,
  rng: Rng = Math.random,
  optionCount = 4,
): QuizQuestion {
  const types = availableTypes(word);
  const t: QuizType = type && types.includes(type) ? type : types[Math.floor(rng() * types.length)];

  const correct = correctAnswer(word, t);
  const seen = new Set([correct.toLowerCase()]);
  const options = [correct];
  const add = (opt: string | null | undefined) => {
    if (!opt || options.length >= optionCount) return;
    const key = opt.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    options.push(opt);
  };

  if (t === "picture" && word.article) {
    const wrong = shuffle(ARTICLES.filter((a) => a !== word.article), rng)[0];
    add(`${wrong} ${word.german}`);
  }

  const others = pool.filter((p) => p.id !== word.id && p.german.toLowerCase() !== word.german.toLowerCase());
  const tiers = [
    others.filter((p) => p.partOfSpeech === word.partOfSpeech && p.topic === word.topic),
    others.filter((p) => p.partOfSpeech === word.partOfSpeech && p.topic !== word.topic),
    others.filter((p) => p.partOfSpeech !== word.partOfSpeech),
  ];
  for (const tier of tiers) {
    for (const p of shuffle(tier, rng)) {
      if (options.length >= optionCount) break;
      if (t === "gap") add(gapForm(p));
      else add(correctAnswer(p, t));
    }
  }

  const prompt: QuizQuestion["prompt"] = {};
  if (t === "picture") {
    prompt.imageUrl = word.imageUrl;
    prompt.imageCredit = word.imageCredit;
    prompt.imageCreditUrl = word.imageCreditUrl;
  } else if (t === "meaning") {
    prompt.german = displayWord(word);
  } else {
    prompt.sentence = gapSentence(word)!;
    prompt.sentenceEn = word.sentenceEn;
  }

  return { wordId: word.id, type: t, prompt, options: shuffle(options, rng) };
}
