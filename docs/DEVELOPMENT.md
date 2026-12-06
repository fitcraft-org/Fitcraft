# FitCraft app

The FitCraft mobile application and the backend it runs on. This folder is a self‑contained project with its own Git repository and CI. The website and admin console are a separate project (`fitcraft-website`) that talks to this backend over HTTP only.

```
mobile/      Expo (React Native) app for iOS and Android
backend/     NestJS (Fastify) REST API · Drizzle ORM · PostgreSQL + PostGIS
packages/    Code shared by mobile and backend only:
  shared/      Zod request schemas, response types, enums, time-zone helpers
  geo/         GPS engine: filtering, Kalman/RTS smoothing, distance, splits, best efforts, privacy zones
  nutrition/   Nutrient maths, BMR, MET and heart-rate energy estimates
  ui-tokens/   Kinetic design tokens (colour, type, spacing, motion)
supabase/    Local Supabase stack config (Postgres, Auth, Storage)
docs/        Product plan, API contract and deployment guide (DEPLOY.md)
```

## Prerequisites

- Node.js 24+ and pnpm 10 (`npm i -g pnpm@10`)
- Docker Desktop (for the local Supabase stack)
- For the phone: Expo Go, or a development build for background GPS

## First-time setup

```bash
pnpm install
pnpm turbo run build --filter "./packages/*"   # build shared packages

pnpm db:start                                  # Supabase in Docker; prints URLs and keys
cp backend/.env.example backend/.env           # fill SUPABASE_URL / DATABASE_URL from `npx supabase status`
pnpm db:migrate
pnpm db:seed
```

Sign-in codes from the local stack arrive in Mailpit at http://127.0.0.1:54324. They are not sent to real inboxes.

To make an account an admin (sign in once first):

```bash
pnpm --filter @fitcraft/backend db:seed -- --admin you@example.com
```

## Running

```bash
pnpm dev:backend     # API on http://localhost:4000/v1
pnpm dev:mobile      # Expo dev server; scan the QR code with Expo Go
```

For a phone on the same Wi‑Fi, set `mobile/.env.local` to this computer's LAN address (see `mobile/.env.example`).

To review screens in a browser instead, run `npx expo start --web` from `mobile/` (open http://localhost:8081). The web preview is for design review only: GPS recording, the camera and the offline outbox are phone-only, and on web they use small stand-ins (`*.web.ts` files) that store nothing.

## Tests

```bash
pnpm test        # unit tests: geo, nutrition, shared, backend
pnpm test:e2e    # backend acceptance tests against the local database (needs backend/.env.test)
```

`backend/.env.test`:

```
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_JWT_SECRET=local-e2e-secret-change-me-0123456789
```

## Continuous integration

`.github/workflows/ci.yml` builds the shared packages, runs the unit tests and typechecks, migrates and seeds a Postgres service, runs the backend end‑to‑end tests and builds the backend on every push to `main` and every pull request.

## Status

AI features are wired: quotas, consent checks, read tools and confirm‑before‑write. They stay **disabled** (the API returns 503) until a model provider is chosen and its adapter is added in `backend/src/modules/ai/provider.ts`.

Seed content is labelled honestly:
- foods are `curated` and pending dietician review
- sessions are flagged as Sample until an instructor reviews them
- the 40‑day programme awaits a qualified content owner
- no experts or members are seeded
