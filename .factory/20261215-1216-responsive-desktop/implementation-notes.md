# Implementation notes: responsive layout for tablet and desktop

Implemented `plan.md` (round 2, approved) Steps 1–16, plus MINORs A/B/C from `plan-review.md`.
Defaults chosen by the user: desktop top bar, word list as rows in 2/3 columns, bottom tab bar kept on tablet, content capped at `max-w-6xl`.

## Files

### Client
| File | Change |
|---|---|
| `client/src/App.tsx` | Outer div loses `mx-auto max-w-md`. `<main>` gets `mx-auto w-full max-w-md … md:max-w-3xl md:px-8 md:pt-6 lg:max-w-6xl lg:pt-8`, bottom padding `pb-24 lg:pb-12` / `pb-6`. `<TopNav />` rendered before `<main>` when `showNav`. (Step 1) |
| `client/src/components/BottomNav.tsx` | `items` exported as `NAV_ITEMS`. `<nav>` gets `lg:hidden`, `<ul>` gets `md:max-w-3xl`. (Step 2) |
| `client/src/components/TopNav.tsx` (new) | Sticky desktop nav (`hidden lg:block`), "Wortschatz" link left, the 4 `NAV_ITEMS` right, `NavLink end`. (Step 3) |
| `client/src/index.css` | `@media (hover: hover)` hover for `.btn-primary` / `.btn-quiet`, both `:not(:disabled)`, inside `@layer components`. (Step 4) |
| `client/src/pages/Login.tsx`, `Register.tsx`, `ForgotPassword.tsx`, `ResetPassword.tsx` | Form: `md:mx-auto md:max-w-md md:pt-8`. (Step 5) |
| `client/src/auth.tsx` | `RequireAuth` error state: `md:mx-auto md:max-w-md`. (Step 6) |
| `client/src/pages/Home.tsx` | Error state capped (Step 6). Content split into two `space-y-6` groups; outer `lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-x-10 lg:space-y-0`. (Step 7) |
| `client/src/pages/Words.tsx` | Tabs + search wrapped in `space-y-4 md:flex md:items-center md:gap-3 md:space-y-0`; tabs `md:w-80 md:shrink-0`; search row `md:flex-1`. List `md:grid md:grid-cols-2 md:gap-2 md:space-y-0 lg:grid-cols-3`; row links `h-full hover:bg-ground`. (Step 8) |
| `client/src/components/ImagePicker.tsx` | Photo grid `md:grid-cols-4 lg:grid-cols-2`. (Step 9) |
| `client/src/pages/AddWord.tsx` | Fields group + picture block wrapped in `space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8 lg:space-y-0`; save area wrapped in `space-y-4 lg:w-[calc(50%-1rem)]`. (Step 10) |
| `client/src/pages/Settings.tsx` | Per-day + Pronunciation wrapped in `space-y-6`; outer `lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0`; `h1` `lg:col-span-2`. (Step 11) |
| `client/src/components/WordCard.tsx` | Article `lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]`; picture keeps `aspect-[4/3]`, adds `lg:self-start`; text block `lg:p-8`. (Step 12) |
| `client/src/components/QuizCard.tsx` | Root split into prompt group (`space-y-4 lg:sticky lg:top-4`) and answer group (`space-y-4`); root `lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-8 lg:space-y-0`. Options `enabled:hover:bg-ground`. (Step 13) |
| `client/src/pages/Session.tsx` | Error state `md:mx-auto md:max-w-md`; review/check and learn roots `md:mx-auto md:max-w-xl lg:max-w-5xl`; summary and empty state `md:mx-auto md:max-w-xl lg:max-w-3xl`; "Got it" `lg:ml-auto lg:w-80`; summary tiles `md:grid-cols-3 lg:grid-cols-5`; both "Back to today" `md:inline-block md:w-auto md:px-12` (left-aligned on purpose). (Steps 6, 14) |

### Server
| File | Change |
|---|---|
| `server/src/clientStatic.ts` (new) | `serveClient(app, dir)`: `/assets` static with `immutable, maxAge: "1y"`; root static with `index: false`; SPA fallback `/^\/(?!api).*/` sets `Cache-Control: no-cache` then `sendFile(index.html)`. Imports only `express` and `node:path` (MINOR A constraint). |
| `server/src/app.ts` | Inline static + fallback replaced by `serveClient(app, clientDist)` inside the existing `fs.existsSync` guard; comment added. Mount order after `/api/v1` and `/api` unchanged. |
| `server/src/clientStatic.test.ts` (new) | Supertest against a temp dist folder (`fs.mkdtempSync(path.join(os.tmpdir(), "client-static-"))`, removed with `fs.rmSync(..., { recursive: true, force: true })` — MINOR B). Checks `/` and `/words/5/edit` → 200, HTML, `no-cache`; `/assets/app-abc123.js` → `content-type` javascript, body equals file, `max-age=31536000` + `immutable` (MINOR C); `/icon.svg` → no `immutable`; `/api/anything` → 404, not index.html (MINOR C). Imports no app/db/lib code. |

## Deviations
- **Test file written by the coder.** The coder role normally leaves tests to the test-writer, but the approved plan lists `server/src/clientStatic.test.ts` as part of Step 16 and the orchestrator asked for the plan exactly, including MINORs A/B/C (which are about this test). Written per plan; the test-writer may extend it.
- **No shell available in this agent run.** I could not run `npm run build -w client`, `npm run typecheck -w server`, `npm run build -w server`, or the standalone test (MINOR A). The orchestrator needs to run them (see below). Nothing else deviates from the plan.
- Short "why" comments were added in a few places (TopNav, WordCard, QuizCard, Home, Words, AddWord, Settings, Session), following the project's comment style.

## How to run / verify
1. `npm run build -w client` (tsc + vite build).
2. `npm run typecheck -w server` (includes the new test file) and `npm run build -w server`.
3. MINOR A, standalone test without the DB (no Prisma reset): the throw-away config is already at
   `C:\Users\rehmat.ali.sayany\AppData\Local\Temp\claude\s\267085361218\scratchpad\vitest.nodb.config.mjs`
   (`export default { test: { include: ["src/clientStatic.test.ts"] } };`). From `server/`:
   `npx vitest run --config C:\Users\rehmat.ali.sayany\AppData\Local\Temp\claude\s\267085361218\scratchpad\vitest.nodb.config.mjs --root .`
4. Do **not** run server `npm test` as the agent (Prisma consent guard). The user runs it as the full regression.
5. Manual matrix from `plan.md` (375 / 768 / 1024 / 1280px). At 375px everything must look exactly as before; the only base-class change is the `max-w-md` move from the outer div to `<main>` (plus `mx-auto w-full` so it stays centred).
