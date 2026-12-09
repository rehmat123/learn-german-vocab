# Plan review (round 2): User accounts (register, login, password reset) as a REST API

I reviewed the revised `plan.md` (Revision 2 and Review responses) against the round-1 review, the user's decisions, and the codebase (`server/src/app.ts`, `server/src/routes/auth.ts`, `server/src/lib/auth.ts`, `server/src/db.ts`, `client/src/main.tsx`, `server/prisma/`).

## User decisions applied

- **Real SMTP email via nodemailer, console fallback only outside production:** applied. The plan covers the mode selection (smtp / console / unavailable), the 503 before any lookup in production without SMTP, the env vars, the startup logging, the fake mailer in tests and `jsonTransport` for the unit tests.
- **First registration claims the legacy data:** kept. It is documented in the Register UI and the README.
- **Email required at registration:** applied. The email is validated, trimmed, lowercased and unique. The column stays nullable only for older accounts, and those accounts are prompted to add one.
- **Built-in word edits stay private:** kept, and covered by an isolation test.

## Round-1 findings: status

| # | Status | Notes |
|---|---|---|
| MAJOR 1 (test DB reset, env timing, rate limiter) | **Resolved** | `test.env` sets `DATABASE_URL` before `db.ts` creates `PrismaClient` at import. `resetDb()` deletes in FK order, clears `sqlite_sequence`, re-inserts user 1 and resets the limiter. `seedLegacyFixture()` and a sanity test are added. `globalSetup` and `setup.ts` both guard against touching `dev.db`. |
| MINOR 2 (`req.ip` behind the Vite proxy) | Resolved | No `trust proxy`. The limitation is documented, per-IP limits are looser, and login counts failures only. |
| MINOR 3 (response shape) | Resolved | The breaking change is deliberate and documented. |
| MINOR 4 (atomic consume, order in confirm) | Resolved | Conditional `updateMany` + `count === 1`. Parse and hash run before the transaction, and there are tests for concurrency and for a weak password not consuming the token. |
| MINOR 5 (fire-and-forget catch) | Resolved | `void ... .catch(...)`, with a rejection test. |
| MINOR 6 (401 handler outside the router) | Resolved | `AuthBoundary` inside `BrowserRouter`, plus `authCall`. |
| MINOR 7 (token in URL / Referer) | Resolved | `replaceState` + `no-referrer`. One implementation caveat is noted in MINOR C below. |
| MINOR 8 (helpers in dist, tests not type-checked) | Resolved | Helpers live in `server/test/`, and `tsconfig.test.json` + `typecheck` run in every step. |
| MINOR 9 (email change without re-auth) | Resolved | `PATCH /auth/me` requires `currentPassword`. |
| MINOR 10 (cleanup) | Resolved | |

## New findings

### MINOR A: Mount order for `/api/v1` and `/api` matters, because `requireAuth` catches everything unmatched
Today `app.ts` uses `app.use("/api", requireAuth, sessionRouter, ...)`. Any request under `/api` that `authRouter` does not match therefore goes through `requireAuth`. If the shared `apiRouter` is mounted at `/api` **before** `/api/v1`, then `/api/v1/auth/login` enters the `/api` mount as `/v1/auth/login`. No auth route matches that path, so `requireAuth` returns 401 "Please log in" to unauthenticated login, register and reset calls.
**Suggestion:** in step 5, state that `/api/v1` is mounted first: `app.use("/api/v1", apiRouter); app.use("/api", apiRouter);`. Alternatively, put `requireAuth` only on the protected sub-routers. The `describe.each` tests would catch a wrong order, but stating it up front avoids a confusing failure.

### MINOR B: The reset-request flow for accounts without an email is described in two places
Step 9.4 says "create a token … call `sendPasswordReset({ to: user.email, ... })`". The paragraph right after it says that in smtp mode, accounts without an email get **no** token. The mailer's own `to: null` branch then becomes unreachable from the route. The behaviour is acceptable, but the implementer should get one clear rule.
**Suggestion:** state it in one place: "if `mode === "smtp"` and `!user.email` → log a warning with the user id, return 202 and create no token; in console mode, create the token and print the link". Keep the mailer's `to: null` guard as defence in depth.

### MINOR C: React StrictMode can lose the reset token
`main.tsx` renders inside `<StrictMode>`, so effects run twice in dev. Suppose ResetPassword reads the token in a `useEffect` and then calls `history.replaceState`. On the second run the URL no longer has the token, so the page may set the token to `null`.
**Suggestion:**
- read the token in a lazy `useState(() => new URLSearchParams(location.search).get("token"))` initialiser;
- remove it with react-router's `navigate("/reset-password", { replace: true })` rather than raw `history.replaceState`, so the router's location stays in sync.

### MINOR D: The `["me"]` cache after login, register and reset-confirm is not specified
`RequireAuth` decides based on the `["me"]` query. After a successful login, register or reset-confirm, the page should call `queryClient.setQueryData(["me"], user)` (or `invalidateQueries`) before it navigates. Otherwise there is a risk of a stale 401 state or an extra round trip back to `/login`.
**Suggestion:** add this to step 11 and to the manual checklist ("login → lands on Home without a flash or a redirect back").

### MINOR E: The per-account reset limit can be doubled with username vs email
The key `reset:account:<normalised login>` treats the username and the email of the same account as two keys, which allows 6 mails per hour instead of 3.
**Suggestion:** after the lookup, also hit `reset:user:<id>` (3/h). Keep the login-based key so that unknown logins are limited too.

### MINOR F: The test that the startup log never contains `SMTP_PASS` needs a testable function
The startup logging is planned in `index.ts`, which calls `listen` when imported.
**Suggestion:** put the message in a pure helper in `mailer.ts` (for example `describeMailerConfig(env)`) and have `index.ts` log its result. The unit test then calls the helper. Likewise, name the injectable transport factory in the `createMailerFromEnv` signature (`createMailerFromEnv(env, createTransport = nodemailer.createTransport)`).

### Note (no action needed)
In dev all LAN clients share one IP, so 10 failed logins for a username lock that username out for 15 minutes for the whole household. This is an accepted trade-off of a per-username key, already implied by the Security section. Mention it in the README next to the rate-limit note.

## Positive notes
- The test bootstrap is now precise and safe. Guarding against `dev.db` in both `globalSetup` and `setup.ts` is good.
- Production safety for reset links is well handled: the console mode cannot be enabled in production, the 503 comes before any lookup, the mode is logged at startup, and no secrets are logged.
- Requiring re-authentication for email changes closes the account-takeover path that real SMTP opened.
- Scope stays tight. `nodemailer` is the only new runtime dependency, as the user requested, and email verification and login by email are explicitly out of scope.

VERDICT: APPROVED
