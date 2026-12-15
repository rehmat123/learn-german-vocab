# Implementation notes: result card bar

## Files changed
- `client/src/index.css`: added `.karte-correct` (`--line: var(--color-correct)`) and `.karte-wrong` (`--line: var(--color-wrong)`) right after `.karte-das`, with a one-line comment that they are quiz feedback, not gender. Updated the `.karte` comment: the header line is gender on word cards and right/wrong on the quiz result card. The brand-colour comment (lines 38-41) is about brand hues and still reads correctly, so it was left alone (plan-review minor note 1).
- `client/src/components/QuizCard.tsx`: the result panel (`role="status"`) now uses `karte ${result.correct ? "karte-correct" : "karte-wrong"} animate-rise space-y-4 p-5`. Removed the now-unused `karte` import (`noUnusedLocals` is on). `WordText` and `OptionText` are still imported.

Not touched: `WordText.tsx` (`karte()` helper), `WordCard.tsx`, `Session.tsx` summary.

## Deviations
- The build (`npm run build -w client`) was **not run**: this agent had no shell tool. Instead, I checked by reading the code. `result.correct` is already used as a boolean on the same element's children (lines 139-143), `karte` has no other uses in QuizCard.tsx, and the import was removed. Please run the build before committing.
- No tests were written (no client test harness, as the plan says).

## How to verify
1. `npm run build -w client` should exit 0.
2. `npm test` (server suite, unaffected).
3. Manual check (`npm run dev`, desktop and phone width): a wrong "das" answer shows a red bar and the article stays green. A correct "die" answer shows a green bar and the article stays rose. Check "der" both ways. Optionally check a non-noun (red or green bar instead of ink). Learn-screen cards and summary cards still show gender bars.
