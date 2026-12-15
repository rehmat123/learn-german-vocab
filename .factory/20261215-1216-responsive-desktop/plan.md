# Plan: responsive layout for tablet and desktop

## Goal
The client in `client/` is a single phone column. `App.tsx` wraps everything in `mx-auto max-w-md` (448px), and the bottom nav bar is fixed to the bottom of the screen. On a laptop this leaves most of the screen empty, with long full-width yellow buttons and small pictures. This plan adds Tailwind `md:` (≥768px, tablet) and `lg:` (≥1024px, desktop) layouts, file by file, so that tablet and desktop use the space well:
- wider containers;
- on desktop, a top navigation bar instead of the bottom tab bar;
- the quiz picture next to the answer options;
- the learn card with the picture beside the text;
- grids for the word list, the session summary and settings;
- two columns on Home and on Add/Edit word.

**Below 768px the rendered result must not change.** Every change either adds only `md:`/`lg:` classes or adds wrapper elements whose base classes give exactly the same spacing as before.

One small server change is included as well (Step 16). After a deploy, users kept seeing the old UI until they did a hard refresh. To fix this, `index.html` is sent with `Cache-Control: no-cache`, and the hashed `/assets/*` files are cached long-term as immutable.

## Assumptions & open questions
- **Breakpoints:** these are the Tailwind v4 defaults, and `client/src/index.css` does not override them: `sm` 640px, `md` 768px, `lg` 1024px, `xl` 1280px. "Tablet" means `md` to `lg-1` (768–1023px) and "desktop" means `lg` and up. `sm:` is already used in two places (`QuizCard.tsx:112` number-key hints and `WordImage.tsx:25`). These stay as they are.
- **Mobile means below 768px.** A phone in landscape (for example 812×375) gets the `md` layout. At `md` everything stays single-column, only wider, and the bottom nav stays, so this is safe.
- **Tablets keep the bottom tab bar.** They are touch devices held in the hand. The top bar starts at `lg`. (Default. See the questions for the user.)
- **Desktop nav is a sticky top bar** with the app name ("Wortschatz", from `index.html`'s `<title>`) and the same 4 links. (Default. See the questions for the user.)
- **Maximum content width on desktop is `max-w-6xl` (1152px).** Pages that would look stretched at that width cap themselves narrower: auth forms at `max-w-md`, the session at `max-w-5xl`.
- There are no API or data changes and no new dependencies. The only server change is the cache headers for the built client (Step 16).
- **Picture sizes (from `server/src/lib/unsplash.ts:36`):** a word's `imageUrl` is Unsplash `urls.small`, 400px wide. Picker thumbnails (`thumbUrl`) are `urls.thumb`, 200px wide. Desktop layouts therefore cap the picture column at about `26rem` (416px), close to the native width, so pictures are not blown up and blurred.
- **Tailwind v4 limitation (convention finding):** `.panel`, `.karte`, `.btn-primary`, `.btn-quiet` and `.field` are plain classes in `@layer components` in `index.css`. Variants like `lg:btn-primary` do **not** work on them. Responsive changes must use utility classes, which sit in a later layer and so override component classes. For example, `lg:w-80` on a `.btn-primary` does override its `width: 100%`.
- **`hover:` is safe on mobile.** In Tailwind v4 it only applies under `@media (hover: hover)`, so phones are unaffected.

## Questions for the user
None of these blocks the work. The default in **bold** is what this plan builds.
1. **Desktop navigation:** **a top bar (app name on the left, 4 links on the right)**, or a left sidebar?
2. **Word list on desktop:** **the current rows (small picture, word, English, review info) in 2 columns on tablet and 3 on desktop**, or a picture-tile gallery (big pictures, like the session summary)? Tiles suit a visual learner but look quite different from the phone version.
3. **Tablets (768–1023px):** **keep the bottom tab bar**, or switch to the desktop top bar from 768px?
4. **Very wide monitors:** **cap content at about 1150px, centred**, or let it grow wider?

## Conventions followed
- Styling uses Tailwind utility classes in JSX. Shared looks (`.panel`, `.karte`, `.btn-*`, `.field`) live in `@layer components` in `client/src/index.css`. Colours come only from the `@theme` tokens (`brand`, `ink`, `rule`, `ground`, `signal`, …). No new colours are added.
- Components are small function components with a default export. Comments are short and explain why something is done.
- Spacing uses `space-y-*` on the parent. To switch to a grid at a breakpoint, use `space-y-N lg:grid … lg:space-y-0`. Child groups get their own `space-y-N` wrapper, so the gaps on mobile stay the same.
- `tsconfig` has `noUnusedLocals`, so the build fails on unused imports.

## Affected files
| File | Change | Reason |
|---|---|---|
| `client/src/App.tsx` | Move `max-w-md` from the outer div to `<main>` and widen it at `md`/`lg`. Add `md:` padding. Render `<TopNav />` before `<main>` when `showNav` is true. Change the bottom padding to `lg:pb-12`. | Wider container. Desktop nav. |
| `client/src/components/TopNav.tsx` (**new**) | Desktop nav bar, `hidden lg:block`, sticky at the top. Uses the shared nav items. | Navigation that suits a desktop. |
| `client/src/components/BottomNav.tsx` | Export the `items` array as `NAV_ITEMS`. Add `lg:hidden` to the `<nav>`. Add `md:max-w-3xl` to the `<ul>`. | One list of nav items shared by both navs. The bottom bar is hidden on desktop. On tablet the tabs spread across the same width as the content. |
| `client/src/index.css` | Add `@media (hover: hover)` hover styles for `.btn-primary` and `.btn-quiet`, both guarded with `:not(:disabled)`. | Hover feedback with a mouse. No effect on touch devices. |
| `client/src/pages/Home.tsx` | At `lg`, two columns: greeting, banner and session card on the left; stats and activity on the right. Cap the error state. Heading size unchanged. | Uses the desktop width. |
| `client/src/pages/Words.tsx` | At `md`, tabs and search/filter on one row. The list becomes a 2-column grid at `md` and 3 columns at `lg`. Add hover on rows. | Grid list. |
| `client/src/pages/AddWord.tsx` | At `lg`, two columns: form fields on the left, picture and picker on the right. The save area sits under the left column. | Picture beside the form. |
| `client/src/components/ImagePicker.tsx` | Photo grid `md:grid-cols-4 lg:grid-cols-2`. | 4 photos in one row on tablet. Back to 2 in the narrower half column on desktop. |
| `client/src/pages/Settings.tsx` | At `lg`, two columns: "New words per day" and "Pronunciation" on the left, Account on the right. | Grid for panels. |
| `client/src/pages/Session.tsx` | Cap the page width (`md:max-w-xl lg:max-w-5xl`, centred). The "Got it" button is right-aligned with a fixed width at `lg`. Summary word grid `md:grid-cols-3 lg:grid-cols-5`. Summary and empty-state buttons are not full width at `md`+. Cap the error state. | Quiz, learn and summary layouts. |
| `client/src/components/QuizCard.tsx` | At `lg`, two columns (`minmax(0,26rem)` + `1fr`): title and prompt (picture / German word / gap sentence) on the left, sticky; options, error and result panel on the right. Options get `enabled:hover:bg-ground`. | Picture beside the options, close to its native size. |
| `client/src/components/WordCard.tsx` | At `lg`, two columns inside the card (`minmax(0,26rem)` + `1fr`): a 4:3 picture pinned to the top on the left, text on the right. | Picture beside the text on the learn card. |
| `server/src/clientStatic.ts` (**new**) | `serveClient(app, dir)`: the static and SPA-fallback mounting moved out of `app.ts`, with cache headers added. | `index.html` is revalidated after deploys; hashed assets are cached as immutable. Can be tested with a temporary folder. |
| `server/src/app.ts` | Replace lines 36–40's inline `express.static` + fallback with `serveClient(app, clientDist)` (keep the `fs.existsSync` guard). | As above. |
| `server/src/clientStatic.test.ts` (**new**) | Supertest checks of the headers against a temporary dist folder. | Regression test for the caching. Written but not run by the agent (see Test strategy). |
| `client/src/pages/Login.tsx`, `Register.tsx`, `ForgotPassword.tsx`, `ResetPassword.tsx` | Form gets `md:mx-auto md:max-w-md md:pt-8`. | Forms do not stretch across a wide page. |
| `client/src/auth.tsx` | `RequireAuth` error state gets `md:mx-auto md:max-w-md`. | The "Try again" button does not stretch to 1150px. |

Not changed, because they already scale with their container: `ActivityStrip.tsx` (30-column grid), `ProgressBar.tsx`, `SpeakButton.tsx`, `WordImage.tsx`, `WordText.tsx`, `Icon.tsx`, `FormBits.tsx`, `main.tsx`, `index.html`.

## Steps
Each step ends with `npm run build -w client` passing and a quick look at 375px (it must look as before) and at the step's target width.

### 1. App shell and container (`App.tsx`)
- Outer div: `mx-auto flex min-h-dvh max-w-md flex-col` becomes `flex min-h-dvh flex-col`.
- `<main>`: `mx-auto w-full max-w-md min-w-0 flex-1 px-4 pt-4 md:max-w-3xl md:px-8 md:pt-6 lg:max-w-6xl lg:pt-8`, with bottom padding `showNav ? "pb-24 lg:pb-12" : "pb-6"`.
- Render `{showNav && <TopNav />}` **before** `<main>` (so desktop tab order runs nav, then content). Keep `{showNav && <BottomNav />}` after `<main>`, so the mobile DOM order stays the same.
- *Verify:* at 375px every page looks the same as before. Width is 448px at most, centred, with the same padding. At 1280px `<main>` is 1152px wide. Because of the `px-8` padding, the usable content width is 1088px, so Session's `lg:max-w-5xl` (1024px) fits inside it.

### 2. Shared nav items and bottom bar (`BottomNav.tsx`)
- `export const NAV_ITEMS = [...]` (the current `items`). Use it in the map.
- `<nav>` gets `lg:hidden`. The `<ul>` `mx-auto flex max-w-md` gets `md:max-w-3xl`. Nothing else changes.
- *Verify:* identical below 768px. At 768–1023px the four tabs span the same width as the content (768px at most). Gone at 1024px and up.

### 3. Desktop top bar (new `components/TopNav.tsx`)
- `<nav aria-label="Main" className="sticky top-0 z-10 hidden border-b border-rule bg-paper lg:block">`. Only one "Main" nav is visible at any width, because `display:none` removes the other from the accessibility tree.
- Inner `div`: `mx-auto flex h-16 max-w-6xl items-center justify-between px-8`.
- Left: `<Link to="/">` showing "Wortschatz" (`text-xl font-bold tracking-tight`).
- Right: `<ul className="flex gap-1">` over `NAV_ITEMS`. Each item is a `NavLink` with `end` (same matching as the bottom bar) and classes `flex items-center gap-2 rounded-lg px-3 py-2 text-sm`. Active: `bg-brand-soft font-semibold text-brand`. Inactive: `text-ink-soft hover:bg-ground hover:text-ink`. Each item has `<Icon size={20} />` and its label.
- *Verify:* at 1024px and 1280px the bar is visible and sticks when scrolling, and the active item matches the page. Hidden on `/session` and on auth pages, because the `showNav` logic is unchanged. Tab order is bar, then page.

### 4. Mouse hover for buttons (`index.css`)
- In `@layer components`, add `@media (hover: hover) { .btn-primary:not(:disabled):hover { background: var(--color-signal-deep); } .btn-quiet:not(:disabled):hover { background: var(--color-ground); } }`. Add a one-line comment: "mouse only: touch screens keep the :active styles".
- Both selectors use the same `:not(:disabled)` guard, so disabled buttons never react to hover.
- *Verify:* hover works on a laptop. In DevTools touch emulation there is no sticky hover.

### 5. Auth pages (`Login`, `Register`, `ForgotPassword`, `ResetPassword`)
- `<form className="space-y-4">` becomes `space-y-4 md:mx-auto md:max-w-md md:pt-8`.
- *Verify:* at 1280px the form is a centred 448px column. Same as before at 375px.

### 6. Error states that span the page (`Home.tsx`, `Session.tsx`, `auth.tsx`)
- Add `md:mx-auto md:max-w-md` to the "Can't reach the server" / "Couldn't load today's session" wrappers.
- *Verify:* stop the server and load `/` at 1280px. The message and button are centred and narrow.

### 7. Home (`Home.tsx`)
- Split the content into two child groups, without changing their order:
  - `<div className="space-y-6">` containing the header, email banner and session section;
  - `<div className="space-y-6">` containing the stats `<dl>` and `<ActivityStrip>`.
- Outer: `space-y-6 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-x-10 lg:space-y-0`.
- `h1 "Hallo!"`: no change. It stays `text-[2rem]` like every other page title, so headings stay consistent.
- The pile/peek cards are positioned relative to the `<section>`, so they are unaffected.
- *Verify:* 375px: same order and the same 1.5rem gaps. 768px: one wide column. 1280px: session card on the left, stats and activity on the right, tops aligned. Check both the "has work" and the "Done for today" variants.

### 8. Word list (`Words.tsx`)
- Wrap the tabs `div` and the search/filter `div` in `<div className="space-y-4 md:flex md:items-center md:gap-3 md:space-y-0">`. Tabs: add `md:w-80 md:shrink-0`. Search row: add `md:flex-1`.
- `<ul className="space-y-1.5">` becomes `space-y-1.5 md:grid md:grid-cols-2 md:gap-2 md:space-y-0 lg:grid-cols-3`. Each `<li>`'s link gets `h-full` so cards in a row are the same height, plus `hover:bg-ground`.
- *Verify:* 375px is unchanged. At 768px: 2 columns, with tabs and search on one row. At 1280px: 3 columns. Long words still truncate. Words without a picture show the `bg-seq-0` placeholder. Empty states are still centred.

### 9. Image picker (`ImagePicker.tsx`)
- `grid grid-cols-2 gap-2` becomes `grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-2`.
- *Verify:* this needs an Unsplash key. Without one, check only that the "needs a key" message and the URL row still look right.

### 10. Add / edit word (`AddWord.tsx`)
- Group the form into:
  - `fields`: `<div className="space-y-4">` with the type/article grid and the 5 `Field`s;
  - `picture`: the existing `<div className="space-y-2">` picture block;
  - `footer`: `<div className="space-y-4 lg:w-[calc(50%-1rem)]">` with the `aria-live` message, the submit button, the "Pick der, die or das" hint (its `-mt-2` still works inside `space-y-4`) and the reset/delete row.
- Wrap `fields` and `picture` in `<div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8 lg:space-y-0">`.
- The page title row stays above everything.
- *Verify:* 375px has the same order and spacing: fields, picture, message, button, hint, actions. At 1280px the fields are on the left and the picture and picker on the right, with the save button under the fields. Check both add and edit (with the back button) modes.

### 11. Settings (`Settings.tsx`)
- Wrap the "New words per day" and "Pronunciation" sections in `<div className="space-y-6">`.
- Outer: `space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0`. `h1`: add `lg:col-span-2`.
- `<AccountPanel />` is the second grid item (right column). No changes inside it.
- *Verify:* 375px is unchanged. At 1280px there are two columns. Opening the email and password forms grows only the right column.

### 12. Learn card (`WordCard.tsx`)
- `<article>`: add `lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]`. The picture column is at most 416px, close to the 400px native width of `urls.small`.
- `WordImage` className: `aspect-[4/3] w-full rounded-none lg:self-start`. It keeps its 4:3 shape on desktop and is pinned to the top of its grid cell. **Do not** use `h-full` or `aspect-auto`: the `<img>` inside `WordImage` is `h-full w-full object-cover`, and in an `auto` grid row its natural height would stretch the row. A portrait photo would make the card about 750px tall. `WordImage.tsx` itself does not change.
- Text block: add `lg:p-8` (keep the base `px-5 pt-4 pb-5`).
- The card height comes from the taller of the two columns: usually the text, or the 312px picture for short entries. If the text is shorter, the area under the picture stays white. That is expected.
- *Verify:*
  - 375px is unchanged.
  - At 1280px the picture is on the left and the word, sentence and chips on the right. The gender header line stays across the top of the whole card.
  - At 1280px, check with a **portrait** photo and with a **landscape** photo. In both, the picture is 4:3, cropped by `object-cover`, and not taller than about 312px. The card height is driven by the text, not by the photo. The picture is not visibly blurry.
  - A word without a picture: the fallback text shows in a 4:3 box.
  - A long compound noun still wraps (`[overflow-wrap:anywhere]`).

### 13. Quiz (`QuizCard.tsx`)
- Split the root's children into:
  - `<div className="space-y-4 lg:sticky lg:top-4">` with the `h2` title and the three prompt variants;
  - `<div className="space-y-4">` with the options grid, the error line and the result panel.
- Root: `space-y-4 lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-8 lg:space-y-0`. The picture is at most 416px wide (close to native), and the options get the wider column.
- The picture prompt keeps `aspect-[4/3] w-full`. No height or `aspect-auto` overrides, for the same reason as in Step 12.
- Option buttons: in the `!result` branch, add `enabled:hover:bg-ground` next to `active:bg-ground`. While the answer is being saved (`choice` set, `result` not yet back), every button is `disabled`. So hover does not override the chosen option's `bg-brand-soft`, and the other options stay still.
- The keyboard shortcuts (1–4) and `autoFocus` on "Weiter" stay as they are.
- *Verify:* 375px is unchanged. At 1280px, for each of **picture / meaning / gap** questions, the prompt is on the left and the options on the right. After answering, the result panel appears under the options. The left column stays visible (sticky) when the page scrolls to "Weiter". Right and wrong answers both show correctly. Keys 1–4 and Enter still work.

### 14. Session page (`Session.tsx`)
- Root wrappers for review/check and learn: `md:mx-auto md:max-w-xl lg:max-w-5xl`. Summary and empty state: `md:mx-auto md:max-w-xl lg:max-w-3xl`.
- Learn "Got it" button: add `lg:ml-auto lg:w-80` (right-aligned under the card's text column).
- Summary:
  - learned `<ul>` `grid grid-cols-2 gap-2` becomes `grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-5`;
  - with `lg:max-w-3xl` and 5 columns the tiles are about 145px wide. Long words wrap with `[overflow-wrap:anywhere]`;
  - "Back to today" and the empty state's "Back to today": add `md:inline-block md:w-auto md:px-12`. **They are left-aligned on purpose**, in line with the left-aligned "Gut gemacht!" heading and tiles. Do not try to centre them with `mx-auto`, which does nothing on an inline-block anyway. The full-width "Try again" buttons in the error states (inside `max-w-md`) are intentionally different.
- *Verify:* walk through a full session (review, learn, check, summary) at 375, 768 and 1280px. At 375px it is identical. At 768px it is a centred 576px column. At 1280px the quiz has two columns, the learn card has two columns, and the summary tiles are in one row of 5 (with the default 5 words/day).

### 15. Final client pass
- `npm run build -w client`.
- Run the full manual matrix (below) and fix any spacing regressions at 375px.

### 16. Server: no stale `index.html` after a deploy (`server/src/app.ts`, new `server/src/clientStatic.ts`)
**Problem.** `app.ts:38-39` uses `express.static(clientDist)` with default options, plus a `sendFile` SPA fallback. Both send `index.html` with `Cache-Control: public, max-age=0` and an ETag/Last-Modified. Browsers may reuse that heuristically, and a page restored from the back/forward cache or by the PWA keeps the old `index.html`. That old file points at the old hashed bundle, so users keep the old UI until a hard refresh.

**Change (minimal):**
- Add `server/src/clientStatic.ts`, exporting `serveClient(app: Express, dir: string)`, which mounts in this order:
  1. `app.use("/assets", express.static(path.join(dir, "assets"), { immutable: true, maxAge: "1y" }))`: Vite file names contain a content hash, so these files never change at the same URL. Result: `Cache-Control: public, max-age=31536000, immutable`.
  2. `app.use(express.static(dir, { index: false }))`: other files in `client/public` (`icon.svg`, `manifest.webmanifest`) keep the default `max-age=0` + ETag. With `index: false`, `/` is **not** answered here; it falls through to the fallback, so `index.html` is sent from one place only.
  3. `app.get(/^\/(?!api).*/, (_req, res) => { res.set("Cache-Control", "no-cache"); res.sendFile(path.join(dir, "index.html")); })`. This answers `/` and every SPA route. `send` only sets its own `Cache-Control` if none is set yet, so `no-cache` stays. `no-cache` still allows ETag revalidation (a cheap 304), so nothing gets slower.
- In `app.ts`, keep `clientDist` and the `fs.existsSync` guard, and replace the two lines inside it with `serveClient(app, clientDist)`. Keep the comment "In production, serve the built React app from the same port". Add a one-line comment on why `index.html` is no-cache.
- Mount order relative to `/api/v1` and `/api` is unchanged (after them), so API routes are unaffected.
- Known edge, accepted: a direct request for `/index.html` is served by step 2 with the default headers. The app never links to it.

**New test `server/src/clientStatic.test.ts`** (vitest + supertest, same style as `routes/auth.test.ts`):
- create a temporary folder (`fs.mkdtempSync(os.tmpdir())`) containing `index.html`, `assets/app-abc123.js` and `icon.svg`;
- call `serveClient` on a fresh `express()`;
- assert:
  - `GET /` and `GET /words/5/edit`: 200, HTML body, `cache-control` is `no-cache`;
  - `GET /assets/app-abc123.js`: `cache-control` contains `max-age=31536000` and `immutable`;
  - `GET /icon.svg`: `cache-control` does not contain `immutable`;
- remove the folder in `afterAll`.

The test does not use the database, but the shared vitest `setupFiles` (`server/test/setup.ts`) still runs `resetDb` and needs `test.db`. That is why it is part of the normal `npm test`.

- *Verify (agent):* `npm run build -w server` and `npm run typecheck -w server` exit 0.
- *Verify (user, needs consent):* `npm test` runs the new test. **The agent must not run `npm test`**: the server test setup resets `server/test.db` with `prisma migrate reset`, and Prisma blocks that for AI agents without the user's explicit consent. Do not bypass the guard.
- *Optional manual check (agent or user, no database reset):* `npm run build`, then `npm run start -w server`, then:
  - `curl -I http://localhost:<PORT>/` gives `no-cache`;
  - `curl -I http://localhost:<PORT>/words` gives `no-cache`;
  - `curl -I http://localhost:<PORT>/assets/<built file>.js` gives `max-age=31536000, immutable`.
- *After the next deploy:* open the live app in a normal tab. The new UI appears after a normal reload or navigation, with no hard refresh.

## Test strategy
**Decision: do not add a client test framework in this task.** Rely on the type-check/build plus a structured manual check at 375 / 768 / 1024 / 1280px. Reasons:
- Everything in this change is CSS: class names and wrapper divs. No logic changes. The usual tool, Vitest with jsdom and Testing Library, has no layout engine and does not evaluate media queries. It could only assert that a string like `lg:grid-cols-2` is present, which just repeats the code and catches no real layout bug.
- The tool that *would* catch layout regressions is screenshot testing in a real browser (Playwright). It needs browser binaries and a running server and database with seeded data, so it would be a bigger change than the feature itself. It is better as a separate decision (see Out of scope).
- This matches the previous run (`.factory/20261215-1201-result-card-bar/plan.md`), where the reviewer accepted build plus a manual matrix for a pure style change.

**Automated (agent):**
- `npm run build -w client` (runs `tsc --noEmit && vite build`) must exit 0. This catches TSX/JSX errors, unused imports (`noUnusedLocals`) and a broken `TopNav` import.
- For Step 16: `npm run build -w server` and `npm run typecheck -w server` must exit 0.

**Automated (user only):** server `npm test` includes the new `clientStatic.test.ts`. The agent must **not** run it without the user's explicit consent, because the server test setup resets `server/test.db` through `prisma migrate reset`, and Prisma's AI-agent guard blocks that. Do not bypass the guard. The final report must say that this test was written but not run.

**"Mobile unchanged" check (most important):**
1. Before any edits, on `main`, run `npm run dev`. In Chrome DevTools device mode at **375×812**, take a full-size screenshot (DevTools: "Capture full size screenshot") of: Login, Register, Home (with work, and done), Words (each tab, empty search result), Add word, Edit word (with picker open), Settings (email and password forms open), Session review question (picture, meaning, gap), result panel (right and wrong), learn card, summary.
2. After the change, take the same screenshots and compare them side by side (or overlay them). Any difference at 375px is a bug, except hover styles, which cannot appear in touch emulation.
3. Diff review rule: in the changed files, no base (unprefixed) class may be removed or changed, except the `max-w-md` move in `App.tsx`. New base classes are allowed only on new wrapper elements, and only to repeat the parent's existing `space-y-*` value.

**Manual matrix at 768px (tablet) and 1024 / 1280px (desktop),** for every page listed above:
- Pictures look sharp enough at 1280px on a **1x and a 2x (retina / 200% scaling) screen**, in the quiz, the learn card and the summary tiles. The picture column is at most 416px for 400px-wide `urls.small` images. Some softness on 2x screens is expected, but the pictures must stay clearly recognisable.
- Learn card at 1280px with a portrait photo and with a landscape photo (see Step 12).
- Nav: bottom bar at 768 and 1023px, with the tabs spread to the content width; top bar at 1024 and 1280px. Exactly one nav at each width. Active state correct on `/`, `/words`, `/words/new`, `/settings`. On `/words/:id/edit` no item is active (same as today). No nav in `/session` or on auth pages. No content hidden under the fixed bottom bar at 768px (`pb-24` is still applied).
- Quiz: all three question types × right/wrong. The picture is beside the options at `lg`. The result panel and "Weiter" are reachable and focused. Keys 1–4 work. On a **1280×720** viewport (common laptop), check how much scrolling the result panel needs.
- Learn card: with and without a picture, and with a very long compound word.
- Words: 0, 1 and many words. Long German and English text truncates in 3 columns.
- Add/Edit: validation hint visible. Error and notice messages appear under the left column. The picker works in the right column.
- Summary: 1, 3, 5 and 10 learned words (10 needs the per-day setting).
- Resizing the window during a quiz does not lose state (the same React tree at every width, only CSS changes).
- Browser zoom 200% at 1280px (which acts like 640px) falls back to the mobile layout cleanly.
- Keyboard only: Tab order on desktop runs top bar, then page content. Focus outlines are visible.
- Phone landscape (812×375): `md` layout with the bottom bar. The session is usable.

If the reviewer wants something automated anyway, the smallest useful option is a throw-away Playwright script kept in the scratchpad (not committed). It would capture the screenshots above at three widths against `npm run dev`. That is optional and not planned.

## Risks
- **Mobile regression (main risk):** the wrapper divs could change spacing. Mitigation: wrappers repeat the parent's `space-y-*` value, every grid switch has `…:space-y-0`, and the before/after screenshot comparison at 375px.
- **Tailwind v4 layers:** responsive variants cannot be put on `.btn-primary`/`.panel` etc. The plan uses only utilities, which override the component layer. If an override does not take effect, check the layer order instead of adding `!important`.
- **Sticky elements:** the `TopNav` is `sticky top-0 z-10`, and the quiz prompt column is `lg:sticky lg:top-4`. The session has no top bar, so the two never overlap. `ImagePicker` or other content must not create stacking contexts above `z-10` (none do today).
- **Desktop quiz height:** on 720px-tall laptops the result panel plus 4 options may need some scrolling. "Weiter" has `autoFocus`, which scrolls it into view, and the sticky prompt keeps the picture visible.
- **Image quality:** `imageUrl` is Unsplash `urls.small` (400px wide) and `thumbUrl` is `urls.thumb` (200px wide); see `server/src/lib/unsplash.ts:36`. These are not full-size images. Mitigations:
  - the quiz and learn-card picture columns are capped at `26rem` (416px), so pictures are shown at about their native size;
  - pictures keep their 4:3 shape and are never stretched to the text height;
  - picker thumbnails are about 160px wide in the 4-column tablet grid and about 200px in the 2-column desktop half column, so roughly native.

  On 2x screens the pictures will look a little soft. Asking Unsplash for `urls.regular` would be a server change to stored data, so it is out of scope. It can be a follow-up if the 1x/2x check shows a problem.
- **Caching change (Step 16):** if `/assets` were mounted at the wrong path, the hashed bundles would fall through to the SPA fallback and the browser would get HTML instead of JS. The curl check and the test cover this. Making hashed assets immutable is safe only because Vite puts a content hash in every file name under `assets/`. `client/public` files (icon, manifest) are not hashed and stay `max-age=0`.
- **Accessibility:** two `<nav aria-label="Main">` exist in the DOM, but only one is ever displayed. The hidden one is `display:none`, so it is not exposed. Desktop focus order follows the visual order because `TopNav` comes before `<main>`.
- **Security / data migration:** none. **Performance:** the CSS bundle grows a little from the extra utilities. `index.html` now always revalidates (a cheap 304 via ETag). Hashed assets are no longer revalidated at all, which is faster for returning visits.
- **Backward compatibility:** no API or route changes. `BottomNav`'s default export is unchanged. The `NAV_ITEMS` export is new. The server answers the same URLs with the same bodies; only the `Cache-Control` headers differ.

## Out of scope
- Adding a client test framework or visual-regression tests (Vitest/Playwright). This can be a separate task if wanted.
- Picture-tile gallery for the word list (see question 2), dark mode, an `xl`-specific layout, new keyboard shortcuts (for example Enter for "Got it" on the learn card), and a desktop "Add word" button on the Words page.
- Any server change other than the cache headers in Step 16. No API, schema or PWA manifest changes, no service worker, and no switch to larger Unsplash image sizes.
- Returning 404 instead of `index.html` for missing `/assets/*` files (current behaviour kept).
- Changes to colours, typography scale on mobile, or the Karteikasten visual language.

## Changes since review
Responses to `plan-review.md` (CHANGES_REQUESTED):
- **MAJOR 1 (learn card picture sizing):** fixed in Step 12.
  - The picture keeps `aspect-[4/3]` and gets `lg:self-start`. `lg:aspect-auto lg:h-full lg:min-h-80` is removed.
  - Card columns are now `lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]`.
  - Added a check at 1280px with a portrait photo and a landscape photo: the card height comes from the text and the picture is not blurry.
  - `WordImage.tsx` is unchanged.
- **MINOR 2 (image sizes):** corrected the Risks entry and added a "Picture sizes" assumption: `imageUrl` is `urls.small` at 400px and `thumbUrl` is `urls.thumb` at 200px. The quiz picture column is now also capped (`lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]`, Step 13). Added a matrix item for 1x and 2x screens.
- **MINOR 3 (quiz hover while saving):** options use `enabled:hover:bg-ground` (Step 13). All buttons are disabled while the answer is saved, so the chosen option keeps `bg-brand-soft`.
- **MINOR 4 (`.btn-quiet` hover guard):** both `.btn-primary` and `.btn-quiet` hover rules now use `:not(:disabled)` (Step 4).
- **MINOR 5 (Step 1 wording):** reworded. `<main>` is 1152px, the usable content width is 1088px, and Session's 1024px cap fits.
- **MINOR 6 (Home heading size):** dropped `md:text-[2.5rem]`. All page titles stay `text-[2rem]`.
- **MINOR 7 (bottom bar on tablet):** added `md:max-w-3xl` to `BottomNav`'s `<ul>` (`md:` only, so mobile is unaffected). Added to Step 2 and to the matrix.
- **MINOR 8 (summary buttons):** Step 14 now says the left alignment is intended and must not be "fixed" with `mx-auto`.
- **Added at the coordinator's request:** Step 16, a server cache-header fix so users get the new UI after a deploy without a hard refresh.
  - `index.html` (for `/` and the SPA fallback) gets `Cache-Control: no-cache`, using `express.static(..., { index: false })` plus the fallback.
  - `/assets/*` is served with `immutable, max-age=1y`.
  - The mounting moves into a new testable `server/src/clientStatic.ts`, with a supertest test.
  - The agent can only build and typecheck the server. The user runs `npm test` (Prisma consent guard).
  - Affected files, Test strategy, Risks and Out of scope are updated to match.
