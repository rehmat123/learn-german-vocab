# Plan review (round 2): AI autofill on the "Add a word" form

I reviewed the revised `plan.md` against `request.md`, the round-1 review and the codebase. The request is still fully covered: the misspelled word is corrected, and the English meaning, German sentence, English translation and topic are filled in, with type and article as well. The plan still follows every Claude API fact in request.md. The user confirmed the limit of 30 requests per user per hour, and the plan, README step and tests now use it.

## Round-1 findings: status
- **MAJOR 1 (form defaults biased the model): resolved.** There is now one "learner-chosen" rule. `learnerContext()` on the server is the authority, and `AddWord.tsx` mirrors it with a keep-in-sync comment. The type counts as chosen only when `article !== null || partOfSpeech !== "noun"`. The topic counts only when it is not empty and not "my words". `"my words"` is also removed from `existingTopics`. The merge keeps an explicit non-noun type. There are table-driven unit tests, an end-to-end unit test, a route test and manual checks 4 to 6. I checked the code: the client `empty` form (`AddWord.tsx:11`) really has `partOfSpeech: "noun"`, `article: null` and `topic: "my words"`. The `wordInput` default in `routes/words.ts:64` is the literal that `DEFAULT_TOPIC` will replace.
- **MINOR 2: resolved.** `max_tokens` is now 4096, and a test checks it.
- **MINOR 3: resolved.** `release(key)` exists in `lib/rateLimit.ts:50` and is only called for `AiNotConfiguredError`. The test "31 calls while unconfigured return 503, never 429" is correct for this implementation: each `hit` is followed by a `release`, so the count stays at 0 or 1.
- **MINOR 4: resolved.** `maxLength={60}` is on the German input.
- **MINOR 5: resolved.** The startup log uses `!aiConfigured()`.
- **MINOR 6: resolved.** `german` is replaced only when `f.german === sent`, and the "Corrected" notice is skipped otherwise.
- **MINOR 7: resolved.** The constructor signatures are now correct, and there is an `sdkError()` helper.

## New findings

### MINOR 1: Don't compute the notice inside the `setForm` updater
Step 11.4 suggests checking "whether the German field was still unchanged inside the updater". In React StrictMode (dev), updater functions run twice and must stay pure. Setting a local flag in the updater happens to give the same result both times, but it is fragile. Suggestion: keep a `formRef` that is updated on every render (`formRef.current = form`). After the await, read `formRef.current.german === sent` once, then call `setForm(f => merge(f, s, sent))` and `setNotice(...)` based on that value. The plan already names this as an alternative; make it the chosen one.

### MINOR 2: Make the `article` input in `suggestInput` nullable and optional
"Same `article` schema, optional" works because the existing `article` schema is `z.enum([...]).nullable()` (`routes/words.ts:58`). The web client sends `article: null`, and the mobile clients may leave it out. State it plainly as `article.optional()` (which keeps the null), and do not use `.default(null)` here. Then `learnerContext()` can treat "missing" and "null" the same way, which the plan's `!= null` check already does.

### MINOR 3: Where the success notice appears
The existing `notice` box is shown only when `!error` (`AddWord.tsx:220`), near the bottom of the form. On a phone, the learner may not see "Corrected ..." after tapping the button at the top. This is acceptable as it is. Optionally, show the AI notice under the button, next to `aiError`. Manual check 1 covers this.

No blockers or majors. The revision adds no scope creep. The keep-in-sync duplication is small, and the plan acknowledges it.

VERDICT: APPROVED
