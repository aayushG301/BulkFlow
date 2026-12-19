# BulkFlow

Upload a CSV or Excel file. Every row is cleaned, validated and (optionally) enriched with AI, and you watch it happen live.

- **Fast**: rows are cleaned in memory and written in bulk. Measured at about 5,000 rows/second end to end (upload to finished) in a test environment, before any AI.
- **Live**: a single Socket.IO stream pushes progress, speed, ETA and the latest rows to every page. Nothing polls.
- **AI that tells you the truth**: Gemini enrichment checks its model against Google's model list, paces itself under rate limits, and the UI shows exactly how many rows used AI and why any fell back to rules.

## Run it

You need Node 20+ and Docker (for MongoDB and Redis).

```bash
npm install
npm run infra:up            # MongoDB + Redis
npm run dev                 # API (3000) + worker + web app (5173)
```

Open http://localhost:5173, create an account, drop a file.

**Windows blocks the web dev server ("Application Control policy has blocked this file")?** The zip ships a ready-built web app, so you can skip Vite entirely:

```bash
npm run dev:lite            # API + worker only; open http://localhost:3000
```

The API serves the built app from `apps/frontend/dist` on the same port. (Tool versions are pinned to ones known to run on locked-down Windows machines. Rebuild after UI changes with `npm run build`.)

`apps/backend/.env` is already set up for this (local MongoDB/Redis, generated secrets). To use MongoDB Atlas or another Redis, change `DB_URI` / `REDIS_URL`.

### Turn on AI enrichment

1. Create a key in [Google AI Studio](https://aistudio.google.com/).
2. Put it in `apps/backend/.env`: `GEMINI_API_KEY=...`
3. Restart `npm run dev`, open **AI enrichment** in the app and press **Test connection**.

If `GEMINI_MODEL` is retired or mistyped, BulkFlow switches to a working Gemini model automatically and tells you on that page. Without a key, "Clean + smart fields" (rule-based) still works.

## How it works

```
browser ──POST /jobs──▶ API ──enqueue──▶ Redis (BullMQ) ──▶ worker
   ▲                                                          │ parse → clean (memory) → [Gemini] → bulk insert
   └──── Socket.IO ◀── API ◀── Redis pub/sub ◀── progress ────┘
```

| Where | What |
| --- | --- |
| `src/pipeline/run.js` | The whole job lifecycle in one pass |
| `src/pipeline/clean.js` | Name / email / phone / company cleaning, duplicate detection |
| `src/pipeline/gemini.js` | Gemini client: model discovery, structured JSON, batching, backoff |
| `src/pipeline/rules.js` | Offline "smart fields" (industry, seniority, quality score) |
| `src/realtime.js` | Redis → Socket.IO bridge |
| `apps/frontend/src` | React 19 + Tailwind 4 app |

Why it is quick: no "insert pending, query, update" cycle (rows are written once, already finished), one bulk insert per group of rows, progress writes to the database throttled to ~1/s while browsers get updates every ~100 ms, and cancellation is checked against Redis instead of the database.

## Settings (`apps/backend/.env`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `WORKER_CONCURRENCY` | 2 | jobs processed at once per worker |
| `CHUNK_SIZE` | 500 | rows per database write (no AI) |
| `ENRICH_BATCH_SIZE` | 25 | rows per Gemini request |
| `ENRICH_CONCURRENCY` | 4 | Gemini requests in flight per job |
| `GEMINI_RPM` | 60 | starting request rate; halves itself on 429 |
| `DEFAULT_PHONE_COUNTRY_CODE` | 91 | assumed for 10-digit numbers |

## Test & measure

```bash
npm test          # 25 tests: cleaning, Gemini client (mock server), full API + queue + worker + sockets
npm run bench     # needs `npm run dev`; uploads generated rows and prints the timings (add `-- 20000`)
```

Integration tests use the database `bulkflow_test` and their own queue prefix, so they never touch your data.

## Notes

- Only **CSV and XLSX** are supported (the old UI also offered `.xls`, which was never actually parsed).
- Column names containing `.` become `_` (MongoDB field names), e.g. `E.mail` → `E_mail`.
- Email verification and password reset were removed: there is no mail service, and the old endpoints returned the secret tokens in the API response.
- Production: build the web app (`npm run build`), serve `apps/frontend/dist`, run `npm run start -w backend` and `npm run start:worker -w backend`, and set strong `JWT_SECRET` / `REFRESH_TOKEN_SECRET`.
