# Test review: user accounts (register, login, password reset) as a REST API

## Scope and execution
Reviewed: `server/vitest.config.ts`, `server/test/{globalSetup,setup,helpers}.ts`, `server/src/db.test.ts`,
`server/src/lib/{auth,rateLimit,mailer,passwordReset}.test.ts`, `server/src/routes/{auth,passwordReset,isolation}.test.ts`,
against `plan.md` (Test strategy, Steps 1-9) and the production code (`app.ts`, `index.ts`, `lib/auth.ts`, `lib/mailer.ts`,
`lib/passwordReset.ts`, `lib/rateLimit.ts`, `routes/auth.ts`).

**Run:** this reviewer session has no shell tool, so I did not run the tests myself. I rely on the orchestrator's verification:
`npm test` gave 10 files and 430 tests, all passed (~72 s), and `npm run typecheck` was clean. `tests.md` and `test-notes.md`
still say "NOT run". They should be updated with these results, including that the concurrent HTTP confirm test passed, so no
SQLite lock bug turned up.
**Coverage:** not measurable. No coverage provider (`@vitest/coverage-v8`) is installed and there is no coverage script. The
plan-to-test mapping below was checked by hand.

## Overall assessment
The suite is strong. Every item in the plan's Test strategy has at least one test: unit (auth, passwordReset including the
concurrency case, rateLimit, the mailer mode table, jsonTransport, console/unavailable, startup lines without secrets) and
integration parameterised over `/api` and `/api/v1` (register, legacy claim, second user, login, logout, me, PATCH me,
change password, all 19 protected routes, expired sessions, bearer precedence, isolation, the full reset matrix, rate limits).
- **Assertions:** they check exact status codes, exact bodies, DB state and negative effects (no token row, no mail, email
  unchanged, other sessions alive). They are not mock-only. The fake mailer is a recorder, and the tests check the observable
  route behaviour.
- **Expected values:** they come from the plan (202 `{ok:true}`, 400 instead of 401 for a wrong current password, 503 text,
  `{ user, token?, expiresAt? }` shape, 30-minute and 30-day lifetimes). They are not copied from the code's output.
- **Isolation:** each test starts from a fresh state (`resetDb` per test, limiter and mailer reset, `vi.restoreAllMocks`, the
  mailer restored after `setMailer(undefined)`).
- **Time:** time-sensitive unit tests inject `now`, and integration tests back-date rows. No sleeps.
- **Safety:** there is a double guard against `dev.db` (`globalSetup` and `setup.ts`).
- **Readability:** names are clear and helpers are small.

No blockers or majors. The findings below are small gaps and weak spots.

## Findings

[MINOR] – server/src/routes/passwordReset.test.ts:111
Problem: `expect(logged).toContain(String(oldie.id))` checks that the warning contains "2". Almost any string can contain
"2", so this does not prove that the user id is logged.
Suggested fix: assert the exact text or a pattern, e.g. `toMatch(/user 2\b/)` or `toContain(\`user ${oldie.id},\`)`.

[MINOR] – server/src/routes/passwordReset.test.ts:156-168
Problem: "answers 202 without waiting for a slow mailer". If the route ever awaited the send, this test would fail only
through the 30 s file timeout, with a confusing timeout message instead of an assertion failure.
Suggested fix: race the request against a short timer (e.g. 2 s) and assert that the request wins, or assert that the
response arrives while `send`'s promise is still pending (a flag set in `.then`).

[MINOR] – server/src/app.ts:50-55 (untested)
Problem: the P2002 → 409 "That email is already in use" mapping (the register and PATCH race after the pre-check) has no
test. `test-notes.md` leaves it out because a real race is hard. A regression in `uniqueTarget` (for example if Prisma
reports the index name `User_email_key`) would go unnoticed.
Suggested fix: force the race in a test. Use `vi.spyOn(prisma.user, "findUnique").mockResolvedValueOnce(null)` on the email
pre-check, or the `other` lookup in PATCH, so the insert or update raises a real P2002. Then expect 409 with the email message.

[MINOR] – server/src/routes/auth.ts:126,135 (untested)
Problem: the per-IP login failure limit (50 per hour) is not tested (cost reason given in the notes). A wrong key or a
missing `hit(ipKey…)` would go unnoticed.
Suggested fix: one test with 50 failed logins spread over 6 unknown usernames, so no per-username limit triggers, then
expect the 51st to give 429. Unknown users still run the dummy scrypt hash, roughly 3-5 s, which is acceptable in a
30 s-timeout file.

[MINOR] – server/src/routes/auth.ts:101-112 (untested)
Problem: the legacy claim's concurrency guarantee ("only one registration can claim") has no test, although the code relies
on a write-first transaction for it.
Suggested fix: run two `register` calls (different usernames and emails) at the same time with `Promise.all`. Expect both
201, exactly one with `user.id === 1`, user 1 to have one of the two usernames, and the other user's id to be 2.

[MINOR] – server/src/db.test.ts:14-16
Problem: the reset sanity test checks `word`, `session` and `passwordResetToken`, but not `progress` and `reviewLog`.
Plan step 1 says all tables are empty.
Suggested fix: add `expect(await prisma.progress.count()).toBe(0)` and the same for `reviewLog`.

[MINOR] – server/src/lib/auth.ts:124 (untested)
Problem: no test checks that `COOKIE_SECURE=true` adds the `Secure` flag. The plan lists it as required before internet
exposure.
Suggested fix: one register or login test with `vi.stubEnv("COOKIE_SECURE", "true")` that expects `/;\s*Secure/i` in the
`sid` cookie, plus `vi.unstubAllEnvs()` in `afterEach`.

[MINOR] – server/package.json
Problem: coverage cannot be measured (no provider, no script), so this review could not confirm line or branch coverage.
Suggested fix: add `@vitest/coverage-v8` and a `"test:coverage": "vitest run --coverage"` script (optional; this is a
convenience).

[MINOR] – .factory/20261209-1240-user-auth-rest-api/tests.md:3, test-notes.md:3-5,46-47
Problem: both files still say the tests were not run and give approximate counts, which contradicts the verified run
(430 tests, all green, typecheck clean).
Suggested fix: update the status, the exact counts and the "watch" note about the concurrent HTTP confirm (it passed).

VERDICT: APPROVED
