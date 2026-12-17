# Final review: AI autofill on the "Add a word" form (POST /words/suggest)

Scope reviewed: `server/src/lib/ai.ts`, `server/src/lib/ai.test.ts`, `server/src/routes/suggest.test.ts`,
`server/src/routes/words.ts`, `server/src/app.ts`, `server/src/index.ts`, `server/vitest.config.ts`,
`server/test/helpers.ts`, `server/package.json`, `render.yaml`, `server/.env.example`, `README.md`,
`client/src/api.ts`, `client/src/pages/AddWord.tsx`, with `request.md`, `plan.md`, `code-review.md`, `test-review.md`.
No `.env` file was read.

## Build / test / lint results
Not re-run by this reviewer. I had no shell, and the caller asked me not to run the suite because it needs the orchestrator's DB reset.
Verified by the orchestrator: `npm run build` (client + server) passes and `npm run typecheck -w server` passes.
The full suite passed before the new tests were added (13 files, 471 passed), and the new tests pass (2 files, 111 passed).
The project has no separate lint script beyond typecheck. **The orchestrator must still do one full-suite run (15 files) before the push.**

## Status of earlier findings
- code-review.md: all 4 MINOR items are still open. None was required, and none got worse.
- test-review.md: all 8 MINOR items are still open. They are coverage polish, and none hides a real gap on a security-relevant path
  (auth, quota, error leakage and SDK error mapping are all tested with concrete assertions).
- No fixes were made after the reviews, so no fix could have caused a new problem.

## Design
The code is clean and consistent with the neighbouring files. `ai.ts` contains only the Claude logic. The client can be injected
the same way as the existing mailer. `learnerContext()` is pure and covered by a test table. Errors are mapped to typed classes
and handled in one place in `onError`. The important numbers are named constants. There are no needless layers.

[MINOR] – server/src/routes/words.ts:70,99 + server/src/lib/ai.ts:9,94,108 + words.ts:56-61 vs 111-117
Problem: The part-of-speech and article enums are defined in 3 places, and the distinct-topics query is copied
(carried over from code-review.md). Drift risk only.
Suggested fix: Export `PARTS_OF_SPEECH`/`ARTICLES` from one module and add a `userTopics(userId, take?)` helper.

[MINOR] – client/src/pages/AddWord.tsx:22-26 vs server/src/lib/ai.ts:73-86
Problem: The "learner-chosen" rule exists twice, kept in sync only by a comment. There is no client test infrastructure, so `merge()` is untested.
Suggested fix: This is acceptable for now. If client tests are ever added, test `merge()` first.

Design: OK

## Security
Checked:
- The API key is read only on the server. It is trimmed and never logged; logs contain only the HTTP status. `.env.example` has no value,
  `render.yaml` uses `sync: false`, and the test config forces it blank.
- Auth comes from `requireAuth`, and the tests cover 401 for both mounts, invalid bearer tokens and an app-token success.
- The input is validated by zod with length caps (german 60, others 300), and unknown keys are stripped. The rate-limit hit is counted only
  after validation. The quota is 30 per user per hour, as the user confirmed. It is shared across `/api` and `/api/v1`, and only "not configured"
  gives the hit back.
- Prompt injection: the user's text is sent as JSON data, the system prompt says to treat input as data, and the call
  has no tools. The output goes only back to the same user, is checked again by zod (enums and length caps), and is
  rendered in React inputs (escaped). Impact is limited to the attacker's own form. OK.
- Error leakage: SDK messages are never forwarded. Unexpected errors become a generic 500, and the tests prove the SDK text is absent.
- Dependency: `@anthropic-ai/sdk` ^1.22.0 is the official package (not a typo-squat). `npm audit` was not run by me.
- Resource safety: there is a 30 s timeout, `maxRetries: 1` and `max_tokens: 4096`.

[MINOR] Cost abuse / defence in depth – server/src/routes/words.ts:110
Problem: The quota is per account, in memory, and resets on process restart. Registration is limited to 20 per IP per hour,
so one IP can reach about 20 x 30 = 600 paid calls per hour, and several IPs can reach more. There is no global cap.
Exploit scenario: A scripted attacker registers many accounts and runs AI fills to drive up the Anthropic bill.
Suggested fix: Set a monthly spend limit for the key in the Anthropic console (no code needed). Optionally add a global
`hit("ai:global", N, HOUR)` cap next to the per-user one.

Security: OK

