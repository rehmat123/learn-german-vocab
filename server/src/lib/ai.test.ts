import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AI_MODEL,
  AiError,
  AiNotConfiguredError,
  aiConfigured,
  getAiClient,
  learnerContext,
  setAiClient,
  suggestWord,
  type SuggestInput,
} from "./ai.js";

/** What the add-word form sends when the learner has only typed the German word. */
const FORM_DEFAULTS: SuggestInput = {
  german: "machn",
  partOfSpeech: "noun",
  article: null,
  topic: "my words",
  english: "",
  sentenceDe: "",
  sentenceEn: "",
};

const GOOD = {
  german: "Erfahrung",
  partOfSpeech: "noun",
  article: "die",
  english: "experience",
  sentenceDe: "Ich habe viel Erfahrung im Beruf.",
  sentenceEn: "I have a lot of experience at work.",
  topic: "work",
};

/** Text that must never reach the learner: it stands in for the SDK's own error message. */
const SDK_TEXT = "sdk-internal-detail-xyz";

/** A Message as the SDK would return it, with `json` as the single text block. */
function fakeMessage(json: unknown, stop_reason = "end_turn", content?: unknown[]) {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: AI_MODEL,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
    content: content ?? [{ type: "text", text: typeof json === "string" ? json : JSON.stringify(json) }],
  } as unknown as Anthropic.Message;
}

function installFake() {
  const create = vi.fn();
  setAiClient({ messages: { create } });
  return create;
}

/** The JSON user message sent in the first create() call. */
function sentPayload(create: ReturnType<typeof vi.fn>) {
  return JSON.parse(create.mock.calls[0][0].messages[0].content as string);
}

/** Real SDK error instances, so the instanceof checks in suggestWord are exercised. */
function sdkError(kind: "rate" | "connection" | "timeout" | "auth" | "permission" | "server" | "badRequest") {
  const body = { type: "error", error: { type: "api_error", message: SDK_TEXT } };
  switch (kind) {
    case "rate":
      return new Anthropic.RateLimitError(429, body, SDK_TEXT, new Headers());
    case "connection":
      return new Anthropic.APIConnectionError({ message: SDK_TEXT });
    case "timeout":
      return new Anthropic.APIConnectionTimeoutError({ message: SDK_TEXT });
    case "auth":
      return new Anthropic.AuthenticationError(401, body, SDK_TEXT, new Headers());
    case "permission":
      return new Anthropic.PermissionDeniedError(403, body, SDK_TEXT, new Headers());
    case "server":
      return new Anthropic.InternalServerError(500, body, SDK_TEXT, new Headers());
    case "badRequest":
      return new Anthropic.BadRequestError(400, body, SDK_TEXT, new Headers());
  }
}

/** Runs suggestWord and returns the AiError it throws (fails the test if it resolves). */
async function aiErrorOf(promise: Promise<unknown>): Promise<AiError> {
  const err = await promise.then(
    () => {
      throw new Error("expected suggestWord to throw");
    },
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AiError);
  return err as AiError;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  setAiClient(undefined);
});

describe("learnerContext", () => {
  it.each<[string, SuggestInput, Record<string, unknown>]>([
    ["form defaults are not choices", FORM_DEFAULTS, {}],
    ["only german (app client)", { german: "machn" }, {}],
    ['"my words" topic in any case/whitespace', { german: "x", topic: "  My Words " }, {}],
    ["a real topic", { german: "x", topic: "travel" }, { topic: "travel" }],
    ["a trimmed topic", { german: "x", topic: "  travel  " }, { topic: "travel" }],
    ["adjective with no article", { german: "x", partOfSpeech: "adjective", article: null }, { partOfSpeech: "adjective" }],
    ["verb", { german: "x", partOfSpeech: "verb" }, { partOfSpeech: "verb" }],
    ["other", { german: "x", partOfSpeech: "other" }, { partOfSpeech: "other" }],
    ["noun with a chosen article", { german: "x", partOfSpeech: "noun", article: "das" }, { partOfSpeech: "noun", article: "das" }],
    ["article without a type", { german: "x", article: "der" }, { article: "der" }],
    ["noun with article undefined", { german: "x", partOfSpeech: "noun" }, {}],
    ["trimmed english", { german: "x", english: "  experience " }, { english: "experience" }],
    [
      "whitespace-only text fields are dropped",
      { german: "x", english: "   ", sentenceDe: "\t", sentenceEn: " \n " },
      {},
    ],
    [
      "all text fields",
      { german: "x", english: "a", sentenceDe: "Satz.", sentenceEn: "Sentence." },
      { english: "a", sentenceDe: "Satz.", sentenceEn: "Sentence." },
    ],
  ])("%s", (_name, input, expected) => {
    expect(learnerContext(input)).toEqual(expected);
  });

  it("never includes german", () => {
    expect(learnerContext({ german: "Haus", english: "house" })).not.toHaveProperty("german");
  });
});

