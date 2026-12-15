# Final review: result card bar

Scope: `client/src/index.css` (lines 97-121), `client/src/components/QuizCard.tsx` (lines 6, 134-138), `tests.md`, checked against `request.md` and `plan.md`.
The reviewer had no shell. All checks below come from reading the code. Command results were supplied by the orchestrator.

## Design
- The change follows the existing `--line` modifier convention (`.karte-der/die/das`). It adds no new abstraction, and it leaves the shared `karte()` helper alone instead of adding a boolean flag to it. That is correct by KISS/OCP.
- The unused `karte` import was removed (`QuizCard.tsx:6`). `WordCard.tsx:9` and `Session.tsx:228` are unchanged.

[MINOR] – client/src/index.css:6 / The colour-roles header still says der/die/das is "the card's header line", and line 40 says "colour on a word still only ever means gender". Both are now slightly less absolute, because the result card's header line is right/wrong. The comment at lines 97-98 and 115 already explains this, so it is not misleading. / Optional: add "(right/wrong on the quiz result card)" to line 6. The line-40 point was raised in code-review.md and deliberately left as is.

Design: OK

## Security
- This is a pure presentation change. The class names are chosen by a boolean ternary between two string literals, so no user or server data reaches a class name or the HTML. No new dependencies, endpoints or data flows.

Security: OK

## Performance
- One extra ternary per render of the result panel, and two tiny CSS rules. `.karte-*` live in `@layer components`, so they are always emitted, with no Tailwind content-scan risk and no bundle impact worth mentioning.

Performance: OK

## Tests
- As the approved plan says, no client test framework was added. The plan explicitly accepted this trade-off for a two-line style fix, so it is not a finding.
- `npm run build -w client` (tsc --noEmit + vite build): exit 0. This covers type errors and the unused import.
- `npm test` (server): NOT RUN. Prisma's AI-agent consent guard blocks `prisma migrate reset` on `server/test.db`, and the reviewer did not bypass it. No server files changed, so the regression risk is effectively nil.
- Linter: the project defines no separate lint script beyond `tsc` in the build. Covered by the build.

[MINOR] – tests.md:22 / The reason given for `npm test` being NOT RUN is out of date: it says "no shell", but the real reason is Prisma's consent guard (already raised in test-review.md and still not updated). / Update the row. A human should run `npm test` once (or give explicit consent).

[MINOR] – tests.md:23 / The manual browser checklist (rows 1-11, desktop and phone) is the only check of the actual colour, and it is still NOT DONE. / A human runs the checklist before merge and records the result. Expected under the approved plan, so not blocking.

Tests: OK (0 blockers, 0 majors)

## Requirements
- Request: "when the answer is wrong the green bar above not quite should be red and when correct it should be green." `QuizCard.tsx:136` applies `karte-wrong` (`--color-wrong` #c42b1c) or `karte-correct` (`--color-correct` #16803c). Exactly one is always applied, so the gender colour can no longer show on the result panel. This is met.
- The article text in the panel is still gender-coloured via `WordText` (`QuizCard.tsx:155`). `WordCard` and the summary cards are unchanged. This is met.
- Words with no article now get a red or green bar instead of ink. The plan says this is intended.
- No earlier review findings were BLOCKER or MAJOR. The MINOR findings are noted above, and the fixes introduced no new problems.

Requirements: OK

## Summary
| Perspective | Result |
|---|---|
| Design | OK (1 minor) |
| Security | OK |
| Performance | OK |
| Tests | OK (2 minors: server suite and manual check still to be done by a human) |
| Requirements | OK |

Commands: `npm run build -w client`: PASS (exit 0). `npm test`: not run (Prisma consent guard; no server changes). Manual browser check: pending, human.

VERDICT: APPROVED
