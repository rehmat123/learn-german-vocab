# Plan: User accounts (register, login, password reset) as a REST API

## Revision 2 (changes since the first plan)

Applied the user's answers to the open questions and the findings in `plan-review.md`:

- **User decision 1 (real email):** password reset now sends real email through SMTP (`nodemailer`, configured through `SMTP_*` / `MAIL_FROM` / `APP_URL` env vars, documented in `.env.example` and README). The console fallback is used only when SMTP is not configured **and** `NODE_ENV !== "production"`. In production without SMTP, the reset request returns a uniform 503 and logs a warning without the token or link. The mailer can be injected (`setMailer`), and tests always use a recording fake, so they never send mail.
- **User decision 2 (legacy claim):** kept as is. The user will register first. The Register UI and README explain this.
- **User decision 3 (email required):** `email` is required by the register API (validated, trimmed, lowercased, unique, so it is case-insensitive). The DB column stays nullable so that existing accounts stay valid. Accounts without an email see an "Add an email" prompt in Settings and on Home. Setting or changing the email needs `currentPassword` (review MINOR 9). Email can no longer be cleared.
- **User decision 4:** built-in word edits stay private per user. No change.
- **MAJOR 1 (test setup):** the test bootstrap is now specified exactly:
  - `test.env` in `vitest.config.ts` sets `DATABASE_URL`.
  - `globalSetup` only runs `migrate reset`, and refuses to touch any database file other than `test.db`.
  - `resetDb()` deletes rows in FK order, clears `sqlite_sequence`, re-inserts legacy user 1 and resets the rate limiter.
  - A `seedLegacyFixture()` helper supports the claim test.
- **MINORs 2–10:** all addressed. See `## Review responses` at the end.

## Goal

Make Wortschatz a multi-user app with a clean REST API that a future mobile app can use. Each user signs in, sees the B1 catalog plus only the words *they* added, and has their own learning progress (SM-2 schedule, review logs, streak, daily new-word setting). The request asks for register, login and password reset. **About half of this already exists on the server:** cookie sessions, register, login, logout, `me`, change password, per-user data isolation and a migration that moved the old single-user data to a claimable "legacy" account. This plan fills the gaps:
1. a **required, unique email** on new accounts, and a **password reset by email** (SMTP via nodemailer, with a dev-only console fallback),
2. **bearer-token auth** so non-browser clients (a mobile app) can use the same API without cookies, plus a versioned `/api/v1` prefix and API docs,
3. the **web client's login, register, forgot/reset password, account and logout screens**. The client has no auth handling at all right now, so every call returns 401 since the `users_and_sessions` migration was added,
4. **integration tests** for the auth and isolation behaviour, which currently has none.

## What already exists (findings from the codebase)

| Area | State | Where |
|---|---|---|
| Stack | Express 5 + Prisma 6 (SQLite) + zod, TypeScript ESM (`.js` import suffixes), vitest 2; React 19 + Vite + TanStack Query + react-router + Tailwind client; npm workspaces | `package.json`, `server/package.json`, `client/package.json` |
| User / Session models | `User{id, username(unique, lowercase), passwordHash, newWordsPerDay}`, `Session{id = sha256(token), userId, expiresAt}` | `server/prisma/schema.prisma` |
| Migration of single-user data | Done: hand-edited migration `20261208180000_users_and_sessions` creates legacy user id 1 (`learner`, empty hash, so it cannot log in) and moves all words (and through them progress and review logs) and the `newWordsPerDay` setting to it. **The first registration claims this user** (`updateMany where { id: 1, passwordHash: "" }`) | `server/prisma/migrations/20261208180000_users_and_sessions/migration.sql`, `server/src/routes/auth.ts` |
| Password hashing | scrypt with a 16-byte salt, constant-time compare, dummy hash against username enumeration by timing | `server/src/lib/auth.ts` |
| Sessions | 32-byte random token in an httpOnly `sid` cookie, SameSite=Lax, Secure via `COOKIE_SECURE`, 30 days, only the SHA-256 hash is stored | `server/src/lib/auth.ts` |
| Endpoints | `POST /api/auth/register`, `/login`, `/logout`, `GET /api/auth/me`, `POST /api/auth/password` (change, ends all sessions). Register and login currently return a flat `{ id, username }` | `server/src/routes/auth.ts` |
| Guard | `requireAuth` on all non-auth routers; handlers use `getAuth(req)` | `server/src/app.ts`, `server/src/lib/auth.ts` |
| Data isolation | Every word/progress/stats query filters by `userId` (`findOwnWord`, `word: { userId }`) | `server/src/routes/*.ts` |
| Vocabulary model | **Per-user copy** of the seed catalog (`Word.userId`, `@@unique([userId, key])`, `source = "seed" \| "custom"`), created through `createCatalogForNewUser` / `seedWordsForUser`. Images are reused across users | `server/src/lib/catalog.ts` |
| App / DB singletons | `app` is a module-level Express instance (`app.ts`), and `index.ts` loads `dotenv/config` and listens. `db.ts` creates `PrismaClient` **at import time** | `server/src/app.ts`, `server/src/index.ts`, `server/src/db.ts` |
| Errors | JSON `{ error: string }`, ZodError → 400 (+ `issues`), P2002 → 409 (only `username` gets a specific message), P2025 → 404 | `server/src/app.ts` |
| Tests | Only pure unit tests (`sm2.test.ts`, `quiz.test.ts`), co-located `*.test.ts`, `npm test` (root) → `vitest run` in `server`. No supertest, no vitest config. `tsconfig.json` has `rootDir: src`, `include: ["src"]` and excludes `src/**/*.test.ts`, so `npm run build` does **not** type-check the tests | `server/src/lib/*.test.ts`, `server/tsconfig.json` |
| Client auth | **None.** No login page, no 401 handling, no logout. `api.ts` calls relative `/api/...` (the Vite proxy forwards to :3001 **without** `xfwd`). `main.tsx` creates `QueryClient` (with `retry: 1`) outside the router | `client/src/api.ts`, `client/src/App.tsx`, `client/src/main.tsx`, `client/vite.config.ts` |
| Mail / env | No mail setup and no `email` on User. `.env.example` has `DATABASE_URL`, `UNSPLASH_ACCESS_KEY`, `PORT`, `COOKIE_SECURE`. `NODE_ENV` is not set by any npm script | `server/.env.example`, `server/package.json` |

