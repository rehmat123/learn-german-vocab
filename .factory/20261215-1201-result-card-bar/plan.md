# Plan: result panel top bar shows right/wrong, not gender

## Goal
After a quiz answer, the result panel in `QuizCard` (`client/src/components/QuizCard.tsx:135`) currently gets `karte(result.word.article)`. Its 5px top border therefore shows the word's gender colour, so a wrong answer on a "das" word shows a green bar. Change only that panel so the top bar is `--color-wrong` when the answer is wrong and `--color-correct` when it is right. Gender colouring stays as it is everywhere else: the article text in `WordText`, `WordCard` and the summary cards.

## Assumptions & open questions
- Assumption: only the top bar changes. The rest of the `.karte` look (1px rule border, radius, paper background) stays.
- Assumption: the exact tokens `--color-correct` (#16803c) and `--color-wrong` (#c42b1c) are used. No new colours.
- Assumption: the article inside the panel ("das" in green) stays gender-coloured, as `request.md` says.
- Open (not blocking): `index.css` says "colour on a word still only ever means gender". The panel is feedback, not a word card, so this fits the existing "right / wrong → quiz feedback" colour role. The CSS comment will be updated to say so.
- Finding: **there is no client test setup.** `client/package.json` has no test script and no vitest/testing-library, there are no `*.test.tsx` files under `client/`, and root `npm test` runs only the server workspace (vitest in `server/`). There are no existing QuizCard tests.

## Affected files
| File | Change | Reason |
|---|---|---|
| `client/src/index.css` | Add two modifiers next to `.karte-der/die/das` in `@layer components`: `.karte-correct { --line: var(--color-correct); }` and `.karte-wrong { --line: var(--color-wrong); }`. Update the `.karte` comment to say the header line is gender on word cards and right/wrong on the quiz result card. | Follows the existing convention: modifiers set `--line`, and `.karte` draws `border-top` from it. |
| `client/src/components/QuizCard.tsx` | Line 135: replace `${karte(result.word.article)}` with `karte ${result.correct ? "karte-correct" : "karte-wrong"}`. If `karte` is then unused in this file, remove it from the import on line 6. | The bar colour now comes from the answer's correctness. |

No new files. `WordText.tsx` (`karte()` helper), `WordCard` and the summary components are not touched.

## Steps
1. In `client/src/index.css`, add `.karte-correct` and `.karte-wrong` (setting `--line`) directly after `.karte-das`, and adjust the comment above `.karte`.
   *Verify:* the file still builds (step 3).
2. In `client/src/components/QuizCard.tsx`, change the result panel's className as described above, keeping `animate-rise space-y-4 p-5`. Drop `karte` from the `./WordText` import if it is no longer used (keep `WordText` and `OptionText`).
   *Verify:* `grep karte( client/src/components/QuizCard.tsx` finds nothing. Other uses of `karte(` elsewhere stay unchanged.
3. Type-check and build: `npm run build -w client` (runs `tsc --noEmit && vite build`).
   *Verify:* exits 0 with no TS errors (for example, no unused-import error).
4. Manual check in the browser (`npm run dev`, then open the quiz on desktop width and on a phone-sized viewport):
   - Answer a **das** word wrongly: the top bar is red, "Not quite" is red, and the article "das" in the panel is still green.
   - Answer a **die** word correctly: the top bar is green and "die" is still rose/red.
   - Answer a **der** word both ways: red and green bars respectively.
   - The learn screen (`WordCard`) and session summary cards still show gender-coloured bars.

## Test strategy
- There is no client test harness. Following KISS for a two-line style change, **we will not add vitest, jsdom or testing-library to the client** in this task, because that would be a bigger change than the fix itself.
- Automated check: `npm run build -w client` (TypeScript and Vite build). Also run `npm test` (server suite) to confirm nothing else broke. It is unaffected but cheap.
- Manual verification matrix (step 4). It covers: correct vs wrong × der/die/das, the article text keeping its gender colour, and other `.karte` users unchanged.
- Edge case: words with `article = null` (non-nouns). The panel still gets a red or green bar. Previously they got the default ink bar, so this is the intended new behaviour.
- If the reviewer insists on an automated test, the minimal option is to add `vitest` + `@testing-library/react` + `jsdom` to the client, then write one `QuizCard.test.tsx` that mocks `api.review`, clicks an option and asserts the `role="status"` element has class `karte-wrong` / `karte-correct`. That is listed as optional, not planned.

## Risks
- Security: none.
- Performance: none.
- Backward compatibility: purely visual. `karte()` is unchanged, so other callers are unaffected.
- Accessibility: colour is not the only signal. The panel already has a check or cross icon and "Richtig!" / "Not quite" text. Both tokens are already used for text on white, so contrast is unchanged.
- Data migration: none.

## Out of scope
- Adding a client test framework.
- Changing gender colours, `WordCard`, summary cards or option-button styling.
- Any server/API change.
