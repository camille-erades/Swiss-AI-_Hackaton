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

**Optional LLM wording check (online mode).** Any OpenAI-compatible endpoint works.
Keep two env files **outside the repo**: one with the key, one with the non-secret settings.

```sh
# /path/outside/repo/secrets.env  (chmod 600) — only the key
MY_LLM_KEY=...

# /path/outside/repo/llm.env      (chmod 600) — settings, no secrets
LLM_BASE_URL=https://<endpoint>/v1
LLM_API_KEY_ENV=MY_LLM_KEY        # NAME of the variable holding the key (or set LLM_API_KEY directly)
LLM_MODEL=<chat model id>         # an instruction model with JSON output, multilingual (DE/FR/IT/EN)
LLM_TIMEOUT_MS=20000              # per call; one retry on timeout / 429 / 5xx / unparsable answer
# EMBED_MODEL=<embedding model id>  (optional, multilingual; used for cross-language grouping)
# LLM_EXTRA_BODY={"...":{}}       (optional JSON merged into every chat request, endpoint-specific switches)
```

```sh
node --env-file=/path/outside/repo/secrets.env --env-file=/path/outside/repo/llm.env src/server.ts
# or
npm start -- --env-file=/path/outside/repo/secrets.env --env-file=/path/outside/repo/llm.env
```

A gitignored `prototype/.env` is also read if present. Keys are never logged or
returned by the API, and verdicts only say `wording_engine: "llm+offline-rules"` (never
the provider or model). If the endpoint fails or times out, that report falls back to the
offline rules (`wording_engine: "offline-rules (LLM failed: …)"`); after an HTTP 402 (no
credit) the app stops calling the LLM until restart. Answers are cached in memory.

**Apertus on a Hugging Face ZeroGPU Space (`LLM_PROTOCOL=gradio`).** Apertus, the Swiss
open LLM, can run in our own Gradio Space ([`apertus-space/`](apertus-space/), serving
`swiss-ai/Apertus-8B-Instruct-2509` on ZeroGPU). Its `/chat` API endpoint takes the chat
messages and returns the answer; calls run on the ZeroGPU quota of the account whose
Hugging Face token is sent:

```sh
# secrets.env: HF_TOKEN=hf_...   (a Hugging Face token)
LLM_PROTOCOL=gradio
LLM_BASE_URL=https://<user>-<space>.hf.space
LLM_MODEL=swiss-ai/Apertus-8B-Instruct-2509   # only used as the cache key
LLM_API_KEY_ENV=HF_TOKEN
LLM_TIMEOUT_MS=60000                          # a cold Space needs longer for the first call
```