describe("client configuration", () => {
  it("is not configured with no injected client and an empty ANTHROPIC_API_KEY", () => {
    expect(process.env.ANTHROPIC_API_KEY ?? "").toBe("");
    expect(getAiClient()).toBeNull();
    expect(aiConfigured()).toBe(false);
  });

  it("treats a whitespace-only ANTHROPIC_API_KEY as not configured", () => {
    const before = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = "   ";
    try {
      expect(aiConfigured()).toBe(false);
    } finally {
      process.env.ANTHROPIC_API_KEY = before;
    }
  });

  it("uses the injected client, and setAiClient(undefined) removes it", () => {
    const create = installFake();
    expect(aiConfigured()).toBe(true);
    expect(getAiClient()?.messages.create).toBe(create);
    setAiClient(undefined);
    expect(aiConfigured()).toBe(false);
  });

  it("suggestWord throws AiNotConfiguredError (503) when not configured", async () => {
    const err = await aiErrorOf(suggestWord({ german: "Haus" }, []));
    expect(err).toBeInstanceOf(AiNotConfiguredError);
    expect(err.status).toBe(503);
    expect(err.message).toMatch(/isn't set up/);
  });
});

describe("suggestWord request", () => {
  it("returns the validated suggestion", async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage(GOOD));
    await expect(suggestWord({ german: "Erfarung" }, ["work"])).resolves.toEqual(GOOD);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("calls the model with the agreed settings, JSON output and no tool_choice or prefill", async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage(GOOD));
    await suggestWord({ german: "Erfarung" }, []);

    const params = create.mock.calls[0][0];
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.max_tokens).toBe(4096);
    expect(params.output_config.effort).toBe("low");
    expect(params.output_config.format.type).toBe("json_schema");
    expect(params.output_config.format.schema).toMatchObject({ type: "object", additionalProperties: false });
    expect(params.output_config.format.schema.required).toEqual(
      expect.arrayContaining(["german", "partOfSpeech", "article", "english", "sentenceDe", "sentenceEn", "topic"]),
    );
    expect(typeof params.system).toBe("string");
    expect(params).not.toHaveProperty("tool_choice");
    expect(params).not.toHaveProperty("tools");
    expect(params.messages).toHaveLength(1);
    expect(params.messages[0].role).toBe("user");
    expect(params.messages.some((m: { role: string }) => m.role === "assistant")).toBe(false);
  });

  it("sends word, learnerChose and existingTopics as the user message", async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage(GOOD));
    await suggestWord({ german: "Erfarung", english: "experience" }, ["work", "travel"]);
    expect(sentPayload(create)).toEqual({
      word: "Erfarung",
      learnerChose: { english: "experience" },
      existingTopics: ["work", "travel"],
    });
  });

  it('with the form defaults, sends neither "noun" nor "my words"', async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage(GOOD));
    await suggestWord(FORM_DEFAULTS, ["work", "my words"]);

    const content = create.mock.calls[0][0].messages[0].content as string;
    const payload = sentPayload(create);
    expect(payload.learnerChose).toEqual({});
    expect(payload.learnerChose).not.toHaveProperty("partOfSpeech");
    expect(payload.learnerChose).not.toHaveProperty("topic");
    expect(content).not.toContain("my words");
    expect(content).not.toContain("noun");
  });

  it("passes a learner-chosen adjective through", async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage({ ...GOOD, partOfSpeech: "adjective", article: null }));
    await suggestWord({ ...FORM_DEFAULTS, german: "schnel", partOfSpeech: "adjective" }, []);
    expect(sentPayload(create).learnerChose.partOfSpeech).toBe("adjective");
  });

  it('removes "my words" (any case) from existingTopics and keeps the others', async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage(GOOD));
    await suggestWord({ german: "Haus" }, ["home", "my words", " My Words ", "work"]);
    expect(sentPayload(create).existingTopics).toEqual(["home", "work"]);
  });
});