**Conventions to follow:**
- zod schemas at the top of each route file, with `.parse(req.body)` and errors handled by the central `onError`.
- One `Router()` per domain, exported as `xxxRouter`.
- Small hand-written helpers instead of new dependencies. `nodemailer` is the one justified exception, at the user's request.
- Explanatory doc comments on security-relevant functions.
- `Prisma.TransactionClient` parameters for helpers used inside `$transaction`.
- Slow scrypt runs **outside** transactions, so it does not hold SQLite's write lock (existing comment in `auth.ts`).
- Hand-edited SQL migrations with a header comment when data must move.
- Client calls go through `api.ts` `request()`, and pages live in `client/src/pages`.
- Styling uses the existing Tailwind tokens (`panel`, `brand`, `ink-soft`, `text-wrong`, ...).

## Assumptions & open questions

**Resolved by the user (Revision 2):**
1. **Reset delivery: real email via SMTP.** The console fallback is for development only (SMTP unset **and** `NODE_ENV !== "production"`).
2. **Legacy claim: kept.** The user will register first.
3. **Email: required at registration.** It must be valid and unique; case-insensitive because it is stored lowercased.
4. **Catalog edits: private per user** (the per-user copy model is kept; normalising it is out of scope).

**Remaining assumptions:**
5. **Login identifier stays `username`.** Email is used for password reset and account recovery. The reset request accepts a username **or** an email. Logging in with an email is out of scope (cheap to add later).
6. **Existing accounts without email.** The `User.email` column is **nullable at the DB level** with a unique index (SQLite allows several NULLs). This covers:
   - the unclaimed legacy user, which gets its email when it is claimed, because register requires one;
   - any account registered between the `users_and_sessions` migration and this change.
   The register API **requires** an email. `GET /auth/me` returns `email: null` for such accounts. The client shows a prompt ("Add an email so you can reset your password") on Home and in Settings → Account. A reset request for an account without an email sends nothing, except the dev console fallback, which works without an email.
7. **"Production"** means `process.env.NODE_ENV === "production"`. `npm start` does not set it today. We do **not** change the npm scripts, because `NODE_ENV=...` inline does not work in PowerShell without `cross-env`. Instead, `.env.example` and the README tell deployers to set `NODE_ENV=production` in `.env`. `dotenv` loads it, because `index.ts` imports `dotenv/config` first and mailer selection is lazy. As a result, the current home setup (`npm start` without `NODE_ENV`) keeps the console fallback. This is intended for the self-hosted laptop and is documented.
8. **SMTP is "configured"** when both `SMTP_HOST` and `MAIL_FROM` are non-empty. With only some variables set (for example `SMTP_HOST` without `MAIL_FROM`), startup logs a clear warning and the mailer is treated as unconfigured.
9. **Reset token format:** a 32-byte random token, sent as the link `APP_URL/reset-password?token=...`. A mobile app can offer a "paste code" field for the same token. Valid for 30 minutes, single use, and only the SHA-256 hash is stored.
10. **Mobile auth = bearer token in the existing Session table.** No JWT, 30-day lifetime, no refresh tokens.
11. **API versioning:** the same routers are mounted at `/api/v1` *and* `/api`. Dropping `/api` is not planned in this run.
12. `dev.db.bak-20261208` exists, so `users_and_sessions` has most likely been applied to `dev.db`. The new migration is additive only.

## REST endpoint design

All JSON. Errors are `{ "error": string }` (+ `issues` for validation). Auth is **either** the `sid` cookie (web) **or** `Authorization: Bearer <token>` (apps). Everything is available under `/api/v1/...` and, for backward compatibility, `/api/...`.

