# Live demo script (3 minutes) — TCS scam check

Pitch slides (outline, slide pictures, Q&A cheat sheet): [PITCH.md](PITCH.md).

For Serge (presenter) and one helper at the laptop (the "operator", who also plays the TCS
analyst). Rehearsed end to end on 4 Dec 2026 (online and offline); the screenshots in
[`prototype/docs/rehearsal/`](../prototype/docs/rehearsal/) are from that run and double as a
visual backup.

## Hosted demo (backup / jury link)

Hosted demo (backup / jury link): https://addiscentis-tcs-scam-check.hf.space/member.html — AI check on, with Apertus (the Swiss open LLM, swiss-ai/Apertus-8B-Instruct-2509) running in our own Hugging Face ZeroGPU Space, on top of the offline rules. The first check after a pause can take up to a minute while Apertus wakes up; after that a check takes about 3–9 s. If the AI step fails, the rules still answer. No screenshot reading and no cross-language grouping on the public demo. The analyst console (/analyst.html) asks for the analyst password (any user name; ask Marcin). Demo controls are disabled there; checks are limited to 20 per minute per visitor. Data is synthetic, kept in memory and cleared when the Space restarts.

![QR code for the hosted demo](qr-hosted-demo.png)

The live 3-minute demo still runs on the laptop.

## What the jury should take away

1. A scam the system has **never seen** arrives. It is flagged with plain reasons (or, when
   the evidence is thin, the system honestly says **"can't tell"**).
2. Scammers send a **wave of variants** in other languages. They are grouped into **one
   campaign**, and only then is the TCS analyst alerted: the analyst sits at the top of the
   chain and only sees **new types**.
3. The analyst adds the type once (name, signals, keywords in DE/FR/IT/EN, warning text).
4. The member gets **"Confirmed by TCS"**, all members get an **early warning**, and the
   **next variant is recognised automatically**.
5. A genuine TCS message stays green: **no false alarm**.
6. A live counter: **handled automatically vs needed a human**.

## Setup (before the slot, ~5 min)

```sh
cd prototype
node --version                 # needs Node >= 23.6 (24 recommended); no npm install needed
node --test "test/**/*.test.ts"   # all tests pass
# Online (AI check on): one or more env files kept OUTSIDE the repo
node --env-file=/path/outside/repo/secrets.env --env-file=/path/outside/repo/llm.env src/server.ts
# Offline backup (rules only, no network): no env file
node src/server.ts
```

For the demo, turn the investigator agent on: put `INVESTIGATOR=on` in the llm env file (or a
third `--env-file`). "Can't tell" cards then show a collapsible "How we checked" step trace
(docs/SPEC.md §8.8). Default is off.

`http://localhost:3000/api/health` must show `"llm": "online"` for the online run (and
`"ocr": "vision-model"` for the screenshot). Never show the env files or the terminal with
the start command on the projector.

Open three browser windows (zoom 125 % or more so the back row can read):

| Window | URL | Who looks at it |
|---|---|---|
| Member page | `http://localhost:3000/member.html` | jury (projector). Note: `/` is still the engine dev page. |
| Analyst console | `http://localhost:3000/analyst.html` | operator, shown on the projector at 1:00 |
| Demo control | `http://localhost:3000/demo-control.html` | operator only |

Demo control settings: Scenario **"Breakdown follow-up asking for the SMS code"**, Mode
**"Offline (replay unseen families)"** (this Mode only says where the attack messages come
from: the held-out set. The AI check is still on when the server runs online), Variants **5**,
Languages `de,fr,it,en`, Interval **500** ms. Click **Reset demo** and confirm, then reload the
member page.

Have this text ready to paste (it is the first message of the held-out family, never used to
build the rules):

> Guten Tag Urs, hier ist der TCS Pannendienst zu Ihrer Panne gestern mit VD 732921. Um den Fall abzuschliessen, haben wir Ihnen soeben einen 6-stelligen Bestätigungscode per SMS geschickt. Bitte senden Sie uns diesen Code hier zurück. Danke!

Sender: `+41 79 000 00 20`, channel WhatsApp.

## The 3 minutes (online, as rehearsed)

Timings are measured on the rehearsal laptop with the AI check on. Offline, every step
answers in under 1 s (the wave then takes interval × 7).