describe("suggestWord output checks", () => {
  it("forces article to null for a non-noun and trims strings", async () => {
    const create = installFake();
    create.mockResolvedValue(
      fakeMessage({
        german: "  machen ",
        partOfSpeech: "verb",
        article: "das",
        english: " to do ",
        sentenceDe: " Ich mache das. ",
        sentenceEn: " I do that. ",
        topic: " everyday ",
      }),
    );
    await expect(suggestWord({ german: "machn" }, [])).resolves.toEqual({
      german: "machen",
      partOfSpeech: "verb",
      article: null,
      english: "to do",
      sentenceDe: "Ich mache das.",
      sentenceEn: "I do that.",
      topic: "everyday",
    });
  });

  it("keeps the article for a noun", async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage(GOOD));
    expect((await suggestWord({ german: "Erfarung" }, [])).article).toBe("die");
  });

  it("uses the first text block when other blocks come first", async () => {
    const create = installFake();
    create.mockResolvedValue(
      fakeMessage(null, "end_turn", [
        { type: "thinking", thinking: "...", signature: "sig" },
        { type: "text", text: JSON.stringify(GOOD) },
      ]),
    );
    await expect(suggestWord({ german: "Erfarung" }, [])).resolves.toEqual(GOOD);
  });

  it('stop_reason "refusal" → 422 without parsing the content', async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage("this is not json", "refusal"));
    const err = await aiErrorOf(suggestWord({ german: "x" }, []));
    expect(err.status).toBe(422);
    expect(err.message).toBe("The AI couldn't suggest anything for this word.");
  });

  it('stop_reason "max_tokens" → 502 even when the content is valid', async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage(GOOD, "max_tokens"));
    const err = await aiErrorOf(suggestWord({ german: "x" }, []));
    expect(err.status).toBe(502);
    expect(err.message).toBe("The AI gave an unexpected answer. Try again.");
  });

  it("content that is not JSON → 502", async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage("Sure! Here is the word: Erfahrung"));
    expect((await aiErrorOf(suggestWord({ german: "x" }, []))).status).toBe(502);
  });

  it("no text block → 502", async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage(null, "end_turn", [{ type: "thinking", thinking: "...", signature: "s" }]));
    expect((await aiErrorOf(suggestWord({ german: "x" }, []))).status).toBe(502);
  });

  it("empty content → 502", async () => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage(null, "end_turn", []));
    expect((await aiErrorOf(suggestWord({ german: "x" }, []))).status).toBe(502);
  });

  it.each<[string, unknown]>([
    ["an invalid article", { ...GOOD, article: "den" }],
    ["an invalid partOfSpeech", { ...GOOD, partOfSpeech: "pronoun" }],
    ["a missing english", (({ english: _e, ...rest }) => rest)(GOOD)],
    ["an empty german", { ...GOOD, german: "   " }],
    ["a 61-char german", { ...GOOD, german: "a".repeat(61) }],
    ["a 121-char english", { ...GOOD, english: "a".repeat(121) }],
    ["a 1000-char sentence", { ...GOOD, sentenceDe: "a".repeat(1000) }],
    ["a 41-char topic", { ...GOOD, topic: "a".repeat(41) }],
    ["a JSON array", [GOOD]],
    ["JSON null", null],
  ])("JSON with %s → 502", async (_name, json) => {
    const create = installFake();
    create.mockResolvedValue(fakeMessage(json === null ? "null" : json));
    const err = await aiErrorOf(suggestWord({ german: "x" }, []));
    expect(err.status).toBe(502);
    expect(err.message).toBe("The AI gave an unexpected answer. Try again.");
  });

  it("accepts values exactly at the length caps", async () => {
    const create = installFake();
    const atCap = {
      ...GOOD,
      german: "a".repeat(60),
      english: "b".repeat(120),
      sentenceDe: "c".repeat(300),
      sentenceEn: "d".repeat(300),
      topic: "e".repeat(40),
    };
    create.mockResolvedValue(fakeMessage(atCap));
    await expect(suggestWord({ german: "x" }, [])).resolves.toEqual(atCap);
  });
});

describe("suggestWord SDK error mapping", () => {
  it.each([
    ["rate", 429, "The AI is busy. Try again in a minute."],
    ["connection", 503, "Couldn't reach the AI service. Try again."],
    ["timeout", 503, "Couldn't reach the AI service. Try again."],
    ["auth", 503, "AI autofill isn't set up correctly on this server."],
    ["permission", 503, "AI autofill isn't set up correctly on this server."],
    ["server", 502, "The AI service had a problem. Try again."],
    ["badRequest", 502, "The AI service had a problem. Try again."],
  ] as const)("%s error → %i with a friendly message", async (kind, status, message) => {
    const create = installFake();
    create.mockRejectedValue(sdkError(kind));
    const err = await aiErrorOf(suggestWord({ german: "x" }, []));
    expect(err.status).toBe(status);
    expect(err.message).toBe(message);
    expect(err.message).not.toContain(SDK_TEXT);
    // Only the "no key" case may give the rate-limit hit back.
    expect(err).not.toBeInstanceOf(AiNotConfiguredError);
  });

  it("logs key problems and API errors without the SDK message text", async () => {
    const spy = vi.mocked(console.error); // silenced in beforeEach
    spy.mockClear();
    for (const kind of ["auth", "server"] as const) {
      const create = installFake();
      create.mockRejectedValue(sdkError(kind));
      await aiErrorOf(suggestWord({ german: "x" }, []));
    }
    expect(spy).toHaveBeenCalledTimes(2);
    for (const call of spy.mock.calls) expect(call.join(" ")).not.toContain(SDK_TEXT);
  });

  it("rethrows a non-SDK error unchanged", async () => {
    const create = installFake();
    const boom = new TypeError("boom");
    create.mockRejectedValue(boom);
    await expect(suggestWord({ german: "x" }, [])).rejects.toBe(boom);
  });
});
