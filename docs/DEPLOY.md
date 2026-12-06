# Deploying FitCraft

An ordered runbook. Run the commands from the `fitcraft-app` folder unless a step says otherwise. They work in PowerShell and in bash.

| Piece | Where | Built from |
|---|---|---|
| Database, sign-in (Auth), file storage (`media`, `reels` buckets) | **Supabase** (hosted project) | `backend/drizzle` migrations, `backend/src/db/seed` |
| Backend API | **Render** web service `fitcraft-api` (Docker, free plan, Singapore) | `render.yaml`, `backend/Dockerfile`, health check `/v1/health` |
| Mobile app | **Expo EAS** (`mobile/eas.json`: development / preview / production) | `mobile/app.json` |
| Website and admin console | **Vercel** (separate `fitcraft-website` repo) | see *Website* at the end |

Rules for every step:

- Never paste or print the contents of `backend/.env`, `backend/.env.cloud`, `mobile/.env.local` or `mobile/.env.production`. Keys go into those files, the Render dashboard or EAS, never into chat, docs or commits.
- `pnpm db:migrate` and `pnpm db:seed` read `backend/.env`, which is the **local** database. For the hosted database always use the explicit `node --env-file=.env.cloud …` commands below.
- `node --env-file` does **not** override a variable that is already set in your shell. Before steps 1–3, clear it:
  PowerShell `Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue` · bash `unset DATABASE_URL`

---

## 0. Before you start

1. **Commit and push.** Render builds from GitHub, not from your laptop. Everything the deploy needs (migrations 0011–0022, the seed data in `backend/src/db/seed/data/`, the new modules, `render.yaml`, these scripts) must be committed and pushed to the branch the Render service deploys (normally `main`).
2. **Run the pre-deploy check** against the hosted env file. It checks key **names** only and never prints values:
   ```bash
   pnpm predeploy:check --env backend/.env.cloud
   ```
   It builds the shared packages, typechecks backend, packages and mobile, runs the backend tests and mobile lint, checks the migrations journal (every SQL file is in the journal and the other way round, in order), checks that `render.yaml` lists every key in `backend/src/config/env.ts`, that the EAS preview and production profiles set every `EXPO_PUBLIC_*` the app reads, that the env file has the required names, and that the web export builds. Fix every `FAIL` before going on. `--list` shows the step ids; `--skip web,lint` skips steps.
3. Optional: `docker build -f backend/Dockerfile -t fitcraft-backend .` to see the image build locally (Render runs the same build).

---

## 1. Back up the hosted Supabase database

The hosted project has migrations up to `0011_post_reactions`. Check before changing anything. In Supabase, *SQL Editor*, run (read-only):

```sql
select id, created_at from drizzle.__drizzle_migrations order by created_at desc limit 3;
```

The newest `created_at` should be `1794921000163` (0011). If it is older, stop: more than 0012–0022 is missing, and the steps below still work but take longer to check.

Make the backup. The free plan has no downloadable backups in the dashboard, so dump it yourself. Either way the connection string stays out of your shell history.

**Recommended: the backup script** (free, read-only; needs Docker running; uses the Supabase CLI that `npx supabase` caches, calls it without a shell so special characters in the URL are safe, and never prints the URL):

```bash
node --env-file=backend/.env.cloud scripts/backup-db.mjs
```

It writes `roles.sql`, `schema.sql` and `data.sql` to `../fitcraft-backups/<date-time>/` (outside the repo). First run on 2026-11-22: 69 KB schema, 643 KB data.

**Option A, pg_dump** (PostgreSQL client tools, same major version as the project or newer):

```bash
cd backend
node --env-file=.env.cloud -e "require('child_process').execFileSync('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', '--schema=public', '--schema=drizzle', '--file=../fitcraft-backup-before-0012.dump', process.env.DATABASE_URL], { stdio: 'inherit' })"
cd ..
```

**Option B, Supabase CLI** (needs Docker running; `link` asks for the database password, so it never lands in history):

```bash
npx supabase login
npx supabase link --project-ref <ref>
npx supabase db dump --linked -f backup-roles.sql --role-only
npx supabase db dump --linked -f backup-schema.sql
npx supabase db dump --linked -f backup-data.sql --use-copy --data-only
```

Keep the backup files out of the repo (they hold member data). Storage files (photos, videos) are not in a database dump; the migrations below never touch stored files, only bucket settings and policies.