| Method & path | Auth | Body | Success | Errors |
|---|---|---|---|---|
| `POST /auth/register` | – | `{ username, email, password, client?: "web"\|"app" }` | 201 `{ user }` + cookie (web), or `{ user, token, expiresAt }` with no cookie (app) | 400 validation (missing or invalid email included), 409 "That username is taken" / "That email is already in use", 429 |
| `POST /auth/login` | – | `{ username, password, client? }` | 200 with the same shape as register | 401 "Wrong username or password", 429 |
| `POST /auth/logout` | cookie or bearer | – | 204 (deletes the current session only) | – |
| `GET /auth/me` | yes | – | `{ id, username, email }` (`email` may be `null` for older accounts) | 401 |
| `PATCH /auth/me` (new) | yes | `{ email, currentPassword }` | 200 `{ id, username, email }` | 400 validation / "Current password is wrong" (400, not 401, matching the existing `/auth/password` convention), 409 email taken, 429 |
| `POST /auth/password` | yes | `{ currentPassword, newPassword }` | 204 + new cookie (web) / 200 `{ token, expiresAt }` (bearer) | 400 |
| `POST /auth/password-reset/request` (new) | – | `{ login }` (username or email) | **always 202** `{ ok: true }` when reset is available | 400 validation, 429, **503** "Password reset by email is not available on this server" (production without SMTP; the same for every input, so no enumeration) |
| `POST /auth/password-reset/confirm` (new) | – | `{ token, newPassword, client? }` | 200 `{ user }` + new session (cookie or token) | 400 "This reset link is invalid or has expired", 400 weak password, 429 |
| `GET /words`, `/words/:id`, `/topics`, `/session/today`, `/quiz/new`, `POST /reviews`, `/words/:id/learn`, `PATCH/DELETE /words/:id`, `/stats`, `/settings`, ... | yes | unchanged | unchanged | 401 without auth, 404 for other users' word ids (already implemented) |

**Response shape (deliberate change, review MINOR 3):** register, login and reset-confirm switch from the flat `{ id, username }` to `{ user: { id, username, email }, token?, expiresAt? }`. This is an intentional breaking change for these three endpoints only. No client uses them yet, because the web client has no auth code. `GET /auth/me` keeps the flat shape and only gains `email`. Responses for `client: "app"` never set a cookie, and web responses never contain the token.

## Data model / migration

New migration `server/prisma/migrations/<timestamp>_email_and_password_reset/migration.sql`, **additive only**:

```prisma
model User {
  ...
  email        String?   @unique   // lowercase; required by the register API, NULL only for accounts created before this change
  resetTokens  PasswordResetToken[]
}

model PasswordResetToken {
  id        String    @id            // SHA-256 of the token
  userId    Int
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  expiresAt DateTime
  usedAt    DateTime?
  createdAt DateTime  @default(now())
  @@index([userId])
}
```

- SQL: `ALTER TABLE "User" ADD COLUMN "email" TEXT;`, `CREATE UNIQUE INDEX "User_email_key" ON "User"("email");` and `CREATE TABLE "PasswordResetToken" ...`. Generate it with `npx prisma migrate dev --create-only --name email_and_password_reset`, then check that no table is redefined (no `new_User` copy). Add a header comment explaining why `email` is nullable.
- Existing rows: `email` = NULL. Existing sessions remain valid. No data moves.
- `seed.ts` needs no change.

## Mail design (`server/src/lib/mailer.ts`)

- `interface Mailer { readonly mode: "smtp" | "console" | "unavailable"; sendPasswordReset(msg: { to: string | null; username: string; link: string }): Promise<void> }`.
- `createMailerFromEnv(env = process.env)` picks the mode:
  - `SMTP_HOST` + `MAIL_FROM` set → **smtp**: `nodemailer.createTransport({ host, port: SMTP_PORT ?? 587, secure: SMTP_SECURE === "true", auth: SMTP_USER ? { user, pass: SMTP_PASS } : undefined })`. It sends a plain-text + simple HTML mail (subject "Reset your Wortschatz password", the link, "valid for 30 minutes", "ignore this if it wasn't you"). If `to` is null, it does not send and logs `console.warn("Password reset requested for user <id> without an email; nothing sent")`, **with no link**.
  - otherwise, if `NODE_ENV !== "production"` → **console**: prints a clearly marked block with the username and link (DEV ONLY).
  - otherwise → **unavailable**: never called with a link. The route returns 503 before doing any lookup.
- Module-level holder `getMailer()` (lazy, created on first use, after `dotenv` has loaded) and `setMailer(m)` for tests. This follows the singleton style of `db.ts` without refactoring `app` into a factory.
- `index.ts` logs the chosen mode at startup. In **unavailable** mode it logs `WARNING: SMTP not configured and NODE_ENV=production; password reset is disabled`. It never prints SMTP credentials.
- `APP_URL` (default `http://localhost:5173`) is the base for links. In production, startup warns if `APP_URL` is unset, because links would point to localhost.
- New env vars in `server/.env.example`, with comments: `NODE_ENV`, `APP_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` (for example `"Wortschatz <no-reply@example.com>"`). Include an example for Gmail with an app password, or any provider.

## Affected files

### Server: change
- `server/prisma/schema.prisma`: add `User.email` and `PasswordResetToken`.
- `server/src/lib/auth.ts`:
  - `bearerToken(req)` and `requestToken(req)` (bearer first, then cookie). `requireAuth` and logout use `requestToken`.
  - Record `authVia: "cookie" | "bearer"` on the auth context.
  - `issueSession(res, userId, client, db?)`: one helper that sets the cookie or returns `{ token, expiresAt }`.
  - `createSession` also deletes that user's **expired** sessions (cheap cleanup, MINOR 10).
