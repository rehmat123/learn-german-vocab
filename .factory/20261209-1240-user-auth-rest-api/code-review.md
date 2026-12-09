# Code review: user accounts (register, login, password reset) as a REST API

Scope: the production code listed in `implementation.md` / `implementation-notes.md` (server, client, migration, docs, and the test infrastructure as far as it touches production safety). `*.test.ts` files are out of scope for this stage.
Not a git repository and no shell in this session, so the review was done by reading every changed or created file. Build health comes from the orchestrator's run: `npm install`, `prisma migrate deploy` (dev.db backed up), `npm run typecheck`, `npm run build` and `npm test` (14 existing tests) all pass.

## Plan adherence

Every plan step that the Coder could implement is implemented:
- schema and additive migration (no table rebuild, header comment present);
- bearer and cookie auth: `requestToken` (bearer first), `authVia`, `issueSession`, cleanup of expired sessions in `createSession`;
- `{ user, token?, expiresAt? }` response shape; `client: "app"` returns no cookie and web responses never contain the token;
- `/api/v1` and `/api` mounts;
- required, lowercased and unique email, with a pre-check and P2002 mapped to 409;
- `PATCH /auth/me` with `currentPassword` and its own failure limit;
- every rate-limit key from step 7;
- the mailer (smtp / console / unavailable), lazy `getMailer` and `setMailer`, startup log;
- reset request and confirm, following the step 9 ordering (parse and hash before the transaction, atomic consume, sessions and tokens revoked);
- the client guard, the auth pages, the Account panel, the Home callout, `docs/api.md`, README and `.env.example`.

Round-2 review minors A–F are all applied:
- **A:** `/api/v1` is mounted before `/api`, with a comment explaining why.
- **B:** there is one documented rule for accounts without an email.
- **C:** the token is read in a lazy `useState` and removed with `navigate(..., { replace: true })`; `no-referrer` meta tag.
- **D:** `useSignedIn` clears the cache and sets `["me"]`.
- **E:** the `reset:user:<id>` limit is added.
- **F:** `describeMailerConfig` and an injectable `TransportFactory`.

The deviations are justified:
- **No tests written:** the stage rules exclude tests.
- **Rate-limiter helpers:** `isLimited` is needed for failure-only counting.
- **`createSession` return shape:** it now returns `{ token, expiresAt }`; all callers are updated.
- **503 before validation:** gives the "same for every input" behaviour.
- **Silent drop on `reset:user`:** a sound anti-enumeration choice.

Remaining gap, accepted as recorded in the notes: step 2 (characterisation tests before any change) and the step-3 row-count check on a copy of `dev.db` were not done. A later stage writes the tests.

## Findings

[MINOR] Security / consistency – server/src/routes/auth.ts:186-206
Problem: `PATCH /auth/me` limits wrong `currentPassword` attempts (`email:user:<id>`, 10/h) so that a stolen session cannot take over the account through the reset email (plan MINOR 9). `POST /auth/password` checks the same `currentPassword` with no limit at all. An attacker holding a session can therefore guess the password there without limit, then use the correct password on `PATCH /auth/me`. That undercuts the purpose of the email-change limit. The plan did not ask for a limit on `/auth/password`, so this is not a plan violation.
Suggested fix: use one shared failure key (for example `password:user:<id>`, 10/h) in both handlers: check it with `isLimited` before `verifyPassword` and count it on a wrong password. A small `checkCurrentPassword(userId, password)` helper would also remove the duplicated "Current password is wrong" branch (see the DRY finding below).

[MINOR] Correctness (edge) – server/src/routes/auth.ts:198-205, 98-119, 258-269 (via server/src/lib/auth.ts:107-117)
Problem: `issueSession` calls `res.cookie(...)` inside `$transaction`. If the transaction fails after that call (for example a P2002 on the claim/create, or a SQLite busy timeout), the central error handler still sends the `Set-Cookie` header for a session that was rolled back. For change-password, this replaces the user's still-valid cookie with a dead one, so the user is logged out on that device. The case is rare and fails safe, but it is surprising.
Suggested fix: have `issueSession` (or the transaction) return the token, and set the cookie after the transaction commits. One way is to split it into `createSession(tx)` inside the transaction and `deliverSession(res, session, client)` after it.

