# TCS Scam Check: specification

Swiss {ai} Weeks Lausanne 2026 · TCS challenge "Building Switzerland's Collective Digital Defense"

This document specifies the prototype as it is on `main` (engine 0.2.0, 4 December 2026). It describes what the code does, not what we hope it does. Each requirement is marked **Implemented**, **Partial** or **Planned**. Places where the code and [PLAN.md](PLAN.md) differ are listed in section 16.

Related documents: [README](../README.md) (overview), [PLAN.md](PLAN.md) (project plan), [prototype/README.md](../prototype/README.md) (how to run, API summary), [synthetic-data.md](synthetic-data.md) (dataset), [prototype/eval/RESULTS.md](../prototype/eval/RESULTS.md) and [OCR-RESULTS.md](../prototype/eval/OCR-RESULTS.md) (evaluation). The demo script lives in [DEMO.md](DEMO.md) and is being rewritten separately.

---

## 1. Purpose and scope

### 1.1 Purpose

TCS members (about 1.6 million) receive scam messages by e-mail, WhatsApp, SMS and social media. TCS has no reporting channel for them today (per the TCS expert), so reports, warnings and lessons are lost. The prototype shows a channel that:

1. tells a member in seconds whether a message is **likely a scam**, **looks legitimate**, or whether we **can't tell**, with plain-language reasons;
2. groups reports into campaigns, across German, French, Italian and English;
3. alerts a TCS analyst only when a **new type** of scam appears, and lets the analyst describe that type once;
4. loops the analyst's decision back, so reporters see "Confirmed by TCS", all members get an early warning, and later variants are recognised automatically.

### 1.2 In scope (prototype)

| Input | How it arrives | Status |
|---|---|---|
| E-mail | Pasted body, or the raw e-mail with headers ("Show original") | Implemented |
| WhatsApp message | Pasted text plus optional sender name or number | Implemented |
| Screenshot of any message (WhatsApp, SMS, e-mail, Instagram) | PNG or JPEG upload | Implemented when a screenshot reader is configured (section 8.7) |
| SMS | Treated as text: the member pastes it or sends a screenshot | Implemented |
| Instagram DM | Treated as text (channel `instagram`) | Implemented |

### 1.3 Out of scope (prototype)

| Item | Why |
|---|---|
| Phone calls and voice messages | No transcripts in the data, and speech handling is a separate project. Listed as future work. |
| Continuous reading of the member's SMS inbox | iPhone does not allow apps to read SMS. Android allows it only for the app that is set as the default SMS app, which a scam checker should not be. The member therefore shares single messages on purpose. |
| Native phone app with a Share target | The prototype is a phone-sized web page. On a real phone the member would tap **Share → TCS Scam Check** in WhatsApp, Messages or Mail. That needs a native app and is future work (section 14). |
| Real TCS samples | Never stored in this repository. All test data is synthetic. |

---

## 2. Users and roles

| Role | Who | What they do | Where |
|---|---|---|---|
| **Member** | Any TCS member who received a suspicious message | Shares a message, e-mail or screenshot; reads the verdict and reasons; decides whether to share it with TCS; receives confirmations and early warnings | Member page (`/member.html`) |
| **TCS analyst** | A TCS security expert, at the **top** of the decision chain | Is alerted only when the automatic layers meet a **new type** of scam (or a burst of an unknown type). Reviews the campaign, adds the type once (name, signals, keywords, warning text) or marks the campaign safe. The decision loops back to members and to detection. | Analyst console (`/analyst.html`) |
| **TCS (operator)** | TCS as an organisation | Runs the service and the early-warning feed; in production also runs or licenses the link sandbox and hosts the AI models | Server, feed |
| Demo operator | A team member during the pitch | Replays unseen attacks, lets the jury type a message, resets the demo | Demo control (`/demo-control.html`), dev builds only |

The analyst is deliberately not in the loop for every report. Everything that matches a known type, or that the automatic layers can decide, is handled without a human. This is what lets the service scale to 1.6 million members.

---

## 3. User journeys

### 3.1 Member: check a message

1. The member opens the member page. On a phone this would be **Share → TCS Scam Check** from the messaging app; the page shows that hint.
2. The member picks one of three tabs:
   - **Paste message**: where it came from (WhatsApp, SMS, e-mail, Instagram), the text, and optionally the sender name or number;
   - **Paste email**: the raw e-mail with headers ("Show original" / "View source");
   - **Screenshot**: where it came from, and a PNG or JPEG.
3. The **Share with TCS (anonymous)** switch is on by default on the page. The hint says "We don't ask who you are. Personal details like names, numbers and IBANs are removed before anything is stored or sent to an AI check." (PS-5, PS-11).
4. The member taps **Check message**. A progress card shows the steps ("Reading screenshot…", "Checking sender and links…", "Checking the wording…").
5. The verdict card appears (states below) with reasons, the links found (defanged, never clickable) and "what to do now" steps.

### 3.2 Verdict states shown to the member

| Engine verdict / report status | Title on the card | Status line |
|---|---|---|
| `scam` | **Likely scam** | none |
| `scam` + status `confirmed_scam` | **Scam — confirmed by TCS** | "A TCS analyst confirmed this type of scam." |
| `legit` | **No warning signs found** | none |
| status `confirmed_safe` | **Genuine — confirmed by TCS** | "A TCS analyst checked this message: it is genuine." |
| `uncertain`, too short (`insufficient_context`) | **Too little to judge — paste the whole message** | "Paste the whole message, with the sender, and check again." |
| `uncertain`, shared, status `needs_review` (its campaign has an analyst alert) | **Can't tell yet** | "A TCS analyst is looking at messages like this one. We will update this screen." |
| `uncertain`, shared (lone report, status `watching`) | **Can't tell yet** | "We'll let you know if TCS confirms it." |
| `uncertain`, not shared | **Can't tell yet** | "Turn on 'Share with TCS' so an analyst can check it." |

"Can't tell" is a valid answer, not a failure. For "likely scam" and "can't tell" the card advises: don't click links or scan QR codes, don't reply or call back, never share codes or passwords, delete and block, and call the bank if already paid. For "looks legitimate" it reminds the member that TCS never asks for codes, passwords or card details by message.

### 3.3 Member: confirmation and early warning

- The page polls each of the member's reports every 2.5 s. When an analyst confirms the campaign, a banner appears: **"Confirmed by TCS: <type name>"** with the analyst's warning text and "N other members reported this too."
- The **Early warnings from TCS** section shows the last six feed items (new types, confirmed scams, confirmed safe) and a counter "N messages checked · M answered automatically". It refreshes every 5 s.

### 3.4 Analyst: from alert to effect

