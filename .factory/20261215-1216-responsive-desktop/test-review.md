# Test review (round 2): responsive layout for tablet and desktop, plus cache headers

Reviewed: `plan.md` (Test strategy, Step 16), `fix-log.md`, the updated `tests.md`, the updated `server/src/clientStatic.test.ts`, `server/src/clientStatic.ts`, `server/src/app.ts` and `client-diff-U0.txt` (894 lines).

Execution: this reviewer agent has no shell, so I did not run anything myself. Results reported by the orchestrator for round 2: `npm run typecheck -w server` exit 0, and the DB-free vitest run of `clientStatic.test.ts` passed 8/8. Earlier runs: client build exit 0, server build exit 0. Server `npm test` has not been run because of the Prisma consent guard. The user must run it.

## Round 1 findings: status
| # | Round 1 finding | Status |
|---|---|---|
| 1 | MAJOR: the `icon.svg` test did not detect a missing root static mount | **Resolved.** clientStatic.test.ts:56-67 now asserts an svg content-type, the exact `SVG` body, and `Cache-Control` toBe `public, max-age=0`. Without mount 2, the fallback would send html, `INDEX` and `no-cache`, so all three assertions would fail. |
| 2 | MINOR: Results table stale | Fixed for the 6-test row. The table has gone stale again for round 2 (see the new MINOR below). |
| 3 | MINOR: manual checklist gaps | **Resolved.** tests.md:64 (diff rule), :82 and :98 (1 word), :100-102 (RequireAuth, Session error and empty states at 1280px), :104 (Add/Edit error and notice). |
| 4 | MINOR: `git stash` advice | **Resolved.** tests.md:56-63 now uses `git worktree add`/`remove` and warns against stash/checkout. |
| 5 | MINOR: `app.ts` mount order not checked | **Resolved.** tests.md:136-138 adds `curl -i /api/v1/auth/me`, expecting a JSON 401, not `index.html`. |
| 6 | MINOR (optional): accepted edges not pinned | **Resolved.** clientStatic.test.ts:71-86 pins a direct `/index.html` (`public, max-age=0`) and a missing `/assets/*` (200, `INDEX`, `no-cache`). Each has a comment saying the behaviour is accepted. |

New tests: the expectations match the plan (plan.md:170-175 and Out of scope), not just the current output. They are isolated: they use the same `beforeAll` temp folder, and there is no network, time or randomness. The svg body fallback at line 62 (`res.text`, or else `res.body` as a Buffer) is a little defensive but correct. The 8/8 run shows it works.

## Diff rule check (plan.md:211) on `client-diff-U0.txt`
Method: I compared every `-` line that has a `className` with its matching `+` line (same line, or the same JSX moved or re-indented into a wrapper).

Result: **PASS.** No unprefixed (base) class is removed or changed, except the planned `max-w-md` move in `App.tsx`.
- **App.tsx:8-17:** `mx-auto` and `max-w-md` move from the outer div to `<main>`. `<main>` also gets `w-full` (plan Step 1), so the centred 448px column is the same. Every other base class is kept (`min-w-0 flex-1 px-4 pt-4`, `pb-24`/`pb-6`). This is the allowed exception.
- **Pure prefix additions** (all base classes kept):
  - auth.tsx:24, BottomNav.tsx:37-38, ImagePicker.tsx:46, WordCard.tsx:254/257/260;
  - the four auth forms (486/651/658/665);
  - Home.tsx:493/502, Settings.tsx:705-706;
  - Session.tsx:672/675/678/681/684/687/690/693/697;
  - Words.tsx:856/871/891;
  - QuizCard.tsx:53 (`enabled:hover:`) and QuizCard.tsx:77 (the root).
- **Moved or re-indented blocks** (QuizCard, AddWord, Home, Settings, Words): every class string of the moved elements is character-for-character the same on the `+` side.
- **New wrapper divs** repeat the parent's spacing:
  - QuizCard: two `space-y-4` wrappers (parent `space-y-4`, line 77);
  - Home: two `space-y-6` wrappers (parent `space-y-6`, line 502);
  - Settings: one `space-y-6` wrapper (parent `space-y-6`, line 705);
  - AddWord: `space-y-4` wrappers at 308/309/444;
  - Words: a `space-y-4` wrapper at 855.
  - The parents' `space-y-*` values for AddWord's `<form>` and Words' root are context lines that `-U0` does not show. The code review (code-review.md:11) read those files and confirmed the values match.
- **New base classes on existing elements:** only Words.tsx:894 `h-full` (listed in plan Step 8; no effect on mobile, see code-review.md:12) and `hover:bg-ground` (a hover variant, so mouse only).
- **Also checked:** `index.css:265-275` only adds rules inside `@media (hover: hover)`. `BottomNav` `items` was renamed to `NAV_ITEMS` with no class change.

## Findings

[MINOR] – tests.md:46-47
Problem: the Results table is stale again. The 8-test vitest row and the `git diff -U0` diff-rule row still say "not run yet". The orchestrator has since run typecheck (exit 0) and vitest (8/8 passed), and this review checked the diff rule (PASS, see above). The checkbox at tests.md:64 is also still open.
Suggested fix: change row 46 to "orchestrator | 8/8 passed; typecheck exit 0". Change row 47 to "orchestrator saved the diff (client-diff-U0.txt); test reviewer checked it | PASS: only the planned max-w-md move; wrappers repeat space-y; new base classes only `w-full` (App main) and `h-full` (Words link), both planned". Tick tests.md:64.

## Counts
BLOCKER: 0, MAJOR: 0, MINOR: 1

VERDICT: APPROVED