| Time | Who clicks what | Serge says (suggestion) | Expected screen (measured) |
|---|---|---|---|
| 0:00–0:15 | — | "Scammers change their messages every day; a rule list is always one step behind. Here is a scam family we held out while building the rules. To be honest: after an early demo missed its German wording, we strengthened our generic SMS-code rule." | Member page, empty. Pill "Connected · AI check: on". |
| 0:15–0:40 | Member page: paste the text, sender, WhatsApp → **Check message** (≈ 4 s) | "A member forwards this WhatsApp: the TCS breakdown service wants the 6-digit code from an SMS." | **Likely scam, 76 %**. Why: asks you to send back an SMS code; the number is not an official TCS number; the language model sees verification-code theft. ([01](../prototype/docs/rehearsal/01-member-unseen.png)) |
| 0:40–1:05 | Demo control: **Send wave** (≈ 25 s for 7 messages) | "Now the campaign starts: the same trick in French, Italian, English, German, from other numbers. In between, two genuine TCS messages." | Rows appear one by one: 5 variants **Scam**, the roadside satisfaction survey and the patrol SMS **Legit** (green). ([02](../prototype/docs/rehearsal/02-control-wave.png)) |
| 1:05–1:20 | Switch to the analyst console | "Only now is the TCS analyst involved: one **burst alert**, one campaign, four languages. Not five tickets — one." | Alerts 1: **Burst, 5 reports, DE ×2 · FR · IT · EN**. Counter 8 · 5 automatic · 3 needed a human. ([03](../prototype/docs/rehearsal/03-analyst-alert.png)) |
| 1:20–1:45 | Click the alert → scroll to "Add new scam type" → **Use the suggestion from Demo control** → **Add new scam type** | "The analyst names the type, keeps the signals, adds keywords in four languages and the warning members will read. One decision." | Form filled: keywords DE `Bestätigungscode, Code hier zurück…`, FR `code à 6 chiffres…`, IT, EN. After the click: badge **Confirmed scam**, "Known scam types 1", early warning in the right column. ([04](../prototype/docs/rehearsal/04-analyst-add-type.png)) |
| 1:45–2:00 | Switch to the member page (nothing to click) | "The member who reported it is told within seconds — and every member gets the warning." | Red banner **"Confirmed by TCS: Fake TCS breakdown follow-up asking for the SMS code"** + "4 other members reported this too"; feed "New scam type…" (appears within ~5 s). ([05](../prototype/docs/rehearsal/05-member-confirmed.png)) |
| 2:00–2:20 | Demo control: **Send next variant** (≈ 4 s) | "Next day, next variant, in French. No human needed." | Row 9: **Scam · Fake TCS breakdown follow-up asking for the SMS code**, handled **automatic**. Counter **9 · 6 automatic · 3 needed a human**. ([06](../prototype/docs/rehearsal/06-control-next.png)) |
| 2:20–2:40 | Member page: **Check another message**, paste `TCS: Ihr Patrouilleur ist unterwegs. Voraussichtliche Ankunft in ca. 20 Min. Fall CH-895767. Bitte bleiben Sie an einem sicheren Ort.`, sender `TCS`, SMS → Check | "And a genuine TCS SMS? No false alarm." | **No warning signs found, 95 %** (official sender "TCS"; wording normal). ([07](../prototype/docs/rehearsal/07-member-genuine.png)) |
| 2:40–3:00 | point at the counter | "Every new type costs one human decision. Everything after that is automatic — and every member is warned." | Analyst console counter, Demo control rows. |

**Short extras if there is time or a question** (all rehearsed online):

- **"Can't tell"** — paste `Hallo, hier ist Ihr TCS Team. Bitte rufen Sie uns kurz zurueck, es geht um Ihre Mitgliedschaft. Danke.`, sender `+1 202 555 0147`, SMS → **Can't tell yet** ("We'll let you know if TCS confirms it"): not an official number; foreign number (+1); too little content to judge (≈ 3 s). ([08](../prototype/docs/rehearsal/08-member-cant-tell.png))
- **"Let me type TCS as the sender"** — paste the opening scam (the SMS-code message) with sender `TCS`, SMS → **never "No warning signs found"**: a message that asks for a code, card, password, fee or personal data is at most "can't tell", whatever the sender says (since 4 Dec 2026, `decide()` in `engine/index.ts`). Say: "A typed sender is a stand-in; with Share-to-app or a forwarded e-mail the sender comes from the message itself."
- **Screenshot** — Member page → Screenshot tab → `prototype/data/synthetic/screenshots/shot-14-whatsapp-breakdown-verification-code.png` → Check screenshot (≈ 9 s). After the analyst step it shows **"Scam — confirmed by TCS"** with the type. Before it (or with `shot-08-sms-parking-fine.png`): **Likely scam** with reasons read from the picture. ([09](../prototype/docs/rehearsal/09-member-screenshot.png))
- **Jury-typed message** — Demo control → "Jury message (typed live)" → paste → **Send as unseen attack**, then **Send wave**. Mode Offline: instant, variants change names/numbers and add an invisible character (no language switch); all land in one campaign → burst alert. Mode Online: the model writes DE/FR/IT/EN variants, **≈ 30 s** to generate (fill the time with a sentence); the jury's text is sent first as typed.
- **New scam invented live** (Mode Online, "Kind of scam" field) — ≈ 30 s to generate, then the same loop. Links are forced to `.invalid`/`.example`/`.test`. Results vary between runs; use only if the last rehearsal worked.