- `server/src/routes/auth.ts`:
  - `emailSchema` (`z.string().trim().toLowerCase().email().max(254)`, exported).
  - Required `email` on register: pre-check for 409 like the username pre-check, and set the email in both the legacy-claim `updateMany` and `create`.
  - Optional `client` on register, login and confirm.
  - `email` in `me`.
  - `PATCH /auth/me` with `currentPassword`.
  - The reset request and confirm routes.
  - Rate limiter applied.
  - Keep the legacy-claim logic otherwise unchanged.
- `server/src/app.ts`:
  - One `apiRouter` mounted at `/api/v1` and `/api`.
  - P2002 on `email` → 409 "That email is already in use".
  - JSON 429.
  - `app.disable("x-powered-by")`.
  - The SPA fallback regex keeps excluding `/api`.
- `server/src/index.ts`: log the mailer mode and the production warnings described above.
- `server/.env.example`: the new variables (see Mail design).
- `server/package.json`:
  - Dependency `nodemailer`.
  - devDeps `@types/nodemailer`, `supertest`, `@types/supertest`.
  - Script `"typecheck": "tsc --noEmit -p tsconfig.test.json"`.
- `server/tsconfig.json`: no change needed. Test helpers live in `server/test/`, outside `rootDir`/`include` (MINOR 8).
- `package.json` (root): add `"typecheck": "npm run typecheck -w server"` (optional convenience).
- `README.md`: an "Accounts" section covering:
  - the first registration claims the existing progress;
  - email is required, and older accounts should add one in Settings;
  - how password reset works;
  - the SMTP setup with the env var table;
  - `NODE_ENV=production` disables the console fallback;
  - HTTPS + `COOKIE_SECURE` before any internet exposure;
  - the mobile/bearer pointer to `docs/api.md`.
  Also add `npm test` / `typecheck` to the commands table.

### Server: create
- `server/src/lib/mailer.ts`: see Mail design.
- `server/src/lib/passwordReset.ts`:
  - `createResetToken(userId, db)`: deletes **all** of the user's earlier tokens plus any expired or used tokens globally (MINOR 10), stores the hash and returns the plain token.
  - `consumeResetToken(token, db, now = new Date())`: an **atomic** `updateMany({ where: { id: sha256(token), usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } })`. If `count !== 1` it returns null; otherwise it reads `userId` (MINOR 4).
- `server/src/lib/rateLimit.ts`: a tiny in-memory fixed-window limiter with no dependency:
  - `hit(key, limit, windowMs)`, `clear(key)`, `reset()`;
  - expired entries are pruned on access.
- `server/vitest.config.ts`, `server/tsconfig.test.json` (extends `tsconfig.json`, `noEmit`, includes `src` and `test`, no exclude for tests).
- `server/test/globalSetup.ts`, `server/test/setup.ts`, `server/test/helpers.ts` (see Test strategy).
- `server/src/lib/auth.test.ts`, `server/src/lib/passwordReset.test.ts`, `server/src/lib/rateLimit.test.ts`, `server/src/lib/mailer.test.ts`, `server/src/routes/auth.test.ts`, `server/src/routes/passwordReset.test.ts`, `server/src/routes/isolation.test.ts`.
- `docs/api.md`: the endpoint reference with request and response examples, the auth header, error codes, and the note on the shape change.

### Client: change
- `client/src/api.ts`:
  - `AuthUser = { id, username, email: string | null }`.
  - A typed `ApiError { status, message }` thrown by `request()`.
  - `request(path, init, { authCall?: boolean })`: for normal calls, a 401 invokes a registered `onUnauthorized` callback. Auth calls (`login`, `register`, `requestReset`, `confirmReset`, `me`) pass `authCall: true` and never trigger it (MINOR 6).
  - Calls: `me`, `login`, `register`, `logout`, `changePassword`, `updateEmail`, `requestReset`, `confirmReset`.
  - Keep the `/api` base and the default `credentials`.
- `client/src/main.tsx`: `retry` skips `ApiError` with status 401.
- `client/src/App.tsx`:
  - Public routes `/login`, `/register`, `/forgot-password`, `/reset-password`.
  - The other routes go inside `<RequireAuth>`.
  - An `<AuthBoundary>` **inside** `<BrowserRouter>` registers `onUnauthorized = () => { queryClient.clear(); navigate("/login", { replace: true }) }` through `useNavigate`. This avoids navigation from `main.tsx`, where no router exists.
  - Hide `BottomNav` on the public pages.
- `client/src/pages/Settings.tsx`: an "Account" panel with:
  - the username;
  - the email, with a "Change email" form that asks for the current password and shows an "Add an email so you can reset your password" callout when it is null;
  - change password;
  - **Log out**, which calls the API and then `queryClient.clear()`.
- `client/src/pages/Home.tsx`: a small callout linking to Settings when `me.email` is null.

### Client: create
- `client/src/auth.tsx`: `useMe()` (the `["me"]` query, `authCall`) and `RequireAuth` (shows a spinner while loading, `<Navigate to="/login">` on 401).
- `client/src/pages/Login.tsx`, `Register.tsx`, `ForgotPassword.tsx`, `ResetPassword.tsx`: mobile-first forms in the existing style, with `autocomplete` attributes (`username`, `email`, `current-password`, `new-password`).
  - **Register** has a required email field and a note that the first account takes over the existing progress.
  - **ForgotPassword** takes a "username or email" input and shows: "If an account with an email exists, we sent a reset link. Check your inbox (and spam)." On 503 it shows the server's message.
  - **ResetPassword** reads `token` on mount, then calls `history.replaceState` to remove it from the URL, and renders `<meta name="referrer" content="no-referrer" />` (React 19 hoists it to `<head>`) (MINOR 7).

