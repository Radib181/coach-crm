# CoachCRM

A lean CRM for a coaching business: contacts, pipeline, a one-page funnel with
lead capture, and a dashboard. Built from the PRD (phases 1–2 plus the dashboard).

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. The first start creates a local Postgres database
(PGlite, stored in `.data/`) and seeds ~60 demo contacts. Set `SEED_DEMO=false`
in `.env.local` to start empty, or delete `.data/` to reset.

## What works today

| Area | Features |
| --- | --- |
| Dashboard | New leads (7d vs previous 7d), funnel opt-in rate, discovery calls, revenue this month, leads-per-day chart, lead sources, pipeline value by stage, recent activity |
| Contacts | Search, tag filters, add contact, CSV import (dedupes by email), contact page with editable details, tags, deals, notes, unsubscribe, full activity timeline, UTM attribution |
| Pipeline | Drag-and-drop kanban (Lead → Discovery call → Proposal sent → Client → Alumni); moving to a won stage marks the contact as a client |
| Funnel | Editable one-page opt-in at `/f/clarity` with live preview, view/opt-in/conversion stats, honeypot spam trap, consent checkbox, UTM capture |
| Opt-in automation | On opt-in: create/update contact → tag → open a Lead deal → the tag starts the welcome sequence → email 1 goes out within seconds |
| Email broadcasts | Compose with live preview, merge tags (`{{first_name}}`), **bold** and links; send to everyone or a tag; test send; per-recipient delivered/opened/clicked; view exactly what each person got |
| Sequences | Multi-step series started by a tag (funnel, import or manual). Per-step waits in hours/days, per-step stats, who's on which step and when the next email goes, "enroll people who already have the tag" |
| Automations | Drag-and-drop flow canvas (React Flow): a **trigger** (tag added/removed, funnel opt-in, deal stage change, email link clicked, contact created), **If / else** steps with Yes and No branches (has/lacks tag, lifecycle, subscribed), and **actions** (add/remove tag, move deal, set lifecycle, start sequence, send email, notify me, webhook, wait). Steps can fan out to run branches side by side. Each step shows how many contacts reached it in the last 30 days; the live panel lists contacts as they enter the flow and lights up the path each one took. Run-once option, loop protection, and waits that survive restarts |
| Compliance | Unsubscribe link + mailing address in every footer, one-click unsubscribe headers (RFC 8058), unsubscribes stop sequences and drop queued mail, signed tracking/unsubscribe links (can't be forged or used as open redirects) |

## Email

Without keys, emails are recorded in the app and printed to the dev server
console. To send for real, copy `.env.example` to `.env.local` and set
`RESEND_API_KEY` and `EMAIL_FROM` (a verified Resend domain with SPF/DKIM), and
set `APP_URL` to your public URL so tracking and unsubscribe links work.

A background worker (`src/lib/worker.ts`, started from `src/instrumentation.ts`)
runs every 15 s: it resumes automations whose wait is over, advances sequences
and sends queued email. It runs inside the Next.js server, which suits a single
always-on server. On Vercel (serverless), call `runBackgroundPass()` from
Trigger.dev or a cron job instead and set `EMAIL_WORKER=false`.

Automations fire from `logEvent()` (`src/lib/events.ts`), so any new event type
can become a trigger by adding it to `TRIGGERS` in `src/lib/automation-types.ts`.
Starter rules: "Hot lead: clicked an email" (on) and "New client onboarding"
(off until you review its welcome email).

## Project layout

- `src/lib/schema.ts` — Postgres schema (contacts, tags, deals, stages, events, funnels)
- `src/lib/db.ts` — database connection (swap for a `pg` Pool to move to Supabase)
- `src/lib/data.ts` — reads; `src/lib/actions.ts` — server actions (writes)
- `src/lib/email.ts` — email provider adapter (Resend or console)
- `src/lib/email-engine.ts` — sequences, broadcasts, rendering, tracking, send queue
- `src/lib/automations.ts` — automation engine; `src/lib/worker.ts` — background worker
- `src/app/(crm)/` — the CRM screens; `src/app/f/[slug]/` — the public funnel page

## Before going live

- Switch on login. It's written but not wired in: `src/lib/auth.ts` (scrypt passwords,
  hashed session tokens, login rate limiting) and `src/lib/auth-actions.ts` (first-run
  owner setup, sign in/out, change password, team members). Still to do: login and
  setup pages, call `requireUser()` in `db()` in `src/lib/data.ts` and at the top of
  every server action except the funnel opt-in and unsubscribe, and a `src/proxy.ts`
  redirect to `/login`.
- Move the database to Supabase Postgres.
- Handle Resend bounce/complaint webhooks (auto-suppress bad addresses).
- Next phase from the PRD: Stripe and Cal.com webhooks (they add "payment received" and "call booked" triggers).
