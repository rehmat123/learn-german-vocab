# Code review: result card bar

Scope: `client/src/index.css` (lines 97-121), `client/src/components/QuizCard.tsx` (lines 6, 134-138).
Build: the orchestrator ran `npm run build -w client`, which exited 0 (tsc --noEmit + vite build). The reviewer had no shell, so the review was done by reading the code.

## Plan adherence
- Step 1: `.karte-correct` / `.karte-wrong` were added directly after `.karte-das`, inside the same block. They set `--line` like the gender modifiers do. The `.karte` comment was updated. Done.
- Step 2: the result panel's className is now `karte ${result.correct ? "karte-correct" : "karte-wrong"} animate-rise space-y-4 p-5`, so the original utility classes are kept. The `karte` import was removed and `WordText` / `OptionText` are still imported. Grep finds no `karte(` in QuizCard.tsx. `WordCard.tsx:9` and `Session.tsx:228` still use `karte(article)` and were not changed. Done.
- Step 3: the build passes (orchestrator).
- Step 4 (manual browser check) has not been reported as done. This needs a human and is not a code defect.

## Correctness
- `result.correct` is a boolean from `ReviewResult` and is already used the same way at lines 139-143 and 173. The ternary always produces exactly one modifier, so the default ink line cannot leak through.
- Specificity: `.karte` and `.karte-correct/-wrong` are single-class selectors in the same layer. The modifiers come later in the file, so their `--line` wins. This is the same ordering the gender modifiers rely on.
- The article inside the panel is still drawn by `WordText` with its gender colour, as the request asks.
- `article = null` words now get a red or green bar instead of ink. The plan says this is intended.

## Findings

[MINOR] Clean code / docs – client/src/index.css:38-41
Problem: The brand comment still says "colour on a word still only ever means gender". That sentence is about brand hues, and the result panel is a feedback card rather than a word, so it is not wrong. It is just slightly less absolute now that a `.karte` can carry a non-gender line. The implementer considered it and left it on purpose.
Suggested fix: Optional. Leave it as is, or reword it to "colour on a word's text still only ever means gender".

No SOLID, YAGNI, DRY or KISS problems. The change reuses the existing `--line` modifier convention, adds no new abstraction, and correctly leaves the shared `karte()` helper alone instead of adding a flag parameter to it.

Design: OK

## Counts
BLOCKER: 0, MAJOR: 0, MINOR: 1

VERDICT: APPROVED
