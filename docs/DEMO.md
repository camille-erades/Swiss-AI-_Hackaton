# Live demo script (3 minutes) — TCS scam check

For Serge (presenter) and one helper at the laptop (the "operator", who also plays the
TCS analyst). Everything below works **offline** (no LLM key, no internet). Times are
from the start of the demo slot.

## What the jury should take away

1. A scam the system has **never seen** arrives. It is flagged with plain reasons, or the
   system honestly says **"can't tell"**. Genuine TCS messages in the same stream stay green.
2. Scammers send a **wave of variants** (other wording, senders, languages). Similar
   reports are grouped into a **campaign**, and the TCS analyst gets a **new-type alert**.
3. The analyst adds the type once (name, signals, keywords in DE/FR/IT/EN, warning text).
4. The **next variant is recognised instantly**, and members get an **early warning**.
5. A live counter: **handled automatically vs needed a human**.

## Setup (before the slot, ~5 min)

```sh
cd prototype
node src/server.ts                       # http://localhost:3000
```

Open three browser tabs, left to right:

| Tab | URL | Who looks at it |
|---|---|---|
| Member page | `http://localhost:3000/` | jury (member's view) |
| Analyst console | Clement's console (planned at `/analyst.html`; until it exists use `/dev.html`) | operator |
| Demo control | `http://localhost:3000/demo-control.html` | operator |

In Demo control: scenario **"Breakdown follow-up asking for the SMS code"**, mode
**Offline**, variants **5**, languages `de,fr,it,en`, interval **1500 ms**. Click
**Reset demo** (clears reports, campaigns, alerts, types and the counter).

> No demo-control page yet (its PR not merged)? Use the CLI instead, see "Backup plan".

## The 3 minutes

| Time | Operator clicks | Serge says (suggestion) | Expected screen |
|---|---|---|---|
| 0:00–0:20 | nothing | "Scammers change their messages every day. A rule list is always one step behind. Here is a scam our system has never seen: it was kept out of everything we built." | Demo control, counter 0 / 0 / 0 |
| 0:20–0:45 | **Launch unseen attack** | "A member forwards a WhatsApp: 'TCS breakdown service — to close your case, send us the 6-digit code we just sent you by SMS.'" | Row 1: **Can't tell** (≈55 %). Reason: the number is not an official TCS number. Counter 1 report · 0 automatic · **1 needed a human**. |
| 0:45–1:05 | (point at the row) | "It does not pretend to know. It says *can't tell* and why — and because this pattern matches nothing known, the TCS analyst is alerted." | Analyst console: **new-type alert**. |
| 1:05–1:35 | **Send wave** | "Now the campaign starts: variants in French, Italian, English, German, from other numbers. In between, two genuine TCS messages — a real roadside follow-up and a patrol SMS." | 7 rows appear over ~10 s. FR and IT variants: **Scam** (reason: asks you to send a code received by SMS). EN/DE: **Can't tell**. The two genuine TCS messages: **Legit** (green). Counter ≈ 8 · 4 · 4. |
| 1:35–2:10 | In the analyst console open the alert; **add type**: name, keywords and warning text are shown in Demo control under "Suggested type for the analyst" (copy them) | "The analyst looks at the campaign once and adds the type: a name, keywords in four languages, and the warning members will see. That takes a minute, once." | Alert resolved. Feed item "New scam type: Fake TCS breakdown follow-up asking for the SMS code". |
| 2:10–2:35 | **Send next variant** | "The next variant arrives — in French, from a UK number. Recognised instantly, no human needed." | New row: **Scam 99 % · Fake TCS breakdown follow-up asking for the SMS code**, handled **automatically**, with the analyst's warning. Counter 9 · **5 automatic** · 4 needed a human. |
| 2:35–3:00 | point at the counter and the member page | "Every new type costs one human decision; everything after that is automatic. And every member who reported it gets the warning." | Member page / feed shows the early warning. |

**Jury-typed variant (if the jury wants to try):** open "Jury message (typed live)" in
Demo control, paste their text, **Send as unseen attack**, then **Send wave** (variants of
their text: other names and amounts, an invisible character) and continue as above.

## Rehearsal checklist

- [ ] `node --version` ≥ 23.6 on the demo laptop; `cd prototype && node --test "test/**/*.test.ts"` passes.
- [ ] Server started from a clean state (**Reset demo**, or stop the server and delete `prototype/var/store.json`).
- [ ] All three tabs open and zoomed so the back row can read them; notifications off.
- [ ] Dry run with the CLI: `node scripts/demo.ts --scenario unseen-sms-code` ends with
      `recognised as the new type: 1/1` and `genuine messages flagged as scam: 0`.
- [ ] One full click-through with the real analyst console (Clement) — the type form must
      accept the keywords list and be linked to the alerted campaign.
- [ ] Decide offline vs online (see below). Default: **offline** — deterministic, same every time.
- [ ] Wi-Fi not needed for offline mode. If online mode: LLM env file outside the repo, `GET /api/health` shows `"llm": "online"`.
- [ ] Reset again right before the slot.
- [ ] Backup video recorded (below) and on the presenting laptop, not only in the cloud.

## Scenarios

| Scenario | Unseen family | What happens with the current rules (offline) |
|---|---|---|
| `unseen-sms-code` (**main**) | breakdown-verification-code | First message "can't tell" → new-type alert. FR/IT variants flagged by the general SMS-code rule, EN/DE "can't tell". After the analyst step the next variant is recognised as the type. |
| `unseen-qr-parking` | qr-parking-payment | Mostly "can't tell" (the link is hidden in the QR image) → several alerts. After the analyst step the next variant is recognised. Strongest demo of the **analyst loop**. |
| `unseen-echarging-refund` | echarging-card-refund | All variants flagged **scam** with reasons (refund + card request + link). German variants group into one campaign → **burst** alert. Good "flagged with reasons" demo. |
| `unseen-vignette-fine` | vignette-bazg-fine | Like e-Charging: flagged scam, burst alert, type recognised. |
| `jury-typed` | the jury's own text | Variants are mutations of the typed text (no language switch offline); all land in one campaign → burst alert. |

## Backup plan

1. **Demo-control page fails** → run the CLI in a terminal (big font). It does the whole
   story, including the analyst step, and prints the counter after each step:
   ```sh
   cd prototype
   node scripts/demo.ts --scenario unseen-sms-code --pause     # Enter between steps
   echo "<jury text>" | node scripts/demo.ts --scenario jury-typed --pause
   ```
   Options: `--base http://localhost:3000`, `--variants 5`, `--languages de,fr,it,en`,
   `--interval-ms 800`, `--seed 2` (other variant order), `--no-reset`, `--no-analyst`
   (leave the analyst step to the console), `--json` (summary line).
2. **Online mode (LLM) slow or failing** → nothing to do: generation falls back to the
   offline replay automatically (Demo control shows the reason next to the attack name).
   Or switch the Mode selector to **Offline**.
3. **Laptop / server fails** → play the pre-recorded run: a screen recording of the three
   tabs during one full rehearsal, plus the CLI transcript
   (`node scripts/demo.ts --scenario unseen-sms-code | tee demo-run.txt`).
4. **The analyst console form misbehaves** → skip the console and run the whole story with
   the CLI (point 1): its step 4 adds the suggested type to the alerted campaign through
   `POST /api/types`, exactly what the console does.

## Online mode (optional, "generated live")

Start the server with the LLM env file kept **outside the repo**
(`node --env-file=/path/outside/repo/llm.env src/server.ts`), choose Mode **Online** and
type a kind of scam (e.g. "TCS breakdown follow-up asking for the SMS code"). The model
writes a new scam plus variants in DE/FR/IT/EN and a suggested type. Safety guards:
every link and e-mail domain is forced to `.invalid` / `.example` / `.test`, phone numbers
to fiction ranges (`+41 79 000 00 xx`, `+44 7700 900xxx`), and the output is validated as
JSON; anything unusable → offline replay. Generation takes several seconds — say a
sentence while it runs. Results vary between runs: rehearse offline, use online only if
it worked in the last rehearsal.

## Honest notes (for Q&A)

- **"Unseen" means unseen by the rule designers.** The four held-out families were never
  used to build or tune the rules. Some of them are still caught by *general* rules: the
  engine has a generic "asks you to send back an SMS code" rule, which is why the FR/IT
  SMS-code variants are flagged scam even before the analyst acts. The German wording of
  the first message does not trigger it (→ "can't tell"), which is the honest answer.
- **QR parking lure depends on the analyst loop.** The payment link is inside the QR
  image; from the text alone the engine mostly says "can't tell" (1 of 8 flagged in the
  offline evaluation). The loop (alert → type → recognised) is what handles it.
- **Grouping across languages:** the default campaign grouping compares words, so a wave
  that switches language forms one campaign per language (you will see several alerts).
  Multilingual grouping is being worked on (workstream C). The analyst's keywords in four
  languages are why the next variant in another language is still recognised.
- **Counter semantics:** a report counts as "needed a human" when the engine said "can't
  tell" or its campaign had an open alert. It is not rewritten after the analyst acts, so
  the counter shows the real cost of the first wave.
- **No false alarms in the demo stream:** the genuine TCS roadside follow-up and patrol
  SMS stay "legit". The analyst keywords of all four scenarios were checked against every
  genuine and ambiguous message of the synthetic set: no wrong type matches
  (`test/simulator.test.ts`).
- **Data:** all messages are synthetic; held-out links point to invented domains. Never
  open them. Generated (online) links always end in `.invalid` / `.example` / `.test`.
- **Reset** (`POST /api/demo/reset`) is a demo control: it is off when
  `NODE_ENV=production` (or `DEMO_CONTROLS=off`).

## API used by the demo

| Method | Path | Body |
|---|---|---|
| POST | `/api/simulate` | `{mode: "offline"\|"online", scenario \| family \| prompt \| text, phase: "first"\|"wave"\|"next"\|"all", variants, languages, interval_ms, legit, seed, wait}` — `first`/`next` answer with the verdict; a `wave` runs in the background |
| GET | `/api/simulate/status` | plan (label, suggested type, safety rewrites, fallback reason), messages sent with verdicts, counter |
| POST | `/api/demo/reset` | clears the store and the simulator |
| POST | `/api/types` | the analyst step: `{name, signals, keywords, warning_text, campaign_id}` |
| GET | `/api/feed` | early-warning feed + counter |
