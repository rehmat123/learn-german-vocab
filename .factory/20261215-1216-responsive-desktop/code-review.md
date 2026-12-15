# Code review: responsive layout for tablet and desktop, plus cache headers

Reviewed against `plan.md` (round 2), `plan-review.md` (MINORs A/B/C) and `implementation-notes.md`.
Files read in full: App.tsx, auth.tsx, BottomNav.tsx, TopNav.tsx (new), ImagePicker.tsx, QuizCard.tsx, WordCard.tsx, WordImage.tsx (unchanged, for context), index.css, AddWord.tsx, ForgotPassword.tsx, ResetPassword.tsx, Home.tsx, Session.tsx, Settings.tsx, Words.tsx, the form lines of Login.tsx and Register.tsx, server app.ts, clientStatic.ts (new) and clientStatic.test.ts (new).

Limitation: this review agent had no shell, so I could not run `git diff`. I audited the base classes by checking the current files against the "before" class strings that the plan quotes. Build health comes from the orchestrator's runs: client build exit 0, server typecheck exit 0, server build exit 0, standalone `clientStatic.test.ts` 5/5 passed. Server `npm test` was not run (Prisma consent guard). The user still has to run it.

## Mobile (<768px) audit: base (unprefixed) class changes
I found no visual change below 768px. Each change was checked:
- **App.tsx:24/28:** `mx-auto max-w-md` moved from the outer flex column to `<main>`, plus `w-full`. `<AuthBoundary />` renders `null` and `BottomNav` is `fixed`, so `<main>` is the only in-flow child. A 448px centred `<main>` gives the same result as before. `TopNav` is `hidden` below `lg`.
- **Wrapper divs** (Home.tsx:63/134, Words.tsx:41, AddWord.tsx:141/142/215, Settings.tsx:234, QuizCard.tsx:82/112): each one repeats its parent's `space-y-*` value. In Tailwind v4, `space-y` puts `margin-block-end` on every child except the last. So "last child of the inner group (no margin) plus the group's own end margin" gives the same gap as before. Edge cases also hold: AddWord's `-mt-2` hint is still a sibling of the submit button; AccountPanel can return `null`; QuizCard "meaning" can have no `prompt.german`; the empty `aria-live` div still has its end margin, as before.
- **Words.tsx:103 `h-full`** (new base class, listed in the plan): on mobile the `<li>` is a block with auto height, so `height:100%` resolves to `auto`. No effect. `hover:bg-ground` only applies under `@media (hover:hover)` in v4.
- **QuizCard.tsx:72 `enabled:hover:bg-ground`:** hover only, as above. While saving, every option is `disabled={!!choice}`, so the chosen option keeps `bg-brand-soft`.
- **index.css:179:** the new rules sit inside `@media (hover: hover)` within `@layer components`, both guarded with `:not(:disabled)`.
- Every other change uses only `md:`/`lg:` prefixes.

## Plan adherence
All 16 steps are implemented as specified, including the plan-review MINORs:
- A: `clientStatic.ts` imports only `express` and `node:path`.
- B: the test uses a `mkdtemp` prefix and `rmSync(..., {recursive, force})`.
- C: content-type and body are asserted for the asset, and there is a `/api/anything` 404 check.

Checks against the plan's details:
- AddWord's `lg:w-[calc(50%-1rem)]` matches the `lg:gap-8` grid column width.
- The "Got it" button `lg:ml-auto lg:w-80` works because `.btn-primary` is `display:block`.
- The summary buttons use `md:inline-block md:w-auto`, which override the component layer.
- WordCard keeps `aspect-[4/3]` + `lg:self-start`, with no `h-full`/`aspect-auto`.

Deviations (the coder wrote the test file, plus short comments) are justified.

## Server (Step 16)
`serveClient` order:
1. `/assets` static with immutable caching for 1 year.
2. Root static with `index:false`.
3. A no-cache SPA fallback.

This order is correct for Express 5 / send 1.x: send does not overwrite an existing `Cache-Control`, and the tests confirm it. The mount is still after `/api/v1` and `/api`, inside the `fs.existsSync` guard. Two edges were already accepted in the plan's Out of scope: a missing `/assets/*` file still falls through to `index.html`, and `/index.html` requested directly gets the default headers.

## Findings

[MINOR] Design / coupling – client/src/components/TopNav.tsx:3, client/src/components/BottomNav.tsx:5
Problem: `TopNav` imports `NAV_ITEMS` from the sibling `BottomNav` component, so one nav depends on the other's file for shared data. The plan asked for this, and it works. But the list belongs to neither nav, and a later change to "BottomNav" could break the desktop nav without anyone noticing.
Suggested fix (optional): move `NAV_ITEMS` into a small `components/navItems.ts` and import it into both navs.

[MINOR] DRY – client/src/components/QuizCard.tsx:81, client/src/components/WordCard.tsx:11
Problem: the picture-column cap `lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]` is a magic value repeated in two files. It is tied to Unsplash's 400px `urls.small` width (server/src/lib/unsplash.ts). If the image size changes, both files must be updated together.
Suggested fix (optional): define a theme token (for example `--container-picture: 26rem` in `@theme`) and use `lg:grid-cols-[minmax(0,var(--container-picture))_minmax(0,1fr)]`, or at least note the coupling in one comment that both places refer to.

[MINOR] DRY (pre-existing, touched) – client/src/auth.tsx:49, client/src/pages/Home.tsx:41, client/src/pages/Session.tsx:133
Problem: the "Can't reach the server / Try again" error block is copied three times, and this change added the same `md:mx-auto md:max-w-md` to each copy. A future layout tweak has to be made three times.
Suggested fix (follow-up, out of scope here): extract an `<ErrorState message onRetry />` component.

[MINOR] Test hygiene – server/src/clientStatic.test.ts:10-19
Problem: the temp folder and files are created at module scope, when the file is imported, rather than in `beforeAll`. It works because `afterAll` still runs. But if a later edit throws during setup, the folder is left behind, and the style differs from the hook-based setup used in other tests.
Suggested fix (optional): move the `mkdtemp`/`writeFileSync`/`serveClient` setup into `beforeAll`.

No BLOCKER or MAJOR findings. The design checklist found nothing else: the components stay small, there is no dead code or debug output, and no unused imports (the client build with `noUnusedLocals` passed). Comments follow the project's short "why" style. `serveClient` is small, takes its dependencies as parameters, and is testable on its own.

Design: OK

VERDICT: APPROVED
