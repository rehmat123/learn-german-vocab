# Fix log

## Round 1 – final-review.md

**Execution note:** this Fixer session had **no shell tool**, so build, typecheck and tests were **not run** after the changes. The changes were checked by reading only. Please run, from the project root (PowerShell):

```powershell
$env:PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION='yes'; npm test   # resets server/prisma/test.db only
npm run typecheck
npm run build
```

Baseline before this round (orchestrator run): typecheck clean, build OK, `npm test` 10 files / 430 passed. This round adds 8 tests, so the expected total is **438**.

### Changed files
- `server/src/lib/rateLimit.ts`: new `release(key)`, which gives back one hit (never below 0; the entry is removed at 0).
- `server/src/routes/auth.ts`:
  - `reserveAttempt([...])` hits every key *before* any await and throws 429 if one is used up. Before throwing, it gives back everything it reserved, so a 429 does not count, as before.
  - `checkCurrentPassword(user, currentPassword)`: shared key `password:user:<id>` at 10/h. It reserves first and releases on success. Both `PATCH /auth/me` and `POST /auth/password` use it, which removes the duplicated check. `EMAIL_FAILS_PER_USER` / `email:user:<id>` were replaced by `CURRENT_PASSWORD_FAILS_PER_USER` / `password:user:<id>`.
  - Login reserves `login:<ip>:<username>` and `login:<ip>` up front. On success it does `clear(userKey)` and `release(ipKey)`, so successful logins still do not count.
  - `existingPasswordSchema` replaces the three copies of `z.string().min(1).max(128)`.
  - `isLimited` is no longer used by production code. It stays exported, with its existing unit tests.
- `server/src/lib/rateLimit.test.ts`: +2 tests for `release`.
- `server/src/routes/auth.test.ts` ("rate limits"): +6 tests (listed below).
- `docs/api.md`: the 429 is documented on `POST /auth/password`, and the budget shared with `PATCH /auth/me` is noted.
- `tests.md`, `test-notes.md`: these now give the real baseline run (430 passed) and the new expected total (438), marked as not yet run.

Small behaviour change: `PATCH /auth/me` now validates the body before the limit check. While limited, an invalid body gets 400 instead of 429. A valid body still gets 429, and the existing test covers this.

### Findings

| # | Finding | Status |
|---|---|---|
| Security MAJOR 1 | No rate limit on current password in `POST /auth/password` | **FIXED**: shared `password:user:<id>` 10/h through `checkCurrentPassword`. |
| Security MAJOR 2 | Check-then-act race in the failure-only limits | **FIXED**: the attempt is reserved before `findUnique`/`verifyPassword` (login per username and per IP, current-password key). It is released or cleared on success. |
| Tests MAJOR | No test for `/auth/password` limiting | **FIXED**: "blocks password changes after 10 wrong current passwords, even with the right one" (and the password is unchanged); "email change and password change share one wrong-current-password budget" (5 + 5 → both 429); "does not count correct current passwords". |
| Tests MINOR | Concurrency of limits untested | **FIXED**: `Promise.all` burst of 15 wrong logins → ≤ 10 non-429, exactly 10×401 + 5×429, then the right password → 429. The same burst on `/auth/password` → 10×400 + 5×429. Also `rateLimit.test.ts` covers `release()` (one key only; at zero the entry is removed and unknown keys are ignored). |
| Design MINOR | DRY: duplicated current-password check and schema | **FIXED**: `checkCurrentPassword` and `existingPasswordSchema`. The helper is named `checkCurrentPassword` and returns a boolean instead of `assertCurrentPassword`, because it does not throw for a wrong password (the routes still answer 400 themselves). |
| Security MINOR | Log flooding in "unavailable" reset mode | **NOT FIXED**: a warn-once flag would break the existing `it.each` test in `passwordReset.test.ts:202-226`. That test expects a warning for every case, and the flag would need a test-only reset hook. Without a shell to verify the change, this was not low-risk. |
| Security MINOR | nodemailer 6.10.1 advisories | **NOT FIXED**: as instructed, no upgrade, because it is a major version bump. It is not exploitable here (`to` always passed zod `.email()`). Bump to `^7.0.11` in a separate change and run `npm audit`. |
| Design MINOR | SRP: large auth router | NOT FIXED: optional refactor, out of scope for this round. |
| Design MINOR | `res.cookie()` inside transaction | NOT FIXED: it fails safe (only a spurious logout). The fix changes `issueSession` across 3 routes, which is not cheap. |
| Design MINOR | `/api/v1` unknown path → HTML 404, double `requireAuth` | NOT FIXED: not requested, and it touches routing. |
| Design MINOR | YAGNI exports for tests | NOT FIXED: the review says no action is needed. |
| Security MINOR | Per-username limit includes the IP | NOT FIXED: a deliberate plan choice. The review marks it optional. |
| Security MINOR | Reset timing side channel | NOT FIXED: optional, and it is rate-limited. |
| Security MINOR | `COOKIE_SECURE` opt-in / untested | NOT FIXED: it changes the production default. Out of scope for this round. |
| Performance MINOR | O(n) prune per access | NOT FIXED: negligible at the target scale. |
| Performance MINOR | scrypt queueing | FIXED as a side effect: reserving attempts up front bounds a burst to the limit (see Security MAJOR 2). |
| Tests MINOR (carried over) | P2002 email 409, per-IP login limit, concurrent legacy claim, `COOKIE_SECURE`, weak `toContain`, slow-mailer timeout | NOT FIXED: not requested this round. `tests.md`/`test-notes.md` no longer say "not run" (now updated). |

### Test results
- Not run in this round (no shell tool).
- Expected: 10 files, 438 tests (430 baseline + 8 new).
- The new burst tests are deterministic: every failed attempt keeps its reservation, and each reservation is made synchronously when the handler starts, so exactly 10 attempts get through regardless of ordering.