## Performance
- One small topics query per call (`distinct`, `take: 50`, filtered by userId), then one network call. There is no N+1 and no loop.
- The SDK client is created once and cached, and the rate-limiter map is pruned on every access.
- The worst-case latency is about 60 s (30 s timeout x 2 attempts). That is acceptable for a user-triggered button with a "Thinking…" state.
- The SDK runs only on the server, so the client bundle does not grow.

Performance: OK

## Tests (code <-> test fit)
The tests protect the important behaviour well:
- auth (401 on both mounts, bearer token);
- validation, including proof that a 400 does not use quota;
- the "learner-chosen" filtering, at unit level and through the route;
- `stop_reason` handled before parsing (refusal 422, max_tokens 502);
- the zod re-check of model output;
- each SDK error class mapped to the right status and message without leaking SDK text;
- the quota: 30 then 429, isolated per user, shared across mounts, and the release for "not configured".
No test reaches the real API: the key is blanked in `vitest.config.ts`, and `resetDb()` resets the fake client.

[MINOR] – server/src/routes/suggest.test.ts:279-286
Problem: The test "other failures still count" uses only a 502 path. A regression that releases the hit on any 503 would still
pass, although an invalid key (Authentication, 503) can be billed. This is carried over from test-review.md and is the most
useful of its items because it protects the cost control.
Suggested fix: Add a route case where `create` rejects with `Anthropic.AuthenticationError` 30 times, then expect 429.

Other test-review.md MINORs remain open: a vacuous `<= 50` topics assertion, a vacuous "my words" route assertion,
manual env restore, the untested real-client branch, missing cap rows for `sentenceEn`/`topic`, and the duplicated `fakeMessage`. None is escalated.

Tests: OK

## Requirements
The request asks that a misspelled word plus one AI button autocorrects the word and fills in the English meaning, the German example sentence,
the English translation and the topic, using the Claude API and the existing `ANTHROPIC_API_KEY`. All of this is delivered:
- The button sits under the German field in add mode.
- The corrected spelling replaces the word, and the learner gets a notice.
- Empty fields or fields left at their defaults are filled, and the type and article are filled when not chosen.
- Fields the learner already chose are kept.
- Nothing is saved until the learner presses "Add word".
- The implementation uses the official SDK, `claude-opus-5-5` with effort low and structured JSON output, checks `stop_reason`, uses typed errors and keeps the key on the server.
- The README, `render.yaml` and `.env.example` are updated.

Escalation check on the open MINORs. **Neither is escalated.** Both are one-line fixes and are worth doing before the push.

[MINOR] Correctness – server/src/lib/ai.ts:79-82
Problem: Picking "der" and then switching the type to verb leaves the hidden `article` in the form state, so `learnerChose` becomes
`{partOfSpeech:"verb", article:"der"}`, which contradicts itself. Impact is limited: `merge()` keeps the learner's type,
`save()` sets the article to null for non-nouns, and zod forces the AI's article to null for non-nouns. The worst case is a slightly
off meaning or sentence that the learner reviews anyway. This is why it is not escalated.
Suggested fix: `if (input.article != null && (input.partOfSpeech ?? "noun") === "noun") ctx.article = input.article;`
and add a row for it to the `learnerContext` test table.

[MINOR] UX / correctness – client/src/pages/AddWord.tsx:307-310
Problem: "Add word" stays enabled while the AI request runs. This only matters if the learner has already filled in all required fields
and then presses submit within the AI's latency. In that case the late answer is merged into the edit page, and the German word is silently
replaced by the corrected spelling in the form. Nothing is saved unless the learner presses "Save changes". This is why it is not escalated.
Suggested fix: `disabled={saving || filling || (form.partOfSpeech === "noun" && !form.article)}`.

[MINOR] Robustness – client/src/pages/AddWord.tsx:261-270
Problem: The other inputs have no `maxLength`, so pasting more than 300 characters and pressing AI shows a raw zod message (carried over).
Suggested fix: Add `maxLength={300}` to those inputs.

Requirements: OK

## Summary

| Perspective   | Result |
|---------------|--------|
| Design        | OK (0 blockers, 0 majors, 2 minor) |
| Security      | OK (0 blockers, 0 majors, 1 minor) |
| Performance   | OK |
| Tests         | OK (0 blockers, 0 majors, 1 minor + 7 carried over) |
| Requirements  | OK (0 blockers, 0 majors, 3 minor) |

Before the push: the orchestrator should run the full suite once (all 15 files). The user should set a spend limit on the Anthropic key.
The two one-line MINOR fixes (article only for nouns; submit disabled while filling) are recommended but do not block.

VERDICT: APPROVED