**Analyst console tip:** in offline mode the console's own name suggestion is weak (it
takes the first words of the message); always use **"Use the suggestion from Demo control"**.
Adding a type resolves only that campaign's alerts; other open alerts stay.

## Reset (between runs, and right before the slot)

1. Demo control → **Reset demo** → confirm. This clears reports, campaigns, alerts, types,
   the feed and the counter (it is off when `NODE_ENV=production`).
2. Reload the member page. Its saved report ids are dropped automatically after a reset.
   The analyst console refreshes on its own.
3. Hard reset: stop the server and delete `prototype/var/store.json`.

The AI answers are cached in memory, so a second run of the same scenario is faster
(≈ 0.5 s per message); a server restart clears the cache.

## Backup plan

1. **AI endpoint slow, out of credit or no network → offline** (restart with
   `node src/server.ts`). The pill then says "Connected · AI check: off". The story still works,
   with these differences (rehearsed):
   - First message: **Likely scam, 68 %** (SMS-code rule + unofficial number).
   - The wave does **not** become one campaign: without the multilingual model, each language
     forms its own campaign. There is **no alert**: every variant is flagged scam on its own, and
     the lone German "Kundenbewertung" variant (can't tell) is only watched. Open the biggest
     campaign (DE ×2) and add the type there (Use the suggestion from Demo control). The French
     next variant is still recognised automatically (thanks to the keywords in four languages).
     Counter 9 · 9 · 0. For an alert offline, use the e-Charging scenario below.
   - Say: "Offline, grouping across languages is weaker; that's what the AI layer adds."
   - Alternative offline scenario with a burst alert: **"e-Charging card refund"** (all
     variants flagged scam with reasons; the German variants group → burst alert → type →
     next French variant recognised; counter 9 · 8 · 1).
2. **Demo-control page fails** → CLI in a terminal (big font). It runs the whole story,
   including the analyst step, and prints the counter after each step:
   ```sh
   cd prototype
   node scripts/demo.ts --scenario unseen-sms-code --pause        # Enter between steps
   echo "<jury text>" | node scripts/demo.ts --scenario jury-typed --pause
   ```
   Options: `--base http://localhost:3000`, `--variants 5`, `--languages de,fr,it,en`,
   `--interval-ms 800`, `--seed 2`, `--no-reset`, `--no-analyst`, `--json`.
3. **Analyst form misbehaves** → `node scripts/demo.ts --scenario unseen-sms-code --no-reset`
   adds the suggested type through `POST /api/types`, exactly what the console does.
4. **Laptop / server fails** → show the rehearsal screenshots in
   [`prototype/docs/rehearsal/`](../prototype/docs/rehearsal/) in order 01 → 07.

## Rehearsal log (4 Dec 2026)

Online (AI check and multilingual grouping on, screenshot reading on):

| Scenario | First message | Wave (5 variants + 2 genuine) | Alert | After the analyst step |
|---|---|---|---|---|
| `unseen-sms-code` (**main**) | scam 76 % | all scam, genuine legit; 5 of 6 attack messages in one campaign (the "Kundenbewertung" pretext forms its own) | 1 burst alert (DE ×2, FR, IT, EN) | next FR variant recognised, automatic |
| `unseen-qr-parking` | scam | mix of scam and **can't tell** (link hidden in the QR image); all 6 in one campaign | 1 burst alert | next variant recognised (94 %) |
| `unseen-echarging-refund` | scam 99 % | all scam; all 6 in one campaign | 1 burst alert | next variant recognised |
| `unseen-vignette-fine` | scam 96 % | all scam; 2 campaigns (4 + 2) | 1 burst alert | next variant recognised |
| jury-typed (online) | the typed text, scam | DE/FR/IT/EN variants, one campaign | 1 burst alert | not run online (offline: next variant recognised) |
| new scam invented by the model | scam 96 % | 6 variants, one campaign | 1 burst alert | next variant recognised |

Genuine TCS messages in every wave: legit, 0 false alarms. Timings: message check 3–5 s
(one outlier 21 s), wave ≈ 25 s at 500 ms interval, screenshot ≈ 9 s, generating a new
campaign 28–31 s, adding a type < 1 s, member banner within ~5 s.

Offline: all four scenarios and jury-typed ran through; genuine messages legit; next variant
recognised each time. Languages form separate campaigns (see Backup plan).

Fixed during the rehearsal: foreign-number reason said "(+12)" for a +1 number; member pill
said "Online · AI check: off"; the "Confirmed by TCS" banner was lost on reload; suggested
keywords lost their accents; the analyst console linked "Member page" to the dev page;
online, the model's suggested type name was a person's name and keywords included links and
"24h"; the jury's own text was not sent in online mode; "Sending… 1 left" stayed after a wave;
"Send wave" needed "Launch unseen attack" first. Also merged: the **Share with TCS** switch is
now honoured (switch off = verdict only, nothing stored or grouped).

## Honest notes (for Q&A)

- **Synthetic data.** All messages are synthetic; held-out links point to invented domains;
  generated links always end in `.invalid` / `.example` / `.test`. No real TCS samples are in
  the repo.
- **"Unseen" means unseen by the rule designers.** The four held-out families were never used
  to build or tune the rules. They can still be caught by *general* rules. Caveat: the generic
  "send back an SMS code" rule was **strengthened after a demo missed** the German wording of
  this very family, so that family's held-out score is no longer a clean measurement (the
  other three families are unaffected). This is why the first message is now "likely scam"
  instead of "can't tell".
