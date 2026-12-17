# Code review: AI autofill on the "Add a word" form

Scope: `server/src/lib/ai.ts` (new), `server/src/routes/words.ts`, `server/src/app.ts`, `server/src/index.ts`,
`server/vitest.config.ts`, `server/test/helpers.ts`, `server/package.json`, `render.yaml`, `server/.env.example`,
`README.md`, `client/src/api.ts`, `client/src/components/Icon.tsx`, `client/src/pages/AddWord.tsx`.
Checked against `plan.md` (round-2 approved), `plan-review.md`, `request.md` and `implementation-notes.md`.
I could not run git, so I reviewed the files listed in the git status. Per the caller, `npm run typecheck -w server`
and `npm run build` pass. I did not run `npm test`, and missing tests for the new code are not flagged (a later stage adds them).

## Summary
The code follows the plan closely and is clean. All 11 plan steps are present, except the tests deferred to a later
stage. The two deviations are justified: the trimmed key is passed explicitly to `new Anthropic`, and `aiNotice`
gets its own state. The server is the authority for the "learner-chosen" rule (`learnerContext()`), and the client
mirrors it with a keep-in-sync comment. Model output is checked again by zod, and SDK error text never reaches the client.
Only a "not configured" failure gives its rate-limit hit back. The limit is 30 per hour per user, as confirmed.

SDK check (installed `@anthropic-ai/sdk` 1.22.0, `node_modules/@anthropic-ai/sdk`):
- `OutputConfig` has `effort?: 'low' | ... ` and `format?: JSONOutputFormat` (`{ type: 'json_schema'; schema: { [key: string]: unknown } }`), so `SUGGESTION_SCHEMA` fits (messages.d.ts:3771, 4029-4034).
- `StopReason` includes `'refusal'` and `'max_tokens'` (messages.d.ts:4255).
- In `core/error.d.ts`, `APIConnectionError` extends `APIError`, so checking it before the generic `APIError` branch (ai.ts:157 vs 162) is the correct order. `RateLimitError`, `AuthenticationError` and `PermissionDeniedError` exist as used.
- No `tool_choice` or prefill. `max_tokens: 4096`, `effort: "low"` and model `claude-opus-5-5` match request.md and the plan.

## Findings

[MINOR] Correctness – server/src/lib/ai.ts:79-82
Problem: when the learner picks an article (e.g. "der") and then switches the type to verb/adjective/other, the
hidden `article` stays in the form state (AddWord only nulls it in `save()`). `learnerContext()` then sends
`{ partOfSpeech: "verb", article: "der" }` in `learnerChose`, and the prompt says to "stay consistent with every
value in learnerChose". That is a contradiction, and the model could return a noun-like meaning or sentence. The
same can happen with an app client that sends both fields.
Suggested fix: send `article` only when the type is a noun or not given, e.g.
`if (input.article != null && (input.partOfSpeech ?? "noun") === "noun") ctx.article = input.article;`. Add a row
for it to the `learnerContext()` test table.

[MINOR] Correctness / UX – client/src/pages/AddWord.tsx:113-135, 307-313
Problem: the "Add word" submit button stays enabled while `filling`. If the learner fills every field, taps "Fill in
with AI" and then "Add word" before the answer arrives, the app saves the word and goes to `/words/:id/edit`. That
page reuses this component, so the late AI answer is merged into the edit form. `formRef.current.german === sent`
is still true there, so the German field is silently replaced by the corrected spelling. The AI notice box is hidden
in edit mode, so the learner sees no message. The next "Save changes" would then PATCH the word.
Suggested fix: the simplest fix is to disable the submit button while `filling`
(`disabled={saving || filling || ...}`). Another way: take `location.key` at the start of `fillWithAi` and drop the
answer if it has changed, using a ref.

[MINOR] Robustness – client/src/pages/AddWord.tsx:261-270 vs server/src/routes/words.ts:98-102
Problem: the server limits `english`, `topic`, `sentenceDe` and `sentenceEn` to 300 characters in `suggestInput`,
but the client inputs have no `maxLength`. A longer value (for example a pasted paragraph) gives a 400, and its raw
zod text ("sentenceDe: String must contain at most 300 character(s)") appears under the AI button. The plan added
`maxLength={60}` to the German input for exactly this reason. This is unlikely, so it is only MINOR.
Suggested fix: add `maxLength={300}` to those inputs, or make the server ignore over-long context instead of
rejecting it.

[MINOR] DRY – server/src/routes/words.ts:70, 99 and server/src/lib/ai.ts:9, 94, 108; server/src/routes/words.ts:56-61 vs 111-117
Problem: the part-of-speech enum `["noun","verb","adjective","other"]` is now defined three times (`wordInput`,
`suggestInput`, `PARTS_OF_SPEECH`). The article enum is defined in `words.ts` and twice in `ai.ts` (JSON schema and
zod). The distinct-topics Prisma query is copied from `GET /topics` into the suggest route.
Suggested fix: export `PARTS_OF_SPEECH` and an `ARTICLES` tuple from `lib/ai.ts` (or `lib/words.ts`) and use them
in both zod schemas and the JSON schema. Move the topics query into a small `userTopics(userId, take?)` helper used
by both routes.

## Design checklist
- SRP: `ai.ts` holds the Claude logic only. The route handles validation, rate limiting and the topics lookup, and the error mapping is central in `onError`. OK.
- DIP / testability: the client can be injected (`getAiClient`/`setAiClient`, like `getMailer`/`setMailer`). `learnerContext()` and `merge()` are pure. OK.
- YAGNI / KISS: no extra layers. `AiNotConfiguredError` exists only for the `release()` case the plan requires. OK.
- Clean code: names are clear, the important numbers are named constants (`AI_PER_USER_PER_HOUR`, `MAX_TOPICS_IN_PROMPT`, `DEFAULT_TOPIC`), errors are mapped explicitly, the unexpected errors are rethrown, and the comments explain why. The code matches the conventions of the neighbouring files (`.js` import suffixes, typed error classes, `btn-quiet`, `aria-live`). No debug code or TODOs left.

Design: OK

Counts: 0 BLOCKER, 0 MAJOR, 4 MINOR.

VERDICT: APPROVED