```mermaid
sequenceDiagram
    participant M as Members
    participant S as Server (engine + campaigns)
    participant A as TCS analyst
    M->>S: Reports (variants of an unknown scam)
    S->>S: Verdict per report, group into one campaign
    S-->>A: Alert: new type (new campaign, can't tell) or burst (3 non-legit reports)
    A->>S: Open campaign: examples (redacted), reasons, languages, AI fingerprints, keyword suggestions
    alt It is a scam
        A->>S: Add type (name, signals, keywords per language, warning text)
        S->>S: Campaign certified as scam, alerts resolved, reports confirmed
        S-->>M: Reporters: "Confirmed by TCS". All members: early warning
        M->>S: Next variant
        S-->>M: Recognised automatically as this type (no human)
    else It is genuine
        A->>S: Mark safe
        S-->>M: Reporters: "Genuine, confirmed by TCS". Feed: "Confirmed safe"
    end
```

The analyst console shows, from left to right: open alerts; the selected campaign (count, verdict mix, examples with links defanged and e-mail addresses, IBANs and phone numbers masked, top reasons, languages and channels, the AI fingerprints when the LLM is on); and the known types and the feed. The "add new scam type" form is pre-filled: a suggested name (from the AI fingerprint or the campaign label), a draft warning text, the campaign's risk signals, and frequent words per language (DE/FR/IT/EN) as keyword suggestions. The header shows the live counter **Reports / Handled automatically / Needed a human**.

---

## 4. Functional requirements

Status: **I** = Implemented, **P** = Partial, **Pl** = Planned.

### 4.1 Input and reporting

| ID | Requirement | Status | Where |
|---|---|---|---|
| FR-1 | Accept a report as JSON (`text`, `raw_email`, `subject`, `sender`, `links`, `attachments`, `auth`, `screenshot` as base64), as `multipart/form-data` with a `screenshot` file, or as a raw `image/*` body | I | `server.ts` |
| FR-2 | Reject a report without text, raw e-mail, links or screenshot (HTTP 400) and bodies over 12 MB (HTTP 413) | I | `service.ts`, `server.ts` |
| FR-3 | Parse plain text, a pasted raw e-mail (From, Reply-To, Return-Path, Authentication-Results, MIME parts, attachment names) and HTML links (visible text vs real target) | I | `engine/parse.ts` |
| FR-4 | Channels `email`, `whatsapp`, `sms`, `instagram`, `other` | I | `types.ts` |
| FR-5 | Read text, links and sender from a screenshot | I (needs a reader configured) | `engine/ocr.ts` |
| FR-6 | Share from the phone's Share menu | Pl (hint on the page only) | — |

### 4.2 Detection and verdict

| ID | Requirement | Status | Where |
|---|---|---|---|
| FR-10 | Sender checks: brand in name vs official domain / number / handle, SPF/DKIM/DMARC, Reply-To, free mailboxes, look-alike letters, invisible characters, foreign numbers | I | `engine/sender.ts`, `brands.ts` |
| FR-11 | Link checks on the strings only: shorteners, free hosting, IP hosts, punycode, brand inside a foreign domain, fake ".ch.", text vs target, risky TLDs, random-looking domains | I | `engine/links.ts` |
| FR-12 | Offline wording rules in DE/FR/IT/EN (urgency, threats, card / login / code / personal-data requests, payment by link, prizes, refunds, fines, invoices, …) | I | `engine/content.ts` |
| FR-13 | Optional LLM wording check, combined with capped weight | I (needs an endpoint) | `engine/llm.ts`, `llmCombine.ts` |
| FR-14 | Verdict `scam` / `legit` / `uncertain` with confidence, plain-language English reasons, signal ids and score | I | `engine/index.ts` |
| FR-15 | "Legit" only with a verified official sender and no request for a code, card, credentials, fee or personal data; otherwise "can't tell" | I | `engine/index.ts` `decide()` |
| FR-16 | Link sandbox through `LinkReputationProvider` | P (interface only, section 9) | `engine/providers.ts` |
| FR-17 | Recognise analyst-defined scam types (examples, keywords, signals; across languages when online) | I | `engine/knownTypes.ts` |

### 4.3 Campaigns, alerts and the analyst loop

| ID | Requirement | Status | Where |
|---|---|---|---|
| FR-20 | Group each report into the most similar open campaign, or start a new one | I | `campaigns/index.ts` |
| FR-21 | Group DE/FR/IT/EN variants of one wave together (online) | I (needs LLM; better with embeddings) | `engine/llmSemantic.ts` |
| FR-22 | New-type alert and burst alert, at most one open alert per campaign | I | `campaigns/index.ts` |
| FR-23 | Analyst adds a type from a campaign; the campaign is certified, its alerts resolved, its reports confirmed | I | `service.ts` `addType` |
| FR-24 | Analyst certifies a campaign as scam or safe | I | `service.ts` `certifyCampaign` |
| FR-25 | A later variant grouped into a typed campaign inherits the type. Types learn only from analyst decisions: a recognised variant is **not** added as an example on its own (since 2026-12-04, against poisoning) | I | `service.ts` |
| FR-26 | Early-warning feed (last 50 items) and live counter "automatic vs needed a human" | I | `service.ts` |
| FR-27 | Member page shows status changes and confirmation banners (polling) | I | `public/member.js` |
| FR-28 | Analyst console: alerts, campaign view, insight, add type, mark safe, known types, feed, counters (polls every 2 s) | I | `public/analyst.*` |
| FR-29 | Analyst is notified outside the console (e-mail, chat) | Pl | — |

### 4.4 Demo and tooling

| ID | Requirement | Status | Where |
|---|---|---|---|
| FR-30 | Attack simulator: replay a held-out (unseen) family in phases `first`, `wave`, `next`; or (online) let the LLM write a new scam and variants; or derive variants from a jury message | I | `simulator/` |
| FR-31 | Generated attacks only use reserved domains (`.invalid`, `.example`, …) and fiction phone ranges | I | `simulator/guards.ts` |
| FR-32 | Demo reset of all reports, campaigns, types, alerts and feed; disabled in production | I | `simulator/routes.ts` |
| FR-33 | Offline evaluation on the synthetic set, online evaluation with the LLM, OCR evaluation | I | `eval/` |

---

## 5. Architecture

### 5.1 Components