The wording check, the cache, the fallback to the offline rules and the simulator's
online mode work the same way. A "GPU quota exceeded" answer is treated like HTTP 402
(no more calls until restart). The Space has no embeddings or vision model, so
`EMBED_MODEL` / `VISION_MODEL` then need their own `EMBED_BASE_URL` / `VISION_BASE_URL`
(and `EMBED_API_KEY_ENV` / `VISION_API_KEY_ENV` = name of the variable holding that endpoint's key).
Without an embedding model, campaigns across languages are grouped by the LLM's fingerprint
words only, which is weaker (see `eval/RESULTS.md`, section Apertus).

**Optional screenshot reading (OCR).** Add `VISION_MODEL=<a vision model id on the
same endpoint>` to the env file. The base URL and key are reused from `LLM_*`.
Optionally set `OCR_LOCAL=on` on a Mac to add the offline on-device reader, which
double-checks the vision model. With only `OCR_LOCAL=on`, that reader works on its
own with no network. `GET /api/health` reports `ocr: "off" | "vision-model" |
"on-device" | "vision-model+on-device"`.
Read text, links and sender go through the normal engine. Reasons say "read from
the screenshot" with a reading confidence, and they warn when two readers disagree
or a QR code is visible. QR codes are never decoded and links are never fetched.
Without OCR a screenshot gets the honest answer "can't tell, paste the text".
Evaluation: [`eval/OCR-RESULTS.md`](eval/OCR-RESULTS.md).

- `npm test` — unit + API tests (`node:test`, no network)
- `npm run eval` — offline evaluation on the synthetic set → `eval/RESULTS.md`
  (keeps the last online numbers). Online: `node --env-file=<secrets> --env-file=<llm.env> eval/run.ts --online`
  (LLM answers cached in the gitignored `eval/.cache/`, so re-runs are free; stops on HTTP 402)
- `npm run dev` — restart on file changes
- Reset the demo state: stop the server and delete `prototype/var/store.json`.

`/` shows `public/index.html` (member UI, workstream A) once it exists, otherwise
the engine **dev page** `public/dev.html`.

## API

All JSON. Reporter identity is never stored: a `reporter` field is dropped, and of
a raw e-mail only the sender-side headers are kept.

| Method | Path | Body / notes |
|---|---|---|
| POST | `/api/reports` | `{channel, text?, raw_email?, subject?, sender?: {name, address, handle_or_number, reply_to, meta}, links?: [url \| {text, href}], attachments?: [{name, mime}], share_with_tcs?}` → `Report` with `verdict`. `share_with_tcs: false` = private check: verdict only (id `private-…`), nothing stored, grouped, alerted or counted; omitted = shared. Also accepts `multipart/form-data` (fields + `screenshot` file) or a raw `image/*` body. |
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

## Detection engine (how a verdict is made)

1. **Parse**: plain text, pasted raw e-mail (From, Reply-To, Return-Path,
   Authentication-Results, MIME parts, attachment names) or HTML (link text vs real target).
2. **Signals** (`src/engine/signals.ts` lists all, with weight and English reason):
   sender (brand in name vs domain / number / handle from `data/synthetic/brands.json`,
   SPF/DKIM/DMARC, Reply-To, free mailboxes, look-alike letters, invisible characters),
   links (shorteners, free hosting, IP, punycode, brand in a foreign domain, fake ".ch.",
   text vs target, risky TLDs, random-looking domains), wording in DE/FR/IT/EN (urgency,
   threats, card / login / SMS-code / personal-data requests, payment via link, prizes,
   refunds, fines, invoices, …), attachments (HTML, archives, double endings).
3. **Optional LLM** wording check (OpenAI-compatible endpoint, `src/engine/llm.ts`): the model
   returns strict JSON — signals from the same vocabulary with a short English reason each, an
   opinion + confidence, a scam-type guess, the language and an English one-line "fingerprint"
   (*impersonated sender | pretext | requested action*). Combination (`src/engine/llmCombine.ts`):
   LLM-only signals count 0.75× their weight; the opinion counts only at confidence ≥ 0.7
   (`llm_suspicious_wording` +1, or `llm_benign_wording` −0.5 without request signals); the LLM adds
   at most +3 (+0.75 for messages under 25 words). The offline rules always run, so the app works
   without a key, and the "can't tell" band stays.
4. **Known types** added by the analyst: matched by similarity to reported examples,
   keywords and distinctive signals (`src/engine/knownTypes.ts`). Online, also by meaning across
   languages (below), except for verified official senders.
4b. **Cross-language grouping (online)** (`src/engine/llmSemantic.ts`): each report gets a semantic
   profile (multilingual embedding of the text + embedding of the LLM's English fingerprint, or the
   fingerprint words when no `EMBED_MODEL` is set). Campaigns and type matching use it, so DE/FR/IT/EN
   variants of one wave form one campaign and one alert. It never links a "legit" report with a scam.
   Offline, the content-word similarity is the fallback (it cannot link different languages).
5. **Verdict**: score = sum of signal weights. Known type → scam; score ≥ 3 → scam;
   score ≤ 0.5 *and* a verified official sender → legit; everything else → "can't tell".

## Evaluation (offline vs online)

`npm run eval` → [`eval/RESULTS.md`](eval/RESULTS.md). Rules, prompt and thresholds were tuned on
`train` only. Online = the same rules plus the LLM wording check with an open-weight LLM.

| split | mode | n | accuracy | scam recall | false alarms on legit | "can't tell" set |
|---|---|---:|---:|---:|---:|---:|
| train | offline | 190 | 100 % | 100 % | 0 % | 100 % |
| train | online | 190 | 100 % | 100 % | 0 % | 100 % |
| dev (new waves of known families) | offline | 100 | 98 % | 96.7 % | 0 % | 100 % |
| dev | online | 100 | 100 % | 100 % | 0 % | 100 % |
| heldout_unseen (4 never-seen families) | offline | 32 | 75 %* | 75 %* (rest → "can't tell", none → legit) | n/a | n/a |
| heldout_unseen | online | 32 | 87.5 % | 87.5 % (rest → "can't tell", none → legit) | n/a | n/a |

\* was 62.5 % before the SMS-code rule was strengthened after a demo miss on a held-out family;
that family's score is no longer a clean measurement (see `eval/RESULTS.md`).

Analyst loop (each split replayed as one mixed DE/FR/IT/EN stream, simulated analyst):

| split | mode | campaigns per scam family | alerts | later variants recognised as their type | needed a human |
|---|---|---:|---:|---:|---:|
| dev | offline | 2.8 | 14 | 4 / 5 | 14 |
| dev | online | 1.6 | 19 | 9 / 10 | 19 |
| heldout_unseen | offline | 4.3 | 9 | 5 / 16 | 9 |
| heldout_unseen | online | 1.3 | 4 | 19 / 19 | 4 |

## Public hosting (optional protections)

All off unless set in the environment (`src/publicMode.ts`), so a local run is unchanged:

- `DEMO_CONTROLS=off` — `POST /api/demo/reset` and `POST /api/simulate` answer 403; the Demo control page
  disables its buttons.
- `ANALYST_PASSWORD=<secret>` — `/analyst.html`, `/demo-control.html` and the analyst/operator writes
  (`POST /api/types`, `POST /api/campaigns/:id/certify`, `POST /api/simulate`, `POST /api/demo/reset`) need
  HTTP Basic auth (any user name, this password). The browser asks once when the console opens. Member
  pages and endpoints stay open.
- `RATE_LIMIT_PER_MIN=<n>` — at most n `POST /api/reports` per client IP per minute (429, the member page
  says "wait a minute"). `RATE_LIMIT_PROXY_HOPS` (default 1) = trusted proxies in front of the app.

Always on:

- `RETENTION_DAYS=<n>` (default 30; `0` = keep forever) — shared reports older than n days are deleted when the
  server starts and every hour after, together with campaigns and alerts left without reports. Scam types and
  the warning feed (analyst decisions) are kept.

`GET /api/health` also reports `demo_controls`, `analyst_password` (true/false) and `rate_limit_per_min`.

## Stubbed / not connected yet

- **OCR**: screenshots are accepted (multipart, JSON base64 or raw `image/*`). They are
  read when `VISION_MODEL` and/or `OCR_LOCAL` is set (`src/engine/ocr.ts`). Otherwise the
  answer is "OCR not connected".
- **Link sandbox / domain age** (workstream E): `LinkReputationProvider`, default off.
  Links are never fetched by the app.
- **Campaign grouping** (workstream C): default implementation behind `CampaignEngine` in
  `src/campaigns/` (text similarity offline, + cross-language semantic similarity online); replace freely.
  Semantic profiles are kept in memory only: after a restart, older reports fall back to text similarity.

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
