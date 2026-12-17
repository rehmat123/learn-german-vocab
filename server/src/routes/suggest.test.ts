import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../db.js";
import { setAiClient } from "../lib/ai.js";
import { loadSeedRows } from "../lib/catalog.js";
import { loginApp, newAgent, registerUser } from "../../test/helpers.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const PREFIXES = ["/api", "/api/v1"] as const;
const LIMIT = 30;

const SUGGESTION = {
  german: "Erfahrung",
  partOfSpeech: "noun",
  article: "die",
  english: "experience",
  sentenceDe: "Ich habe viel Erfahrung im Beruf.",
  sentenceEn: "I have a lot of experience at work.",
  topic: "work",
};

/** What the web form sends when the learner has only typed the German word. */
const DEFAULT_FORM = {
  german: "machn",
  partOfSpeech: "noun",
  article: null,
  topic: "my words",
  english: "",
  sentenceDe: "",
  sentenceEn: "",
};

function fakeMessage(json: unknown, stop_reason = "end_turn") {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
    content: [{ type: "text", text: typeof json === "string" ? json : JSON.stringify(json) }],
  } as unknown as Anthropic.Message;
}

/** Installs a fake Claude client that answers with SUGGESTION. */
function installFake() {
  const create = vi.fn().mockResolvedValue(fakeMessage(SUGGESTION));
  setAiClient({ messages: { create } });
  return create;
}

