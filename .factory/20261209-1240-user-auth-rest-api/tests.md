# Tests: summary

**Status:** the orchestrator ran the suite before the final-review fix round: `npm test` 10 files / **430 tests passed**, `npm run typecheck` clean, `npm run build` OK.
Fix round 1 (final-review.md) added 8 tests (2 in `rateLimit.test.ts`, 6 in `auth.test.ts` "rate limits"), so the expected total is now **438**. That round had no shell tool, so the new total has **not been run yet**. Run from the project root (PowerShell):

```powershell
$env:PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION='yes'; npm test
npm run typecheck
```

| File | Approx. cases |
|---|---|
| `server/src/db.test.ts` (test infrastructure sanity) | 4 |
| `server/src/lib/auth.test.ts` | 35 |
| `server/src/lib/rateLimit.test.ts` | 11 (9 + 2 `release`) |
| `server/src/lib/mailer.test.ts` | 30 |
| `server/src/lib/passwordReset.test.ts` | 8 |
| `server/src/routes/auth.test.ts` (× `/api`, `/api/v1`) | ~202 |
| `server/src/routes/passwordReset.test.ts` (× `/api`, `/api/v1`) | ~92 |
| `server/src/routes/isolation.test.ts` (× `/api`, `/api/v1`) | ~36 |
| **New total** | **~416** (+14 existing sm2/quiz) |

Helper additions: `createUserDirect`, `setCookies` in `server/test/helpers.ts`.

Results: 430/430 passed before fix round 1 (orchestrator run; exact per-file counts are in that run's output). After fix round 1: not yet run (expected 438).
Production bugs found by the tests: none. The final review found two limiter issues (no limit on `/auth/password`, check-then-act race); fix round 1 fixes both and adds tests for them.
Details: `test-notes.md`.
