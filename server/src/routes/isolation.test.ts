import { describe, expect, it, vi } from "vitest";
import { prisma } from "../db.js";
import { loadSeedRows } from "../lib/catalog.js";
import { newAgent, registerUser } from "../../test/helpers.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const PREFIXES = ["/api", "/api/v1"] as const;
const CATALOG_SIZE = loadSeedRows().length;

const CUSTOM_WORD = {
  german: "Geheimwort",
  article: "das",
  english: "secret word",
  partOfSpeech: "noun",
  topic: "anna-only topic",
  sentenceDe: "Das ist mein [Geheimwort].",
  sentenceEn: "This is my secret word.",
};

describe.each(PREFIXES)("per-user data isolation under %s", (prefix) => {
  /** Anna (claims user 1) with a custom word and one learned seed word; Ben (user 2) with a fresh catalog. */
  async function twoUsers() {
    const { agent: anna } = await registerUser(newAgent(), {}, prefix);
    const { agent: ben } = await registerUser(newAgent(), { username: "ben", email: "ben@example.com" }, prefix);

    const created = await anna.post(`${prefix}/words`).send(CUSTOM_WORD);
    expect(created.status).toBe(201);
    const annaSeed = await prisma.word.findFirstOrThrow({ where: { userId: 1, source: "seed" }, orderBy: { id: "asc" } });
    expect((await anna.post(`${prefix}/words/${annaSeed.id}/learn`)).status).toBe(200);

    return { anna, ben, annaCustomId: created.body.id as number, annaSeed };
  }

  describe("Ben cannot reach Anna's words by id", () => {
    it("GET /words/:id, /words/:id/image → 404", async () => {
      const { ben, annaCustomId, annaSeed } = await twoUsers();
      for (const id of [annaCustomId, annaSeed.id]) {
        expect((await ben.get(`${prefix}/words/${id}`)).status).toBe(404);
        expect((await ben.get(`${prefix}/words/${id}/image`)).status).toBe(404);
      }
    });

    it("PATCH /words/:id → 404 and Anna's word is unchanged", async () => {
      const { ben, annaCustomId } = await twoUsers();
      const res = await ben.patch(`${prefix}/words/${annaCustomId}`).send({ english: "hijacked" });
      expect(res.status).toBe(404);
      expect((await prisma.word.findUniqueOrThrow({ where: { id: annaCustomId } })).english).toBe("secret word");
    });

    it("DELETE /words/:id → 404 and Anna's word still exists", async () => {
      const { ben, annaCustomId } = await twoUsers();
      expect((await ben.delete(`${prefix}/words/${annaCustomId}`)).status).toBe(404);
      expect(await prisma.word.findUnique({ where: { id: annaCustomId } })).not.toBeNull();
    });

    it("POST /words/:id/reset → 404 and Anna's progress is kept", async () => {
      const { ben, annaSeed } = await twoUsers();
      expect((await ben.post(`${prefix}/words/${annaSeed.id}/reset`)).status).toBe(404);
      expect(await prisma.progress.findUnique({ where: { wordId: annaSeed.id } })).not.toBeNull();
    });

    it("POST /words/:id/learn → 404 and no progress is created for Anna's word", async () => {
      const { ben, annaCustomId } = await twoUsers();
      expect((await ben.post(`${prefix}/words/${annaCustomId}/learn`)).status).toBe(404);
      expect(await prisma.progress.findUnique({ where: { wordId: annaCustomId } })).toBeNull();
    });

    it("POST /reviews → 404 and no review is logged or scheduled", async () => {
      const { ben, annaSeed } = await twoUsers();
      const before = await prisma.progress.findUniqueOrThrow({ where: { wordId: annaSeed.id } });

      const res = await ben
        .post(`${prefix}/reviews`)
        .send({ wordId: annaSeed.id, quizType: "meaning", choice: annaSeed.english, responseMs: 1000 });

      expect(res.status).toBe(404);
      expect(await prisma.reviewLog.count({ where: { wordId: annaSeed.id } })).toBe(0);
      expect(await prisma.progress.findUniqueOrThrow({ where: { wordId: annaSeed.id } })).toEqual(before);
    });

    it("GET /quiz/new with Anna's ids returns nothing", async () => {
      const { ben, annaCustomId, annaSeed } = await twoUsers();
      const res = await ben.get(`${prefix}/quiz/new?ids=${annaCustomId},${annaSeed.id}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it("non-numeric and unknown ids → 404", async () => {
      const { ben } = await twoUsers();
      for (const id of ["abc", "1.5", "999999"]) {
        expect((await ben.get(`${prefix}/words/${id}`)).status, id).toBe(404);
        expect((await ben.delete(`${prefix}/words/${id}`)).status, id).toBe(404);
      }
    });
  });

  describe("lists and counts only contain the own rows", () => {
    it("GET /words: Ben sees his catalog only, without Anna's custom word", async () => {
      const { anna, ben } = await twoUsers();

      const benWords = (await ben.get(`${prefix}/words`)).body as { id: number; german: string; source: string }[];
      expect(benWords).toHaveLength(CATALOG_SIZE);
      expect(benWords.every((w) => w.source === "seed")).toBe(true);
      expect(benWords.map((w) => w.german)).not.toContain("Geheimwort");
      const benIds = new Set((await prisma.word.findMany({ where: { userId: 2 }, select: { id: true } })).map((w) => w.id));
      expect(benWords.every((w) => benIds.has(w.id))).toBe(true);

      expect((await anna.get(`${prefix}/words`)).body).toHaveLength(CATALOG_SIZE + 1);
    });

    it("GET /words filters (q, status) stay within the own rows", async () => {
      const { ben } = await twoUsers();
      expect((await ben.get(`${prefix}/words?q=Geheimwort`)).body).toEqual([]);
      expect((await ben.get(`${prefix}/words?status=learned`)).body).toEqual([]);
    });

    it("GET /topics does not include Anna's custom topic for Ben", async () => {
      const { anna, ben } = await twoUsers();
      expect((await anna.get(`${prefix}/topics`)).body).toContain("anna-only topic");
      expect((await ben.get(`${prefix}/topics`)).body).not.toContain("anna-only topic");
    });

    it("GET /stats counts only the own words, progress and reviews", async () => {
      const { anna, ben, annaSeed } = await twoUsers();
      await prisma.reviewLog.create({ data: { wordId: annaSeed.id, quality: 5, quizType: "meaning", correct: true } });

      const annaStats = (await anna.get(`${prefix}/stats`)).body;
      const benStats = (await ben.get(`${prefix}/stats`)).body;

      expect(annaStats).toMatchObject({ totalWords: CATALOG_SIZE + 1, learned: 1, accuracy: 1 });
      expect(benStats).toMatchObject({ totalWords: CATALOG_SIZE, learned: 0, dueNow: 0, streak: 0, accuracy: null });
    });

    it("GET /session/today shows Ben no due words of Anna and only his own new words", async () => {
      const { ben, annaSeed } = await twoUsers();
      await prisma.progress.update({ where: { wordId: annaSeed.id }, data: { dueAt: new Date(Date.now() - 60_000) } });

      const today = (await ben.get(`${prefix}/session/today`)).body;

      expect(today.due).toEqual([]);
      expect(today.introducedToday).toBe(0);
      const benIds = new Set((await prisma.word.findMany({ where: { userId: 2 }, select: { id: true } })).map((w) => w.id));
      expect(today.newWords.length).toBeGreaterThan(0);
      expect(today.newWords.every((w: { id: number }) => benIds.has(w.id))).toBe(true);
    });

    it("settings are per user", async () => {
      const { anna, ben } = await twoUsers();
      expect((await anna.put(`${prefix}/settings`).send({ newWordsPerDay: 12 })).status).toBe(200);
      expect((await anna.get(`${prefix}/settings`)).body).toEqual({ newWordsPerDay: 12 });
      expect((await ben.get(`${prefix}/settings`)).body).toEqual({ newWordsPerDay: 5 });
    });

    it("Ben can add a custom word with the same German word as Anna's", async () => {
      const { ben } = await twoUsers();
      const res = await ben.post(`${prefix}/words`).send(CUSTOM_WORD);
      expect(res.status).toBe(201);
      expect(await prisma.word.count({ where: { german: "Geheimwort" } })).toBe(2);
    });
  });

  describe("edits to built-in words are private (user decision 4)", () => {
    it("Anna's edit of a seed word's text and picture does not change Ben's copy", async () => {
      const { anna, annaSeed } = await twoUsers();
      const benCopyBefore = await prisma.word.findUniqueOrThrow({ where: { userId_key: { userId: 2, key: annaSeed.key } } });

      const res = await anna.patch(`${prefix}/words/${annaSeed.id}`).send({
        english: "edited by anna",
        imageUrl: "https://example.com/anna.jpg",
        imageCredit: "Anna",
      });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ english: "edited by anna", imageUrl: "https://example.com/anna.jpg" });
      const benCopy = await prisma.word.findUniqueOrThrow({ where: { id: benCopyBefore.id } });
      expect(benCopy).toEqual(benCopyBefore);
    });

    it("Anna deleting a seed word leaves Ben's copy", async () => {
      const { anna, annaSeed } = await twoUsers();
      expect((await anna.delete(`${prefix}/words/${annaSeed.id}`)).status).toBe(204);
      expect(await prisma.word.count({ where: { userId: 2, key: annaSeed.key } })).toBe(1);
    });

    it("Anna resetting her progress leaves Ben's progress on the same word", async () => {
      const { anna, ben, annaSeed } = await twoUsers();
      const benCopy = await prisma.word.findUniqueOrThrow({ where: { userId_key: { userId: 2, key: annaSeed.key } } });
      expect((await ben.post(`${prefix}/words/${benCopy.id}/learn`)).status).toBe(200);

      expect((await anna.post(`${prefix}/words/${annaSeed.id}/reset`)).status).toBe(204);

      expect(await prisma.progress.findUnique({ where: { wordId: annaSeed.id } })).toBeNull();
      expect(await prisma.progress.findUnique({ where: { wordId: benCopy.id } })).not.toBeNull();
    });
  });
});