## Steps

Each step ends with `npm test`, `npm run typecheck -w server` and `npm run build` passing. The build alone does not type-check tests (MINOR 8).

1. **Test infrastructure (MAJOR 1).**
   - Add `supertest`, `@types/supertest`, `tsconfig.test.json` and the `typecheck` script.
   - `server/vitest.config.ts`:
     ```ts
     test: {
       env: { DATABASE_URL: "file:./test.db", UNSPLASH_ACCESS_KEY: "", NODE_ENV: "test",
              SMTP_HOST: "", MAIL_FROM: "", APP_URL: "http://localhost:5173" },
       globalSetup: ["./test/globalSetup.ts"],
       setupFiles: ["./test/setup.ts"],
       fileParallelism: false,
       include: ["src/**/*.test.ts"],
     }
     ```
     `test.env` is applied in the worker processes before any test file imports `db.ts`, so `PrismaClient` sees `test.db`. Prisma does not override variables that are already set, so `server/.env` cannot redirect to `dev.db`.
   - `test/globalSetup.ts`: assert that the target is `file:./test.db`, then `execSync("npx prisma migrate reset --force --skip-seed --skip-generate", { env: { ...process.env, DATABASE_URL: "file:./test.db" }, cwd: serverDir })`. It does nothing else. The file resolves to `server/prisma/test.db`, which the existing `*.db` rule git-ignores.
   - `test/setup.ts`:
     - `beforeAll`: throw unless `process.env.DATABASE_URL` ends with `test.db` (guards `dev.db`);
     - `setMailer(fakeMailer)`;
     - `beforeEach(resetDb)`;
     - `afterAll(() => prisma.$disconnect())`.
   - `test/helpers.ts`:
     - `resetDb()`, in order:
       1. delete from `ReviewLog`, `Progress`, `Word`, `PasswordResetToken` (from step 3 on), `Session`, `User`;
       2. `DELETE FROM sqlite_sequence`;
       3. re-insert legacy user `{ id: 1, username: "learner", passwordHash: "" }`;
       4. `rateLimit.reset()` (from step 7 on);
       5. `fakeMailer.sent.length = 0`.
     - `seedLegacyFixture()` gives user 1 one seed-key word with a `Progress` and two `ReviewLog` rows, one custom word, and `newWordsPerDay = 7`.
     - `registerUser(agent, overrides)`, `loginApp(...)`.
     - `fakeMailer = { mode: "smtp", sent: [], sendPasswordReset: async (m) => { sent.push(m) } }`.
   - Verify: the existing `sm2`/`quiz` tests pass, and a smoke test `GET /api/auth/me → 401` passes. A sanity test confirms that after `resetDb()` user 1 exists with an empty hash and the next created user gets id 2.
2. **Characterisation tests for existing auth** (with the current request shapes, before any change).
   - With `seedLegacyFixture()`, the first registration claims id 1 and keeps the fixture word, progress, review logs and `newWordsPerDay = 7`, and the catalog is topped up.
   - The second user gets a fresh catalog and no progress.
   - Login/logout, `me`, change password, and 401 without a cookie.
   - An expired session gets 401 and the row is deleted.
   - Cross-user isolation (404s, list contents).
   - Verify: all green before any behaviour change. In later steps these tests are updated only for the deliberate shape change (step 4) and the required email (step 6).
3. **Schema + migration.** Add `email` and `PasswordResetToken`, create the migration with `--create-only`, review that it is additive, and apply it. Verify: on a **copy** of `dev.db`, row counts of `User`, `Word`, `Progress`, `ReviewLog` and `Session` are unchanged after `migrate deploy`. Tests stay green (`resetDb` now also clears `PasswordResetToken`).
4. **Bearer support + response shape.**
   - Add `requestToken`, `authVia` and `issueSession`.
   - `client: "app"` on register/login.
   - Bearer logout.
   - `/auth/password` returns `{ token, expiresAt }` to bearer callers.
   - The `{ user, token?, expiresAt? }` shape.
   - Verify with tests:
     - an app login returns a token and no `Set-Cookie`;
     - the token works as a bearer;
     - a garbage or unknown token gets 401, and so does a token after logout;
     - bearer wins over the cookie when both are present;
     - a web login sets the cookie and has no token in the body.
5. **`/api/v1` mount.** One `apiRouter` mounted twice. Verify: the route tests run under `describe.each(["/api", "/api/v1"])`.
6. **Required email.**
   - `emailSchema` is required on register, including the claim path.
   - Pre-check and P2002 → 409.
   - `email` in `me`.
   - `PATCH /auth/me` with `currentPassword`: verify it before the write, give it its own rate-limit key, and reject `null`.
   - Verify with tests:
     - missing or invalid email → 400;
     - a duplicate email in different case or with whitespace → 409;
     - the stored value is lowercased;
     - the claim sets the legacy user's email;
     - `PATCH` with a wrong password → 400 and the email is unchanged;
     - `PATCH` to an email taken by another user → 409;
     - a successful `PATCH` → `me` shows the new email;
     - an older account with `email = NULL` (inserted directly) can log in and `me` returns `email: null`.