---

## 2. Apply migrations 0012–0022 to the hosted database

```bash
cd backend
node --env-file=.env.cloud --import tsx src/db/migrate.ts
cd ..
```

It prints `Migrations applied.` drizzle applies every pending migration (0012 to 0022) in **one transaction**, so a failure leaves the database exactly as it was. All eleven are additive (new tables, columns, indexes, policies; one new enum value `post_type = 'reel'`, which 0020 never uses in the same transaction, as Postgres requires). The current API keeps working against the new schema, so there is no downtime between this step and step 5.

What 0020 adds outside `public`: the public **`reels`** Storage bucket (50 MB per file, MP4 and QuickTime only) and the `reels_*_own` policies so members can write only to `users/{their id}/`. It is guarded: it skips itself on plain Postgres and is safe to run again.

Check afterwards:

- The query from step 1 now shows `1795337128289` (0022) as the newest.
- *Storage* lists `media` and `reels`.
- *Advisors*, then *Security Advisor*: no "RLS disabled" errors (every new table enables RLS).

---

## 3. Seed foods (and optionally the demo community)

Seeding runs **from your laptop** against the hosted database, never inside the Render container. The container only holds the compiled API: `src/db/seed` (and its `data/foods-usda.json`, `data/foods-indb.json`) is excluded from the build, and `mobile/` (the demo photos) is not in the Docker context.

```bash
cd backend
node --env-file=.env.cloud --import tsx src/db/seed/index.ts
cd ..
```

Idempotent: safe to run again. It adds or refreshes the food database (USDA FoodData Central, Indian Nutrient Databank, FitCraft recipes, a few Open Food Facts products; credits in `docs/credits-maps-food.md`), upgrades older starter foods in place, and makes sure the sessions, the 40-day programme, the clubs, the `move-20` challenge and the official FitCraft account exist.

**Optional, demo community** (sample members, posts, clubs, crafts, market items, reels and stories, all marked as samples). Decide first whether production should show sample content.

```bash
cd backend
node --env-file=.env.cloud --import tsx src/db/seed/index.ts --demo
cd ..
```

Demo photos are uploaded to the `media` bucket only if `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are in `.env.cloud`; without them photo posts become text posts. The service-role key is for this laptop script only. Never put it on Render, in EAS or in the app. Demo reels, practice videos and market images are hot-linked from Pexels, Mixkit and Unsplash.

**First admin:** create the user in *Authentication*, then *Users* (tick *Auto confirm*), sign in once in the app or admin console, then:

```bash
cd backend
node --env-file=.env.cloud --import tsx src/db/seed/index.ts --admin admin@example.com
cd ..
```

---

## 4. Set the Render environment variables

`render.yaml` lists every key the API reads. Non-secret defaults are set there. Keys marked `sync: false` are entered in the Render dashboard (*fitcraft-api*, then *Environment*). Render asks for them when a Blueprint is first created. On an existing service, add new ones (such as `JOB_SECRET`) by hand.

### Backend (Render)

| Name | Required? | Where to get it | Secret? | In `render.yaml` |
|---|---|---|---|---|
| `NODE_ENV` | yes | fixed: `production` | no | value |
| `PORT` | no (default 4000) | fixed: `4000`, matches `EXPOSE` in the Dockerfile | no | value |
| `DATABASE_URL` | **yes** | Supabase, *Connect*, *Session pooler* URI (IPv4; the direct host is IPv6-only) | **yes** (DB password) | `sync: false` |
| `SUPABASE_URL` | **yes** | Supabase, *Project Settings*, *API*: `https://<ref>.supabase.co` | no | `sync: false` |
| `MEDIA_BASE_URL` | **yes** in production (without it there are no photo URLs) | `https://<ref>.supabase.co/storage/v1/object/public/media`. Reel video URLs are derived from it (`…/public/reels/…`), so reels need no key of their own | no | `sync: false` |
| `CORS_ORIGINS` | **no: leave it unset.** The website and admin console call the API from their own server (`src/lib/api.ts` is server-only) and the native app does not use CORS. Only needed if a page calls the API from the browser (e.g. a web build of the app) | comma-separated `https://host` values, no trailing slash. Delete the old localhost value from the Render dashboard | no | sync:false |
| `JOB_SECRET` | for weekly recaps (unset means `/v1/internal/jobs/*` answers 404) | generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Your scheduler sends it as `x-job-secret` | **yes** | `sync: false` |
| `AI_PROVIDER` | no (empty means AI is off and AI endpoints answer 503) | `nvidia` | no | value `nvidia` |
| `NVIDIA_API_KEY` | **yes when** `AI_PROVIDER=nvidia` | build.nvidia.com, *Get API key* (`nvapi-…`) | **yes** | `sync: false` |
| `NVIDIA_BASE_URL` | no | default `https://integrate.api.nvidia.com/v1` | no | value |
| `NVIDIA_MODEL` | no | default `nvidia/nemotron-3.5-super-vl-120b-a12b` | no | value |
| `AI_CHAT_PER_DAY` | no | per-member daily limit, default 30 | no | value |
| `AI_FOOD_SCANS_PER_DAY` | no | per-member daily limit, default 10 | no | value |
| `SUPABASE_JWT_SECRET` | **no, leave unset** | the backend verifies tokens with the project's JWKS | yes | omitted on purpose |

