# Final review (round 2): user accounts (register, login, password reset) as a REST API

Scope: the fix-round-1 changes (`server/src/lib/rateLimit.ts`, `server/src/lib/rateLimit.test.ts`, `server/src/routes/auth.ts`, `server/src/routes/auth.test.ts`, `docs/api.md`), checked against round-1 `final-review.md` and `fix-log.md`, plus a regression check of the code around them.

**Execution:** this session has no shell tool, so I could not re-run the tests, build or `npm audit`. I am relying on the orchestrator's run after the fix: `npm test` 10 files / 437 passed, `npm run typecheck` clean, `npm run build` OK. There is no lint script in the project.

**Test count (437, not 438):** the fix log's "+8" is a miscount. The new tests that exist are: 2 in `rateLimit.test.ts` (lines 36 and 49) and 5 in `auth.test.ts` "rate limits" (lines 638, 653, 672, 680 and 696). That is 7 tests, and 430 + 7 = 437, which matches the orchestrator's run. Every test listed in fix-log.md exists. The fix log just counts the two burst tests as three items.

## Round-1 MAJORs: verification

1. **Security MAJOR 1: `/auth/password` had no limit. RESOLVED.**
   - `checkCurrentPassword` (auth.ts:100-106) uses the shared key `password:user:<id>` at 10 per hour.
   - Both `PATCH /auth/me` (auth.ts:200) and `POST /auth/password` (auth.ts:223) go through it.
   - Once the limit is reached, even the correct password gets 429, so the 11th guess can never succeed.

2. **Security MAJOR 2: check-then-act race. RESOLVED.**
   - Reservation is now atomic. `reserveAttempt` (auth.ts:85-94) calls the synchronous `hit()` for every key, with no `await` between the check and the increment. Node runs on one thread, so N concurrent requests can never get more than `max` successful reservations.
   - Login reserves before `findUnique` and scrypt (auth.ts:160-163).
   - In the current-password routes there is an `await getUser()` before the reservation. This is harmless: the reservation itself is still atomic, and it happens before `verifyPassword`, the only step whose result matters.
   - **Rollback on 429:** the key that went over the limit is included in `taken` before `hit` is called, so every key that was incremented is released, including the one that failed. A 429 therefore never uses up budget, as before. If the user key passes and the IP key fails, both are given back.
   - **Release on success:** login calls `clear(userKey)`, which is the planned "reset after success" behaviour, and `release(ipKey)`, which undoes exactly its own hit. `checkCurrentPassword` calls `release(key)` only when `ok`.
   - **Failure paths:** a failure keeps its reservation. If `verifyPassword` or `issueSession` throws, the reservation is kept or already released, so the limiter fails closed in every case.
   - **`release` itself:** it never goes below 0 and deletes the entry at 0. Its unit tests cover the single key, the drop to 0 and unknown keys.

3. **Tests MAJOR: no test for `/auth/password` limiting. RESOLVED.** The new tests:
   - the 11th change attempt gets 429 even with the right password, and the password stays unchanged;
   - the 5 + 5 shared budget across both endpoints;
   - correct current passwords do not count;
   - two `Promise.all` bursts (login: 10×401 + 5×429; password change: 10×400 + 5×429).

   The burst tests would fail against the old `isLimited`-then-`hit` code, where all 15 requests passed, so they really guard the race fix.

Documented behaviour change: `PATCH /auth/me` now parses the body before the limit check, so an invalid body returns 400 instead of 429 while the user is limited. This is harmless: validation does no password work.

## Design

[MINOR] YAGNI / dead code – server/src/lib/rateLimit.ts:39-44
Problem: `isLimited` is no longer used by production code. It is kept alive only by its own unit tests.
Suggested fix: remove it and its tests in a later cleanup. Keeping it is harmless.

Round-1 Design minors, still open and accepted (see fix-log.md):
- SRP of the auth router;
- `res.cookie()` inside the transaction;
- the `/api/v1` HTML 404;
- the exports that exist only for tests.

