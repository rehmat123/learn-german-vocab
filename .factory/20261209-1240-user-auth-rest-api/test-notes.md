# Test notes: user accounts (register, login, password reset) as a REST API

## Run status
The Test Writer session had no shell tool. The orchestrator ran the suite later: `npm test` 10 files /
**430 tests passed**, `npm run typecheck` clean, `npm run build` OK.
Fix round 1 (final-review.md, also without a shell tool) added 8 tests, so the expected total is **438**. That total
has not been run yet. Run, from the project root (PowerShell):

```powershell
$env:PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION='yes'; npm test   # globalSetup resets server/prisma/test.db only
npm run typecheck                                                   # tsc -p server/tsconfig.test.json (src + test)
```

`globalSetup.ts` refuses any database other than `file:./test.db`; `dev.db` is never touched.
Expect possibly small type or assertion fixes on the first run (see "Assumptions that the run must confirm").

## Framework and conventions used
- vitest 2 + supertest against the exported `app` (no listening server, no network).
- Co-located `src/**/*.test.ts` (the `include` in `vitest.config.ts`), `.js` import suffixes, ESM.
- Existing infrastructure: `test/globalSetup.ts` (migrate reset of test.db), `test/setup.ts`
  (`setMailer(fakeMailer)`, `beforeEach(resetDb)`, `$disconnect`), `test/helpers.ts`.
- **No real mail:** every route test uses the recording `fakeMailer`; mailer unit tests use nodemailer's
  `jsonTransport` through the injectable `TransportFactory`. `UNSPLASH_ACCESS_KEY` is empty, so no image fetches.
- **No clock dependence:** rate-limiter and reset-token unit tests inject `now`; expiry in route tests is done by
  back-dating rows. No sleeps; the one async log assertion uses `vi.waitFor` (polling).
- Slow tests (scrypt, catalog copy) raise the timeout per file with `vi.setConfig({ testTimeout: 30_000 })`.

## Files

### Changed test infrastructure
- `server/test/helpers.ts`: added `createUserDirect(username, password, email = null)` (an account inserted
  directly, e.g. an older account without email) and `setCookies(res)` (Set-Cookie headers as an array).

