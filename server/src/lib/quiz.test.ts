import { describe, expect, it } from "vitest";
import {
  buildQuestion,
  cleanSentence,
  correctAnswer,
  gapSentence,
  isCorrect,
  type QuizWord,
} from "./quiz.js";

let nextId = 1;
function w(partial: Partial<QuizWord> & Pick<QuizWord, "german">): QuizWord {
  return {
    id: nextId++,
    article: null,
    english: partial.german + "-en",
    partOfSpeech: partial.article ? "noun" : "verb",
    topic: "home",
    sentenceDe: `Das ist [${partial.german}].`,
    sentenceEn: "That is it.",
    imageUrl: "https://example.com/x.jpg",
    imageCredit: null,
    imageCreditUrl: null,
    ...partial,
  };
}

const target = w({ german: "Waschmaschine", article: "die", english: "washing machine", sentenceDe: "Die [Waschmaschine] ist kaputt." });
const pool: QuizWord[] = [
  target,
  w({ german: "Kühlschrank", article: "der", english: "fridge" }),
  w({ german: "Sofa", article: "das", english: "sofa" }),
  w({ german: "Herd", article: "der", english: "stove" }),
  w({ german: "Teppich", article: "der", english: "carpet", topic: "other" }),
  w({ german: "reparieren", english: "to repair", sentenceDe: "Er hat das Auto [repariert]." }),
  w({ german: "umziehen", english: "to move house", sentenceDe: "Wir sind [umgezogen]." }),
];

// deterministic pseudo-random generator
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

describe("buildQuestion", () => {
  for (const type of ["picture", "meaning", "gap"] as const) {
    it(`${type}: 4 unique options including the correct one`, () => {
      for (let s = 1; s < 30; s++) {
        const q = buildQuestion(target, pool, type, seeded(s));
        expect(q.type).toBe(type);
        expect(q.options).toHaveLength(4);
        expect(new Set(q.options.map((o) => o.toLowerCase())).size).toBe(4);
        expect(q.options).toContain(correctAnswer(target, type));
      }
    });
  }

  it("picture questions on nouns include the same noun with a wrong article", () => {
    const q = buildQuestion(target, pool, "picture", seeded(7));
    const wrongArticle = q.options.filter((o) => o.endsWith(" Waschmaschine") && o !== "die Waschmaschine");
    expect(wrongArticle).toHaveLength(1);
  });

  it("picture prompt does not leak the word", () => {
    const q = buildQuestion(target, pool, "picture", seeded(3));
    expect(JSON.stringify(q.prompt)).not.toContain("Waschmaschine");
  });

  it("gap question blanks the bracketed form and uses inflected distractors", () => {
    const verb = pool.find((p) => p.german === "reparieren")!;
    const q = buildQuestion(verb, pool, "gap", seeded(5));
    expect(q.prompt.sentence).toBe("Er hat das Auto ____.");
    expect(q.options).toContain("repariert");
    expect(q.options).toContain("umgezogen");
  });

  it("falls back to another type when no image exists", () => {
    const noImg = { ...target, imageUrl: null };
    const q = buildQuestion(noImg, pool, "picture", seeded(2));
    expect(q.type).not.toBe("picture");
  });
});

describe("helpers", () => {
  it("cleans brackets and finds gaps in custom sentences", () => {
    expect(cleanSentence("Die [Waschmaschine] ist kaputt.")).toBe("Die Waschmaschine ist kaputt.");
    expect(gapSentence({ german: "Fahrrad", sentenceDe: "Mein Fahrrad ist neu." })).toBe("Mein ____ ist neu.");
    expect(gapSentence({ german: "Fahrrad", sentenceDe: "Ich gehe zu Fuß." })).toBeNull();
  });

  it("isCorrect ignores case and whitespace", () => {
    expect(isCorrect(target, "picture", "  Die  waschmaschine ")).toBe(true);
    expect(isCorrect(target, "picture", "der Waschmaschine")).toBe(false);
  });
});