The round-1 DRY minor is fixed by `checkCurrentPassword` and `existingPasswordSchema`. The returned boolean and the comment on `reserveAttempt` are clear.

Design: OK (0 blockers, 0 majors)

## Security

[MINOR] Release across a window boundary – server/src/lib/rateLimit.ts:50-55, used at server/src/routes/auth.ts:104, 172
Problem: `release` decrements whatever entry exists now. If a reservation's window ends while scrypt is running, and another request then opens a new window for the same key, a later successful `release` takes one hit off the *new* window. This needs a correct password and timing to the millisecond at a 15-minute or 1-hour boundary, and each occurrence gains at most one extra attempt.
Suggested fix: optional. Have `hit` return the entry's `resetAt`, and let `release(key, resetAt)` act only when it matches.

Still open from round 1 and accepted (MINOR):
- nodemailer 6.10.1 (major upgrade deliberately deferred to a user follow-up);
- reset log flooding in "unavailable" mode;
- the per-username key includes the IP;
- the reset timing side channel;
- `COOKIE_SECURE` is opt-in.

Checked, no regression:
- Successful logins still do not count: the user key is cleared and the IP slot is released.
- A 429 does not count.
- Zod validation runs before reservation, so malformed requests do not use up budget.
- The error handler still maps `TooManyRequestsError` to a JSON 429 (app.ts).

Security: OK (0 blockers, 0 majors)

## Performance

- The round-1 scrypt-queueing minor is resolved as a side effect. A burst is now capped at the limit before any scrypt work starts, so one key can hold at most 10 (login) or 10 (current password) scrypt calls per window, plus the correct-password calls, which release their slot.
- The O(n) prune per access is still open as a MINOR (negligible at the target scale).
- `reserveAttempt` adds at most two map operations per request.

Performance: OK (0 blockers, 0 majors)

## Tests

The new tests are behaviour-level, check DB state (old password still logs in, email unchanged) and are deterministic. Reservations happen synchronously, so exact counts (10/5) are safe to assert.

[MINOR] Stale run notes – .factory/20261209-1240-user-auth-rest-api/tests.md:4, 25; test-notes.md:6, 50; fix-log.md:13, 54
Problem: these files still say "8 tests, expected 438, not yet run". The actual result is 7 new tests, and 437 passed (orchestrator run).
Suggested fix: update the numbers and the run status.

[MINOR] The release of the per-IP slot on a successful login is not covered – server/src/routes/auth.test.ts:622-625
Problem: "does not count successful logins" runs 12 logins, which is far below the 50 per IP. Deleting `release(ipKey)` would therefore not fail any test. This is the same gap as the carried-over "per-IP login limit untested" minor.
Suggested fix: optional. Use 51 successful logins, or make the limit injectable for tests.

The other test-review minors carried over from earlier rounds are still open and accepted (P2002 email → 409, concurrent legacy claim, `COOKIE_SECURE`, the weak `toContain`, the slow-mailer timeout).

Tests: OK (0 blockers, 0 majors)

## Requirements

Unchanged from round 1. Every requested feature is present:
- register, login and password reset;
- per-user progress and words;
- a versioned and documented REST API with bearer tokens for a future app.

`docs/api.md` now documents the 429 on `POST /auth/password` and the budget it shares with `PATCH /auth/me` (lines 121-123 and 136-137).

Requirements: OK

## Verification

Not re-run here (no shell tool). Orchestrator results after fix round 1:
- `npm test`: 10 files, 437 tests, all passed;
- `npm run typecheck`: clean;
- `npm run build`: OK.

The project has no lint script, and `npm audit` was not run. The nodemailer bump is a deferred follow-up.

## Summary

| Perspective  | Result                                   |
|--------------|------------------------------------------|
| Design       | OK (1 new minor, 4 carried-over minors)  |
| Security     | OK (1 new minor, 5 carried-over minors)  |
| Performance  | OK (1 carried-over minor)                |
| Tests        | OK (2 new minors, carried-over minors)   |
| Requirements | OK                                       |

All 3 round-1 MAJORs are resolved and protected by tests. No regressions were found.

VERDICT: APPROVED
