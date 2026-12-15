# Tests: result card bar

## Strategy
- The client has no test framework (no vitest, jsdom or testing-library, no `*.test.tsx` under `client/`). Root `npm test` runs only the server workspace.
- The approved plan says not to add a client test harness for this two-line style fix (see plan.md, "Test strategy" and "Out of scope"). **No automated test files were added and no dependencies were added.**
- Verification has three parts:
  1. `npm run build -w client`: `tsc --noEmit` + `vite build`. This catches type errors and the unused `karte` import (`noUnusedLocals`).
  2. `npm test`: the server suite. The change doesn't affect it; this is a regression check only.
  3. The manual browser checklist below. This is the only check of the actual colours.

## Commands (run from the project root)
```
npm run build -w client
npm test
npm run dev        # for the manual check
```

## Results
| Check | Status |
|---|---|
| `npm run build -w client` | PASS: exit 0, run by the orchestrator (reported in code-review.md). |
| `npm test` (server) | **NOT RUN.** The test-writer agent had no shell tool and could not run commands. It needs to be run by the orchestrator or a human. Expected: unchanged from before, because no server files changed. |
| Manual browser check | **NOT DONE.** It needs a human; use the checklist below. |

## Static checks done by reading the code
- `QuizCard.tsx:136`: the result panel (`role="status"`) className is `karte ${result.correct ? "karte-correct" : "karte-wrong"} animate-rise space-y-4 p-5`. Exactly one modifier is always applied, so the default ink line can't show.
- `QuizCard.tsx` no longer contains `karte(`. The import on line 6 is `WordText, { OptionText }`.
- `index.css:116-121`: `.karte-correct` / `.karte-wrong` set `--line` to `--color-correct` (#16803c) / `--color-wrong` (#c42b1c). Both tokens are defined at `index.css:24-25`. They come after `.karte` in the same layer, so they win.
- Other `.karte` users are unchanged: `WordCard.tsx:9` and `Session.tsx:228` still use `karte(article)`. `karte()` in `WordText.tsx:10-11` is unchanged.

## Manual checklist
Run `npm run dev` and open the quiz. Do each row at **desktop width (>= 1024px)** and at **phone width (about 375px, DevTools device mode or a real phone)**.

Colour reference: correct bar green #16803c, wrong bar red #c42b1c. Gender colours: der blue #1d4ed8, die rose #be123c, das green #047857.

| # | Word | Answer | Expected top bar of result panel | Expected article colour in panel | Also check |
|---|---|---|---|---|---|
| 1 | das noun | wrong | red (#c42b1c), **not** green | "das" green (#047857) | "Not quite" + cross icon in red; "The answer is ..." shown |
| 2 | das noun | right | green (#16803c) | "das" green | "Richtig!" + check icon |
| 3 | die noun | right | green, **not** rose | "die" rose (#be123c) | |
| 4 | die noun | wrong | red | "die" rose | |
| 5 | der noun | right | green, **not** blue | "der" blue (#1d4ed8) | |
| 6 | der noun | wrong | red | "der" blue | |
| 7 | word with no article (verb/adjective) | right | green (before: dark ink) | no article shown | |
| 8 | word with no article | wrong | red (before: dark ink) | no article shown | |
| 9 | any | either | bar is still 5px, card keeps its 1px rule border, radius and paper background | - | The rise animation still plays |
| 10 | Learn screen (`WordCard`) | - | top bar is still the **gender** colour (der/die/das), ink for no-article words | - | not affected by this change |
| 11 | Session summary cards (`Session.tsx`) | - | top bar is still the **gender** colour | - | not affected by this change |

Try at least one of each quiz type (picture, meaning, gap) so the panel is seen with and without the thumbnail image. On the phone width, check that the bar spans the full card width and that long words wrap without breaking the card.

## Production bugs found
None. Reading the code found no defects. The colour behaviour still needs the manual check above.
