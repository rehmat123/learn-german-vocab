# Final review: responsive layout for tablet and desktop, plus cache headers

Inputs: `request.md`, `plan.md` (round 2), `plan-review.md`, `implementation-notes.md`, `code-review.md`, `test-review.md` (round 2), `fix-log.md`, `tests.md`, `client-diff-U0.txt` (full client diff), and the current files `server/src/clientStatic.ts`, `server/src/clientStatic.test.ts`, `server/src/app.ts`, `server/vitest.config.ts`, `server/tsconfig.json`, `client/src/components/TopNav.tsx`, `client/src/pages/Session.tsx`.

Execution: this reviewer has no shell, so I did not run anything myself. I rely on the orchestrator's latest runs:
- client build (`tsc --noEmit && vite build`): exit 0
- server typecheck: exit 0
- server build: exit 0
- DB-free vitest run of `clientStatic.test.ts`: 8/8 passed
- client diff-rule check on `client-diff-U0.txt`: PASS (I checked it again myself, see Tests)
- Linter: the project has none (no lint script in the root, client or server `package.json`)
- Server `npm test`: **not run**. The Prisma consent guard blocks it for agents, so the user must run it.

## Earlier findings: were they really fixed?
- **plan-review MAJOR 1** (learn-card picture sizing): fixed. `WordCard` keeps `aspect-[4/3]` and adds `lg:self-start`, with the column capped at `minmax(0,26rem)`. There is no `h-full` or `aspect-auto`.
- **plan-review MINORs** (hover while saving, `.btn-quiet` guard, tablet bottom bar, summary buttons, image sizes): all present in the diff (`enabled:hover:bg-ground`, `:not(:disabled)` on both buttons, `md:max-w-3xl` on the BottomNav `<ul>`, `md:inline-block md:w-auto md:px-12`).
- **plan-review MINOR A, B and C** (test isolation and assertions): present.
  - `clientStatic.ts` imports only `express` and `node:path`.
  - The test uses `mkdtemp` + `rmSync` inside `beforeAll`/`afterAll`.
  - It checks the asset's content-type and body, and that `/api` paths return 404.
- **code-review MINOR 4** (module-scope setup): fixed. Setup now runs in `beforeAll`.
- **code-review MINORs 1–3** (NAV_ITEMS location, the repeated `26rem`, the copied error block): still open. They were marked optional or follow-up, and I accept them (repeated below as MINOR).
- **test-review round 1 MAJOR** (the `icon.svg` test passed even with no root static mount): fixed. The test now asserts the svg content-type, the exact SVG body and `public, max-age=0`. All three would fail if the request fell through to the fallback.
- **test-review round 2 MINOR** (`tests.md` results table out of date): still open (see Tests).
- **New problems introduced by the fixes:** none found. The fixer changed only the test file and `tests.md`, and production code is unchanged.

## Design
Small, focused changes:
- `serveClient` does one job, receives `app` and `dir` as parameters (dependency inversion, testable) and has no options nobody uses.
- `TopNav` is 34 lines.
- There is no dead code or debug output. `noUnusedLocals` passed in the client build.
- Comments follow the project's short "why" style.
- The wrapper-div approach is the simplest way to switch to a grid while keeping the mobile spacing (KISS).

[MINOR] Coupling – client/src/components/TopNav.tsx:3 / client/src/components/BottomNav.tsx:5
Problem: `TopNav` imports the shared `NAV_ITEMS` list from the `BottomNav` component file. The list belongs to neither nav.
Suggested fix (optional): move it to `client/src/components/navItems.ts` and import it into both navs.

[MINOR] DRY / magic value – client/src/components/QuizCard.tsx:77, client/src/components/WordCard.tsx:11
Problem: `lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]` appears in two files. The 26rem is tied to Unsplash's 400px `urls.small` width.
Suggested fix (optional): add a `@theme` token, for example `--container-picture: 26rem`, and use it in both places.

[MINOR] DRY (pre-existing, touched) – client/src/auth.tsx:49, client/src/pages/Home.tsx:41, client/src/pages/Session.tsx:133
Problem: the "can't reach the server / Try again" block exists three times, and each copy got the same `md:mx-auto md:max-w-md`.
Suggested fix (follow-up): extract an `<ErrorState>` component.

Design: OK

## Security
What I checked:
- **Path traversal.** `express.static` (serve-static / send) normalises the decoded path, rejects `..` outside the root with a 403, and ignores dotfiles by default. Both mounts are rooted at fixed server-side paths (`clientDist` and `clientDist/assets`) that come from `import.meta.url`, not from user input. The fallback's `sendFile(path.join(dir, "index.html"))` uses a constant file name, so the request path never reaches the filesystem there.
- **Cache headers on API and auth responses.** `serveClient` is mounted after `/api/v1` and `/api` (`app.ts:33-41`). Only the static mounts and the HTML fallback set `Cache-Control`. API and auth JSON responses get no new caching headers, and nothing the server sends per user (cookies, `me`, words) is now marked as cacheable. `index.html` contains no user data, so `no-cache` (rather than `private`) is fine there. `immutable` applies only to `/assets`, which holds only Vite's content-hashed public bundles.
- **`/api` not swallowed by the fallback.** `/^\/(?!api).*/` keeps unknown `/api/*` paths away from `index.html`. A test pins this (404).
- **Auth, secrets, dependencies.** Unchanged: there are no new routes, secrets or dependencies, and `x-powered-by` stays disabled. No new XSS surface: the client change only touches class names, and all text is still rendered through React.

