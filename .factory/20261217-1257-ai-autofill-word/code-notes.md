# Code notes

Changed files (details in implementation-notes.md):
- new `server/src/lib/ai.ts`
- `server/src/routes/words.ts`, `server/src/app.ts`, `server/src/index.ts`
- `server/vitest.config.ts`, `server/test/helpers.ts`
- `render.yaml`, `server/.env.example`, `README.md`
- `client/src/api.ts`, `client/src/components/Icon.tsx`, `client/src/pages/AddWord.tsx`

Still to do (no shell was available to this agent): `npm i @anthropic-ai/sdk -w server`, check the SDK types for
`output_config` and the error classes, then `npm run typecheck -w server`, `npm run build` and `npm test`.