7. **Rate limiter (MINOR 2).** Add `lib/rateLimit.ts`. The limits and keys are:

   | Action | Key | Limit |
   |---|---|---|
   | Login | `login:ip:username` | **failed** attempts only, 10 per 15 min; a successful login clears the key |
   | Login | `login:ip` | 50 failures/hour |
   | Register | `register:ip` | 20/hour (looser, because in dev every LAN device shares 127.0.0.1 behind the Vite proxy) |
   | Reset request | `reset:ip` | 20/hour |
   | Reset request | `reset:account:<normalised login>` | 3/hour (the main protection, also against mail bombing) |
   | Reset confirm | `confirm:ip` | 20/hour |
   | `PATCH /auth/me` | `email:user:<id>` | 10 failures/hour |

   No `trust proxy`. Verify with unit tests for the window logic, and integration tests for the 11th failed login → 429 while a success resets the count; the 4th reset request for one account → 429.
8. **Mailer.** Add `nodemailer` and `@types/nodemailer`, plus `lib/mailer.ts` with `createMailerFromEnv`, `getMailer`/`setMailer`, and the startup logging in `index.ts`. Verify with unit tests (see Test strategy). There are no real network calls: the smtp mode is tested with nodemailer's built-in `jsonTransport` through an injectable transport factory.
9. **Password reset.**
   - `request`:
     1. If `getMailer().mode === "unavailable"`, log a warning (no input echoed) and return **503** before any lookup.
     2. Normalise `login` and find the user by username or email.
     3. Skip users with an empty `passwordHash`.
     4. Otherwise create a token, build `${APP_URL}/reset-password?token=...` and call `void getMailer().sendPasswordReset({ to: user.email, username, link }).catch((e) => console.error("Password reset mail failed:", e.message))`. Never log the link or token, and never await the send (MINOR 5).
     5. Always return 202 `{ ok: true }`.
     Accounts without an email in smtp mode: the token is **not** created (nothing can be delivered); a warning is logged with the user id only.
   - `confirm`:
     1. Parse with `passwordSchema` **first**, so a weak password returns 400 and the token is not consumed.
     2. `hashPassword` **outside** the transaction.
     3. Then, in one `$transaction`: `consumeResetToken` (atomic) → update the hash → delete all sessions and reset tokens of the user → `issueSession`.
   - Verify with tests (see Test strategy).
10. **Client API + auth guard.** Add `ApiError`, `authCall`, the `onUnauthorized` registration in `AuthBoundary`, `RequireAuth`, the routes and the retry rule. Verify: `npm run build -w client` passes. Manual checks:
    - opening `/` while logged out → `/login`;
    - a wrong password on `/login` shows the error and does **not** clear or redirect;
    - deleting the session row while on Home → the next query → `/login`.
11. **Client pages.** Add Login, Register (with email), ForgotPassword, ResetPassword, the Account panel (email change with password, the missing-email callout, change password, logout) and the Home callout. Verify manually on the laptop and on a phone over the LAN:
    - register first, so you claim your progress;
    - log out → login;
    - a second user does not see the first user's custom word;
    - forgot password in dev without SMTP → the link appears in the server console → reset → logged in, and the other device is logged out;
    - with a real SMTP config in `.env` → the email arrives and its link works;
    - after the reset page loads, the URL no longer contains the token.
12. **Docs.** Add `docs/api.md`, the README "Accounts" + "Email (SMTP) setup" sections, and `.env.example`. Verify by reading it through: every endpoint is documented with an example, and every env var is listed with its default.

## Test strategy

Run `npm test` from the project root. It runs `vitest run` in `server`, using `server/vitest.config.ts` and its own `server/prisma/test.db`. Type-check the tests with `npm run typecheck -w server`. **No test sends real mail:** `test/setup.ts` installs `fakeMailer` through `setMailer`, `SMTP_HOST` is empty in `test.env`, and mailer unit tests use `jsonTransport`.

**Unit**
- `lib/auth.test.ts`:
  - the `hashPassword`/`verifyPassword` round trip;
  - a wrong password;
  - an empty or malformed hash → false;
  - `bearerToken` parsing (`Bearer x`, `bearer x`, missing, `Basic ...`, extra spaces, empty token);
  - `parseCookies` edge cases.
- `lib/passwordReset.test.ts`:
  - only the hash is stored;
  - expires after 30 minutes (injected `now`);
  - single use;
  - **two concurrent `consumeResetToken` calls → exactly one succeeds**;
  - a new token deletes the older ones and the expired or used rows.
- `lib/rateLimit.test.ts`: allows N and blocks N+1; resets after the window; keys are independent; `clear(key)`; expired entries are pruned.
- `lib/mailer.test.ts`, mode selection:

  | Environment | Mode |
  |---|---|
  | `SMTP_HOST` + `MAIL_FROM` | smtp |
  | `SMTP_HOST` only | not smtp (+ warning) |
  | none, `NODE_ENV=development` or unset | console |
  | none, `NODE_ENV=production` | unavailable |
  | SMTP set, `NODE_ENV=production` | smtp |

  Also:
  - smtp mode with a `jsonTransport` factory builds a message with the right `to`, `from`, subject and a link in both text and HTML;
  - `to: null` → no message, and a warning without the link;
  - console mode prints the link (spy on `console.log`);
  - the startup message never contains `SMTP_PASS`.