No findings.

Security: OK

## Performance
- **Server.** Returning visitors no longer revalidate hashed `/assets/*`, which saves one request per bundle on every visit. `index.html` always revalidates, but the ETag gives a cheap 304, and a test pins this. No blocking I/O is added: `sendFile` and `send` stream the file.
- **Client.** The change is CSS only, so there are no new renders, effects or imports. The CSS bundle grows by a few utilities. The same React tree renders at every width, so resizing does not remount anything and quiz state is kept. Images keep their native `urls.small` size, capped at 26rem, so nothing extra is downloaded.

No findings.

Performance: OK

## Tests
Automated coverage of the security- and behaviour-relevant server path is good. `clientStatic.test.ts` (8 tests) covers:
- `/` and a deep SPA route return `index.html` with `no-cache`;
- ETag revalidation returns 304;
- `/assets/*` is served as real JS with `max-age=31536000, immutable`, which proves the mount path is right;
- other public files are served by the root mount with the default header;
- `/api/*` is excluded from the fallback;
- both accepted edge cases are pinned (a direct `/index.html`, and a missing asset falling through to the fallback).

The expectations come from the plan, not from the current output. The test is DB-free, is excluded from `tsc` build output (`server/tsconfig.json:14`) and runs in the normal `npm test` (`vitest.config.ts:24`).

Diff rule (plan.md:211): I re-checked `client-diff-U0.txt` and it PASSES.
- The only base-class change is the planned move of `mx-auto max-w-md` to `<main>`, plus `w-full`.
- Every new wrapper repeats its parent's `space-y-*` value.
- The only other new base class is `h-full` on the Words row link. On mobile that link sits in a block `<li>` with auto height, so `h-full` has no effect there.
- Everything else uses `md:`, `lg:`, `hover:` or `enabled:hover:` prefixes.

This is the main automated guarantee for "mobile unchanged". The client has no test framework, and the plan explains why (jsdom has no layout engine).

[MINOR] Stale documentation – .factory/20261215-1216-responsive-desktop/tests.md:46-47, :64
Problem: the Results rows still say "not run yet" for the 8-test vitest run and for the diff-rule check, and the diff-rule checkbox is unticked. Both are now done: 8/8 passed, diff rule PASS.
Suggested fix: update the two rows and tick line 64.

[MINOR] Wiring not covered automatically – server/src/app.ts:33-41
Problem: nothing automated checks that `serveClient` stays mounted *after* the API routes. `app.ts` imports the DB-backed routers, so a DB-free test cannot cover it. The only check is the manual `curl -i /api/v1/auth/me` in tests.md section H.
Suggested fix (optional): in the DB-backed suite, add one test that builds `client/dist` stubs and asserts that `/api/v1/auth/me` returns JSON 401. Or keep the manual curl check, which is acceptable for this size of change.

[INFO] Pending user actions (not findings against the code):
- Run server `npm test` (Prisma consent).
- Run the manual 375/768/1024/1280 matrix and compare the 375px before/after screenshots (tests.md section A).

Tests: OK (0 blockers, 0 majors)

## Requirements
Request: "make it responsive so desktop, tablet and mobile all work."
- **Desktop (≥1024px):**
  - sticky top nav instead of the tab bar;
  - content up to `max-w-6xl`;
  - two-column Home, Add/Edit and Settings;
  - quiz picture beside the options (sticky);
  - learn card with the picture beside the text;
  - Words in 3 columns;
  - summary tiles in 5 columns;
  - mouse-only hover states.
- **Tablet (768–1023px):**
  - bottom tab bar kept and widened;
  - `max-w-3xl` column;
  - Words in 2 columns, with tabs and search on one row;
  - picker in 4 columns;
  - session in a centred 576px column.
- **Mobile (<768px):** unchanged according to the diff rule and the line-by-line audit in the code review. Visual confirmation with screenshots is still pending (manual).
- **The user's chosen defaults** (top bar, rows in 2/3 columns, tab bar on tablet, ~1150px cap) are what was built.
- **Extra server fix** (no stale UI after a deploy without a hard refresh): implemented and tested, as the coordinator asked.
- **Visual learner:** pictures are given more room on desktop while staying close to their native resolution.

No findings.

Requirements: OK

## Summary
| Perspective | Result |
|---|---|
| Design | OK (0 blockers, 0 majors; 3 minor) |
| Security | OK |
| Performance | OK |
| Tests | OK (0 blockers, 0 majors; 2 minor) |
| Requirements | OK |

Build/test status: client build exit 0, server typecheck exit 0, server build exit 0, DB-free `clientStatic.test.ts` 8/8 passed, diff rule PASS. No linter is configured. Server `npm test` and the manual responsive matrix are still for the user to run.

VERDICT: APPROVED