### Added
| File | Covers |
|---|---|
| `server/src/db.test.ts` (4) | Step-1 sanity: runs on test.db; after `resetDb()` only legacy user 1 (`learner`, empty hash, email null) exists and tables are empty; the next user gets id 2, also after an earlier test created users. |
| `server/src/lib/auth.test.ts` (~35) | hash/verify round trip, wrong password, random salt, empty/malformed hashes → false; token format and hashing; `bearerToken` parsing (case, extra spaces, missing, empty, `Basic`, two tokens); `parseCookies` edge cases; `requestToken` (bearer wins, cookie fallback, empty `sid`); `getAuth` throws without auth; `createSession` stores only the hash, 30-day expiry, deletes only the user's expired sessions. |
| `server/src/lib/rateLimit.test.ts` (11) | N allowed / N+1 blocked, new window after expiry, independent keys, `clear`, `release` (gives back one hit of one key; drops an entry at zero; unknown keys ignored), `reset`, `isLimited` does not count, pruning via `size()`, `TooManyRequestsError`. |
| `server/src/lib/mailer.test.ts` (~30) | Mode table (smtp / partial → console / console / unavailable / smtp in production); SMTP options to the factory (defaults, port/TLS/auth); jsonTransport message: to, from, subject, link in text and HTML; `to: null` → nothing sent, warning without link; transport failure propagates; console mode prints link and never builds a transport; unavailable rejects and prints nothing; `describeMailerConfig` (smtp line, never SMTP_USER/SMTP_PASS, DEV ONLY, production warning, partial warning, APP_URL warning only in production); `appUrl`, `passwordResetLink` encoding, HTML escaping; `getMailer`/`setMailer` (lazy env mailer is `console` under test.env). |
| `server/src/lib/passwordReset.test.ts` (8) | Only the hash stored, 30-minute expiry; newer token invalidates older; cleanup of other users' expired/used tokens while keeping valid ones; single use (and `usedAt` set); expiry boundaries (29.99 min ok, 30 and 31 min rejected, rejected token not marked used); unknown/empty/hash-as-token rejected; **2 and 8 concurrent consumes → exactly one wins**. |
| `server/src/routes/auth.test.ts` (~200) | Parameterised over `/api` and `/api/v1`. Register (201 `{ user }`, httpOnly SameSite=Lax cookie, no token; `client:"app"` token + no cookie; trimmed/lowercased username and email; duplicate username/email in other case → 409; 10 validation cases → 400 incl. missing/invalid email). **Legacy claim** with `seedLegacyFixture()` (id 1, words/progress/review logs/`newWordsPerDay=7` kept, catalog topped up without duplicate, email set; visible via `/settings`, `/stats`, `/words/:id`), first account without fixture, second user (id 2, fresh catalog, no progress, default 5). Login (web/app shapes, username normalisation, same 401 for wrong password and unknown user, unclaimed `learner` never logs in, email-null account logs in and `me` → `email: null`, validation, expired-session cleanup on login). Logout (only current session, cookie cleared; bearer without Set-Cookie; bearer+cookie ends only bearer; 204 without session). `me` (401 JSON, no hash exposed). `PATCH /auth/me` (success lowercased, missing/wrong current password → 400 and unchanged, null/empty/invalid → 400, taken → 409, own email, email-null account adds one, bearer). Change password (web 204 + new cookie, other sessions ended, old password fails; bearer 200 `{ token, expiresAt }`, all old tokens dead; wrong current, same password, weak → 400). Every protected route (19) → 401 without auth and with a garbage bearer; unknown cookie; expired session (cookie and bearer) → 401 and row deleted; stored hash is not a token. Bearer works on data routes, scheme any case, wins over another user's cookie, an invalid bearer is not rescued by a valid cookie. Outside the matrix: **mount order** (public auth routes reachable under `/api/v1` without a session), sessions work across prefixes, no `X-Powered-By`; **rate limits** (21st register → 429; 11th failed login for a username → 429 even with the right password, other usernames unaffected; success clears the count; successes are not counted; 11th wrong current password on `PATCH /auth/me` → 429; fix round 1: 11th wrong current password on `POST /auth/password` → 429 even with the right password, password unchanged; `PATCH /auth/me` and `POST /auth/password` share one budget (5 + 5 failures → both 429); correct current passwords are not counted; **`Promise.all` burst** of 15 wrong logins → exactly 10 × 401 and 5 × 429, then the right password → 429; burst of 15 wrong current passwords → 10 × 400, 5 × 429). |
| `server/src/routes/passwordReset.test.ts` (~92) | Parameterised over `/api` and `/api/v1`. Request: by username and by email (any case, whitespace) → 202 and exactly one mail to the account email with an `APP_URL/reset-password?token=` link; only the hash stored, 30 minutes; unknown login, unclaimed legacy user → no mail, no token; email-null account in smtp mode → no mail, no token, warning with user id only; email-null account in console mode → token + mailer call with `to: null`; identical status/body/content-type for all account states; **mailer rejects → still 202, error logged without link, no unhandled rejection**; response does not wait for a slow mailer; token/link never logged; 5 validation cases → 400. **Mailer `unavailable`** → 503 for known username, known email, unknown login and invalid body, no send, no token, warning without input. Rate limits: 4th request per login → 429 (also for unknown logins), 4th request for the same account via email → silent 202 without mail, 21st per IP → 429. Confirm: 200 `{ user }`, new password works, old fails; web → new cookie, no token; app → token, no cookie; **logout everywhere** (earlier cookie and bearer sessions dead, one new session); other users' sessions untouched; all user reset tokens deleted; **single use** (reuse → 400, password not changed again); **concurrent confirms → exactly one 200 and one 400**, and only the winner's password works; expired (back-dated) → 400 and old password kept; token created >30 min ago → 400; random token → 400; older link invalid after a newer request; **weak password → 400 and the token is still usable**; 5 validation cases; 21st confirm per IP → 429. |
| `server/src/routes/isolation.test.ts` (~36) | Parameterised over `/api` and `/api/v1`. Ben gets 404 on Anna's word ids for read, image, update, delete, reset, learn and review, and Anna's rows are unchanged; `/quiz/new` with Anna's ids returns `[]`; non-numeric/unknown ids → 404. `/words` (incl. `q` and `status` filters), `/topics`, `/stats`, `/session/today` and `/settings` contain only own rows; Ben may add a custom word with the same German word. Private built-in edits (user decision 4): Anna's text/picture edit, delete and progress reset of a seed word do not affect Ben's copy. |

Estimated new test cases: about 416 (plus the 14 existing `sm2`/`quiz` tests). The run gives the exact count.

## Results
- Before fix round 1 (orchestrator run): 10 files, **430 passed**, 0 failed; typecheck clean; build OK.
- After fix round 1: **not run yet** (no shell tool in that round). Expected 438 tests.

## Production bugs found
None found by reading the code against the tests. There is no run that could confirm this. The tests were written against
the documented behaviour, so any failure in the run is either a real bug or a wrong test assumption (see below).

Known review minors (code-review.md) that the tests deliberately do **not** assert, so they do not fail on accepted
behaviour:
- ~~`POST /auth/password` has no failure limit on `currentPassword` (MINOR 1).~~ Raised to MAJOR in the final
  review; fixed and tested in fix round 1.
- Unknown paths under `/api/v1` with a valid session fall through to Express's HTML 404 (MINOR 3).
- In "unavailable" mode the warning is logged before any rate limit (MINOR 7). The test only checks that the warning
  echoes no input.

## Assumptions that the run must confirm
- **Concurrent confirm over HTTP** (`passwordReset.test.ts`, "single use under concurrency") runs two interactive
  `$transaction`s against SQLite at the same time. It relies on SQLite's busy timeout to serialise them. If it fails
  with a 500 / "database is locked" / transaction timeout instead of `[200, 400]`, that is a real robustness issue in
  the confirm route under concurrent use (the atomicity itself is covered by the lib-level concurrency tests). Report it
  as a bug, do not delete the test.
- `supertest` sees one stable client IP (`::ffff:127.0.0.1`), so the per-IP limits apply across one test. The limiter is
  reset before every test by `resetDb()`.
- nodemailer's `jsonTransport` puts `to`/`from` as address objects in its JSON. The test only checks that the
  serialised value contains the address.
- Not covered (cost): the per-IP login failure limit (50/hour would need 50 scrypt runs); the P2002 → 409 mapping for
  a register/email race (needs a real race between the pre-check and the insert).
