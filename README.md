# FitCraft

> **Source-available, not open source.** This code is published so investors and partners can review it. You may read it, but you may not use, copy, modify or redistribute it. © 2026 Fitcraft. All rights reserved. See [LICENSE](LICENSE).

FitCraft is a social fitness app for iOS and Android. People record runs, rides, walks and 41 other sports with GPS. They log meals by photo, join 40-day transformation programmes and challenges with friends, and learn from a curated health library. Every number FitCraft shows is checked against real records: activities are labelled as recorded, verified or self-reported, and nutrition values come from food databases, never from an AI guess.

This repository holds the mobile app, the backend API and the code they share. The marketing website and admin console are a separate project.

## The app today

| | | |
|---|---|---|
| ![Home](docs/screenshots/1-home.jpg) | ![Activity](docs/screenshots/2-activity.jpg) | ![Record](docs/screenshots/3-record.jpg) |
| Home: your feed and the four areas | Activity: today's progress and a dial with 41 sports | Record: live street map with GPS |
| ![Save](docs/screenshots/4-save.jpg) | ![Explore](docs/screenshots/5-explore.jpg) | ![Profile](docs/screenshots/6-profile.jpg) |
| Save: full analysis, and a photo with your route | Explore: reels, real stories and stories | Profile: streak, progress, wallet and trophies |

Screenshots are renders of the current build with sample data. A design-system redesign is planned next.

## What it does

- **Recording.**
  - GPS recording with background tracking, crash-safe storage and an offline upload queue.
  - A live street map, and route following.
  - Splits, elevation, best efforts and records, all processed by our own GPS engine (filtering, smoothing, privacy zones).
- **Food.**
  - Meal photos: the AI names the foods, and our portion maths and databases supply the nutrients.
  - Sources: USDA FoodData Central, the Indian Nutrient Databank and Open Food Facts.
  - Barcode scanning and water tracking.
- **Community.**
  - Feed, likes, comments, reels, real stories and 24-hour stories.
  - Direct and group messages.
  - Clubs with 40-day programmes and checkpoints, challenges and marathons, pacts with friends.
- **Training content.** YogaCraft and GymCraft courses, lessons and live classes, and experts.
- **Insights.** Daily observations built from the member's own records, and an AI companion that answers from those records.
- **Rewards.** A demo token economy: sneaker NFTs, a marketplace and a wallet. This runs on a simulated chain and is labelled as a demo in the app.
- **Privacy.** Privacy zones that hide the start and finish of routes, visibility per activity, and per-domain consent for AI.

## How it is built

```mermaid
flowchart LR
  app["Mobile app<br/>Expo · React Native · TypeScript"] -->|HTTPS, JSON| api["API<br/>NestJS · Fastify"]
  app -->|sign-in, photos and video| sb["Supabase<br/>Auth · Storage"]
  api --> db[("PostgreSQL + PostGIS<br/>Drizzle ORM")]
  api -->|verifies tokens| sb
  api --> ai["AI provider<br/>food recognition, companion"]
  app --> maps["Open map tiles<br/>MapLibre · OpenStreetMap"]
  shared["Shared packages<br/>schemas · GPS engine · nutrition maths · design tokens"] -.-> app
  shared -.-> api
```

| Folder | What it is |
|---|---|
| `mobile/` | The Expo (React Native) app: 128 screens, file-based routing |
| `backend/` | The REST API: about 30 modules (activities, food, clubs, challenges, reels, messaging, insights…) |
| `packages/shared/` | Request schemas, response types and enums used by both sides |
| `packages/geo/` | The GPS engine: filtering, Kalman and RTS smoothing, distance, splits, best efforts, privacy zones |
| `packages/nutrition/` | Nutrient maths, BMR, and MET and heart-rate energy estimates |
| `packages/ui-tokens/` | Design tokens: colour, type, spacing, motion |
| `supabase/` | Local development stack configuration |
| `docs/` | API contract, deployment guide, data and media credits |

## Engineering quality

- **TypeScript end to end.** Typed request schemas are shared by the app and the API.
- **Tests.** About 800 automated backend tests (unit and HTTP), plus acceptance tests against a real database.
- **CI on every push.** Install, typecheck, unit tests, migrate and seed a fresh database, acceptance tests, then the backend build.
- **Security.**
  - Tokens are verified against the auth provider's published keys.
  - The database's public data API is locked.
  - Job endpoints need a server-only secret.
  - No secrets are kept in the repository; they live in the hosting dashboards.
- **Honest data by design.** Nutrients come from databases, not AI, and every estimate lists its sources. Activities carry their provenance.
- **Accessibility.** Screen-reader labels on interactive elements, and Reduce Motion respected throughout.

## Running it

Developer setup, scripts and environment variables are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md), and deployment is in [docs/DEPLOY.md](docs/DEPLOY.md). A ready-to-install Android build is available on request.

## Third-party data and media

FitCraft uses open data and licensed media, each credited in the app. See [NOTICE.md](NOTICE.md).

## Licence

Proprietary. © 2026 Fitcraft. All rights reserved. The code is visible for review only: being able to read it does not grant any licence to use, copy, modify or distribute it, in whole or in part. See [LICENSE](LICENSE).
