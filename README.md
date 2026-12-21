# BulkFlow

Upload a CSV or Excel file and watch every row get cleaned, validated and (optionally) enriched with AI, **live**.

- **Fast.** Rows are cleaned in memory and written to the database in bulk, already finished. In testing, a 25,000-row file went from upload to done in about 5 seconds (before any AI).
- **Truly live.** One Socket.IO stream pushes progress, speed, ETA and the latest rows to the dashboard, the jobs list and the job page. Nothing polls.
- **AI you can trust.** Gemini enrichment verifies its model against Google's model list, paces itself under rate limits, and the UI shows exactly how many rows used AI and why any fell back to rules.
- **Lean.** About 3,400 lines of source in total (the previous version had about 13,000).

---

## Contents

1. [Quick start](#quick-start)
2. [Configuration](#configuration)
3. [AI enrichment](#ai-enrichment)
4. [Using the app](#using-the-app)
5. [How it works](#how-it-works)
6. [API reference](#api-reference)
7. [Testing and benchmarking](#testing-and-benchmarking)
8. [Production](#production)
9. [Troubleshooting](#troubleshooting)
10. [Security notes](#security-notes)

---

## Quick start

**You need:** Node.js 20+, and either Docker (easiest) or your own MongoDB and Redis.

```bash
npm install
npm run infra:up      # starts MongoDB + Redis in Docker (open Docker Desktop first)
npm run dev           # API :3000  +  worker  +  web app :5173
```

Open **http://localhost:5173**, create an account, and drop a file on **New upload**.

`apps/backend/.env` already contains local settings and generated secrets, so nothing else is needed to try the app.

### Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | API + worker + web dev server (hot reload) |
| `npm run dev:lite` | API + worker only. The API also serves the pre-built web app on **http://localhost:3000** (no Vite needed) |
| `npm run build` | Build the web app into `apps/frontend/dist` |
| `npm start` | Production: API + worker (no file watching) |
| `npm test` | Run all 25 tests |
| `npm run bench -w backend -- 20000` | Upload 20,000 generated rows and print timings (add `--ai` to include Gemini) |
| `npm run infra:up` / `infra:down` | Start / stop local MongoDB + Redis |

### Using MongoDB Atlas and a hosted Redis instead of Docker

Skip `infra:up` and set these in `apps/backend/.env`:

```dotenv
DB_URI=mongodb+srv://USER:PASSWORD@cluster.mongodb.net/bulkflow_v2
REDIS_URL=rediss://default:PASSWORD@your-host.upstash.io:6379
```

- Replace `PASSWORD` with the real one, without the `<` `>` brackets. Percent-encode special characters (`@` becomes `%40`).
- In Atlas, add your IP under **Network Access**.
- **Use a fresh database name** (such as `bulkflow_v2`). A database left over from an older app can contain stale unique indexes that make new jobs fail with "Already exists" (see [Troubleshooting](#troubleshooting)).
- Use `rediss://` (two s) when your Redis provider requires TLS.

### Windows: "Application Control policy has blocked this file"

Some Windows setups block unsigned native files used by build tools. The dependency versions here are pinned to ones that run on locked-down machines. If your machine still blocks the dev server, use `npm run dev:lite` and open **http://localhost:3000**. The built web app is included, so no build tools run at all.

---

## Configuration

All settings live in `apps/backend/.env` (copy `.env.example` to start). Restart the API and worker after changing anything.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | API port |
| `CLIENT_URL` | `http://localhost:5173` | Allowed web origin(s) for CORS and sockets. Comma-separate several |
| `DB_URI` | none (required) | MongoDB connection string |
| `REDIS_URL` | `redis://127.0.0.1:6379` | Redis connection string |
| `QUEUE_PREFIX` | `bull` | Redis key prefix for the queues |
| `JWT_SECRET` | none (required) | Signs access tokens (32+ chars) |
| `REFRESH_TOKEN_SECRET` | none (required) | Signs refresh tokens (32+ chars, different from the above) |
| `JWT_EXPIRES_IN` | `15m` | Access token lifetime |
| `REFRESH_TOKEN_EXPIRES_IN` | `14d` | Refresh token lifetime |
| `GEMINI_API_KEY` | empty | Enables AI enrichment |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Preferred model (auto-replaced if unavailable) |
| `GEMINI_API_BASE_URL` | Google's v1beta URL | Override only for testing |
| `GEMINI_RPM` | `60` | Starting requests per minute. Halves itself on rate-limit errors |
| `WORKER_CONCURRENCY` | `2` | Jobs processed at once per worker process |
| `CHUNK_SIZE` | `500` | Rows per database write when no AI is involved |
| `ENRICH_BATCH_SIZE` | `25` | Rows per Gemini request |
| `ENRICH_CONCURRENCY` | `4` | Gemini requests in flight per job |
| `DEFAULT_PHONE_COUNTRY_CODE` | `91` | Country code added to 10-digit phone numbers without a `+` |
| `UPLOAD_DIR` / `EXPORT_DIR` | `uploads` / `exports` | Where files are stored (relative to `apps/backend`) |

Generate strong secrets with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Run it twice and use a different value for each secret.

**Web app** (`apps/frontend`, only needed when the API is on a different address than the web app, and set before `npm run build`):

```dotenv
VITE_API_URL=https://api.example.com/api/v1
VITE_SOCKET_URL=https://api.example.com
```

---

## AI enrichment

For each row the app can add:

| Field | Meaning |
| --- | --- |
| `industry` | What the company does, from its name |
| `seniority` | C-Level, VP, Director, Head, Manager, Lead, Senior, Individual Contributor, Junior, Intern |
| `department` | Engineering, Sales, Finance and so on, from the job title |
| `summary` | One plain sentence about the contact |
| `data_quality_notes` | Anything suspicious the model noticed |

When uploading, choose one of three modes:

| Mode | What happens |
| --- | --- |
| **Clean only** | Fixes names, emails and phones; flags invalid rows and duplicates |
| **Clean + smart fields** | Also derives industry, seniority, department, state/country, email type and a quality score using fixed rules. Instant, offline, no AI |
| **Clean + AI** | Same, plus Gemini fields. Rows Gemini cannot handle automatically get the smart fields instead, and the job page says why |

### Turn on Gemini

1. Create a key in [Google AI Studio](https://aistudio.google.com/). New keys start with `AQ.`; older ones start with `AIza`. Both are fine.
2. Put it in `apps/backend/.env` with no quotes or spaces: `GEMINI_API_KEY=AQ.Ab...`
3. Restart the API and worker.
4. Open **AI enrichment** in the app and press **Test connection**. It sends one real request, so it proves the key, the model and your quota actually work.

### What it does for you

- Checks `GEMINI_MODEL` against the models your key can use and switches to a working one if it is retired or mistyped (the AI page tells you).
- Sends 25 rows per request (not one per row), with several requests in parallel.
- Retries on rate limits, using Google's own `retryDelay`, and slows itself down automatically.
- Accepts only a fixed list of output fields. Row contents are treated as data, never as instructions.
- If Gemini fails for a group of rows, those rows still get smart fields, and the job page shows how many fell back and the reason.

**Speed on the free tier** is limited by Google's per-minute quota. Set `GEMINI_RPM` at or just below your plan's limit. Roughly, AI speed is `GEMINI_RPM × 25` rows per minute.

---

## Using the app

| Page | What it is for |
| --- | --- |
| **Overview** | Totals, clean rate, AI usage, running jobs (live) and recent jobs |
| **New upload** | Drop a file, preview it, pick the mode, start |
| **Jobs** | All jobs with status filters and search; progress bars update live |
| **Job page** | Stage tracker, rows processed, speed, time left, throughput chart, latest rows, AI summary, exports, and a **Rows** tab |
| **Rows tab** | Paged rows. Click any row to see Original → Cleaned → AI fields, plus what changed and any warnings |
| **AI enrichment** | Connection status, test button, usage |
| **Account** | Name, password, theme, deactivate |

**Job actions:** Cancel (stops within about one batch; saved rows are kept), Retry (re-runs only the failed rows; a cancelled or never-started job restarts from scratch), Export CSV, Delete (removes rows, exports and the uploaded file).

### Job statuses

`queued` → `processing` → `completed` | `completed_with_errors` | `failed` | `cancelled`

### Files

- **CSV** (comma, semicolon, tab or pipe, with or without a BOM) and **XLSX** (first sheet; first row = headers). Up to 25 MB.
- Fully blank rows are skipped. Duplicate headers become `Name`, `Name_2`; empty headers become `column_N`; dots in headers become `_` (`E.mail` becomes `E_mail`).
- Columns are recognised by header name, for example `Email`, `E-mail`, `Mail ID`, `Mobile No.`, `Phone`, `Job Title`, `Role`, `Company`, `Organisation`, `City`, `Location`. Anything else is kept and only tidied.
- Note that a column named just `Contact` is treated as a phone number.

### What cleaning does

| Field | Rules |
| --- | --- |
| Names, locations | Collapse spaces, Title Case (handles `O'Brien`, `Mary-Jane`) |
| Job titles | Title Case, acronyms stay upper (`CEO`, `HR`, `VP`, `SDE`) |
| Companies | Only fixes ALL-CAPS or all-lowercase; leaves `eBay`, `IBM`, `McKinsey & Company` alone; normalises `Pvt Ltd`, `LLC`, `Inc` |
| Email | Lowercase, strip spaces and `mailto:`, fix common domain typos (`gmial.com` becomes `gmail.com`), validate. Invalid → row fails |
| Phone | Normalise to `+<country><number>`; handles `0` prefixes, `00` prefixes, extensions, spaces and dashes. Invalid → row fails |
| Duplicates | The first row with a given email or phone wins; later ones fail with `DUPLICATE_ROW` |
| Added columns | `first_name`, `last_name`, `email_domain` (never overwrite an existing column) |

Rows are never silently dropped: each ends up **clean** or **needs review** with a reason.

---

## How it works

```
browser ──POST /jobs──▶ API ──enqueue──▶ Redis (BullMQ) ──▶ worker
   ▲                                                          │  parse → clean (in memory) → [Gemini] → bulk insert
   └──── Socket.IO ◀── API ◀── Redis pub/sub ◀── progress ────┘
```

1. The browser uploads the file and options in one request. The API stores the file, creates a job and queues it.
2. A worker parses the file, cleans every row in memory (yielding regularly so the queue keeps its lock), optionally enriches in groups, and bulk-inserts finished rows.
3. After each group the worker publishes a progress frame to Redis. The API relays it over Socket.IO to the owner's browser room. Progress is written to the database at most about once per second.
4. Cancelling sets a flag in Redis that the worker checks between groups.

**Why it is fast:** rows are written once, already finished (no insert, query, update cycle); one bulk insert per group; throttled database progress writes; the cancel check never touches the database.

**Why it is live:** every update goes to a per-user socket room, so the dashboard, jobs list and job page all share one stream. After a reconnect the pages refetch their state.

### Project layout

```
apps/
  backend/
    src/
      server.js  worker.js  app.js  config.js  db.js  http.js
      auth.js  jobs.js  results.js  exports.js  dashboard.js
      models.js  queue.js  realtime.js
      pipeline/  run.js  parse.js  clean.js  rules.js  gemini.js  enrich.js
    tests/       clean · gemini (mock server) · pipeline (end to end)
    scripts/     bench.js
  frontend/
    src/  App.jsx  lib/ (api, auth, realtime, format)  components/  pages/
```

### Data model

- `users`: name, email (unique), hashed password, hashed refresh token.
- `jobs`: name, status, stage, progress, stats, columns, enrichment summary, file info, timestamps.
- `results`: one document per row: `originalData`, `processedData`, `enrichmentData`, `changes`, `warnings`, `error`. Indexed on `{jobId, rowNum}` (unique) and `{jobId, status, rowNum}`.
- `exports`: export requests and their file info.

---

## API reference

Base path `/api/v1`. All routes except register, login and refresh need `Authorization: Bearer <accessToken>`. Responses look like `{ "success": true, "message": "...", "data": ... }`.

| Method and path | Purpose |
| --- | --- |
| `POST /auth/register` · `/auth/login` | Create account / sign in. Returns `accessToken`, `refreshToken`, `user` |
| `POST /auth/refresh-token` · `/auth/logout` | New access token / revoke refresh token |
| `GET /users/me` · `PATCH /users/me` | Profile |
| `PATCH /users/me/password` · `DELETE /users/me` | Change password / deactivate |
| `POST /jobs` | Multipart: `file`, `name?`, `enrichmentEnabled` (`true`/`false`), `enrichmentProvider` (`gemini`/`rules`). Starts processing |
| `GET /jobs` | List. Query: `page`, `pageSize`, `status`, `q` |
| `GET /jobs/:id` · `PATCH /jobs/:id` | Details / rename |
| `PATCH /jobs/:id/cancel` · `POST /jobs/:id/retry` · `DELETE /jobs/:id` | Job actions |
| `GET /results/jobs/:jobId` | Rows. Query: `page`, `pageSize`, `status=completed\|failed` |
| `GET /results/jobs/:jobId/stats` · `GET /results/:id` | Row counts / one row |
| `POST /exports/jobs/:jobId` · `GET /exports/jobs/:jobId` · `GET /exports/:id/download` | CSV exports |
| `GET /dashboard` | Totals, AI usage, recent jobs |
| `GET /enrichment/status?probe=1` | AI health check (`probe=1` sends one real request) |
| `GET /health` | Liveness (outside `/api/v1`) |

**Socket.IO** (connect with `auth: { token: accessToken }`): events `job:update` (progress frames and final states), `job:deleted`, `export:update`.

---

## Testing and benchmarking

```bash
npm test
```

25 tests in three suites:

- **clean**: cleaning rules, duplicates, retry seeding, rule-based enrichment.
- **gemini**: the AI client against a mock Gemini server: model switching, 429 retry, malformed JSON, bad key, no key, field whitelist.
- **pipeline**: the real API, queue, worker, database and sockets end to end: processing, live events, access control, XLSX and semicolon files, AI enrichment, cancel and retry, export and formula escaping, delete, dashboard.

They need MongoDB and Redis running (`npm run infra:up`), use the database `bulkflow_test` and a separate queue prefix, and never touch your data. Set `TEST_DB_URI` to use another MongoDB.

```bash
npm run bench -w backend -- 20000          # 20,000 rows, rules only
npm run bench -w backend -- 2000 --ai      # includes Gemini (needs a key)
```

The benchmark needs `npm run dev` or `npm run dev:lite` running. It prints total time, rows per second, number of live updates and time to the first update.

---

## Production

1. **Secrets and URLs**
   ```dotenv
   NODE_ENV=production
   CLIENT_URL=https://app.example.com
   DB_URI=mongodb+srv://...
   REDIS_URL=rediss://...
   JWT_SECRET=<new random>
   REFRESH_TOKEN_SECRET=<different new random>
   GEMINI_API_KEY=<production key>
   ```
2. **Build the web app** with `VITE_API_URL` and `VITE_SOCKET_URL` set if the API is on another address, then serve `apps/frontend/dist` from any static host. Or serve it from the API itself: when `apps/frontend/dist` exists, the API serves it on its own port.
3. **Run two processes:** `npm run start:api` and `npm run start:worker`. Without the worker, jobs stay queued forever.
4. **Shared disk.** Uploaded files and exports live on local disk, so the API and workers must run on the same machine or share a volume. Splitting them across servers needs object storage (S3 or similar), which is not built in.
5. **Reverse proxy** must forward WebSocket upgrades to the API, or live updates fall back to slower polling.
6. **Redis:** set the eviction policy to `noeviction` so queue data is never dropped. Be aware that BullMQ polls Redis constantly, which can exhaust the free daily command limit of some hosted plans.
7. **Atlas:** allow only your server's IP and use a database user limited to this database.
8. **Scaling:** run more worker processes for more throughput. If you do, divide your Gemini request limit among them (each worker paces itself separately).

---

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `Application Control policy has blocked this file` (Vite) | Windows blocks a native tool file. Use `npm run dev:lite` and open http://localhost:3000 |
| `querySrv EBADRESP _mongodb._tcp...` | Your network or router breaks `mongodb+srv://` DNS lookups. In Atlas, use Connect → Drivers → **Node.js 2.2.12 or later** and paste that non-SRV `mongodb://host1,host2,host3/...` string into `DB_URI`. A phone hotspot is a quick test |
| `ECONNREFUSED 127.0.0.1:27017` or `:6379` | MongoDB or Redis is not running. Start Docker Desktop and run `npm run infra:up`, or point the URLs at hosted services |
| Atlas connection times out | Your IP is not allowed under Network Access |
| `Authentication failed` for MongoDB | Wrong password, or special characters not percent-encoded, or `<` `>` brackets left in |
| Second upload says **"Already exists"** | A database from an older app has a stale unique index (for example on `jobs.uploadId`). Use a fresh database name in `DB_URI`, or drop that index in Atlas. The app also calls `syncIndexes()` at startup, which removes indexes the code does not define |
| Jobs stay `queued` | The worker is not running (`npm run dev` starts it; in production run `start:worker`), or API and worker use different `REDIS_URL` / `QUEUE_PREFIX` |
| AI page says "No GEMINI_API_KEY" | The key is empty, or the worker was not restarted after editing `.env` |
| `Gemini rejected the API key` or 401 | The key is wrong, disabled or restricted. Create a fresh key (a new AI Studio project helps); some new `AQ.` keys have been reported to fail with `ACCESS_TOKEN_TYPE_UNSUPPORTED` |
| Job page says rows "used rule-based fields because Gemini was unavailable" | The message after it is Google's exact reason (rate limit, quota, key, network). Lower `GEMINI_RPM` and `ENRICH_CONCURRENCY` for rate limits |
| Live updates missing (page needs refresh) | A proxy is blocking WebSockets, or `CLIENT_URL` does not match the address in your browser |
| Phone numbers wrong or rejected | Set `DEFAULT_PHONE_COUNTRY_CODE` to your country. Excel can turn long numbers into `9.87654E+09`; format the column as Text before saving |

---

## Security notes

- Passwords are hashed with bcrypt. Refresh tokens are stored only as hashes. Changing the password signs out other devices.
- Login gives the same error for an unknown email and a wrong password. Login, register and the other credential routes are rate limited per IP.
- Access tokens are short-lived (15 minutes by default) and verified without a database lookup.
- Every job, row and export is checked against the signed-in user. Other users get a 404.
- Server file paths are never returned by the API.
- CSV exports neutralise cells that start with `=`, `@`, or a `+`/`-` that is not followed by a digit, so spreadsheet apps never run them as formulas.
- Keep `apps/backend/.env` out of version control (it is already in `.gitignore`). Rotate any credential that has ever been shared or committed.
- There is no email service, so email verification and password reset are not included.