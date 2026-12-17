# Test review: AI autofill (POST /words/suggest)

Reviewed: `server/src/lib/ai.test.ts`, `server/src/routes/suggest.test.ts` against `plan.md` (Test strategy),
`server/src/lib/ai.ts`, `server/src/routes/words.ts`, `server/src/app.ts`, `server/test/{setup,helpers}.ts`,
`server/vitest.config.ts`.

## Run results
Not re-run by the reviewer (the suite needs the consented test-DB reset that the orchestrator handles).
Orchestrator-verified: `npm test -w server -- ai.test suggest.test` → 2 files, 111 passed (53 + 58), ~29 s;
`npm run typecheck -w server` passes including the test files. `test-notes.md` "NOT RUN" status is outdated.
Coverage was not measured (no coverage run was done in this review).

## Summary
Every case in the plan's Test strategy is covered, for both the unit and the route level, and the tests
go further in several places (thinking block before text, exact caps, app bearer token, per-user topic
isolation, quota shared across `/api` and `/api/v1`, 400s not using up quota). Assertions are concrete
(exact status and exact user-facing messages, payload equality via `toEqual`), and several are written so
the test would fail on a plausible wrong implementation:
- refusal test feeds non-JSON content, so parsing before checking `stop_reason` would give 502, not 422;
- `max_tokens` test feeds valid JSON, so a missing `stop_reason` check would resolve;
- the "not configured gives quota back" test makes 31 503 calls, then proves the full 30 are still there
  and the 31st is 429;
- the SDK errors are real `@anthropic-ai/sdk` class instances, so the `instanceof` chain is really exercised,
  and the SDK text is checked to be absent from both the response and the `console.error` output.

Isolation is good. `ANTHROPIC_API_KEY` is blank in `vitest.config.ts`, every Claude call goes to a `vi.fn()`,
and `resetDb()` (global `beforeEach`) clears the fake client, the rate limiter and the DB. Files run
serially. The rate limiter uses `Date.now()` with a one-hour window, so the 30-call loops cannot cross a
window boundary in practice. No real network, randomness or order dependence was found.

No blockers or majors. The minor gaps are below.

## Findings

[MINOR] – server/src/routes/suggest.test.ts:279-286 / The "other failures still count" test uses only a
502 path. The route releases the hit on `instanceof AiNotConfiguredError`. A plausible regression,
releasing on `err.status === 503`, would still pass every route test, even though a configured but wrong
key (Authentication → 503) can be billed and must count. The unit test (ai.test.ts:369) only shows that the
error is not that subclass. / Add a route case where `create` rejects with `Anthropic.AuthenticationError`
(or `APIConnectionError`, also 503) 30 times, then check the 31st call is 429.

[MINOR] – server/src/routes/suggest.test.ts:143 / `expect(payload.existingTopics.length).toBeLessThanOrEqual(50)`
is vacuous. The catalog has only 10 topics (`server/data/words.b1.json`), so removing `take: MAX_TOPICS_IN_PROMPT`
would not fail any test. / Either drop the assertion, or seed more than 50 distinct topics for the user
(`prisma.word.createMany`) and assert exactly 50 are sent.

[MINOR] – server/src/routes/suggest.test.ts:177 / `expect(payload.existingTopics).not.toContain("my words")`
is vacuous at route level, because the registered user has no "my words" word. The filter itself is
unit-tested (ai.test.ts:234), so this is only a misleading assertion. / Create a custom word with
`topic: "my words"` (the `POST /words` default) before the call, so the end-to-end filter is really exercised.

[MINOR] – server/src/lib/ai.test.ts:146-154 / The test changes `process.env.ANTHROPIC_API_KEY` by hand and
restores it with `process.env.X = before`. If `before` were ever `undefined`, Node would store the string
`"undefined"`, and later tests would build a real SDK client with that key. It is safe today only because
`vitest.config.ts` sets it to `""`. / Use `vi.stubEnv("ANTHROPIC_API_KEY", "   ")` with `vi.unstubAllEnvs()`
in `afterEach`.

[MINOR] – server/src/lib/ai.test.ts (missing) / The real-client branch of `getAiClient()` is not tested.
Nothing checks that a non-empty key gives a client, that it is created once and cached, or that it uses the
plan's `timeout: 30_000, maxRetries: 1`. / Optional: with `vi.stubEnv` set to a dummy key, assert
`aiConfigured() === true` and `getAiClient() === getAiClient()`; no request is made. Note that `real` is
module-level and never reset, so keep it in a test that runs last or add a test-only reset.

[MINOR] – server/src/routes/suggest.test.ts:96-106 / The validation table checks the 300-char cap for
`english` and `sentenceDe` but not for `sentenceEn` and `topic`, and does not check that a non-string
optional field (e.g. `english: 5`) gives 400. / Add the two missing over-length rows and one wrong-type row.

[MINOR] – server/src/lib/ai.test.ts:40 and server/src/routes/suggest.test.ts:34 / `fakeMessage` and the
suggestion fixture are copied in both files (with slightly different signatures). / Move `fakeMessage`
(and possibly `installFake`/`sentPayload`) into `server/test/helpers.ts` or a small `test/ai.ts`.

[MINOR] – server/src/lib/ai.test.ts:107-132 / The contradictory input `{ partOfSpeech: "verb", article: "der" }`
(open from code-review.md) is deliberately not pinned. That is acceptable, but the intended behaviour is
undocumented. / When the production fix is made, add a table row for it, e.g. expect `{ partOfSpeech: "verb" }`.

## Counts
BLOCKER: 0, MAJOR: 0, MINOR: 8

VERDICT: APPROVED
