# Wortschatz REST API

All endpoints take and return JSON. Every path works under the versioned prefix **`/api/v1`** (use this
in new clients, e.g. a mobile app) and, for backward compatibility, under `/api`.

## Authentication

There are two ways to send the session, and both use the same server-side sessions (30 days, no refresh tokens):

| Client | How to log in | How to authenticate later |
|---|---|---|
| Web (browser) | `client` omitted or `"web"` | httpOnly `sid` cookie, set by the server. The token is never in the body. |
| App (mobile, scripts) | `"client": "app"` | `Authorization: Bearer <token>` header with the `token` from the response. No cookie is set. |

If a request carries both, the bearer token wins. Only the SHA-256 of a token is stored on the server.

## Errors

Errors are `{ "error": "message" }`. Validation errors (400) also carry `issues` (the zod issue list).

| Status | Meaning |
|---|---|
| 400 | Invalid input, wrong current password, or an invalid/expired reset link |
| 401 | Not logged in, or the session has expired (`{ "error": "Please log in" }`) |
| 404 | Not found, including words that belong to another user |
| 409 | Username or email already in use (or a duplicate word) |
| 429 | Too many attempts; wait and try again |
| 503 | Password reset by email is not available on this server (production without SMTP) |

## Response shape change

`register`, `login` and `password-reset/confirm` return `{ user, token?, expiresAt? }`. Earlier versions
returned a flat `{ id, username }`. This is a deliberate breaking change for these three endpoints only.
`GET /auth/me` keeps the flat shape and gained `email`.

---

## Accounts

### `POST /api/v1/auth/register`

Body: `username` (3–32 chars, `a-z 0-9 . _ -`, stored lowercase), `email` (required, valid, unique, stored
lowercase), `password` (8–128 chars), optional `client`.

```http
POST /api/v1/auth/register
Content-Type: application/json

{ "username": "anna", "email": "Anna@Example.com", "password": "correct-horse", "client": "app" }
```

```json
201 Created
{
  "user": { "id": 2, "username": "anna", "email": "anna@example.com" },
  "token": "5f0c…64 hex chars…",
  "expiresAt": "2027-01-08T12:00:00.000Z"
}
```

Web clients (no `client`, or `"web"`) get `201 { "user": {…} }` plus a `Set-Cookie: sid=…` header.

The **first** account registered on a server takes over the data that existed before accounts were added
(words, progress, review history, daily setting). Everyone after that gets a fresh copy of the B1 catalog.

Errors: 400 (validation, including a missing or invalid email), 409 `That username is taken` /
`That email is already in use`, 429.

### `POST /api/v1/auth/login`

```http
POST /api/v1/auth/login
Content-Type: application/json

{ "username": "anna", "password": "correct-horse", "client": "app" }
```

```json
200 OK
{ "user": { "id": 2, "username": "anna", "email": "anna@example.com" }, "token": "…", "expiresAt": "…" }
```

Errors: 401 `Wrong username or password` (the same message for unknown users), 429 after 10 failed attempts
for one username within 15 minutes (or 50 failures per hour from one address).

### `POST /api/v1/auth/logout`

Ends the **current** session only (cookie or bearer). Always `204 No Content`.

```http
POST /api/v1/auth/logout
Authorization: Bearer 5f0c…
```

### `GET /api/v1/auth/me`

```json
200 OK
{ "id": 2, "username": "anna", "email": "anna@example.com" }
```

`email` is `null` for accounts created before emails were required. Errors: 401.

### `PATCH /api/v1/auth/me`

Set or change the email. Needs the current password. The email cannot be removed.

```http
PATCH /api/v1/auth/me
Authorization: Bearer 5f0c…
Content-Type: application/json

{ "email": "anna@posteo.de", "currentPassword": "correct-horse" }
```

```json
200 OK
{ "id": 2, "username": "anna", "email": "anna@posteo.de" }
```

Errors: 400 (validation, or `Current password is wrong`; 400 rather than 401 so clients don't treat the user as
logged out), 409 `That email is already in use`, 429 after 10 wrong current passwords per hour (budget shared with
`POST /auth/password`).

### `POST /api/v1/auth/password`

Change the password. Ends **all** sessions of the user, then gives this device a new one.

```json
{ "currentPassword": "correct-horse", "newPassword": "battery-staple" }
```

- Cookie session: `204 No Content` with a new `sid` cookie.
- Bearer session: `200 { "token": "…", "expiresAt": "…" }`. Replace the stored token.

Errors: 400 `Current password is wrong` / `New password must be different` / validation, 429 after 10 wrong
current passwords per hour (budget shared with `PATCH /auth/me`).

## Password reset

### `POST /api/v1/auth/password-reset/request`

`login` is a username or an email (any case).

```http
POST /api/v1/auth/password-reset/request
Content-Type: application/json

{ "login": "anna@example.com" }
```

```json
202 Accepted
{ "ok": true }
```

The answer is the same whether or not the account exists, so it does not reveal accounts. If the account
exists and has an email, it receives a link `APP_URL/reset-password?token=<token>`, valid for 30 minutes and
usable once. A newer request invalidates older links. An app can offer a "paste code" field and send the
`token` part to `confirm`.

Errors: 400 (validation), 429 (more than 3 requests per hour for one account, or 20 per hour from one address),
503 `Password reset by email is not available on this server` (production server without SMTP; the same for
every input).

### `POST /api/v1/auth/password-reset/confirm`

```http
POST /api/v1/auth/password-reset/confirm
Content-Type: application/json

{ "token": "9a1b…", "newPassword": "battery-staple", "client": "app" }
```

```json
200 OK
{ "user": { "id": 2, "username": "anna", "email": "anna@example.com" }, "token": "…", "expiresAt": "…" }
```

On success the password is changed, **all** sessions and reset links of the user end, and this device gets a
new session (cookie for web, token for `client: "app"`).

Errors: 400 `This reset link is invalid or has expired` (unknown, used or expired token), 400 for a weak
password (the link stays usable), 429.

---

## Learning data

All of these need authentication (cookie or bearer) and only ever see the caller's own data. Another user's
word ids answer 404. Shapes are unchanged from earlier versions.

| Method & path | Purpose |
|---|---|
| `GET /session/today` | Due review questions and today's new words |
| `GET /quiz/new?ids=1,2,3` | Quiz questions for words just learned |
| `POST /reviews` | Record an answer: `{ wordId, quizType, choice, responseMs, mode }` |
| `GET /words?status=&q=&topic=` | List own words |
| `GET /words/:id` | One word |
| `POST /words` | Add a custom word |
| `PATCH /words/:id` | Edit a word (edits to built-in words stay private to the user) |
| `DELETE /words/:id` | Delete a word |
| `POST /words/:id/learn` | Mark a new word as introduced |
| `POST /words/:id/reset` | Re-learn a word from scratch |
| `GET /words/:id/image` | Look up and cache a picture for a word that has none |
| `GET /topics` | Topics of own words |
| `GET /images/search?q=&page=` | Picture search (Unsplash) |
| `GET /stats` | Streak, counts, accuracy, activity history |
| `GET /settings`, `PUT /settings` | `{ newWordsPerDay }` |

Example:

```http
GET /api/v1/stats
Authorization: Bearer 5f0c…
```
