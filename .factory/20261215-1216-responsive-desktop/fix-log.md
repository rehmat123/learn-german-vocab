# Fix log

## Round 1 – test-review.md

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | MAJOR | `icon.svg` test passes even if the root static mount is removed | FIXED. `server/src/clientStatic.test.ts`: the test is renamed to "serves other public files as themselves, with the default revalidation". It now asserts an svg content-type, the exact svg body (and not `INDEX`), and `Cache-Control` toBe `public, max-age=0`. The fallback would send html, `INDEX` and `no-cache`, so all three fail without mount 2. The body is read from `res.text` or, if supertest buffered `image/*`, from `res.body` as a Buffer. The svg string is now the `SVG` constant |
| 2 | MINOR | tests.md Results table is stale | FIXED. The 6-test row now reads "orchestrator, 6/6 passed; typecheck re-run, exit 0". A new row is added for the fixer's 8-test version (not run yet, expected 8/8) |
| 3 | MINOR | Missing manual checks (diff rule, Words with 1 word, Session error / RequireAuth / Session empty state at 1280px, Add/Edit error and notice) | FIXED in tests.md. A diff-rule item is added to Section A, "Words with exactly 1 word" to Sections B and D, the three states to Section D, and an error + notice item to Section D. The diff rule itself was **not executed**: this agent has no shell. The orchestrator must run `git diff -U0 -- client/src` and record the result (a row is in the Results table) |
| 4 | MINOR | `git stash` advice for "before" screenshots | FIXED. Section A now recommends `git worktree add ../lgv-before 497ca15` + `npm install && npm run dev` on other ports, and `git worktree remove` afterwards. It explicitly warns against stash/checkout |
| 5 | MINOR | `app.ts` mount order not checked against API routes | FIXED. Section H adds `curl -i http://localhost:3001/api/v1/auth/me`, expecting a JSON 401 (`requireAuth` answers `{ error: "Please log in" }`), not `index.html` |
| 6 | MINOR (optional) | Accepted edge cases not pinned by tests | FIXED. Two tests are added: a direct `/index.html` gives 200, `INDEX` and `public, max-age=0`; a missing `/assets/missing-xyz.js` gives 200, html, `INDEX` and `no-cache`. Each has a comment saying the behaviour is accepted |

Production code: unchanged. No test revealed a bug. The test file still imports only `node:fs`, `node:os`, `node:path`, `express`, `supertest`, `vitest` and `./clientStatic.js` (DB-free).

### Test results
- This fixer agent has **no shell**, so nothing was run. The orchestrator must run:
  - `npm run typecheck -w server`
  - from `server/`: `npx vitest run --config C:\Users\rehmat.ali.sayany\AppData\Local\Temp\claude\s\267085361218\scratchpad\vitest.nodb.config.mjs --root .` (expected 8/8)
  - `git diff -U0 -- client/src` for the diff rule, and record the result in tests.md
- Server `npm test` was not run, because of the Prisma consent guard. The user must run it.
