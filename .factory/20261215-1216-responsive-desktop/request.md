# Request

"Develop the Desktop version. currently we have mobile UI make it resposive so desktop tablet and mobile all works"

## Context
- Client: React + Vite + Tailwind in `client/` (pages in `client/src/pages`, components in `client/src/components`, styles in `client/src/index.css`).
- Today the UI is a single narrow mobile column (e.g. quiz options and result panel ~620px wide, centred, lots of empty space on laptop).
- Goal: layouts that make good use of tablet (~768px) and desktop (≥1024px) widths while mobile (~375px) keeps working as now.
- User profile: B1 German learner, visual learner (pictures matter), uses phone + laptop.
- The client has no test framework. `npm run build -w client` runs `tsc --noEmit && vite build`.
- Server `npm test` resets local server/test.db via `prisma migrate reset`; Prisma blocks that when run by an AI agent without explicit user consent — do not bypass.
