# Implementation notes: user accounts (register, login, password reset) as a REST API

## IMPORTANT: not built, not type-checked, not tested yet
This Coder session had **no shell tool** (only file read/write/search), so nothing could be installed or run.
Before review/testing, run from the project root:

```powershell
copy server\prisma\dev.db server\prisma\dev.db.bak-20261209   # backup before migrating
npm install                      # installs nodemailer, supertest, @types/*; postinstall runs prisma generate
cd server; npx prisma migrate deploy; cd ..   # applies 20261209124000_email_and_password_reset to dev.db
npm run typecheck                # server + test helpers
npm run build                    # client (tsc --noEmit + vite) and server
npm test                         # recreates server/prisma/test.db, runs sm2/quiz tests
```
`package-lock.json` is not updated yet; `npm install` will do it. Expect possible small type fixes on the first run.

## Files

### Server: changed
- `server/prisma/schema.prisma`: `User.email String? @unique`, `User.resetTokens`, new `PasswordResetToken` model.
- `server/src/lib/auth.ts`: `AuthClient`/`AuthVia` types, `req.authVia`; `bearerToken(req)`, `requestToken(req)` (bearer wins over cookie); `requireAuth` accepts both; `getAuth` also returns `authVia`; `createSession` deletes the user's expired sessions and now returns `{ token, expiresAt }`; new `issueSession(res, userId, client, db?)` (cookie for web, `{ token, expiresAt }` for app).
- `server/src/routes/auth.ts`: exported `emailSchema`; required email on register (pre-check 409, set in claim `updateMany` and `create`); optional `client` on register/login/confirm; `{ user, token?, expiresAt? }` response shape; bearer logout; `email` in `me`; `PATCH /auth/me` (current password, own failure limit); `/auth/password` returns `{ token, expiresAt }` (200) to bearer callers, 204 + cookie to web; `POST /auth/password-reset/request` and `/confirm`; all rate limits from step 7.
- `server/src/app.ts`: one `apiRouter` mounted at `/api/v1` **first**, then `/api` (review A); `x-powered-by` disabled; `TooManyRequestsError` → JSON 429; P2002 on `email` → 409 "That email is already in use".
- `server/src/index.ts`: logs `describeMailerConfig()` lines at startup (WARNING lines via `console.warn`).
- `server/.env.example`: `NODE_ENV`, `APP_URL`, `SMTP_HOST/PORT/SECURE/USER/PASS`, `MAIL_FROM` with comments and a Gmail example.
- `server/package.json`: `nodemailer` dep; `@types/nodemailer`, `supertest`, `@types/supertest` devDeps; `typecheck` script.
- `package.json` (root): `typecheck` script.
- `README.md`: "Accounts" section (legacy claim, required email, reset flow, LAN lockout note from the review, bearer pointer), "Email (SMTP) setup" with env table, "Before exposing the server to the internet"; commands table (`npm test`, `npm run typecheck`, `migrate deploy`).

### Server: created
- `server/prisma/migrations/20261209124000_email_and_password_reset/migration.sql`: additive only (ADD COLUMN, CREATE TABLE, two indexes), header comment explains the nullable email.
- `server/src/lib/rateLimit.ts`: fixed-window in-memory limiter: `hit`, `isLimited`, `clear`, `reset`, `size`, `TooManyRequestsError`, `MINUTE`/`HOUR`. Expired entries are pruned on every access.
- `server/src/lib/mailer.ts`: `Mailer` interface; `mailerModeFromEnv`; `createMailerFromEnv(env, createTransport = defaultTransportFactory)` (review F, injectable transport factory); pure `describeMailerConfig(env)` startup-log helper (review F, never includes `SMTP_USER`/`SMTP_PASS`); `appUrl`, `passwordResetLink`, `passwordResetMail`; `getMailer`/`setMailer`.
- `server/src/lib/passwordReset.ts`: `createResetToken(userId, db?, now?)`, `consumeResetToken(token, db?, now?)` (atomic conditional `updateMany`, `count === 1`).
- `server/vitest.config.ts`, `server/tsconfig.test.json`.
- `server/test/globalSetup.ts` (reads `config.env.DATABASE_URL`, refuses anything but `file:./test.db`, runs `prisma migrate reset --force --skip-seed --skip-generate`), `server/test/setup.ts` (test.db guard at import and in `beforeAll`, `setMailer(fakeMailer)`, `beforeEach(resetDb)`, `afterAll($disconnect)`), `server/test/helpers.ts` (`resetDb`, `seedLegacyFixture`, `fakeMailer`, `newAgent`, `registerUser(agent, overrides, prefix)`, `loginApp(username, password, prefix)`).
- `docs/api.md`: endpoint reference with examples, auth header, error codes, shape-change note.

