# Test notes: AI autofill (POST /words/suggest)

## Status: written, NOT RUN
The test writer had no shell tool in this run, so the tests were not executed. Nothing here claims they pass.
Run them with (PowerShell, repo root; the user consented to the reset of the local test DB only):

    $env:PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION = 'yes check on local db'; npm test

Baseline before this work: 13 files / 471 tests passing. Expected after: 15 files.
Single files: `npm test -w server -- ai.test` and `npm test -w server -- suggest.test`.

No production code was changed. No test calls the real API: `ANTHROPIC_API_KEY` is blank in `vitest.config.ts`,
every Claude call goes to a fake `{ messages: { create: vi.fn() } }` installed with `setAiClient()`, and
`resetDb()` removes it before each test. SDK errors are real `@anthropic-ai/sdk` 1.22.0 instances
(`APIError` subclasses: `(status, body, message, headers)`; `APIConnectionError`: `({ message })`).
`console.error` is silenced per test.

## Files added
### `server/src/lib/ai.test.ts` (unit)
- `learnerContext()` table: form defaults give `{}`; only `german` gives `{}`; `"  My Words "` dropped; real topics kept
  and trimmed; adjective/verb/other kept without article; noun + article kept; article alone kept; noun without
  article dropped; text fields trimmed and whitespace-only dropped; `german` never included.
- Configuration: empty key gives `getAiClient() === null` / `aiConfigured() === false`; a whitespace-only key is
  not configured; the injected client is used and `setAiClient(undefined)` removes it; `suggestWord` then throws
  `AiNotConfiguredError` (503).
- Request shape: model `claude-opus-5-5`, `max_tokens` 4096, `effort: "low"`, `json_schema` format with all 7
  required keys and `additionalProperties: false`, no `tools`/`tool_choice`, one user message and no assistant
  prefill; the payload is `{ word, learnerChose, existingTopics }`; the default form sends neither `"noun"` nor
  `"my words"`; a chosen adjective is passed through; `"my words"` (any case) is filtered from `existingTopics`.
- Output: non-noun article forced to null; strings trimmed; noun article kept; first text block used after a
  thinking block; `refusal` gives 422 without parsing; `max_tokens` gives 502; non-JSON, no text block, empty
  content, invalid article/partOfSpeech, missing english, empty german, over-length fields, array, `null` all give 502;
  values exactly at the caps (60/120/300/300/40) are accepted.
- SDK errors: RateLimit 429; connection and timeout 503; authentication and permission 503 ("set up correctly");
  InternalServerError and BadRequest 502. The message never contains the SDK text and is never
  `AiNotConfiguredError`. The logs don't contain the SDK text either. A `TypeError` is rethrown unchanged.

### `server/src/routes/suggest.test.ts` (integration, `describe.each(["/api", "/api/v1"])`)
- Auth: no session gives 401 and Claude is not called; an invalid bearer gives 401; an app bearer token gives 200.
- Validation (400, Claude not called): missing/empty/whitespace/non-string german, 61 chars, invalid
  partOfSpeech/article, english/sentenceDe over 300. 60 chars is accepted. 400s don't use the quota.
- Success: 200 with the suggestion; a catalog topic is in `existingTopics` (at most 50); no word is created; only
  the caller's topics are sent; the full default form gives `learnerChose: {}` and no `"my words"`; a chosen adjective
  and trimmed english pass through.
- Errors: not configured gives 503 with a message, and 31 of those calls never give 429. The full 30-call quota
  is still there after the client is configured. Claude rate limited gives 429 without the upstream text. A
  timeout gives 503, a refusal 422, schema failure 502, and an unexpected error 500 "Something went wrong".
- Rate limit: 30 calls give 200, the 31st gives 429 "Too many AI requests..." and `create` is called exactly 30
  times. A second user is not affected. 502 failures count towards the limit. The limit is shared across `/api`
  and `/api/v1`.

## Results
Not run (no shell available to the test writer). Pass/fail counts: unknown.

## Production bugs / observations
- No bug confirmed (tests not run).
- Still open from code-review.md (MINOR, not tested as a requirement): `learnerContext({ partOfSpeech: "verb",
  article: "der" })` sends both, which contradicts itself. The current tests don't pin this behaviour, so the
  suggested fix can be made without breaking any test.