Maps and food data need no keys. OpenFreeMap tiles and AWS terrain are loaded by the app. Valhalla routing (`backend/src/modules/routes/routing.ts`) and Open Food Facts barcode lookups are called by the backend at fixed URLs. The food database is seeded (step 3).

### Laptop only (`backend/.env.cloud`, never on Render)

| Name | Used by | Secret? |
|---|---|---|
| `DATABASE_URL` | steps 1–3 (backup, migrate, seed) | **yes** |
| `SUPABASE_URL` | `--demo` photo upload | no |
| `SUPABASE_SERVICE_ROLE_KEY` | `--demo` photo upload only (*Project Settings*, *API Keys*, secret key) | **yes**, highest risk |

### Mobile (EAS build environment)

Expo inlines `EXPO_PUBLIC_*` values into the app bundle at build time, so they are public. Only the publishable (anon) key belongs here, never a secret key.

| Name | development | preview | production | Where to get it | Secret? |
|---|---|---|---|---|---|
| `EXPO_PUBLIC_API_URL` | from `mobile/.env.local` on the laptop running Metro | `mobile/eas.json` | `mobile/eas.json` | the Render service URL, without `/v1` | no |
| `EXPO_PUBLIC_SUPABASE_URL` | `mobile/.env.local` | `mobile/eas.json` | `mobile/eas.json` | Supabase *Project Settings*, *API* | no |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | `mobile/.env.local` | `mobile/eas.json` | `mobile/eas.json` | Supabase *API Keys*, **publishable** key | no (public by design) |
| `APP_VARIANT` | `development` | – | – | set in `eas.json`; `app.json` is static and does not read it yet | no |
| `GRADLE_OPTS` | – | set | set | build-server memory settings, keep as is | no |

`mobile/.env.local` and `mobile/.env.production` are git-ignored, so EAS never uploads them. Cloud builds use only `eas.json`. Preview and production point at the same backend and Supabase project.

---

## 5. Deploy the backend

1. Make sure step 0.1 is done (pushed) and steps 2–4 are complete.
2. **First time:** Render, *New*, *Blueprint*, pick the repository and branch. Render reads `render.yaml` and asks for the `sync: false` values.
   **Existing service:** *fitcraft-api*, *Manual Deploy*, *Deploy latest commit* (or let auto-deploy pick up the push).
3. Watch *Logs* until `FitCraft API listening on :4000` appears and the health check goes green. If the API exits with `Invalid environment configuration`, the log names the missing key, never its value.

---

## 6. Smoke test

```bash
pnpm smoke https://fitcraft-api.onrender.com --origin https://<website domain>
```

The test is read-only and needs no secrets. It checks `/v1/health` (`status ok, db ok`, waiting up to about a minute for a sleeping free instance to wake), helmet headers, that signed-out calls get 401, an unknown route gets 404, enquiry validation (400, nothing written), the job route (403 when `JOB_SECRET` is set), CORS for `--origin`, and that the `media` and **`reels`** buckets exist and are public (a missing object answers "Object not found"; a missing bucket answers "Bucket not found"). It also checks that the publishable key cannot read `users` through the Data API. The Supabase URL and publishable key come from the `production` profile in `mobile/eas.json` unless you pass `--supabase` (and `--anon-key`). Every row must be `PASS`.

Then by hand, in a preview build (step 7): sign in with an email code, record a short walk with the map, plan a route (paths follow roads: Valhalla answered), take a meal photo, post a reel, open Explore.