- **QR parking depends on the analyst loop.** The payment link is inside the QR image; from
  the text alone the engine often says "can't tell" (offline: 1 of 6 attack messages flagged).
  The loop (alert → type → recognised) is what handles it.
- **Grouping of near-synonyms.** Online, families that mean almost the same thing (fake TCS
  renewal vs fake travel-cover renewal; fake platform verification vs fake bank lock) can share
  a campaign, so a type made from it can also catch the neighbour (8 such cases on the dev
  stream in the simulated loop). The analyst sees all examples before adding a type. Offline,
  languages are not linked at all.
- **Counter semantics.** A report counts as "needed a human" when its campaign had an open alert.
  A lone "can't tell" is kept in the queue as "watching" without an alert; the analyst is alerted
  once a second similar report joins it (or at 3 reports, the burst alert). It is not rewritten after the analyst acts, so the counter
  shows the real cost of the first wave.
- **Privacy.** We don't ask who the reporter is: no account, no cookie, no IP log (a `reporter`
  field is dropped). Screenshots are read in memory and not stored. With **Share with TCS** off,
  the member gets the verdict only: nothing is stored, grouped, counted or shown to analysts.
  Personal details in the message (names, IBAN, card, phone, address, plate, member number, birth
  date) are replaced by placeholders before anything is stored or sent to a model
  (`src/privacy/mask.ts`); the sender, link domains, amounts and brands stay as evidence. Shared
  reports are deleted after `RETENTION_DAYS` (default 30). The lists of shared reports, alerts,
  campaigns and types need the analyst password on the hosted demo, and report ids are random.
  When the AI check is on, the masked text also goes to the model (our own Apertus Space), even
  with sharing off; a screenshot image goes to the screenshot reader before masking. Links are never opened by the app.
- **Link checking.** In this prototype, links are only judged by their text (shorteners, look-
  alike domains, …). The link sandbox is an interface only: no sandbox is connected in the
  prototype; in production TCS runs its own or licenses one.
- **AI model.** Apertus (`swiss-ai/Apertus-8B-Instruct-2509`) in our own Hugging Face ZeroGPU
  Space; on the laptop demo hybrid with a multilingual embedding model for cross-language
  grouping. Keys stay in env files outside the repo, are never logged and never returned.
  Without a key everything runs offline.
- **Learning.** Scam types learn only from analyst decisions (adding a type, certifying a
  campaign). A single member report never changes a type on its own.

## Q&A preparation

Prepared answers to the eight questions the review committee expects (4 Dec 2026), as true
after that evening's fixes.

1. **"Anyone can type TCS as the sender. Why trust it?"**
   "We don't for anything that asks for something: a request for a code, card, password, fee or
   personal data can never be green. A sender name alone only supports 'no warning signs found'.
   In production the sender comes from the forwarded message, not from typing."
