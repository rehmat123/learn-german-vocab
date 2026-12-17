# Implementation notes: AI autofill on the "Add a word" form

## Files created / changed
- **new** `server/src/lib/ai.ts`: `AI_MODEL`, `DEFAULT_TOPIC`, `AiError`, `AiNotConfiguredError`, `AiClient` type, `getAiClient`/`setAiClient`/`aiConfigured`, `learnerContext()` (server "learner-chosen" rule), JSON schema plus zod re-check, system prompt, `suggestWord()` (stop_reason checks, typed SDK error mapping, no SDK text sent to the client).
- `server/src/routes/words.ts`: `POST /words/suggest` (zod `suggestInput`, `article.optional()` so null and missing are both accepted, 30/hour per user via `hit`, `release` only on `AiNotConfiguredError`, up to 50 existing topics). `wordInput` topic default now `DEFAULT_TOPIC`.
- `server/src/app.ts`: `onError` maps `AiError` to `err.status` + `{ error }`.
- `server/src/index.ts`: startup log when `!aiConfigured()`.
- `server/vitest.config.ts`: `ANTHROPIC_API_KEY: ""`.
- `server/test/helpers.ts`: `resetDb()` calls `setAiClient(undefined)`.
- `render.yaml`: `ANTHROPIC_API_KEY` with `sync: false`.
- `server/.env.example`: commented `ANTHROPIC_API_KEY` entry (example file only; no `.env` was read or edited).
- `README.md`: "AI autofill (Claude)" section, Render secret list mentions the key.
- `client/src/api.ts`: `WordSuggestion` type, `api.suggestWord()`.
- `client/src/components/Icon.tsx`: `sparkle` path.
- `client/src/pages/AddWord.tsx`: `maxLength={60}` on German input; "Fill in with AI" button (add mode only) with "Thinking…" state; `textChosen`/`typeChosen`/`topicChosen` + pure `merge()` mirroring `learnerContext()`; `fillWithAi()`.

## Round-2 review notes applied
1. "Corrected" notice: decided from `formRef.current.german === sent`, read once after the response; `setForm(f => merge(f, s, sent))` stays pure.
2. `suggestInput.article` is `article.optional()` (nullable + optional), no `.default(null)`.
3. The AI success notice (`aiNotice`) and `aiError` are shown directly under the AI button in an `aria-live` region, not in the bottom notice box.

## Deviations
- **Not run: `npm i @anthropic-ai/sdk -w server`, `npm run typecheck`, `npm run build`, `npm test`.** This agent had no shell tool, so the SDK is not installed, `server/package.json` / `package-lock.json` are unchanged, and the installed SDK's `.d.ts` could not be checked. The code uses `Anthropic.MessageCreateParamsNonStreaming` (with `output_config: { effort, format: { type: "json_schema", schema } }`), `Anthropic.Message`, `stop_reason === "refusal"`, and `Anthropic.RateLimitError` / `APIConnectionError` / `AuthenticationError` / `PermissionDeniedError` / `APIError`. Until the SDK is installed the server build fails on the import. If the installed version's types lack `output_config`, install the latest version.
- `getAiClient()` passes the trimmed key explicitly (`new Anthropic({ apiKey, timeout: 30_000, maxRetries: 1 })`) instead of letting the SDK read the env, so the "configured" check and the key actually used are the same value.
- AI messages get their own `aiNotice` state (review note 3) instead of reusing `notice`. They are cleared when the German field changes or on navigation.
- The AI button has `disabled:opacity-60` because `.btn-quiet` has no disabled style.

## How to run / verify
1. `npm i @anthropic-ai/sdk -w server` (updates `server/package.json` and the root `package-lock.json`).
2. `npm run typecheck -w server`, `npm run build`, `npm test`.
3. Manual checks 1-11 in plan.md (`npm run dev`, with `ANTHROPIC_API_KEY` set in the server environment).
