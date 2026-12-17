# Wortschatz: German vocab trainer (B1)

Learn new German words through pictures, a few at a time, and keep them with spaced repetition.

**Try it: [wortschatz-t062.onrender.com](https://wortschatz-t062.onrender.com)**. Create a free account and
start with today's 5 words. It runs on a free server that sleeps when nobody uses it, so the first visit can
take 30–60 seconds to load.

## Why this app

Learning German vocabulary from word lists is slow and easy to forget: *die Erfahrung = experience* is just two
strings of letters, and after a week both are gone. Pictures stick much better. When you see a photo of a
tree every time you meet *der Baum*, the word gets connected to an image instead of to another word, and the
picture brings it back later. Memory research calls this the *picture superiority effect*: we remember images
more easily than words.

So Wortschatz was built around three ideas:

1. **See it, don't translate it.** Every word comes with a photo, so you link *der Baum* to the tree itself.
   In the quiz you often see only the picture and pick the German word.
2. **Small daily steps.** Only 5 new words a day by default, so it fits into a coffee break and you actually
   keep going.
3. **Review at the right moment.** Words come back just before you would forget them (spaced repetition), so
   time goes into the words you don't know yet, not into the ones you already do.

It started as a personal tool for reaching B1, for a visual learner who wanted something calmer and more
visual than flashcards with text only. It runs on phone and laptop.

## How it works

- **Learn:** new words each day. Each card has a photo, the word with its article in a gender colour
  (der / die / das), the English meaning, and an example sentence with audio.
- **Review:** multiple-choice quizzes (picture → German, German → English, fill the gap), scheduled with SM-2 so
  each word comes back just before you'd forget it.
- **Your own words:** add words you meet in daily life; pick a photo for each, or paste your own image.
- **Your own account:** every user has their own words and progress, on any device.
- **Ready for apps:** everything goes through a REST API (`/api/v1`, see [docs/api.md](docs/api.md)), so a
  mobile app can be built on top of it later.

Built with React + Vite (web app), Node.js + Express + Prisma (API), SQLite locally and Turso in production.
Photos come from [Unsplash](https://unsplash.com).

## Setup

```powershell
npm install
copy server\.env.example server\.env      # skip if server\.env already exists
cd server
npx prisma migrate dev                     # creates the database
npm run seed                               # loads ~265 B1 words (safe to re-run)
cd ..
npm run dev                                # API on :3001, web app on :5173
```

Open http://localhost:5173.

## Accounts

Everyone who uses the app has their own account, their own words and their own progress.

- **Register first if you used the app before accounts existed.** The first account created on the server takes
  over the existing progress (words, reviews, streak and your daily setting). Everyone after that starts with a
  fresh copy of the B1 word list.
- **An email is required** when you register. It is only used to reset your password. Accounts created before
  this change can add one in **Settings → Account** (the app reminds you on the Today screen).
- **Forgot your password?** Tap "Forgot password?" on the login screen and enter your username or email. You get
  a link that is valid for 30 minutes and works once. Setting a new password logs you out on all other devices.
- **Changing your email or password** needs your current password (Settings → Account).
- **Too many wrong passwords:** after 10 failed logins for a username within 15 minutes, that username is locked
  for the rest of the 15 minutes. In dev mode every device on your Wi-Fi reaches the server through the same
  address, so a lockout applies to the whole household for that username. Wait, or restart the server
  (limits are kept in memory).
- **Mobile apps and scripts** can use the same API with a bearer token instead of the cookie: see
  [docs/api.md](docs/api.md).

### Email (SMTP) setup

Password reset emails are sent through any SMTP server. Set these in `server/.env` and restart:

| Variable | Default | What it is |
|---|---|---|
| `SMTP_HOST` | (empty) | SMTP server, e.g. `smtp.gmail.com`. SMTP is used only when both `SMTP_HOST` and `MAIL_FROM` are set. |
| `SMTP_PORT` | `587` | `587` uses STARTTLS; `465` needs `SMTP_SECURE="true"` |
| `SMTP_SECURE` | (empty) | `"true"` for TLS from the start (port 465) |
| `SMTP_USER` | (empty) | Login name; leave empty if your server needs none |
| `SMTP_PASS` | (empty) | Password, e.g. a Gmail app password |
| `MAIL_FROM` | (empty) | Sender, e.g. `"Wortschatz <you@gmail.com>"` |
| `APP_URL` | `http://localhost:5173` | Address of the web app, used for the link in the email. For your phone use the laptop's LAN address, e.g. `http://192.168.1.20:5173`. |
| `NODE_ENV` | (empty) | Set to `production` on a server others can reach (see below) |

**Gmail example:** turn on 2-Step Verification, create an app password (Google account → Security → App
passwords), then use `SMTP_HOST="smtp.gmail.com"`, `SMTP_PORT=465`, `SMTP_SECURE="true"`,
`SMTP_USER="you@gmail.com"`, `SMTP_PASS="<app password>"`, `MAIL_FROM="Wortschatz <you@gmail.com>"`.
Mail from a home setup can land in spam; check there first.

**Without SMTP** (the default on your laptop), the reset link is printed to the server console instead
(marked "DEV ONLY"). This only happens when `NODE_ENV` is not `production`. With `NODE_ENV=production` and no SMTP,
password reset is switched off (the app says so). When the server starts it logs which mail mode is active.

### Before exposing the server to the internet

The defaults are meant for your own laptop and Wi-Fi. Before anyone can reach the server from the internet:
serve it over **HTTPS**, set `COOKIE_SECURE="true"`, set `NODE_ENV=production` (so reset links are never printed
to the log), set `APP_URL` to the public address, and configure SMTP (preferably over TLS).
`npm start` does not set `NODE_ENV` by itself: put it in `server/.env`.

### Free hosting (Render + Turso + Brevo)

`render.yaml` describes one free Render web service that builds the client and server and serves both.
Render's free instances lose local files on every deploy, so the database lives in **Turso** (hosted SQLite,
free). Render's free plan blocks SMTP ports, so email goes through **Brevo's HTTPS API**.

1. **Turso:** sign up at https://turso.tech, create a database, copy its URL (`libsql://...`) and create a
   token. On every start the server applies pending migrations to it (`npm run start:prod -w server`).
2. **Optional: bring your local words and progress along.** Put `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in
   `server/.env`, then run `npm run build -w server` and `npm run turso:copy-local -w server`. It copies
   `server/prisma/dev.db` (accounts, words, progress, settings; not logins) and refuses if the Turso database
   already has accounts or words. Remove the two lines from `server/.env` afterwards, so local dev uses SQLite again.
3. **Brevo:** create an API key (SMTP & API → API Keys) and verify a sender address.
4. **Render:** New → Blueprint → pick this GitHub repository. Fill in the secrets it asks for:
   `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `BREVO_API_KEY`, `MAIL_FROM`, `UNSPLASH_ACCESS_KEY`, `APP_URL`
   (your `https://<name>.onrender.com` address), and optionally `ANTHROPIC_API_KEY` (see "AI autofill").

The free instance sleeps after 15 minutes without visitors; the first request after that takes 30–60 s.
Rate limits are kept in memory, so they reset when the instance restarts.

### Pictures (Unsplash, free)
1. Create an app at https://unsplash.com/developers and copy its **Access Key**.
2. Put it in `server/.env` as `UNSPLASH_ACCESS_KEY="..."`, then restart `npm run dev`.

Each word's photo is looked up once and then cached in the database. Until you add a key, the cards show the word as a placeholder. To change a word's photo, go to My Words → tap the word → Change picture. You can also paste your own image URL there.

### AI autofill (Claude)
On **Add a word**, type a German word (typos are fine, e.g. "Erfarung") and tap **Fill in with AI**. The server asks
Claude for the corrected spelling, type, article, English meaning, an example sentence with its translation, and a topic.
Only fields you haven't filled or chosen are filled in; nothing is saved until you press **Add word**.
1. Put a Claude API key in `server/.env` as `ANTHROPIC_API_KEY="..."` (on Render: in the dashboard), then restart.
2. The key stays on the server. Each tap is one paid request, so every account gets at most 30 AI fills per hour.

Without a key the button shows "AI autofill isn't set up on this server." and the form works as before.

### On your phone
Your phone needs to be on the same Wi-Fi as your laptop.
1. Run `npm run dev`. Vite prints a `Network: http://192.168.x.x:5173` address; open it on your phone.
2. If it doesn't load, allow Node.js through Windows Firewall for private networks.
3. To get an app icon, use **Add to Home Screen** in your phone's browser.

Audio uses your device's built-in German voice. If it sounds wrong, install a German text-to-speech voice in your phone's settings.

### Single-port mode
`npm run build && npm start` serves the app and the API together on http://localhost:3001.

## Useful commands
| Command | What it does |
|---|---|
| `npm test` | Unit and API tests (SM-2, quizzes, accounts, password reset). Uses its own `server/prisma/test.db`, never `dev.db`. |
| `npm run typecheck` | Type-check the server including the tests (`npm run build` does not check tests) |
| `cd server; npx prisma migrate deploy` | Apply new database migrations (back up `server/prisma/dev.db` first) |
| `npm run seed` | Re-load the word list. Updates the text and keeps your progress and photos. |
| `cd server; npx prisma studio` | Browse or edit the database in your browser |

## Adding words to the built-in list
Edit `server/data/words.b1.json`. Each entry is
`[german, article|null, english, "n"|"v"|"adj", sentenceDe, sentenceEn, imageQuery]`.
Wrap the word, as it appears in the sentence, in `[brackets]`; that's the gap for fill-the-gap questions. For example: `"Wir sind nach Hamburg [umgezogen]."`
