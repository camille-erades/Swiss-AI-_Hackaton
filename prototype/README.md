# TCS scam check — prototype app

One Node/TypeScript app: JSON API + static files from `public/`. No dependencies
(Node 24 runs the `.ts` files directly via native type stripping).

## Run in 3 commands

```sh
cd prototype
node --version            # needs Node >= 23.6 (24 recommended); no npm install needed
npm start                 # → http://localhost:3000  (no npm? use: node src/server.ts)
```

Without any configuration the app runs fully **offline** (rules only); the whole
demo works that way. `GET /api/health` reports `llm: "offline"` or `"online"`.

**Optional LLM wording check.** Start with one or more env files kept
**outside the repo** (see [`.env.example`](.env.example) for the variable names:
`LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, or `LLM_API_KEY_ENV` = the *name* of
another variable that holds the key):

```sh
node --env-file=/path/outside/repo/secrets.env --env-file=/path/outside/repo/llm.env src/server.ts
# or
npm start -- --env-file=/path/outside/repo/secrets.env --env-file=/path/outside/repo/llm.env
```

A gitignored `prototype/.env` is also read if present. Keys are never logged or
returned by the API.

- `npm test` — unit + API tests (`node:test`, no network)
- `npm run eval` — offline evaluation on the synthetic set → `eval/RESULTS.md`
- `npm run dev` — restart on file changes
- Reset the demo state: stop the server and delete `prototype/var/store.json`.

`/` shows `public/index.html` (member UI, workstream A) once it exists, otherwise
the engine **dev page** `public/dev.html`.

## API

All JSON. Reporter identity is never stored: a `reporter` field is dropped, and of
a raw e-mail only the sender-side headers are kept.

| Method | Path | Body / notes |
|---|---|---|
| POST | `/api/reports` | `{channel, text?, raw_email?, subject?, sender?: {name, address, handle_or_number, reply_to, meta}, links?: [url \| {text, href}], attachments?: [{name, mime}], share_with_tcs?}` → `Report` with `verdict`. Also accepts `multipart/form-data` (fields + `screenshot` file) or a raw `image/*` body. |
| GET | `/api/reports/:id` | one `Report` |
| GET | `/api/reports` | all reports, newest first |
| GET | `/api/alerts?status=open\|resolved\|all` | new-type / burst alerts (default `open`), with `campaign` and `report` embedded |
| GET | `/api/campaigns`, `/api/campaigns/:id` | campaigns (the second includes `reports`) |
| POST | `/api/campaigns/:id/certify` | `{verdict: "scam" \| "safe", title?, warning_text?}` |
| GET | `/api/types` | analyst-defined scam types |
| POST | `/api/types` | `{name, warning_text, signals?: [], keywords?: [], campaign_id?, examples?: []}`. With `campaign_id` the campaign's reports become examples, the campaign is marked as this type and its alerts are resolved. Later variants are recognised automatically. |
| GET | `/api/feed` | `{items: FeedItem[], counters: {reports, automatic, needed_human}}` (early-warning feed + live counter) |
| GET | `/api/stats` | counters only |

Types: [`src/types.ts`](src/types.ts). Verdict:
`{verdict: "scam"|"legit"|"uncertain", confidence, reasons: [{signal, text_en, weight}], signals, campaign_id?, type_id?, type_name?, warning_text?, score}`.

## Layout

| Path | What |
|---|---|
| `src/server.ts` | HTTP layer (node:http), static files |
| `src/service.ts` | report → verdict → campaign → alert → type loop |
| `src/engine/` | detection engine (workstream B): parsing, sender / link / content checks, known-type matching, LLM wording check, verdict |
| `src/campaigns/` | campaign grouping + novelty alert behind the `CampaignEngine` interface (default: text similarity; workstream C may replace it) |
| `src/store.ts` | in-memory store persisted to `var/store.json` |
| `public/` | static UI (`dev.html` = engine dev page) |
| `eval/` | offline evaluation on `data/synthetic/` |
| `test/` | `node:test` tests |
