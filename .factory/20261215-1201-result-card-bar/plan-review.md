# Plan review: result card bar

## Verified against the codebase
- `client/src/components/QuizCard.tsx:135` uses `${karte(result.word.article)}` on the `role="status"` result panel, as the plan says. `karte` is imported on line 6 next to `WordText` and `OptionText`. Line 135 is its only use in this file, so the import must be dropped. `client/tsconfig.json` has `noUnusedLocals: true`, so `tsc --noEmit` would fail if it stayed. The plan's step 2 and step 3 handle this.
- `client/src/index.css`: `.karte` draws `border-top: 5px solid var(--line)`, and `.karte-der/die/das` set `--line` inside `@layer components` (lines 97-113). Adding `.karte-correct` / `.karte-wrong` the same way follows the convention. `--color-correct` and `--color-wrong` exist (lines 24-25).
- Other `karte(` callers are `WordCard.tsx:9` and `Session.tsx:228` (summary). The plan leaves them alone, which is correct.
- `client/package.json` has no test script or test dependencies. Root `npm test` runs `npm test -w server` only. `npm run build -w client` = `tsc --noEmit && vite build`. The plan's commands are correct.

## Findings
- MINOR: The plan updates the comment above `.karte` (line 97, "only words get one"). The brand-colour comment at `index.css:38-41` also says "colour on a word still only ever means gender". That comment is about brand hues, so it is still accurate, but check it reads consistently after the change. If needed, adjust it with a few words. No new comment is required.
- MINOR: `karte-correct` / `karte-wrong` are named like gender modifiers but describe feedback. That is fine and simple, so no change is needed. Keep the two rules visually grouped after `.karte-das` with a one-line comment, as planned.
- MINOR: Edge case for words with no article (`article = null`): these now get a red or green bar instead of the default ink bar. The plan already calls this intended behaviour. Add one non-noun item to the manual check if one is easy to reach. This is optional.

Requirement coverage is complete: red when wrong, green when correct, gender colouring kept on the article text, WordCard and the summary cards. The steps are small, ordered and each can be checked. The decision not to add a client test harness is reasonable for a two-line style fix. Build plus a manual matrix is enough here. No security, performance or migration concerns.

VERDICT: APPROVED