**Integration (supertest against `app`, parameterised over `/api` and `/api/v1`)**
- **Register:**
  - success → 201 `{ user }` with an httpOnly `sid` cookie;
  - `client:"app"` → a token and no cookie;
  - a duplicate username (case and whitespace) → 409;
  - email missing, invalid, or a duplicate in different case → 400/400/409;
  - invalid username, short password → 400;
  - the legacy claim with the fixture keeps the words, progress, review logs and setting, and gets the email;
  - the second user gets the full catalog and empty progress.
- **Login:**
  - correct → 200;
  - a wrong password and an unknown user give 401 with the **same message**;
  - the unclaimed `learner` → 401;
  - an account with `email = NULL` can log in.
- **Sessions:**
  - every protected route (iterated from a list) → 401 without auth;
  - an expired session → 401 and the row is deleted;
  - logout ends only the current session;
  - change password ends the other sessions;
  - `createSession` removes the user's expired sessions.
- **Bearer:** works on protected routes; beats the cookie; a garbage token → 401; 401 after logout.
- **Email change:**
  - requires `currentPassword` (missing → 400, wrong → 400 with the email unchanged);
  - `null` → 400;
  - taken → 409;
  - success → updated and lowercased.
- **Isolation:**
  - B gets 404 on A's word ids for read, update, delete, reset, learn and review;
  - B's `/words`, `/topics`, `/stats` and `/session/today` count only B's rows;
  - custom words are private;
  - A's edit of a seed word or its picture does not affect B (user decision 4).
- **Password reset** (`fakeMailer` in `mode: "smtp"` unless stated otherwise):
  - **unknown login** → 202, and nothing is sent or stored;
  - **known username / known email (any case)** → 202, and exactly one message to the user's email with a link that starts with `APP_URL/reset-password?token=`;
  - **legacy unclaimed user** → 202, no mail and no token;
  - **account without email** (smtp mode) → 202, no mail and no token row;
  - **the same body and status** for unknown and known accounts;
  - **mailer rejects** → still 202, no unhandled rejection (the error is caught and logged);
  - **mailer mode `"unavailable"`** (production without SMTP) → 503 for both unknown and known logins, no token row, and `console.warn` called without any token or link;
  - **confirm, valid token:**
    - → 200;
    - the new password works and the old one fails;
    - all earlier sessions are revoked (cookie and bearer);
    - a new session is issued (cookie, or token for `client:"app"`);
  - **confirm, bad tokens:** a reused token → 400; an expired token (backdated `expiresAt`) → 400; a random token → 400;
  - **confirm, weak password** → 400 and the token is **still usable** afterwards;
  - **rate limits:** the 4th request for one account → 429.
- **Migration:** a one-off manual check in step 3 (row counts on a copy of `dev.db`).

**Client:** no client test framework exists, and none is added in this run. The manual checklists in steps 10–11 cover it, plus `npm run build`, which type-checks the client.

## Security considerations

- **Passwords:** keep scrypt + salt + constant-time compare and the 8–128 length rule. Re-authentication is required to change the password **and the email**, so a stolen session cannot redirect password reset mail to an attacker (MINOR 9).
- **Tokens:** session, bearer and reset tokens are 256-bit random values and only their SHA-256 is stored. Reset tokens are single use (atomic `updateMany`), valid for 30 minutes, earlier ones are invalidated, and all sessions are revoked on success.
- **No enumeration:**
  - the reset request returns 202 with the same body for every account state;
  - the mail send is fire-and-forget, so SMTP latency does not reveal whether an account exists;
  - the remaining timing difference (one cheap DB insert) is acceptable for this app;
  - the 503 in "unavailable" mode is returned before any lookup.
  Register does reveal whether a username or email is taken (409). This is the same as today for usernames, and is accepted.
- **Secrets in logs:** links and tokens are never logged, except by the explicit dev-only console transport. That transport cannot be enabled when `NODE_ENV=production`. SMTP credentials are never logged. Error handlers do not print request bodies.
- **The reset link in the browser:** the token is removed from the URL with `replaceState`, and the reset page sets `no-referrer`.
- **Bearer vs cookie:** the token appears in the body only for `client:"app"`. Bearer requests are not vulnerable to CSRF. Cookie requests stay `SameSite=Lax` and JSON-only, and the default `cors()` sends no credentials.
- **Brute force and mail bombing:** rate limits as in step 7. They are in-memory and per process. In dev, IP-based limits apply to the whole LAN together (Vite proxy without `xfwd`), so the per-account and per-username keys are the main protection.
- **Authorization:** the "always filter by `getAuth().userId`" rule plus the isolation tests.
- **Transport:** plain HTTP on the LAN. Document that HTTPS + `COOKIE_SECURE=true` + `NODE_ENV=production` + SMTP are required before exposing the server to the internet. Prefer SMTP over TLS (`SMTP_SECURE=true` on port 465, or STARTTLS on 587, which nodemailer does by default).

## Risks

- **`NODE_ENV` not set in production.** The console fallback would then be active, so reset links would appear in the server log. Mitigations:
  - document it prominently;
  - `.env.example` includes `NODE_ENV`;
  - startup logs the active mailer mode, so the operator sees "console (DEV ONLY)".
  - For the current home laptop setup, this is the intended behaviour.
