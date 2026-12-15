# Plan review (round 2): responsive layout for tablet and desktop, plus cache headers

I re-checked the revised `plan.md` against `request.md` and against the code. For the client I looked at `client/src`, `client/vite.config.ts` and `client/public`. For the server I looked at `app.ts`, `package.json`, both `tsconfig` files, `vitest.config.ts`, `test/globalSetup.ts` and `test/setup.ts`.

## Round 1 findings: status

| # | Finding | Status |
|---|---|---|
| MAJOR 1 | The learn card picture sizing | **Resolved.** Step 12 keeps `aspect-[4/3] w-full rounded-none` and adds `lg:self-start`. It drops `aspect-auto`/`h-full` and caps the column with `minmax(0,26rem)`. The picture is 416×312px at most, so the row height comes from the text. The portrait and landscape checks were added. `WordImage.tsx` is unchanged. |
| MINOR 2 | Wrong statement about image sizes | **Resolved.** `urls.small` (400px) and `urls.thumb` (200px) are now stated correctly. The quiz picture column is capped at 26rem too. 1x/2x checks were added. Moving to larger Unsplash sizes is correctly left out of scope. |
| MINOR 3 | Quiz option hover while the answer is saving | **Resolved.** `enabled:hover:bg-ground` is correct: every option is `disabled={!!choice}` while the answer is saved. |
| MINOR 4 | `.btn-quiet` hover guard | **Resolved.** Both hover rules use `:not(:disabled)`. On `<a class="btn-primary">` the guard always matches, so link buttons still get hover. |
| MINOR 5 | Step 1 wording | **Resolved** (1152px for `<main>`, 1088px usable, 1024px fits). |
| MINOR 6 | Home heading size | **Resolved** (dropped). |
| MINOR 7 | Bottom bar on tablet | **Resolved.** `md:max-w-3xl` on the `<ul>` changes nothing below 768px. |
| MINOR 8 | Summary button alignment | **Resolved** (marked as intended). |

The quiz arithmetic is right: inside `lg:max-w-5xl`, a 416px picture plus the 32px gap leaves 576px for the options.

## Step 16 (cache headers): verification

The approach is correct for this codebase:
- **Assets are safe to cache for good.** `vite.config.ts` uses the default `assetsDir: "assets"` with content-hashed file names. The files from `client/public` (`icon.svg`, `manifest.webmanifest`) go to the root of `dist`, not to `assets/`. That makes `immutable, maxAge: "1y"` safe on `/assets` only.
- **No service worker** exists in the client, so `no-cache` on `index.html` is enough.
- **The mount works on Express 5.** The server uses Express `^5.0.1`, so `express.static` comes from serve-static 2 and `res.sendFile` uses send 1.x.
  - `{ index: false }` makes `/` fall through to the SPA fallback.
  - send only sets its own `Cache-Control` when none is set, so the fallback's `no-cache` is kept.
  - The regex route already works today (`app.ts:39`).
- **API routes keep working.** The mount stays after `/api/v1` and `/api`, inside the existing `fs.existsSync` guard.
- **The new test is type-checked but not built.** `tsconfig.json` excludes `src/**/*.test.ts` from the build, while `tsconfig.test.json` (used by `npm run typecheck -w server`) includes them. So the typecheck step does check the new test file. `supertest` and `@types/supertest` are already dev dependencies.

**Does `clientStatic.test.ts` need the database? No.**
- If `clientStatic.ts` imports only `express` and `node:path`, the test touches no database.
- The DB dependency comes only from `vitest.config.ts`:
  - `globalSetup` runs `prisma migrate reset`. This is the step Prisma's AI-agent guard blocks.
  - `setupFiles` imports `src/db.js` and runs `beforeEach(resetDb)`.
- With a separate config that leaves out both of those, the test runs on its own against a temp folder. It never calls Prisma, so this does **not** get around the consent guard: there is nothing to reset.

## Findings

- **MINOR A: let the agent run the new test on its own (recommended).** The plan currently says the agent cannot run `clientStatic.test.ts`. It can, without the DB:
  1. Write a throw-away config at `C:\Users\rehmat.ali.sayany\AppData\Local\Temp\claude\s\267085361218\scratchpad\vitest.nodb.config.mjs` with this content: `export default { test: { include: ["src/clientStatic.test.ts"] } };`. It is a plain object with no `vitest/config` import, so it resolves from outside the repo.
  2. From `server/`, run `npx vitest run --config <that file> --root .`.

  Two conditions apply:
  - `clientStatic.ts` and the test must not import `app.ts`, `db.ts` or anything under `lib/` that pulls in Prisma. Add this as an explicit constraint in Step 16.
  - Keep the user-run `npm test` as the full regression.

  Update the "Verify (agent)" line and the Test strategy to match. The final report can then say "ran standalone, without the DB", instead of "written but not run".
- **MINOR B: temp folder prefix.** `fs.mkdtempSync(os.tmpdir())` adds the random suffix to the tmp path itself, so it creates a sibling folder such as `…\Local\TempAb12Cd` next to `Temp`. Use `fs.mkdtempSync(path.join(os.tmpdir(), "client-static-"))`. Clean up with `fs.rmSync(dir, { recursive: true, force: true })`.
- **MINOR C: test the failure mode named in Risks.** The plan's own Risk entry for Step 16 is that a wrong `/assets` mount would serve HTML instead of JS.
  - For `GET /assets/app-abc123.js`, also assert `content-type` matches `/javascript/` and the body equals the file contents.
  - Optionally assert that `GET /api/anything` on the bare test app is **not** answered with `index.html` (404). This guards the `(?!api)` regex.

None of these is blocking.

## Questions for the user
None.

VERDICT: APPROVED