---

## 7. Mobile builds (EAS)

From `mobile/`:

```bash
npx eas-cli build --profile preview --platform android     # internal APK, install from the link
```

Test it on a real phone (step 6 list). When it is good:

```bash
npx eas-cli build --profile production --platform android  # AAB for Google Play
npx eas-cli build --profile production --platform ios      # needs the Apple Developer account
npx eas-cli submit --profile production --platform android  # or upload the AAB in Play Console
npx eas-cli submit --profile production --platform ios
```

Versions are managed by EAS (`appVersionSource: remote`). `production` has `autoIncrement`, so every production build gets the next Android `versionCode` / iOS `buildNumber`. Bump `expo.version` in `app.json` (now `1.0.0`) yourself for a new user-facing release. `submit.production` is empty: on first submit EAS asks for the Play service-account JSON and the App Store Connect app, or you can upload by hand.

---

## 8. Store notes

Permissions the build declares (`mobile/app.json`, after config plugins):

| Feature | iOS text key | Android permission |
|---|---|---|
| Recording runs, walks, rides (incl. screen locked) | `NSLocationWhenInUse…`, `NSLocationAlwaysAndWhenInUse…`, `NSLocationAlways…`, background mode `location` | `ACCESS_FINE/COARSE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE_LOCATION` |
| Meal photos, reels, posts | `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription` | `CAMERA` |
| Reel sound | `NSMicrophoneUsageDescription` | `RECORD_AUDIO` |
| Steps (pedometer), food-photo steadiness | `NSMotionUsageDescription` | `ACTIVITY_RECOGNITION` |
| Health import | `NSHealthShareUsageDescription` (read only) | Health Connect `READ_*` |
| Heart-rate straps, sensors | `NSBluetoothAlwaysUsageDescription` | `BLUETOOTH_*` |
| Reminders | – | `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED` |