| Component | Code | Role |
|---|---|---|
| Member page | `public/member.html`, `member.js`, `member.css` | Phone-sized page: three input tabs, share switch, verdict card, confirmation banners, early-warning feed |
| Analyst console | `public/analyst.html`, `analyst.js`, `analyst-lib.js` | Alerts, campaign view, add-type form, mark safe, known types, feed, counters |
| Demo control | `public/demo-control.html` | Drives the attack simulator and the reset (dev only) |
| Engine dev page | `public/dev.html` | Raw engine output; also served at `/` while there is no `public/index.html` |
| API server | `src/server.ts` | `node:http`, no framework, JSON API and static files |
| Service | `src/service.ts` | The loop: report → verdict → campaign → alert → type → feed |
| Detection engine | `src/engine/` | Parser, sender checks, link checks, wording rules DE/FR/IT/EN, LLM wording check, OCR, link-reputation interface, known-type matcher, verdict |
| Campaigns and alerts | `src/campaigns/` | Grouping and novelty / burst alerts behind the `CampaignEngine` interface |
| Analyst helpers | `src/analyst/routes.ts` | Read-only: signal vocabulary, campaign insight |
| Store | `src/store.ts` | In memory, persisted to `prototype/var/store.json` (atomic write) |
| Feed | `service.ts` (`store.data.feed`) | Early warnings: new types and certified campaigns |
| Simulator | `src/simulator/` | Unseen-attack replay, online generation, safety guards |

