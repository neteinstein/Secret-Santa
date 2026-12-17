# Secret Santa

A Secret Santa web app on Cloudflare Workers + D1, served at **secretsanta.pedrovicente.pt**.

## What it does

- **Accounts**: sign up / log in with email and password (PBKDF2 hashing, HttpOnly session cookie).
- **Events**: create an event (Secret Santa, Secret Friend, Gift Exchange…) with a list of people, a visual theme,
  optional date, budget and message. Each event gets a share code (and an invite link `/#/join/CODE`).
- **Drawing**: enter a code, pick "who are you" from the list, and you instantly get your match.
  - A name can be claimed by only one account, and an account claims only one name per event.
  - Nobody draws themselves, and every name is drawn exactly once.
  - People with the same last name are not matched unless there is no other way.
  - Each draw is checked (bipartite matching) so the people still to draw can always be matched,
    so the draw never gets stuck.
- **Dashboard**: join more codes, see the events you're in (and who you give to), and the events you organize.
  Organizers see who has drawn, but not who got whom. They can edit the event, reset the draw or delete it.
- **Admin mode**: only the account with `ADMIN_EMAIL` (`neteinstein@gmail.com`) gets an "Admin" toggle.
  With it on, it sees all events, including who claimed each name and every match.

## Layout

| Path | What |
|---|---|
| `src/index.js` | Worker: JSON API under `/api/*` |
| `src/auth.js` | Password hashing and sessions |
| `src/draw.js` | Drawing algorithm |
| `public/` | Single-page front end (plain HTML/CSS/JS, no build) |
| `migrations/` | D1 schema |
| `test/` | Unit tests for the draw (`npm test`) |

## Develop locally

```sh
npm install
npm run db:migrate:local
npm run dev          # http://localhost:8787
npm test
```

## Deploy

```sh
npx wrangler login
npx wrangler d1 create secret-santa      # put the printed database_id in wrangler.jsonc
npm run deploy                            # applies migrations, then deploys
```

`wrangler.jsonc` attaches the custom domain `secretsanta.pedrovicente.pt`. The `pedrovicente.pt` zone must be
on the same Cloudflare account.

**Right after the first deploy, sign up with the admin email**: accounts are not email-verified,
so the first person to register an email owns it.