2. **"Where is the agent?"**
   "The core is deterministic rules with a bounded LLM, by design: the model can add suspicion
   but can never reassure on its own. The autonomous part is the loop that groups reports,
   decides when a human is needed and applies the analyst's decision to later variants."
3. **"How does it perform on our real samples?"**
   Give Saturday's counts if they exist. Until then: "Our published numbers are synthetic and
   test the pipeline, not real-world accuracy. Real samples contain personal data, so we only
   report counts, never the messages."
4. **"What stops someone poisoning the system?"**
   "Nothing reaches members without an analyst decision, and types learn only from analyst
   decisions, never from a single report. Flooding only creates one alert per campaign. In the
   prototype the analyst's type definition is powerful and has no undo; a second reviewer, an
   audit log and scoped keywords are the next step."
5. **"What happens to my message, and where does it go?"**
   "No account, no cookie, no IP log. With sharing off nothing is stored. With sharing on, TCS
   keeps the message as pasted, and only analysts with the password can list it. When the AI
   check is on, the text goes to the model host; here that is Apertus in our own Space, in
   production a Swiss-hosted open model with masking first."
6. **"The TCS expert said consent is implied, share everything. Why be stricter?"**
   "We agree members expect their report to be used. Implied consent covers what a member can
   foresee, not the other people named in a message, so we designed it to work with less."
7. **"Is 'unseen' really unseen?"**
   "Four families were held out. One was later helped by a rule fix after a demo miss, and we
   say so in RESULTS.md. The other three are clean: every held-out scam was caught or marked
   'can't tell', none was called legitimate."
8. **"Why Apertus, and what does it add?"**
   "A Swiss open model that TCS can host itself, so member messages need not leave
   Switzerland. Today it is the wording check on top of the rules (dev 99 %, held-out 87.5 %,
   0 false alarms on our synthetic set, see RESULTS.md); the rules still answer if it fails."
   Claim only what is merged by 14:00.

Also be ready for "calls?" (out of scope; same loop with a transcript in) and "links?" (never
opened; string checks today; TCS's own sandbox plugs into the existing interface).

## Current evaluation numbers (synthetic set)

| split | mode | n | accuracy | scam recall | false alarms on genuine |
|---|---|---:|---:|---:|---:|
| dev (new waves of known families) | offline | 100 | 98 % | 96.7 % | 0 % |
| dev | online | 100 | 100 % | 100 % | 0 % |
| heldout_unseen (4 never-seen families) | offline | 32 | 75 %* | 75 %* (rest "can't tell", none legit) | n/a |
| heldout_unseen | online | 32 | 87.5 % | 87.5 % (rest "can't tell", none legit) | n/a |

\* 62.5 % before the SMS-code rule was strengthened (see Honest notes).

Analyst loop (each split replayed as one mixed DE/FR/IT/EN stream, simulated analyst):

| split | mode | campaigns per scam family | alerts | later variants recognised | genuine wrongly typed |
|---|---|---:|---:|---:|---:|
| dev | offline | 2.8 | 14 | 4 / 5 | 0 / 40 |
| dev | online | 1.6 | 19 | 9 / 10 | 0 / 40 |
| heldout_unseen | offline | 4.3 | 9 | 5 / 16 | — |
| heldout_unseen | online | 1.3 | 4 | 19 / 19 | — |

Screenshots (15 synthetic): text read correctly 15/15 (median character error 0 %); no
scam screenshot called "legit", no genuine screenshot called "scam".
Details: [`prototype/eval/RESULTS.md`](../prototype/eval/RESULTS.md),
[`prototype/eval/OCR-RESULTS.md`](../prototype/eval/OCR-RESULTS.md).

## Suggested changes (need a teammate's approval; not done)

- Make `/` serve the member page (today it serves the engine dev page).
- Offline name suggestion in the analyst console: use the Demo-control suggestion or the most
  frequent reason instead of the first words of the message.

## API used by the demo

| Method | Path | Body |
|---|---|---|
| POST | `/api/simulate` | `{mode: "offline"\|"online", scenario \| family \| prompt \| text, phase: "first"\|"wave"\|"next"\|"all", variants, languages, interval_ms, legit, seed, wait}` — `first`/`next` answer with the verdict; a `wave` runs in the background (and also works without a `first`) |
| GET | `/api/simulate/status` | plan (label, suggested type, safety rewrites, fallback reason), messages sent with verdicts, counter |
| POST | `/api/demo/reset` | clears the store and the simulator |
| POST | `/api/types` | the analyst step: `{name, signals, keywords, warning_text, campaign_id}` |
| GET | `/api/feed` | early-warning feed + counter |