The whole app is one Node 24 process with no dependencies (TypeScript runs through Node's native type stripping).

### 5.2 Data flow

```mermaid
flowchart LR
    subgraph Client
        MP[Member page]
        AC[Analyst console]
        DC[Demo control]
    end
    subgraph Server[API server, one Node process]
        SVC[Service]
        subgraph ENG[Detection engine]
            OCR[Screenshot reader]
            P[Parser]
            SND[Sender checks]
            LNK[Link checks, strings only]
            RUL[Wording rules DE/FR/IT/EN]
            LLM[LLM wording check]
            REP[LinkReputationProvider]
            KT[Known-type matcher]
            V[Verdict]
        end
        CMP[Campaigns + novelty / burst alerts]
        ST[(Store: reports, campaigns, types, alerts, feed)]
        SIM[Attack simulator]
    end
    AI[(OpenAI-compatible endpoint, configured outside the repo)]
    SB[(URL sandbox, not connected yet)]

    MP -- POST /api/reports --> SVC
    DC -- POST /api/simulate --> SIM --> SVC
    SVC --> OCR --> P --> SND --> LNK --> RUL --> LLM --> REP --> KT --> V
    OCR -. vision model .-> AI
    LLM -. chat + embeddings .-> AI
    REP -. server-side, private scans .-> SB
    V --> SVC --> CMP --> ST
    AC -- alerts, campaigns, POST /api/types, certify --> SVC
    MP -- poll report, GET /api/feed --> SVC
```

Dotted lines are optional. Without them the app runs fully offline.

### 5.3 The layered decision chain

```mermaid
flowchart TB
    R[Report from a member] --> L1
    subgraph Auto[Automatic layers, no human]
        L1[Layer 1: rules for sender, links, wording DE/FR/IT/EN] --> L2
        L2[Layer 2: AI wording check and screenshot reading, optional] --> L3
        L3[Layer 3: known types added by TCS] --> L4
        L4[Layer 4: campaign grouping across languages]
    end
    L4 --> Q{Known type, or<br/>decided automatically?}
    Q -- yes --> OUT[Verdict to the member, counted as automatic]
    Q -- "no: new campaign and can't tell,<br/>or burst of an unknown type" --> AN
    subgraph Top[Top of the chain]
        AN[TCS analyst: add the type once, or mark safe]
    end
    AN -- loop back --> L3
    AN -- loop back --> FB[Reporters: Confirmed by TCS<br/>Members: early warning]
```

A report "needed a human" when its verdict is "can't tell" or its campaign has an open alert. Every other report is counted as handled automatically.

---

## 6. Data model

All types are in [`prototype/src/types.ts`](../prototype/src/types.ts). Field names below are exact.

### 6.1 Report (stored, contains no reporter identity)

| Field | Type | Notes |
|---|---|---|
| `id` | string | `rep-0001`, … |
| `created_at` | ISO string | |
| `channel` | `email` \| `whatsapp` \| `sms` \| `instagram` \| `other` | |
| `subject` | string | e-mail subject, else empty |
| `text` | string | message body as received |
| `sender` | `{name, address, handle_or_number, reply_to}` | the **message's** sender, never the reporting member |
| `links` | `LinkRef[]` | `{text, href, host, href_safe, source?}`; `href` is hostile data, `href_safe` is host + `.invalid` |
| `attachments` | `{name, mime?}[]` | names only, no content |
| `screenshot?` | `{mime?, size_bytes?}` | metadata only; the image bytes and the file name are not stored |
| `share_with_tcs` | boolean | the member's switch. Only an explicit `false` makes a private check (not stored, see PS-2); omitted = shared |
| `verdict` | `Verdict` | below |
| `status` | `auto` \| `needs_review` \| `confirmed_scam` \| `confirmed_safe` | |
| `handled_by` | `automatic` \| `human` | feeds the live counter |

The input shape (`ReportInput`) also accepts `raw_email`, `auth`, `received_at` and a `reporter` field. `reporter` is dropped before anything is processed or stored.

### 6.2 Verdict

| Field | Type | Notes |
|---|---|---|
| `verdict` | `scam` \| `legit` \| `uncertain` | `uncertain` is shown as "can't tell" |
| `confidence` | 0..1 | how sure the engine is about `verdict` (section 8.3) |
| `reasons` | `{signal, text_en, weight}[]` | at most 10 scored reasons, plus the "read from the screenshot" note |
| `signals` | string[] | all signal ids that fired (risk, benign, neutral) |
| `campaign_id?` | string | set after grouping |
| `type_id?`, `type_name?`, `warning_text?` | string | when a known type matched |
| `score` | number | sum of signal weights |
| `wording_engine` | string | `offline-rules`, `llm+offline-rules`, or `offline-rules (LLM failed: …)`; never names a provider or model |
| `engine_version` | string | `0.2.0` |

### 6.3 Campaign

`{id, report_ids[], first_seen, last_seen, status: open | certified_scam | certified_safe, type_id?, label, top_signals[] (up to 6), verdict_counts: {scam, legit, uncertain}}`

### 6.4 Alert

`{id, kind: new_type | burst, campaign_id, report_id, created_at, status: open | resolved, reason_en}`

### 6.5 ScamType

`{id, name, signals[], keywords[], warning_text, examples[], created_at, source_campaign_id?}`. Examples come from the source campaign (up to 20 reports) and from the analyst's `examples` field; they do not grow from later reports on their own.

### 6.6 FeedItem and Counters

- FeedItem: `{id, created_at, kind: new_type | certified_scam | certified_safe, title, warning_text, type_id?, campaign_id?}`
- Counters: `{reports, automatic, needed_human}`

---

## 7. API

JSON over HTTP, served by `src/server.ts`. All routes allow CORS (`*`). Errors are `{error: "<message>"}` with 400, 403, 404, 409, 413, 501 or 500.

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/api/health` | — | `{ok: true, llm: "online"\|"offline", ocr: "off"\|"vision-model"\|"on-device"\|"vision-model+on-device"}` |
| POST | `/api/reports` | `ReportInput` as JSON; or multipart (fields `channel`, `text`, `raw_email`, `subject`, `sender` (JSON or plain), `links` (space-separated), `share_with_tcs`, file `screenshot`/`image`/`file`); or a raw `image/*` body | 201, the stored `Report` with its `verdict` (with `share_with_tcs: false`: the verdict only, id `private-…`, nothing stored) |
| GET | `/api/reports` | — | all reports, newest first (analyst password when set) |
| GET | `/api/reports/:id` | — | one `Report` plus `campaign_report_count` (404 if unknown). Open: the member page polls its own report. Shared report ids are random (`rep-` + 24 hex characters), not sequential |
| GET | `/api/alerts?status=open\|resolved\|all` | default `open` | alerts, newest first, each with `campaign` and `report` embedded |
| GET | `/api/campaigns` | — | campaigns, most recently active first |
| GET | `/api/campaigns/:id` | — | the campaign plus `reports[]` |
| GET | `/api/campaigns/:id/insight` | — | `{campaign_id, languages, channels, fingerprints[], scam_types[], keywords_by_language, reports[{id, language, channel, fingerprint?, scam_type?}]}`; read-only, fingerprints only when the LLM is on |
| POST | `/api/campaigns/:id/certify` | `{verdict: "scam"\|"safe", title?, warning_text?}` | 200, the updated `Campaign`; resolves alerts, updates report status, adds a feed item |
| GET | `/api/types` | — | `ScamType[]` |
| POST | `/api/types` | `{name, warning_text, signals?, keywords?, campaign_id?, examples?}` (lists as arrays or comma/newline strings) | 201, the new `ScamType`; with `campaign_id` the campaign is certified as this type (section 3.4) |
| GET | `/api/signals` | — | signal vocabulary `[{id, polarity, description}]` |
| GET | `/api/feed` | — | `{items: FeedItem[] (last 50, each with `report_count`), counters}` |
| GET | `/api/stats` | — | `Counters` |
| POST | `/api/simulate` | `{mode?: offline\|online, family?\|scenario?, prompt?, text?, channel?, variants?, languages?, interval_ms?, phase?: first\|wave\|next\|all, legit?, seed?, wait?}` | 200 (done) or 202 (running in the background) with the simulator status; 409 if busy |
| GET | `/api/simulate/status` | — | `{running, phase, queued, plan, sent[] with verdicts, counters, llm, scenarios[]}` |
| POST | `/api/demo/reset` | — | `{ok: true, counters}`; **dev only**: 403 when `NODE_ENV=production` (unless `DEMO_CONTROLS=on`) or `DEMO_CONTROLS=off` |

**Analyst password (`ANALYST_PASSWORD`, `src/publicMode.ts`).** When set, HTTP Basic auth (any user name) is needed for the analyst pages (`/analyst.html`, `/demo-control.html`, `/dev.html`), the analyst writes (`POST /api/types`, `POST /api/campaigns/:id/certify`, `POST /api/simulate`, `POST /api/demo/reset`) and, since 2026-12-04, every read route that lists or shows members' messages: `GET /api/reports`, `/api/alerts`, `/api/campaigns`, `/api/campaigns/:id`, `/api/campaigns/:id/insight`, `/api/types` (type examples are member text) and `/api/simulate/status`. Open to everyone: `POST /api/reports`, `GET /api/reports/:id`, `/api/feed`, `/api/stats`, `/api/health`, `/api/signals`. Without the variable (local runs) nothing is protected.

Offline scenarios for the simulator: `unseen-sms-code`, `unseen-qr-parking`, `unseen-echarging-refund`, `unseen-vignette-fine` (the four held-out families).

There is no authentication on any route in the prototype (section 14).

---

## 8. Detection logic

### 8.1 Pipeline

`analyze()` in `src/engine/index.ts`:

1. **Screenshot** (if any): read text, links and sender, merge them into the input. The member's own fields win.
2. **Parse** the text or raw e-mail.
3. **Sender checks**, then **link checks** (strings only, never fetched), then invisible characters.
4. A chat or SMS sender that looks official but links outside the official domains loses its official status (`official_sender_unofficial_link`): sender ids and display names can be spoofed.
5. **Offline wording rules** (always run).
6. **LLM wording check** (optional); it adds signals on top of the rules.
7. **Semantic profile** (online): the LLM's English fingerprint plus optional embeddings, for cross-language grouping.
8. **Link reputation** through `LinkReputationProvider` (off by default, section 9).
9. Context signals: `insufficient_context` (fewer than 25 words and no request signal), `no_brand_claim`, `unknown_sender`.
10. **Known-type matching**, then **verdict**.

### 8.2 Signals and their sources

Each signal has a weight and a plain-language English reason (`src/engine/signals.ts`). Positive weight points to scam, negative to legit, 0 is context only. The ids follow `data/synthetic/signals.json`, plus a few engine-only ids.

| Source | Example signals (weight) |
|---|---|
| Sender | `spoofed_official_domain` (+3), `brand_domain_mismatch` (+2), `freemail_sender_brand` (+2), `homoglyph_in_name` (+2), `unofficial_number` (+1.5), `freemail_reply_to` (+1.5), `reply_to_mismatch` (+1), `auth_fail` (+1) |
| Links | `lookalike_domain`, `url_shortener`, `free_hosting`, `link_text_mismatch`, `ip_host`, `punycode_domain`, `suspicious_tld`, `fake_country_domain`, `random_string_domain`, `link_only` |
| Wording (rules, DE/FR/IT/EN) | `verification_code_request` (+2.5), `credential_request`, `payment_card_request`, `personal_data_request`, `small_fee_request`, `payment_request_link`, `refund_lure`, `prize_unexpected`, `survey_for_gift`, `fine_threat`, `unexpected_invoice`, `urgency` (+0.75), `threat_of_loss`, `expired_offer`, `placeholder_footer`, … |
| Attachments | `risky_attachment_html`, `risky_attachment_archive`, `double_extension` |
| LLM | any vocabulary signal at 0.75× weight, `llm_suspicious_wording` (+1), `llm_benign_wording` (−0.5) |
| Benign evidence | `official_sender_domain` (−3, domain and authentication pass), `official_number` (−2.5), `official_handle` (−2.5), `official_links_only`, `auth_aligned` |
| Screenshot | `ocr_read`, `ocr_low_confidence`, `ocr_uncertain_reading`, `ocr_qr_code`, `ocr_unavailable`, `ocr_not_connected` (all weight 0: they explain, they do not score) |
| Loop | `known_type_match` (+3) |
| Sandbox (reserved) | `link_reputation` (+2) |

`GET /api/signals` returns the full list.

### 8.3 Combining signals into a verdict

`score` = sum of the weights of the distinct signals (first occurrence wins). Then `decide()`:

| Condition | Verdict | Confidence |
|---|---|---|
| A known type matched | `scam` | min(0.99, 0.85 + score/60) |
| score ≥ **3** | `scam` | min(0.99, 0.6 + (score − 3) × 0.08) |
| score ≤ **0.5** and a verified official sender (domain + authentication, official number, or official handle) | `legit` | min(0.97, 0.6 + (0.5 − score) × 0.1) |
| same as above, but two screenshot readers disagreed | `uncertain` | 0.45 |
| same as above, but the message **asks for something sensitive** (see below) | `uncertain` | 0.5 |
| anything else (the **"can't tell" band**, 0.5 < score < 3, or no official sender) | `uncertain` | 0.35 to 0.6: highest in the middle of the band, lowest near the thresholds |

Consequences: a message is never called legitimate on wording alone, only with a verified official sender. A scam verdict needs several independent signals or a known type.

**No "legit" with a request (since 2026-12-04).** A typed SMS sender id ("TCS"), a display name or pasted `Authentication-Results` headers can be spoofed, so a message that asks for a verification code, a small fee, personal data, an advance-fee reply or a payment through a non-official link is at best `uncertain`, whatever the sender evidence and whatever the LLM says. Log-in and card wording (`credential_request`, `payment_card_request`) blocks "legit" too, unless the message only sends you to the official app or to official links ("log in as usual through our app"). A negation ("TCS never asks for codes") switches off the request rules only for its own clause: "…never asks for passwords, but send us the code back" still counts as a code request (`engine/content.ts` `positiveParts`).

### 8.4 LLM weighting and cap

`src/engine/llmCombine.ts`:

- The offline rules always run and their hits always stay. A signal the rules already found is not counted again.
- A signal only the LLM found counts **0.75×** its catalogue weight.
- The model's overall opinion counts only at confidence **≥ 0.7**: "scam" adds `llm_suspicious_wording` (+1); "legit" adds `llm_benign_wording` (−0.5) only if the model reported no request signal.
- The LLM's total positive contribution is capped at **+3**, and at **+0.75** for messages under 25 words. The model alone cannot push a message far past the scam threshold, so the "can't tell" band stays.
- "Too little content" is decided on the rule signals only.
- Any LLM failure (timeout, HTTP error, unparsable answer after one retry) falls back to the offline rules for that report. After HTTP 402 (no credit) the process stops calling the LLM until restart.

### 8.5 Known-type matching

`src/engine/knownTypes.ts`. For each analyst-defined type:

`score = max(text similarity to the type's examples, semantic similarity (online), 0.45 × keyword coverage, 0.32 × signal profile) + 0.1 × distinctive-signal overlap`

A type matches at **score ≥ 0.3**. Text similarity is content-word Jaccard (stop words removed, look-alike letters folded). Keyword coverage saturates at 3 keywords. Generic signals (urgency, threats, card request, …) only give a bonus, because many families share them. Semantic matching uses a stricter threshold than campaign grouping (`TYPE_STRICTNESS`) and is **not used when the sender is verified official**: a genuine TCS renewal reminder must not inherit the fake-renewal type. A match turns the verdict into `scam` with the type's warning text.

A second path in `service.ts`: a report grouped into a campaign that already has a type inherits that type, unless its own verdict is `legit`.

### 8.6 Campaigns, novelty and burst alerts

`src/campaigns/index.ts`, behind the replaceable `CampaignEngine` interface.

- **Grouping.** A report recognised as a known type joins that type's campaign. Otherwise it is compared with the last 5 reports of each campaign that is not certified safe:
  `similarity = content-word similarity + 0.1 × signal Jaccard + 0.15 × link-host overlap`.
  It joins the best campaign at **≥ 0.3**, or starts a new one.
- **Cross-language grouping (online).** The text part becomes max(content-word similarity, semantic similarity). Semantic similarity compares the mean cosine of the multilingual text embedding and of the embedding of the LLM's English fingerprint (*impersonated sender | pretext | requested action*), when `EMBED_MODEL` is set. Without embeddings it compares the fingerprint words. Semantic similarity is never used between a `legit` and a non-legit report. **Offline**, only content-word similarity is used, which cannot link different languages.
- **New-type alert.** The report matches no known type, starts a **new** campaign, and its verdict is "can't tell".
- **Burst alert.** An untyped open campaign reaches **3** non-legit reports.
- At most one open alert per campaign. Typed or certified campaigns raise no alerts.

Thresholds were tuned on the `train` split only.

### 8.7 Screenshots (OCR)

`src/engine/ocr.ts`, behind the `OcrProvider` interface.

| Reader | Configured by | Notes |
|---|---|---|
| Vision model on the OpenAI-compatible endpoint | `VISION_MODEL` (reuses `LLM_BASE_URL` and the key) | ~7 s per screenshot, timeout 45 s |
| On-device text recognition (macOS) | `OCR_LOCAL=on` (or `auto`) | offline, ~0.2 s |
| Both | both settings | the second reader double-checks the first |
| None | default | reason "OCR not connected, please paste the text", verdict usually "can't tell" |

Rules:

- Text read from the image goes through the normal engine. Reasons say "read from the screenshot" with a reading confidence; below **0.6** the member is warned the reading may be unreliable.
- **Disagreement rule.** With two readers, if a web address is read differently or fewer than **60 %** of the words match, the reading is marked uncertain (`ocr_uncertain_reading`). Then a would-be "legit" verdict drops to "can't tell"; a "scam" verdict stays. This guards against a model "correcting" a look-alike domain into the real one.
- QR codes are reported ("QR code present"), never decoded or opened. Links read from an image are hostile data and never fetched.
- A screenshot cannot show e-mail authentication results or a button's link target, so a genuine official e-mail cannot be confirmed "legit" from a screenshot alone. The honest answer is "can't tell".

### 8.8 Investigator agent (unclear cases)

`prototype/src/engine/investigator/`. Runs only when the verdict is "can't tell" and env `INVESTIGATOR=on` (default off; on in the demo, docs/DEMO.md).

- **Tools** (plain functions over existing code, fixed list): `sender_check` (brand vs address/number/handle, allow-lists), `link_check` (string link signs; sandbox result if configured, else "not available"), `ask_wording_model` (one focused question: does it ask for a code, money, credentials or personal data? Offline: the rule signals answer), `known_type_lookup` (analyst-confirmed types, looser bar than automatic matching), `similar_campaign_lookup` (campaigns certified as scam).
- **Planner.** Online, the model picks the next tool with a strict JSON reply `{"tool":"<name>"}` or `{"tool":"stop"}`; anything else (unknown tool, already used, not JSON) falls back to the fixed order. Offline: fixed order. At most **4 steps**; stops early once evidence is decisive.
- **Outcome.** "scam" if close to a confirmed type or certified campaign, or if it asks for something sensitive AND the sender impersonates a brand or a link is risky (two independent signs; one signal is never counted twice). On too-short texts only type/campaign evidence counts. Otherwise it stays "can't tell". **It can never return "legit".**
- **Trace.** `verdict.investigation = {steps:[{tool, input_summary, finding}], outcome, planner}`; the member card shows it as a collapsible "How we checked", the analyst campaign view under each example.
- **Safety.** Tools see the parsed message and signals only, never member identity; no URL is ever fetched.
- **Eval** (offline, `node eval/run.ts` with and without `INVESTIGATOR=on`): identical metrics on train, dev and heldout (no new false alarms). The rule was checked on train only.

---

## 9. Link sandbox

> **Links are never opened on the member's device or on a teammate's laptop.** The member page and the analyst console show links as defanged plain text (`hxxps://example[.]invalid/...`), never as clickable links, and never load them. The engine's link checks look only at the strings.

### 9.1 Design

To learn what a link really does (redirects, phishing page, malware), the **server** sends it to a **URL sandbox** through a provider-agnostic interface:

```ts
// prototype/src/engine/providers.ts
export interface LinkReputationProvider {
  readonly name: string;
  /** Return hits such as {signal: 'link_reputation', detail} or {signal: 'young_domain'}. */
  check(links: LinkRef[]): Promise<Hit[]>;
}
```

The engine calls `check()` once per report that has links. Its hits become ordinary signals (`link_reputation`, weight +2: "The link checking service reports this link as dangerous"). A provider error is ignored, so the verdict falls back to the local link checks.

**The prototype uses a free sandbox. In production, TCS would run its own sandbox or license a commercial one, and the app wouldn't need to change.** Only the adapter behind `LinkReputationProvider` changes. The TCS expert suggested the same: an internal environment, or a person in certain layers who checks a link by hand.

### 9.2 Rules for any sandbox provider

| ID | Rule |
|---|---|
| LS-1 | Server-side only. Never on the member's device or a team laptop. |
| LS-2 | **Private (unlisted) scans only**, so a scan never exposes the reporter or the message. |
| LS-3 | While a scan runs, the member sees **"link analysis pending"**; the verdict updates when the result arrives. |
| LS-4 | Scan IDs and sandbox URLs are **never shown to members**. |
| LS-5 | Free tiers are **non-commercial** and limited to **a few dozen private scans a day**: rate-limit, cache results per URL, and fall back to the local link checks when the quota is used up. |
| LS-6 | The demo scans **only our own harmless fake-scam page**, never live scam sites. Rehearsals use recorded results. |
| LS-7 | Links from the synthetic dataset are never scanned (anyone could register those invented domains later). |

### 9.3 Implementation status (honest)

| Item | Status |
|---|---|
| `LinkReputationProvider` interface and engine hook | **Implemented** |
| Default provider | `noLinkReputation` (name `off`): returns nothing, no network |
| `link_reputation` signal in the catalogue | **Implemented** |
| Connection to a sandbox service (adapter, account, key) | **Planned, not connected** |
| `LINK_SANDBOX` setting in `.env.example` | Placeholder only; no code reads it yet |
| "Link analysis pending" state in the member page | **Planned** (the engine call is synchronous within the report today) |
| Rate limit, per-URL cache, quota fallback | **Planned** |

Until the adapter lands, verdicts rely on the local link checks (section 8.2).

---

## 10. AI models

| Setting | Purpose |
|---|---|
| `LLM_BASE_URL` | Any OpenAI-compatible endpoint (chat completions; embeddings optional) |
| `LLM_MODEL` | Chat model for the wording check (instruction model with JSON output, multilingual DE/FR/IT/EN) |
| `LLM_API_KEY`, or `LLM_API_KEY_ENV` | The key, or the **name** of the variable that holds it |
| `LLM_TIMEOUT_MS` | Per call (default 15 000 ms); one retry on timeout, network error, HTTP 429/5xx or unparsable answer |
| `LLM_EXTRA_BODY` | Optional JSON merged into each chat request (endpoint-specific switches) |
| `VISION_MODEL` | Vision model for screenshot reading (optional overrides `VISION_BASE_URL`, `VISION_API_KEY_ENV`, `VISION_TIMEOUT_MS`, `VISION_EXTRA_BODY`) |
| `EMBED_MODEL` | Multilingual embedding model for cross-language grouping (optional; `EMBED_BASE_URL` override) |
| `OCR_LOCAL`, `OCR` | On-device reader on macOS; `OCR=off` disables screenshot reading |

- The configuration lives in env files **outside the repository** (`node --env-file=<secrets> --env-file=<settings> src/server.ts`). A gitignored `prototype/.env` is also read.
- We use **open-weight models**. The LLM is **Apertus** (`swiss-ai/Apertus-8B-Instruct-2509`) in our own Hugging Face ZeroGPU Space (`LLM_PROTOCOL=gradio`, source in `prototype/apertus-space/`). On the laptop demo it runs hybrid with a multilingual embedding model for cross-language grouping; the hosted demo uses Apertus without cross-language grouping.
- The model returns strict JSON: signals from a fixed vocabulary with a short English reason each, an opinion with confidence, a scam-type guess, the language, and an English one-line fingerprint.
- Answers are cached in memory by model, prompt version and message.
- The API and the UI never reveal the provider, host or model: `/api/health` says only `online` / `offline`, verdicts say only `llm+offline-rules`.
- **Offline mode works without any key.** The whole demo runs on the rules alone.

---

## 11. Privacy and security

| ID | Measure | Status |
|---|---|---|
| PS-1 | Reporter identity is never stored: a `reporter` field is dropped; the member's own name and number are never asked for. Of a raw e-mail, the engine reads the sender-side headers (From, Reply-To, Return-Path, authentication results), and the stored report keeps only the sender's name, address and Reply-To, the subject and the body; recipient headers (To, Cc, Delivered-To) are not stored. | Implemented |
| PS-2 | Explicit **Share with TCS (anonymous)** switch. An unshared report gets a verdict for the member only: it is not stored, grouped, alerted, counted, put in the feed or learned as a type example | Implemented: see note below |
| PS-3 | Screenshot bytes are processed in memory and **not stored**; only type and size are kept (not the file name). Readers never log image content or read text. | Implemented |
| PS-3b | The public early-warning feed never carries member message text: titles use the analyst's type name or a neutral label ("Confirmed safe: a reported message is genuine"). The analyst console's offline name suggestion is built from the signals ("New scam asking for an SMS code"), never from the campaign label. Alerts carry a fixed reason text. | Implemented |
| PS-4 | Links shown as non-clickable, defanged text on every screen; message content rendered with `textContent`, never HTML | Implemented |
| PS-5 | **Masking before storage and before any model call** (`src/privacy/mask.ts`, called once in `engine/index.ts` right after parsing, so pasted text, raw e-mails and screenshot text are covered). The member's own data becomes typed placeholders, in DE/FR/IT/EN: `[NAME]` (after a greeting or a `Name:` label), `[IBAN]`, `[CARD]`, `[AHV]`, `[PHONE]`, `[EMAIL]@domain`, `[ADDRESS]`, `[PLATE]`, `[MEMBER_NO]`, `[DATE_OF_BIRTH]`, plus the same in link query strings. Kept as evidence: the sender (name, address, number), link hosts and paths, e-mail domains, a number the message tells you to call, amounts, brands, and the wording of a request ("send us your IBAN" stays, only a value is masked). The AI wording check, the investigator, embeddings, the stored report, campaigns and type examples only see the masked copy; the local rules read the unmasked parse in memory and keep nothing. Offline eval verdicts are identical with and without masking. Limits: pattern-based, so a name outside a greeting or label stays; a screenshot image goes to the screenshot reader (if configured) before masking. The analyst console additionally defangs links and masks e-mail, IBAN and phone on display. | Implemented |
| PS-11 | **Retention**: shared reports older than `RETENTION_DAYS` (default 30, `0` = keep) are deleted at server start and every hour, with campaigns and alerts left without reports (`service.purgeExpired`). Types and the feed (analyst decisions, masked examples) are kept. | Implemented |
| PS-12 | **Proportionate analyst load**: a lone "can't tell" is kept as `watching` (no alert); a `new_type` alert opens once 2 similar non-legit reports share a campaign, a burst alert at 3. The member sees "Can't tell yet · We'll let you know if TCS confirms it", or "Too little to judge — paste the whole message" for very short input, never a promise that someone is checking right now. | Implemented |
| PS-6 | Links are never fetched by the app; a sandbox only server-side with private scans (section 9) | Implemented / Planned |
| PS-7 | No real TCS samples in the repo; the synthetic data validator checks for leaks of real domains, handles and subjects | Implemented |
| PS-8 | Keys only in env files outside the repo; never logged or returned by the API | Implemented |
| PS-9 | Generated attacks use only reserved domains and fiction phone ranges | Implemented |
| PS-10 | Demo reset is off in production | Implemented |

**Note on PS-2.** With the switch off (`share_with_tcs: false`), `POST /api/reports` answers with a verdict (known scam types are still recognised, so the member gets the analyst's warning) and an id starting with `private-`, but nothing is stored: `GET /api/reports/:id` answers 404, and the report is not in campaigns, alerts, counters, the feed or type examples. The page has the switch on by default and always sends its value. In the API only an explicit `false` opts out; an omitted flag counts as shared, so API clients such as the simulator, the demo CLI and the evaluation behave as before.

**Swiss data protection (nFADP / revDSG).** A production service would need: a clear notice of what is collected and why (scam detection and warning other members), who receives it (TCS; the sandbox and model hosts as processors), how long it is kept, and how to ask for access or deletion. Model and sandbox hosting in Switzerland, or with adequate safeguards, would simplify this. This prototype is not a production service and processes synthetic data only.

**The TCS expert's view, and why we still minimise.** The expert said that TCS "can share everything", because consent is implied in a security service like this. We still minimise: the message's own sender data is enough to detect and group scams; the reporter's identity adds no detection value but adds risk (a breach, a subpoena, members who stop reporting). Data that is never collected cannot leak, and minimisation keeps the nFADP notice short.

---

## 12. Non-functional requirements

| ID | Requirement | Target | Status |
|---|---|---|---|
| NFR-1 | Latency, rules only | < 1 s per report | Met (local, synthetic data) |
| NFR-2 | Latency with LLM wording check or screenshot reading | about 5–10 s (vision reader measured at ~7 s, on-device ~0.2 s); the page shows progress steps | Met in our runs; depends on the endpoint |
| NFR-3 | Offline operation | The full demo works with no key and no network | Met |
| NFR-4 | Languages | Detection in DE/FR/IT/EN; UI and reasons in English | Met |
| NFR-5 | Reliability | Every external call has a timeout and falls back: LLM → offline rules; OCR → "please paste the text"; sandbox → local link checks. Store writes are atomic. | Met |
| NFR-6 | Tests | `npm test` (`node:test`, 17 test files), **no network** in tests | Met |
| NFR-7 | No dependencies, no build | Node 24, `node src/server.ts` | Met |
| NFR-8 | Safety of displayed content | No message content as HTML, no clickable links | Met |
| NFR-9 | Scale | Laptop demo with a JSON file store; production needs a database and horizontal scaling | Not addressed |

---

## 13. Evaluation

### 13.1 Datasets

All synthetic ([synthetic-data.md](synthetic-data.md)): 322 labelled messages in DE/FR/IT/EN (e-mail, SMS, WhatsApp, Instagram), built from the redacted statistics of real TCS samples, not from their text. 18 scam families, 12 legit families (including "hard legit" messages that look scary), 6 ambiguous families, and 15 rendered screenshots.

| Split | n | Content |
|---|---:|---|
| `train` | 190 | first wave of each known family; rules, prompt and thresholds tuned here only |
| `dev` | 100 | later, differently worded waves of the same families |
| `heldout_unseen` | 32 | 4 whole scam families never used to write rules or prompts: e-charging card refund, QR parking payment, breakdown verification code (no link), e-vignette customs fine |

### 13.2 Metrics

Accuracy; scam recall; "scam caught or can't tell" (no scam called legit); false alarms on genuine messages; accuracy on the "can't tell" set; for the analyst loop: campaigns per family, campaign purity, alerts, later variants recognised as their type, and "automatic vs needed a human". For OCR: character error rate, links found, verdict agreement.

### 13.3 Current results

From [RESULTS.md](../prototype/eval/RESULTS.md) (online run 4 December 2026, open-weight LLM):

| Split | Mode | n | Accuracy | Scam recall | Scam caught or "can't tell" | False alarms on legit |
|---|---|---:|---:|---:|---:|---:|
| dev | offline | 100 | 98.0 % | 96.7 % | 100 % | 0.0 % |
| dev | online | 100 | 100.0 % | 100.0 % | 100 % | 0.0 % |
| heldout_unseen | offline | 32 | 75.0 %* | 75.0 %* | 100 % | n/a |
| heldout_unseen | online | 32 | 87.5 % | 87.5 % | 100 % | n/a |

Analyst loop (each split replayed as one mixed-language stream, simulated analyst):

| Split | Mode | Campaigns per scam family | Alerts | Later variants recognised | Automatic / needed a human |
|---|---|---:|---:|---:|---:|
| dev | offline | 2.8 | 14 | 4 / 5 | 86 / 14 |
| dev | online | 1.6 | 19 | 9 / 10 | 81 / 19 |
| heldout_unseen | offline | 4.3 | 9 | 5 / 16 | 23 / 9 |
| heldout_unseen | online | 1.3 | 4 | 19 / 19 | 28 / 4 |

Screenshots ([OCR-RESULTS.md](../prototype/eval/OCR-RESULTS.md)): median body character error 0.0 % (vision model) and 0.9 % (on-device), all visible links found, no scam screenshot called legit; verdict matches the expected one on 11 of 15 (13 of 15 when the same message is pasted as text).

### 13.4 Honesty notes

- **Held-out contamination.** \* The offline verification-code rule was strengthened after a live demo missed a held-out message. The new patterns were written from first principles and tested on new hand-written examples, but the change was triggered by a held-out miss, so that family's offline score (3/8 → 7/8) is no longer a clean measurement. Before the change, the held-out offline accuracy was 62.5 %. The other three held-out families are unaffected.
- Synthetic data is cleaner and more regular than real scams. These numbers test the pipeline; they are not a claim about real-world accuracy. Accuracy on real TCS samples must be measured separately, redacted, outside this repo.
- The QR family stays hard: its link is inside an image that we deliberately never decode.
- Online grouping merges neighbouring families that mean almost the same thing (fake TCS renewal vs fake ETI cover; fake Meta verification vs fake bank lock), so a type created from such a campaign also catches the neighbour.
- Online results depend on the model and endpoint configured; LLM answers are cached for reproducibility.

---

## 14. Limitations and future work

| Area | Prototype today | Production path for TCS |
|---|---|---|
| Entry point | Web page; paste or upload | Native iOS / Android app with a **Share target** ("Share → TCS Scam Check"), or integration into the TCS app |
| Link sandbox | Interface only, not connected | TCS-run sandbox (internal environment) or a licensed commercial one behind `LinkReputationProvider`; private scans, "pending" state, quotas |
| LLM | Apertus 8B in our own Hugging Face ZeroGPU Space (any compatible open-weight endpoint works) | **Apertus** self-hosted by TCS or hosted in Switzerland, with masking before the model |
| Store | One JSON file; semantic profiles in memory only (after a restart, older reports fall back to text similarity) | Persistent database with retention rules and persisted embeddings |
| Analyst | No login locally; one shared analyst password (HTTP Basic) on the hosted demo; alerts only inside the console | Analyst authentication, roles, an **audit log** of every type and certification, notifications outside the console, a second reviewer for poisoning resistance |
| Share switch | Gates processing: unshared reports get a verdict but are not stored, grouped, counted or shown to analysts | Consent wording and retention in the nFADP notice; an "I changed my mind, share it" action on the verdict card |
| Calls and voice | Out of scope | Call / voicemail transcripts as a new input channel |
| Learning | Types learn only from analyst decisions (type from a campaign, certification) | **Feedback from certified verdicts**: re-tune thresholds and rules from analyst decisions; certificates looping back to the app, as the TCS expert suggested |
| Grouping | Near-synonym families can merge online | **Near-synonym grouping fix**: stricter semantic threshold or a pretext-level check before merging; analyst split / merge of campaigns |
| UI language | English | DE / FR / IT member UI and reasons |
| Threat intel | None (the expert reports no usable free API) | Exchange with national reporting bodies if an interface becomes available |
| Evaluation | Synthetic only | Redacted evaluation on real TCS samples; agreed false-alarm target |

---

## 15. Glossary

| Term | Meaning |
|---|---|
| Alert | Notice to the analyst that a campaign needs a decision (`new_type` or `burst`) |
| Burst | An untyped campaign that reached 3 non-legit reports |
| Campaign | A group of reports that look like variants of one scam wave |
| "Can't tell" | Verdict `uncertain`: the engine has no grounds to call it a scam or legitimate |
| Certify | Analyst decision on a campaign: scam or safe |
| Defang | Rewrite a link so it cannot be clicked or resolved (`hxxps://x[.]invalid`) |
| Early-warning feed | List of new types and certified campaigns shown to all members |
| Fingerprint | The LLM's English one-liner for a message: *impersonated sender \| pretext \| requested action* |
| Held-out (unseen) family | A scam family never used to build rules or prompts; tests reaction to new attacks |
| Known type / scam type | A scam pattern described once by an analyst (name, signals, keywords, warning, examples) |
| `LinkReputationProvider` | Interface the server uses to send links to a URL sandbox |
| nFADP | Swiss Federal Act on Data Protection (revised, in force since 2023) |
| Offline / online mode | Rules only / rules plus the LLM wording check (and optionally embeddings and a vision model) |
| OCR | Reading text from a screenshot |
| Sandbox | An isolated environment that opens a link safely and reports what it does |
| Signal | One observed fact about a message, with a weight and a plain-language reason |
| Verified official sender | Official domain with passing authentication, or an official number, sender id or handle |