function sentPayload(create: ReturnType<typeof vi.fn>, call = 0) {
  return JSON.parse(create.mock.calls[call][0].messages[0].content as string);
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(PREFIXES)("POST %s/words/suggest", (prefix) => {
  const url = `${prefix}/words/suggest`;

  describe("auth", () => {
    it("401 when not logged in, and Claude is not called", async () => {
      const create = installFake();
      const res = await newAgent().post(url).send({ german: "Haus" });
      expect(res.status).toBe(401);
      expect(create).not.toHaveBeenCalled();
    });

    it("401 with an invalid bearer token", async () => {
      const create = installFake();
      const res = await newAgent().post(url).set("Authorization", "Bearer not-a-real-token").send({ german: "Haus" });
      expect(res.status).toBe(401);
      expect(create).not.toHaveBeenCalled();
    });

    it("works for an app client with a bearer token", async () => {
      await registerUser(newAgent(), {}, prefix);
      const login = await loginApp("anna", "correct-horse", prefix);
      expect(login.status).toBe(200);
      installFake();
      const res = await newAgent().post(url).set("Authorization", `Bearer ${login.body.token}`).send({ german: "Erfarung" });
      expect(res.status).toBe(200);
      expect(res.body).toEqual(SUGGESTION);
    });
  });

  describe("validation", () => {
    it.each<[string, Record<string, unknown>]>([
      ["missing german", {}],
      ["empty german", { german: "" }],
      ["whitespace german", { german: "   " }],
      ["german longer than 60 chars", { german: "a".repeat(61) }],
      ["german not a string", { german: 42 }],
      ["invalid partOfSpeech", { german: "Haus", partOfSpeech: "pronoun" }],
      ["invalid article", { german: "Haus", article: "den" }],
      ["english longer than 300 chars", { german: "Haus", english: "a".repeat(301) }],
      ["sentenceDe longer than 300 chars", { german: "Haus", sentenceDe: "a".repeat(301) }],
    ])("400 for %s, and Claude is not called", async (_name, body) => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const create = installFake();
      const res = await agent.post(url).send(body);
      expect(res.status).toBe(400);
      expect(typeof res.body.error).toBe("string");
      expect(create).not.toHaveBeenCalled();
    });

    it("accepts german of exactly 60 chars", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      installFake();
      expect((await agent.post(url).send({ german: "a".repeat(60) })).status).toBe(200);
    });

    it("invalid requests do not use up the hourly quota", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      installFake();
      for (let i = 0; i < LIMIT + 1; i++) expect((await agent.post(url).send({ german: "" })).status).toBe(400);
      expect((await agent.post(url).send({ german: "Haus" })).status).toBe(200);
    });
  });

  describe("success", () => {
    it("200 with the suggestion, the user's topics in the prompt, and no word saved", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const create = installFake();
      const before = await prisma.word.count();

      const res = await agent.post(url).send({ german: "Erfarung" });

      expect(res.status).toBe(200);
      expect(res.body).toEqual(SUGGESTION);
      expect(create).toHaveBeenCalledTimes(1);
      const payload = sentPayload(create);
      expect(payload.word).toBe("Erfarung");
      expect(payload.existingTopics).toContain(loadSeedRows()[0].topic);
      expect(payload.existingTopics.length).toBeLessThanOrEqual(50);
      expect(await prisma.word.count()).toBe(before);
    });

    it("sends only this user's topics", async () => {
      const { agent: anna } = await registerUser(newAgent(), {}, prefix);
      const { agent: ben } = await registerUser(newAgent(), { username: "ben", email: "ben@example.com" }, prefix);
      const created = await anna.post(`${prefix}/words`).send({
        german: "Geheimwort",
        article: "das",
        english: "secret word",
        partOfSpeech: "noun",
        topic: "anna-only topic",
        sentenceDe: "Das ist mein Geheimwort.",
        sentenceEn: "This is my secret word.",
      });
      expect(created.status).toBe(201);
      const create = installFake();

      expect((await anna.post(url).send({ german: "Haus" })).status).toBe(200);
      expect((await ben.post(url).send({ german: "Haus" })).status).toBe(200);

      expect(sentPayload(create, 0).existingTopics).toContain("anna-only topic");
      expect(sentPayload(create, 1).existingTopics).not.toContain("anna-only topic");
    });

    it('the full default form sends no "noun", article or "my words" as learner choices', async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const create = installFake();

      expect((await agent.post(url).send(DEFAULT_FORM)).status).toBe(200);

      const payload = sentPayload(create);
      expect(payload.learnerChose).toEqual({});
      expect(payload.existingTopics).not.toContain("my words");
    });

    it("passes a chosen adjective and typed text through", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const create = installFake();

      const body = { ...DEFAULT_FORM, german: "schnel", partOfSpeech: "adjective", english: " fast " };
      expect((await agent.post(url).send(body)).status).toBe(200);

      expect(sentPayload(create).learnerChose).toEqual({ partOfSpeech: "adjective", english: "fast" });
    });
  });

  describe("errors", () => {
    it("503 with an error message when AI is not configured", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const res = await agent.post(url).send({ german: "Haus" });
      expect(res.status).toBe(503);
      expect(res.body.error).toBe("AI autofill isn't set up on this server.");
    });

    it("not-configured failures give their quota back", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      for (let i = 0; i < LIMIT + 1; i++) {
        expect((await agent.post(url).send({ german: "Haus" })).status).toBe(503);
      }
      // Once configured, the full hourly quota is still there.
      installFake();
      for (let i = 0; i < LIMIT; i++) expect((await agent.post(url).send({ german: "Haus" })).status).toBe(200);
      expect((await agent.post(url).send({ german: "Haus" })).status).toBe(429);
    });

    it("429 with a friendly message when Claude is rate limited", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const create = installFake();
      create.mockRejectedValue(new Anthropic.RateLimitError(429, { type: "error" }, "upstream detail", new Headers()));
      const res = await agent.post(url).send({ german: "Haus" });
      expect(res.status).toBe(429);
      expect(res.body.error).toBe("The AI is busy. Try again in a minute.");
      expect(JSON.stringify(res.body)).not.toContain("upstream detail");
    });

    it("503 when Claude cannot be reached", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const create = installFake();
      create.mockRejectedValue(new Anthropic.APIConnectionTimeoutError());
      const res = await agent.post(url).send({ german: "Haus" });
      expect(res.status).toBe(503);
      expect(res.body.error).toBe("Couldn't reach the AI service. Try again.");
    });

    it("422 when Claude refuses", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const create = installFake();
      create.mockResolvedValue(fakeMessage("", "refusal"));
      const res = await agent.post(url).send({ german: "Haus" });
      expect(res.status).toBe(422);
      expect(res.body.error).toBe("The AI couldn't suggest anything for this word.");
    });

    it("502 when Claude's answer fails the schema check", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const create = installFake();
      create.mockResolvedValue(fakeMessage({ ...SUGGESTION, article: "den" }));
      const res = await agent.post(url).send({ german: "Haus" });
      expect(res.status).toBe(502);
      expect(res.body.error).toBe("The AI gave an unexpected answer. Try again.");
    });

    it("500 with a generic message for an unexpected error", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const create = installFake();
      create.mockRejectedValue(new TypeError("internal detail"));
      const res = await agent.post(url).send({ german: "Haus" });
      expect(res.status).toBe(500);
      expect(res.body.error).toBe("Something went wrong");
    });
  });

  describe("per-user rate limit (30 per hour)", () => {
    it("30 calls succeed, the 31st is 429 and does not reach Claude", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const create = installFake();
      for (let i = 0; i < LIMIT; i++) expect((await agent.post(url).send({ german: "Haus" })).status).toBe(200);

      const res = await agent.post(url).send({ german: "Haus" });

      expect(res.status).toBe(429);
      expect(res.body.error).toBe("Too many AI requests. Please wait a while.");
      expect(create).toHaveBeenCalledTimes(LIMIT);
    });

    it("another user is not affected", async () => {
      const { agent: anna } = await registerUser(newAgent(), {}, prefix);
      const { agent: ben } = await registerUser(newAgent(), { username: "ben", email: "ben@example.com" }, prefix);
      installFake();
      for (let i = 0; i < LIMIT; i++) await anna.post(url).send({ german: "Haus" });
      expect((await anna.post(url).send({ german: "Haus" })).status).toBe(429);
      expect((await ben.post(url).send({ german: "Haus" })).status).toBe(200);
    });

    it("failed calls other than 'not configured' still count", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const create = installFake();
      create.mockResolvedValue(fakeMessage("not json"));
      for (let i = 0; i < LIMIT; i++) expect((await agent.post(url).send({ german: "Haus" })).status).toBe(502);
      create.mockResolvedValue(fakeMessage(SUGGESTION));
      expect((await agent.post(url).send({ german: "Haus" })).status).toBe(429);
    });

    it("the limit is shared by /api and /api/v1 for the same user", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      installFake();
      for (let i = 0; i < LIMIT; i++) await agent.post(url).send({ german: "Haus" });
      const other = prefix === "/api" ? "/api/v1" : "/api";
      expect((await agent.post(`${other}/words/suggest`).send({ german: "Haus" })).status).toBe(429);
    });
  });
});
