# Implementation summary

Full details (per-file changes, review A–F mapping, verification steps): `implementation-notes.md` in this folder.

## Status
All plan steps are implemented in code **except running anything**: this session had no shell tool, so
`npm install`, `prisma migrate`, typecheck, build and tests were NOT run. Run first:
`npm install`, then `cd server; npx prisma migrate deploy` (back up dev.db first), then `npm run typecheck`, `npm run build`, `npm test`.

## Files created
- server/prisma/migrations/20261209124000_email_and_password_reset/migration.sql
- server/src/lib/mailer.ts, server/src/lib/passwordReset.ts, server/src/lib/rateLimit.ts
- server/vitest.config.ts, server/tsconfig.test.json
- server/test/globalSetup.ts, server/test/setup.ts, server/test/helpers.ts
- docs/api.md
- client/src/auth.tsx, client/src/components/FormBits.tsx
- client/src/pages/Login.tsx, Register.tsx, ForgotPassword.tsx, ResetPassword.tsx

## Files changed
- server/prisma/schema.prisma, server/src/lib/auth.ts, server/src/routes/auth.ts, server/src/app.ts, server/src/index.ts
- server/.env.example, server/package.json, package.json, README.md
- client/src/api.ts, client/src/main.tsx, client/src/App.tsx, client/src/pages/Settings.tsx, client/src/pages/Home.tsx

## Deviations from plan
1. Nothing installed/run; migration SQL hand-written (same form as `--create-only` output); step-3 row-count check not done.
2. No `*.test.ts` files (left to the test-writer); test infrastructure from step 1 is in place.
3. `reset:user:<id>` limit drops silently (202, no mail) instead of 429, to avoid revealing which logins exist; `reset:account:<login>` still answers 429 on the 4th request.
4. Rate limiter adds `isLimited`, `TooManyRequestsError`, `size()`.
5. `createSession` returns `{ token, expiresAt }` instead of a string.
6. The 503 (mailer unavailable) is returned before body validation, so it is identical for every input.
7. Client: `logout` marked `authCall`; login returns to the originating page; shared `FormBits.tsx` component.