### Client: changed
- `client/src/api.ts`: `AuthUser`, `ApiError { status }`, `isUnauthorized`, `setOnUnauthorized`; `request(path, init, { authCall })`; JSON error bodies on 502/503/504 now pass through (so the 503 "reset not available" message is shown); calls `me`, `login`, `register`, `logout`, `changePassword`, `updateEmail`, `requestReset`, `confirmReset`.
- `client/src/main.tsx`: retry once, never on 401.
- `client/src/App.tsx`: public routes `/login`, `/register`, `/forgot-password`, `/reset-password`; the rest inside a `<RequireAuth />` layout route; `<AuthBoundary />` inside the router; `BottomNav` hidden on public pages.
- `client/src/pages/Settings.tsx`: Account panel (username, email, add/change email with current password, missing-email callout, change password, log out).
- `client/src/pages/Home.tsx`: "Add an email" callout linking to Settings when `me.email` is null.

### Client: created
- `client/src/auth.tsx`: `useMe`, `useSignedIn` (clears the cache and sets `["me"]` after login/register/reset, review D), `AuthBoundary`, `RequireAuth`.
- `client/src/pages/Login.tsx`, `Register.tsx`, `ForgotPassword.tsx`, `ResetPassword.tsx`.
- `client/src/components/FormBits.tsx`: shared `Field` and `FormMessage` for the five auth forms.

## Review round-2 findings applied
- **A** `/api/v1` mounted before `/api` (with a comment explaining why).
- **B** One rule, documented on the route: unavailable → 503 before lookup; unknown/unclaimed → nothing; smtp mode and no email → warning with user id, no token; otherwise (smtp with email, or console mode) → token + fire-and-forget send. The mailer keeps its `to: null` guard as defence in depth.
- **C** ResetPassword reads the token in a lazy `useState` initialiser and removes it with `navigate("/reset-password", { replace: true })`; renders `<meta name="referrer" content="no-referrer">`.
- **D** Login, Register and ResetPassword call `useSignedIn()(user)` (clear + `setQueryData(["me"])`) before navigating; email change sets `["me"]`.
- **E** After the lookup the route also counts `reset:user:<id>` (3/h). See deviation 3 for how it is enforced.
- **F** `describeMailerConfig(env)` in `mailer.ts`; `createMailerFromEnv(env, createTransport)`.
- README LAN-lockout note added.

## Deviations
1. **Nothing was installed, migrated, built or run** (no shell tool in this session). The migration SQL was hand-written in the exact form `prisma migrate dev --create-only` produces for these changes instead of being generated. The step-3 row-count check on a copy of `dev.db` was not done. See the commands at the top.
2. **No `*.test.ts` files written** (the Coder role excludes tests; a separate test-writer does them). The test *infrastructure* from step 1 (config, tsconfig, globalSetup, setup, helpers) is in place, so the planned test files can be added directly. Step 2 (characterisation tests before changes) therefore did not happen before the behaviour changes.
3. **`reset:user:<id>` drops silently instead of answering 429.** A 429 that only appears for existing accounts would let someone tell known logins from unknown ones. Exceeding it returns the normal 202 without creating a token or sending mail. The login-keyed limit (`reset:account:<login>`, 3/h) still answers 429 as planned, so the test "4th request for one account → 429" holds.
4. **Rate limiter API** has two small additions the plan's wording needs: `isLimited(key, limit)` (failure-only counting for login and email change must check without counting) and `TooManyRequestsError` (so the central handler sends the JSON 429). `size()` is exported so the "expired entries are pruned" test can observe it. Keys are `register:<ip>`, `login:<ip>:<username>`, `login:<ip>`, `reset:<ip>`, `reset:account:<login>`, `reset:user:<id>`, `confirm:<ip>`, `email:user:<id>`.
5. **`createSession` now returns `{ token, expiresAt }`** (was the token string), so `issueSession` can return `expiresAt` to apps. All callers are updated.
6. **The 503 check runs before body validation** so the response is identical for every input, as the plan requires ("the same for every input").
7. **Smtp mailer `to: null` warning names the username**, not the id, because the mailer message has no id. The route's own warning (the path actually used) logs the user id only.
8. **`unavailable` mailer's `sendPasswordReset` throws**; it is never called because the route answers 503 first.
9. **Client:** `logout` is also marked `authCall` (it never returns 401, and it must not trigger the redirect handler). Login returns to the page that sent the user to `/login` (`state.from`), or `/`. Added `components/FormBits.tsx` to avoid repeating the label/error markup in five forms.
10. **Logout on the client** leaves the app locally even if the API call fails (server unreachable).

## How to verify
1. Run the commands at the top. `npm test` should show the existing sm2/quiz tests passing against `server/prisma/test.db`.
2. `npm run dev`, open http://localhost:5173:
   - logged out, `/` → `/login`; a wrong password shows the error without redirecting;
   - register (first account claims the existing progress) → lands on Today without flashing back to login;
   - Settings → Account: change email (needs current password), change password, log out;
   - Forgot password without SMTP → the link appears in the server console under "PASSWORD RESET (DEV ONLY…)" → open it → the address bar no longer shows the token → set a password → logged in; other devices are logged out;
   - with SMTP set in `server/.env` → startup logs "Mail: SMTP via …" and the email arrives;
   - `NODE_ENV=production` without SMTP → startup WARNING and "Forgot password" shows "Password reset by email is not available on this server".
3. Bearer: `POST /api/v1/auth/login` with `"client":"app"` returns a token and no `Set-Cookie`; `GET /api/v1/stats` with `Authorization: Bearer <token>` works.