- **Google Play:** background location needs the *Location permissions* declaration with a short video of the recording flow. Health Connect permissions need the *Health apps* declaration. The *Data safety* form must cover location, health and fitness, photos and videos, audio (reels), email, and user content.
- **App Store:** *App Privacy* answers for the same data. HealthKit capability (read only). For export compliance the app uses only standard HTTPS; answer the question once, or add `ios.config.usesNonExemptEncryption: false` to `app.json`.
- `NSFaceIDUsageDescription` gets Expo's default text from `expo-secure-store`. The app never asks for Face ID, so the text is never shown.
- **Review risks to decide on before submitting:** the `$FTC` / NFT / market features run on a demo chain (Apple guideline 3.1 on NFTs and crypto, and Google Play's blockchain-based content policy, both restrict real-value trading and require clear disclosure). "Premium (demo)" must not take money outside in-app purchase. Sample (demo) content should be clearly labelled, and it is.
- Both stores require in-app account deletion: *Settings*, *Delete account*.
- Map and data credits are in the app (map credits sheet) and in `docs/credits-*.{md,json}`.

---

## 9. Rollback

| What broke | Do this |
|---|---|
| New API version | Render, *fitcraft-api*, *Events*, pick the previous successful deploy, *Rollback*. The old API works with the new schema (0012–0022 are additive), so the database stays as it is. |
| A migration failed | Nothing to undo: the whole batch ran in one transaction and rolled back. Read the error, fix it, rerun step 2. |
| Data is wrong after migrating or seeding | Last resort, and it loses anything written since the backup: restore the step-1 dump from `backend/`: `node --env-file=.env.cloud -e "require('child_process').execFileSync('pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-privileges', '--dbname=' + process.env.DATABASE_URL, '../fitcraft-backup-before-0012.dump'], { stdio: 'inherit' })"` (or load the three Option-B files with `psql`). Take a fresh dump first. Demo content alone can be left in place; it is marked `is_demo` / sample. |
| Mobile build | Don't promote it. Play Console: halt the staged rollout. App Store: pause the phased release, or submit the previous build again. |
| Env var mistake | Fix it in the Render dashboard. Saving restarts the service; no rebuild needed. |

---

## 10. Third-party free services and their limits

None of these has an SLA. Check each provider's current terms before launch, since free terms change.

| Service | What FitCraft uses it for | Account / key | Limits and conditions |
|---|---|---|---|
| **OpenFreeMap** (`tiles.openfreemap.org`) | Map tiles and style in the app (MapLibre in a WebView) | none | Free public instance, donation-funded, no request quota published, fair use. Attribution required: "© OpenMapTiles © OpenStreetMap contributors" (shown in the app). Can be self-hosted if needed. |
| **AWS Terrain Tiles** (`s3.amazonaws.com/elevation-tiles-prod`, Registry of Open Data on AWS) | Elevation (terrarium PNGs) for hills on the map and route climb | none | Public dataset, egress paid by the AWS Open Data programme, no quota, no SLA. Attribution "Mapzen, AWS Open Data" plus the underlying sources. |
| **Valhalla on FOSSGIS** (`valhalla1.openstreetmap.de`) | Snapping planned routes to paths, through the backend proxy | none (backend sends `User-Agent: FitCraft/1.0`) | Run by FOSSGIS e.V. for the OSM community, **fair use only**: light traffic, identify the app, no bulk use; may throttle or block without notice. The backend caches by rounded points and gives up after 8 s (straight line shown). For real traffic, self-host Valhalla or use a paid router. The URL is fixed in code (`VALHALLA_URL`). |
| **NVIDIA API Catalog** (build.nvidia.com) | FitCraft AI: chat and meal-photo recognition (Nemotron) | `NVIDIA_API_KEY` | Free developer access meant for prototyping and evaluation, with per-model rate limits (on the order of tens of requests per minute) and trial credits. Production use is covered by NVIDIA AI Enterprise terms, so check before launch. `AI_CHAT_PER_DAY` / `AI_FOOD_SCANS_PER_DAY` cap each member. |
| Open Food Facts | Barcode lookups not in the seed (backend) | none | Free, ODbL; fair use with an identifying User-Agent. |
| unpkg / jsDelivr / cdnjs | MapLibre GL JS 4.7.1 for the map WebView (tried in that order) | none | Public CDNs. The map needs internet on first load. |
| Supabase Free | Database, Auth, Storage | project keys | About 500 MB database, 1 GB file storage, 50 MB per file, limited egress. Pauses after a week without activity. **Reels are up to 50 MB each, so 1 GB of storage fills quickly.** Plan the Pro upgrade before opening reels widely. |
| Render Free | API | Render account | Sleeps after 15 minutes idle (the first request then takes about a minute), 512 MB RAM, monthly free instance hours. No cron jobs on free: run the weekly-recap call from an external scheduler (GitHub Actions schedule, cron-job.org; see below). |

**Weekly recap on cron-job.org (free):** create a cronjob with URL `https://fitcraft-api.onrender.com/v1/internal/jobs/weekly-recap`, schedule every hour at minute 0, and on the *Advanced* tab: method `POST`, headers `x-job-secret: <JOB_SECRET>` **and** `Content-Type: application/json`, request body `{}`. Without the JSON content type cron-job.org posts a form body and the API answers **415 Unsupported Media Type**. A test run should answer 200 with a summary; 403 means the secret does not match, 404 means `JOB_SECRET` is not set on Render, and a timeout means the free instance was asleep (the job still runs; Tuesday catches up a missed Monday, and nobody is notified twice). Optional: a second job `GET https://fitcraft-api.onrender.com/v1/health` every 10 minutes keeps the free instance awake (one always-on service fits in Render's free monthly hours).

---

## Website (Vercel)

Import the `fitcraft-website` repository into Vercel (framework Next.js) and set for Production: `NEXT_PUBLIC_SITE_URL` (`https://<website domain>`), `API_URL` (backend URL without `/v1`), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key). `NEXT_PUBLIC_*` values are baked in at build time, so redeploy after changing them. The website calls the API from its server, so it does not go in `CORS_ORIGINS`. Do put the website domain in Supabase *Authentication*, *URL Configuration* (Site URL, and Redirect URL `https://<website domain>/admin/auth/confirm`).

## Supabase Auth settings (one-time)

- *Sign In / Providers*, *Email*: enabled, OTP length 6, expiry 3600.
- *Emails*, *Templates*: paste `supabase/templates/otp.html` into *Magic Link* and *Confirm signup* (sends a 6-digit `{{ .Token }}`).
- *Emails*, *SMTP Settings*: add a real provider (Resend, Postmark, SES, Brevo…). The built-in sender only reaches your own team.
- Optional extra lock: remove `public` from *Exposed schemas* (*Project Settings*, *Data API*). FitCraft does not use the Data API, and `0001_lock_down_data_api` already revokes it.