---

## 16. Where the code and the plan differ

| Topic | PLAN.md says | Code on `main` does | This spec documents |
|---|---|---|---|
| Link sandbox | Prototype uses a free sandbox service with private scans and a "pending" state | Interface and engine hook only; default provider is off; `LINK_SANDBOX` in `.env.example` is not read | The design, plus status "interface present, provider connection pending" (section 9.3) |
| Share switch | Explicit "share with TCS" switch | Honoured: switch off = verdict for the member only, nothing stored or grouped; page default on; API: only an explicit `false` opts out | Implemented (PS-2) |
| SMS | "SMS / calls out of scope" | `sms` channel, SMS sender ids and number checks exist; SMS is pasted or sent as a screenshot | SMS treated as text, in scope; calls out of scope |
| `wording_engine` | — | `types.ts` comment says `llm:<model>`, but the code writes `llm+offline-rules` and never names the model | The code's behaviour |
| `LLM_TIMEOUT_MS` | — | Code default 15 000 ms; `.env.example` shows 8000, prototype README example 20000 | The code default |
| `/` route | — | Serves the engine dev page until a `public/index.html` exists; the analyst console's "Member page" link opens `/member.html` | Member page is `/member.html` (making `/` serve it is a proposed change) |
| Endpoints | Six REST endpoints | Those six plus health, report list, campaigns, insight, signals, stats, simulator and demo reset | All of them (section 7) |