[MINOR] Routing – server/src/app.ts:22-29
Problem: `apiRouter` ends in `requireAuth`, and the same router is mounted twice. As a result, an authenticated request to an unknown path under `/api/v1/...` runs `requireAuth` (one DB lookup) in the `/api/v1` mount. It then falls through to the `/api` mount, where `requireAuth` runs again, and finally reaches Express's default HTML 404 instead of a JSON error. This is harmless today, but it costs a wasted query and the response is not the JSON error format the API documents.
Suggested fix: add `apiRouter.use((_req, res) => res.status(404).json({ error: "Not found" }))` as the last handler of `apiRouter`, so neither mount falls through.

[MINOR] SRP / testability – server/src/routes/auth.ts:218-245
Problem: the reset-request handler contains the whole policy: the mode check, three rate-limit keys, the lookup, the silent per-user drop, the "smtp without email" rule, token creation and the fire-and-forget send. It is all bound to the module singletons `prisma` and `getMailer()`. The route file now has about 270 lines covering six concerns.
Suggested fix (optional): move the decision logic into `lib/passwordReset.ts` as `requestPasswordReset(login, { mailer, db })`, which returns nothing and keeps the route thin. Or move both reset routes into `routes/passwordReset.ts`, which the planned `routes/passwordReset.test.ts` already suggests. Not required for this run.

[MINOR] DRY – server/src/routes/auth.ts:52-53, 167-171, 191-193, 95/255
Problem: some small pieces are duplicated:
- `z.string().min(1).max(128)` for `currentPassword` appears in two schemas, and `loginInput` repeats it as the `password` field;
- the "verify current password → 400 'Current password is wrong'" block, with the same "400, not 401" comment, is written twice;
- the "Slow scrypt runs outside the transaction" comment appears twice.
Suggested fix: add a `currentPasswordSchema` constant, plus the shared helper from the first finding.

[MINOR] YAGNI / API surface – server/src/lib/mailer.ts:54, 71, 85; server/src/lib/rateLimit.ts:57
Problem: some exports have no caller outside their own module:
- `appUrl`, `passwordResetMail` and `mailerModeFromEnv` in `mailer.ts`;
- `size()` in `rateLimit.ts`, which only tests and "diagnostics" use.
They exist for the planned unit tests, which is acceptable, but they widen the public surface.
Suggested fix: none needed if the test stage uses them. Otherwise remove the `export` keywords after the tests are written.

[MINOR] Logging – server/src/routes/auth.ts:220-222
Problem: in "unavailable" mode, every unauthenticated reset request writes a `console.warn` before any rate limit applies, so anyone can flood the log.
Suggested fix: warn once (a module-level flag), or apply `limit(\`reset:${ip(req)}\`, ...)` before the warning. The startup log already reports the mode.

## Checked and fine
- Login: the dummy hash is always verified, so timing is constant; the unclaimed legacy user can never log in; limits count failures only and a success clears the per-username key; the 11th failure returns 429 as planned.
- The register claim uses `updateMany` as the first write in the transaction, and both paths set the email. A race on the email or username ends as P2002 → 409, which works for both a field-array target and an index-name target (`uniqueTarget`).
- `consumeResetToken` is an atomic conditional `updateMany` with a `count === 1` check. Confirm validates and hashes the password before touching the token, and revokes all sessions and reset tokens in one transaction.
- Reset request: it returns 503 before any lookup; the per-IP and per-login limits run before the lookup, so they apply equally to unknown logins; the per-user limit drops silently; the send has a `.catch` and is not awaited; no token or link is logged outside the dev-only console transport.
- Mailer: mode selection matches the plan table. The `to: null` guard is kept as defence in depth. HTML is escaped. `describeMailerConfig` never includes `SMTP_USER` or `SMTP_PASS`.
- Rate limiter: pruning per access is bounded, because the per-IP limits are checked before keys based on user input are created.
- Client:
  - `authCall` keeps login, register, reset, `me` and logout from triggering the logged-out redirect;
  - retry skips 401s;
  - `AuthBoundary` sits inside the router;
  - `RequireAuth` distinguishes a 401 from "server unreachable";
  - the StrictMode remount keeps the reset token in state;
  - after login, `from` can only be a same-app path taken from router state.
- Test infrastructure: `test.db` is guarded in both `globalSetup` and `setup.ts`. `resetDb` deletes in FK order, restores legacy user 1, and resets the limiter and the fake mailer.
- No leftover debug code or TODOs. Conventions are followed: zod schemas at the top of route files, `.js` import suffixes, `Prisma.TransactionClient` parameters, doc comments on security-relevant code, and the Tailwind tokens.

## Counts
BLOCKER: 0, MAJOR: 0, MINOR: 7

Design: OK

VERDICT: APPROVED
