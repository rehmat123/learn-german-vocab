# Tests: responsive layout for tablet and desktop, plus cache headers

## Strategy (from the approved plan)
- **No client test framework is added.** The client change is CSS only (class names and wrapper divs). jsdom has no layout engine and does not evaluate media queries, so unit tests could only repeat the class strings. Client coverage = `tsc --noEmit && vite build` + the manual matrix below.
- **Server (Step 16):** `server/src/clientStatic.test.ts` (vitest + supertest, same style as `server/src/routes/auth.test.ts`) against a temporary fake Vite dist folder. It imports only `express`, `supertest`, `node:*` and `./clientStatic.js`, with no app, DB or Prisma code, so it can run without the DB via a throw-away vitest config.
- Server `npm test` (full suite) is **user-only**: its setup runs `prisma migrate reset` on `server/test.db`, which Prisma's AI-agent guard blocks without explicit user consent.

## Test file: `server/src/clientStatic.test.ts`
| Test | Covers |
|---|---|
| `sends index.html for / with no-cache` | `/` reaches the SPA fallback (root static has `index: false`); 200, HTML, exact body, `Cache-Control: no-cache` |
| `sends index.html for /words/5/edit with no-cache` | deep SPA route gets the same no-cache `index.html` |
| `lets the browser revalidate index.html cheaply with its ETag (304)` | **new (test writer).** `no-cache` still sends an ETag, and `If-None-Match` gives 304, so the plan's "nothing gets slower" claim holds |
| `serves hashed assets as JavaScript, cached for a year and immutable` | `/assets` mount path is correct (JS content-type and real body, not HTML fallback); `max-age=31536000` + `immutable` |
| `serves other public files as themselves, with the default revalidation` | **changed (fixer, test-review MAJOR).** `icon.svg` comes from the root static mount: svg content-type, the real svg body (not `index.html`), `Cache-Control: public, max-age=0` (neither the fallback's `no-cache` nor `immutable`). Fails if the root mount is removed |
| `does not answer /api paths with index.html` | the fallback regex excludes `/api`; 404, not `index.html` |
| `serves a direct /index.html request with the default header (accepted)` | **new (fixer).** Pins the accepted plan "Known edge": `/index.html` is served by the root mount with `public, max-age=0`, not `no-cache` |
| `answers a missing /assets file with the index.html fallback (accepted)` | **new (fixer).** Pins the accepted out-of-scope edge: a missing `/assets/*.js` falls through to `index.html` with 200 and `no-cache` |

Change by the test writer: code-review MINOR 4 fixed. The temp folder, files and the `express()` app are now created in `beforeAll` instead of at module scope, and `afterAll` only removes the folder if it was created. The file still imports only express/supertest/vitest/`node:*`/`./clientStatic.js`.

## Commands
From the project root:
```
npm run build -w client          # tsc --noEmit && vite build
npm run typecheck -w server      # includes clientStatic.test.ts
npm run build -w server
```
DB-free run of the cache-header test. Run it from `server/`. The config only contains `export default { test: { include: ["src/clientStatic.test.ts"] } };` and has no setupFiles, so there is no Prisma reset:
```
npx vitest run --config C:\Users\rehmat.ali.sayany\AppData\Local\Temp\claude\s\267085361218\scratchpad\vitest.nodb.config.mjs --root .
```
Full regression (user only, needs consent for the test.db reset):
```
npm test -w server
```

## Results (who ran what)
| Check | Run by | Result |
|---|---|---|
| `npm run build -w client` | orchestrator | exit 0 |
| `npm run typecheck -w server` | orchestrator | exit 0 |
| `npm run build -w server` | orchestrator | exit 0 |
| DB-free vitest, `clientStatic.test.ts` (original 5 tests) | orchestrator | 5/5 passed |
| DB-free vitest, `clientStatic.test.ts` after the test writer's edit (6 tests: `beforeAll` setup + ETag/304 test) | orchestrator | 6/6 passed; typecheck re-run after the edit, exit 0 |
| DB-free vitest, `clientStatic.test.ts` **after the fixer's edit** (8 tests: stronger `icon.svg` test + 2 accepted-edge tests) | **not run yet** | the fixer agent had no shell. **The orchestrator must re-run** `npm run typecheck -w server` and the DB-free vitest command above. Expected: 8/8 |
| `git diff -U0 -- client/src` diff rule (plan.md:211) | **not run yet** | the fixer agent had no shell. See Section A, first item |
| server `npm test` (full suite incl. this file) | **not run** | user must run it (Prisma consent guard) |

No production bugs found.

## Manual checklist
Setup: `npm run dev`, Chrome DevTools device mode. Use a test account with several words (some with pictures, both portrait and landscape photos, one without a picture, one very long compound noun) and due reviews so a session has picture, meaning and gap questions.

### A. 375×812: mobile must be identical (most important)
Take a "Capture full size screenshot" **before** the change and **after** the change, then compare them side by side or as an overlay. Any pixel difference is a bug. The only exception is hover, which cannot happen in touch emulation. For the "before" app, do **not** use `git stash` or a checkout in this folder (stash leaves the untracked new files in place, and a round trip on a dirty tree can lose work). Use a separate worktree instead, which leaves this working tree untouched:
```
git worktree add ../lgv-before 497ca15
cd ../lgv-before
npm install
npm run dev        # on other ports than the "after" app, e.g. set PORT and use vite --port
```
Remove it afterwards with `git worktree remove ../lgv-before`.
- [ ] Diff rule (plan.md:211): run `git diff -U0 -- client/src` and confirm that every removed or changed line keeps all its unprefixed (base) classes. The only allowed exception is the `max-w-md` move in `App.tsx`. Only `sm:`/`md:`/`lg:`/`hover:` classes and wrapper divs may be added
- [ ] Login, Register, Forgot password, Reset password (use a valid token link, and an invalid one for the error state)
- [ ] Home with work due; Home "Done for today"; Home with the email banner (if applicable); Home error state (server stopped)
- [ ] Words: each tab, list with many words, an empty search result, 0 words
- [ ] Add word (empty form, validation hint "Pick der, die or das" visible, error message after a failed save)
- [ ] Edit word (back button visible), image picker open (or the "needs a key" message without an Unsplash key)
- [ ] Settings with the email form open and with the password form open
- [ ] Session: picture question, meaning question, gap question
- [ ] Result panel: right answer and wrong answer
- [ ] Learn card: portrait photo, landscape photo, no picture, long compound noun
- [ ] Summary (5 words); empty-session state; session error state
- [ ] Bottom nav: same height and same tab spacing; no content hidden under it

### B. 768×1024 (tablet)
- [ ] Bottom tab bar is visible, its tabs span the content width (768px or less), and there is no top bar
- [ ] Content is one wide column (`max-w-3xl`), centred, with `px-8` padding. The last row is not hidden under the bottom bar
- [ ] Home: one column, same order as on mobile
- [ ] Words: tabs and search on one row; list in **2 columns**; long German/English text truncates; empty states centred
- [ ] Words with exactly **1** word: the single row sits in the first column at its normal width, nothing stretches oddly
- [ ] Add/Edit: one column; image picker shows **4 photos per row**
- [ ] Settings: one column
- [ ] Session quiz / learn / summary: a centred 576px column (`max-w-xl`). Summary tiles in **3 columns**. "Back to today" is not full width and is left-aligned (on purpose)
- [ ] Auth pages: form is a centred 448px column with extra top padding
- [ ] Phone landscape 812×375: `md` layout with the bottom bar, and the session is usable (can answer and reach "Weiter")

### C. 1024×768: the nav switch
- [ ] At **1023px**: bottom bar only. At **1024px**: top bar only (resize across the boundary). Exactly one nav at every width
- [ ] Top bar shows "Wortschatz" on the left and 4 links on the right. It sticks to the top when scrolling a long Words list
- [ ] Active item is correct on `/`, `/words`, `/words/new`, `/settings`. No item is active on `/words/:id/edit`
- [ ] No nav on `/session` or the auth pages
- [ ] Two-column layouts already apply (Home, Add/Edit, Settings, quiz, learn card) and nothing overflows horizontally

### D. 1280×800 (desktop)
- [ ] `<main>` is 1152px wide and centred; Words list in **3 columns**, rows in a row are equal height
- [ ] Words with exactly **1** word: one row in the first column at its normal width
- [ ] Home: session card on the left, stats + activity on the right, tops aligned. Check both "has work" and "Done for today". The error state is narrow and centred
- [ ] "Can't reach the server" (RequireAuth): stop the server, load `/` at 1280px. The message and its button are readable and centred, with no broken layout
- [ ] Session error state (stop the server, then start a session) at 1280px: message readable, layout not broken
- [ ] Session empty state (no work due, open `/session`) at 1280px: "Back to today" is not full width and is left-aligned
- [ ] Add/Edit: fields on the left, picture + picker (**2 photos per row**) on the right; message, save button, hint and reset/delete under the left column. Check both add and edit mode
- [ ] Add/Edit messages: trigger an **error** (for example a failed save with the server stopped) and a **notice** (for example after a successful save or reset), and confirm both appear under the left column, not under the picture
- [ ] Settings: per-day + pronunciation on the left, Account on the right; opening the email/password forms grows only the right column
- [ ] Auth pages: centred 448px form
- [ ] Quiz, for each of **picture / meaning / gap**: prompt on the left (picture 416px or less, 4:3), options on the right. Answer once **right** and once **wrong**: the result panel appears under the options, "Weiter" gets focus, and the left column stays visible (sticky) while scrolling. Keys 1–4 and Enter work
- [ ] Learn card with a **portrait** photo and with a **landscape** photo: the picture is on the left, 4:3, cropped, about 312px tall at most, and not visibly blurry; the card height comes from the text. Also check no picture (fallback text in a 4:3 box) and a long compound word (wraps). "Got it" is right-aligned with a fixed width
- [ ] Summary with 1, 3, 5 and 10 learned words (10 needs the per-day setting): 5 tiles per row; long words wrap; "Back to today" is left-aligned and not full width
- [ ] Pictures are sharp enough on a 1x screen and recognisable on a 2x screen (or at 200% Windows scaling)
- [ ] Resizing the window during a quiz from 1280 to 375 and back does not lose state
- [ ] Browser zoom 200% at 1280px falls back to the mobile layout cleanly

### E. 1280×720 (common laptop)
- [ ] Quiz (each type, after answering): note how much scrolling the result panel + "Weiter" needs. Autofocus on "Weiter" scrolls it into view, and the sticky prompt keeps the picture visible
- [ ] Learn card with a portrait photo: "Got it" is reachable without awkward scrolling

### F. Keyboard
- [ ] At 1280px, Tab from the address bar goes: "Wortschatz", then the 4 top-bar links, then the page content in visual order (left column before right column on Home, Add/Edit, Settings)
- [ ] At 375px the tab order is unchanged from before (content, then bottom nav)
- [ ] Focus outlines are visible on nav links, option buttons, "Weiter", "Got it" and form fields
- [ ] In the quiz, keys 1–4 select options and Enter on the focused "Weiter" continues

### G. Hover (mouse only)
- [ ] With a mouse at 1280px: `.btn-primary` darkens, `.btn-quiet` gets the ground colour, Words rows and quiz options highlight, and top-bar links highlight
- [ ] Disabled buttons do not react to hover (for example the save button while saving, quiz options while the answer is being saved; the chosen option keeps its brand-soft colour)
- [ ] DevTools touch emulation at 375px: tapping a button leaves no sticky hover colour

### H. Cache headers after deploy
Local check first (`npm run build`, then `npm run start -w server`; the port is `PORT`, default 3001):
```
curl -I http://localhost:3001/
curl -I http://localhost:3001/words
curl -I http://localhost:3001/assets/<a file name from client/dist/assets>.js
curl -I http://localhost:3001/icon.svg
curl -i http://localhost:3001/api/v1/auth/me
```
- [ ] `/api/v1/auth/me` (no cookie): `401` with `Content-Type: application/json` and a JSON body, **not** `index.html`. This confirms `serveClient` is mounted after the API routes in `app.ts`
After the deploy to Render (`https://wortschatz-t062.onrender.com`). Get the asset name from the `<script src="/assets/...">` tag in `curl https://wortschatz-t062.onrender.com/`:
```
curl -I https://wortschatz-t062.onrender.com/
curl -I https://wortschatz-t062.onrender.com/assets/<index-hash>.js
```
- [ ] `/` and `/words`: `200`, `Content-Type: text/html`, `Cache-Control: no-cache`, with an `ETag`
- [ ] `/assets/*.js`: `200`, `Content-Type: application/javascript` (or `text/javascript`), `Cache-Control: public, max-age=31536000, immutable`
- [ ] `/icon.svg`: `Cache-Control: public, max-age=0` (not immutable)
- [ ] `curl -I -H "If-None-Match: <etag from />" https://wortschatz-t062.onrender.com/` returns `304`
- [ ] Note: Render's proxy may add or rewrite headers. If `Cache-Control` differs from the local result, record what Render sends
- [ ] With the old version still open in a normal tab, the new UI appears after a normal reload (no hard refresh)