- **SMTP misconfiguration** (wrong credentials, provider blocks): send errors are caught and logged (`e.message`, no secrets), and the user sees the generic 202. Mitigation: the startup log shows the mode. Optionally, `transport.verify()` at startup logs a warning only and does not fail the boot.
- **Deliverability / spam:** mail from a home setup can end up in spam. The UI says "check spam". Use a provider (for example a Gmail app password) as documented.
- **Accounts without email** cannot reset by email. Mitigation: prompts on Home and in Settings; the dev console fallback still works for the operator.
- **Legacy claim:** the first registration takes over the existing progress. The user will register first (decision 2). This is also stated in the Register UI and the README.
- **Breaking the current web app:** the server already requires auth. Steps 10–11 must ship in the same run.
- **Auth response shape change** (`{ user, ... }`): this is deliberate, and nothing uses these endpoints today. It is documented in `docs/api.md`.
- **SQLite migration:** additive. Back up `dev.db` first, and check the row counts.
- **Test DB on Windows:** `migrate reset` needs the file unlocked. Use a dedicated `test.db`, `fileParallelism: false` and `$disconnect` in `afterAll`. `globalSetup` refuses any database other than `test.db`, so `dev.db` cannot be wiped by accident.
- **New dependency `nodemailer`:** widely used, with no runtime transitive dependencies. This is an exception to the "no new deps" convention that the user requested.
- **Performance:** scrypt costs about 50–100 ms per login/register/reset/email change. The catalog copy at register is cheap. The rate-limit map is pruned on access.
- **Backward compatibility:** `/api` keeps working. `me` only gains `email`. Existing sessions stay valid.

## Out of scope

- Email verification (confirm link on signup or on email change), and a notification to the old address when the email changes.
- Logging in with an email instead of a username.
- OAuth/social login, 2FA, account deletion, admin user management.
- Refresh tokens, sliding session renewal, a session list per device.
- A persistent or shared rate-limit store; `trust proxy` support.
- Normalising the vocabulary into one shared table + per-user progress, and shared catalog edits (decision 4).
- Building the mobile app; OpenAPI generation (a hand-written `docs/api.md` only).
- Client-side automated tests.

## Review responses

| # | Finding | Response |
|---|---|---|
| MAJOR 1 | Test DB reset deletes the legacy user; rate limiter and `DATABASE_URL` timing | **Changed.** `resetDb()` deletes in FK order, runs `DELETE FROM sqlite_sequence`, re-inserts legacy user 1 and runs `rateLimit.reset()` (plus clears the fake mailer). `seedLegacyFixture()` gives user 1 words, progress, review logs and a setting for the claim test. `DATABASE_URL`, `UNSPLASH_ACCESS_KEY`, `NODE_ENV` and the empty SMTP vars are set through `test.env` in `vitest.config.ts`. `globalSetup` only runs `migrate reset`, with an explicit env and a `test.db` guard. A sanity test checks the reset state (step 1). |
| MINOR 2 | `req.ip` is always the proxy in dev | **Changed.** No `trust proxy`. The limitation is documented. The per-IP limits are looser (20/h for register and reset). The per-account and per-username keys are the main protection. Login counts **failures only**, and a success clears the key. |
| MINOR 3 | Inconsistent response-shape claim | **Changed.** `{ user, token?, expiresAt? }` is chosen on purpose and documented as a deliberate breaking change for register, login and confirm. The backward-compatibility line is corrected. |
| MINOR 4 | Atomic single use; order in confirm | **Changed.** `consumeResetToken` uses a conditional `updateMany` and checks `count === 1`, with a concurrency unit test. `passwordSchema` parse + `hashPassword` run before `$transaction`. A weak password does not consume the token (tested). |
| MINOR 5 | Fire-and-forget needs a catch; timing wording unclear | **Changed.** `void mailer.send(...).catch(log)`, plus a test that a rejecting mailer still returns 202 with no unhandled rejection. The timing rationale is restated plainly in step 9 and in Security. With real SMTP now in scope, not awaiting the send also hides SMTP latency. |
| MINOR 6 | No `useNavigate` in `main.tsx`; ignore auth endpoints | **Changed.** `AuthBoundary` inside `<BrowserRouter>` registers `onUnauthorized`. `request()` skips it for calls marked `authCall` (login, register, reset, me). There is a manual check that a wrong password does not redirect or clear the cache. |
| MINOR 7 | Reset token leaks through the URL / Referer | **Changed.** `history.replaceState` on mount, plus a `<meta name="referrer" content="no-referrer">` on the reset page. |
| MINOR 8 | Test helpers compiled into `dist`; build does not check tests | **Changed.** Helpers live in `server/test/` (outside `rootDir`/`include`). A new `tsconfig.test.json` + `typecheck` script checks tests and helpers, and is part of every step's verification. |
| MINOR 9 | Email change without re-authentication | **Changed** (also user decision 3). `PATCH /auth/me` requires `currentPassword`, verified before the write, rate-limited, and tested. |
| MINOR 10 | Expired-row cleanup | **Changed.** `createResetToken` deletes the user's earlier tokens plus all expired or used tokens. `createSession` deletes the user's expired sessions. |
| Q1–Q3 | Questions for the user | Answered by the user and applied (see Revision 2 and Assumptions 1–4). |
