# TCS Scam Check — collective digital defence (prototype)

**Members check a suspicious message in seconds; TCS only steps in when a new type of scam appears.**

Swiss {ai} Weeks Lausanne Hackathon 2026 · TCS challenge "Building Switzerland's Collective Digital Defense"

Team: Camille · Clement · Marcin · Serge

## The problem

Scams reach people by email, WhatsApp, SMS and social media. TCS members (1.6 million of them) need a quick way to check a suspicious message. Today TCS has no reporting channel for this (per the TCS expert), so every report, warning and lesson is lost.

## How it works

1. A member shares a message, email or screenshot (on a phone: Share, then "TCS Scam Check").
2. Automatic checks run: sender checks, link checks (links are never opened; the checks look at the link text only), offline wording rules, an optional wording check by Apertus (the Swiss open LLM), and screenshot reading.
3. The member gets a verdict: **likely scam**, **looks legitimate** or **can't tell**, with reasons in plain language. A message that asks for a code, card details, a password, a fee or personal data is never called legitimate, whoever the sender claims to be.
4. Reports are grouped into campaigns (DE/FR/IT/EN). Grouping across languages needs the multilingual embedding model (laptop demo); without it, campaigns form per language.
5. A TCS analyst at the top of the chain is alerted only when a **new type** of scam appears, and adds the type once.
6. The loop closes: reporters see "Confirmed by TCS", members get an early warning, and future variants are recognised automatically.

```mermaid
flowchart LR
    A[Member shares message,<br/>email or screenshot] --> B[Automatic checks:<br/>sender, links, wording, screenshot]
    B --> C{Verdict}
    C --> D[Likely scam]
    C --> E[Looks legitimate]
    C --> F[Can't tell]
    D --> G[Campaign grouping]
    F --> G
    G --> H{New type<br/>of scam?}
    H -- yes --> I[TCS analyst alerted,<br/>adds the type once]
    H -- no --> J[Recognised automatically]
    I --> K[Reporters: Confirmed by TCS<br/>Members: early warning]
    I --> J
```

## What makes it different

- **Reacts to unseen attacks.** New scam types are caught by wording and behaviour signals, not only by lists of known scams.
- **A human only for new types.** Everything else is automatic, so it scales to 1.6 million members.
- **Explains uncertainty instead of guessing.** "Can't tell" is a valid answer, with reasons.
- **Calls too (TCS Call Guard, simulated).** An announced AI listener warns the member during a fake-police call (synthetic voices, transcript replayed from the script) and the reported call joins the same campaign loop; design, privacy and legal notes in [docs/SPEC.md §17](docs/SPEC.md#17-call-guard-phone-calls).
- **An agent for the unclear cases.** A bounded investigator agent handles the unclear cases, with a visible trace (`INVESTIGATOR=on`).
- **Privacy by design.** We don't ask who the reporter is: no account, no cookie, no IP log. Sharing is an explicit switch; with it off, nothing is stored. Personal details in a message (names, IBAN, phone, address, plate, member number) are masked before it is stored or sent to a model, and shared reports are deleted after 30 days (`RETENTION_DAYS`). Links are never opened.

## Try it

Live demo: https://addiscentis-tcs-scam-check.hf.space/member.html (AI check with Apertus on top of the offline rules; no screenshot reading and no cross-language grouping there; see [docs/DEMO.md](docs/DEMO.md))

Requirements: Node 24. No install, no dependencies.

```sh
cd prototype
node src/server.ts
```

Then open:

- http://localhost:3000/member.html (member)
- http://localhost:3000/analyst.html (TCS analyst)
- http://localhost:3000/demo-control.html (demo controls)

It runs fully offline (rules only). For the optional AI wording check, start the server with one or more `--env-file` files kept outside the repo (see [prototype/README.md](prototype/README.md)).

Tests: `node --test "test/**/*.test.ts"` (from `prototype/`).

## Results so far

Synthetic messages in four languages (details: [prototype/eval/RESULTS.md](prototype/eval/RESULTS.md)). "Held-out" means 4 scam families that were never seen while building the rules or the prompt.

| Test set | Mode | Messages | Accuracy | False alarms on genuine messages |
|---|---|---:|---:|---:|
| New waves of known scams (dev) | offline rules | 100 | 98.0 % | 0.0 % |
| New waves of known scams (dev) | with LLM | 100 | 100.0 % | 0.0 % |
| Unseen attack types (held-out) | offline rules | 32 | 75.0 % | n/a (scams only) |
| Unseen attack types (held-out) | with LLM | 32 | 87.5 % | n/a (scams only) |

Every held-out scam was either caught or marked "can't tell". One held-out family was later helped by a rule fix, so its offline score is no longer a clean measurement (see RESULTS.md).

Screenshot reading (15 synthetic screenshots, [prototype/eval/OCR-RESULTS.md](prototype/eval/OCR-RESULTS.md)): the message text is read almost perfectly (median character error 0.0 %), all visible links are found, and no scam screenshot was called legitimate. The verdict matches the expected one on 11 of 15 (13 of 15 when the same message is pasted as text).

On the 50 real phishing e-mails TCS provided (offline rules only, run on an isolated runner, counts only — [details](prototype/eval/RESULTS.md#real-tcs-samples-counts-only)): 32 flagged as scam, 18 "can't tell" (sent to an analyst), 0 missed.

All other test data is synthetic, inspired by statistics of real TCS samples. Real samples are never stored in this repository.

## Repo map

- `prototype/`: the app
  - `src/`: server and detection engine
  - `public/`: screens (member, analyst, demo controls)
  - `test/`: automated tests
  - `eval/`: evaluation scripts and results
  - `data/synthetic/`: synthetic messages and screenshots
- `docs/`: [PLAN.md](docs/PLAN.md), [DEMO.md](docs/DEMO.md), [synthetic-data.md](docs/synthetic-data.md)
  - [SPEC.md](docs/SPEC.md): project specification (scope, roles, requirements, architecture, API, detection logic)
  - [PITCH.md](docs/PITCH.md): 3-minute pitch outline and Q&A cheat sheet; slide pictures in `slides/assets/`
  - [Architecture and Call Guard explainer](docs/ARCHITECTURE.md)
- `slides/`: slides from the TCS expert session

## Status and limits

- This is a prototype built during the hackathon, not a production system.
- Link sandbox: interface only. No sandbox is connected in the prototype; in production TCS runs its own or licenses one.
- LLM: Apertus (`swiss-ai/Apertus-8B-Instruct-2509`) running in our own Hugging Face ZeroGPU Space ([prototype/apertus-space/](prototype/apertus-space/)). On the laptop demo it runs hybrid with a multilingual embedding model for cross-language grouping; the hosted demo uses Apertus without cross-language grouping. Without any model, the offline rules answer on their own.
- Almost all results are on synthetic messages; they test the pipeline, not real-world accuracy. The one real-data check (50 real phishing e-mails, counts only) has no genuine messages, so it measures detection, not false alarms.

## Notes from the TCS expert session

Which channel hurts members most: SMS, WhatsApp, email, calls?
Mail (phishing) and whatsapp

Is Share-to-app acceptable UX?
yes, will need explanation but is accessible

Does TCS already have a reporting address, number or app to plug into?
no, this project could take this functionality

Which scam-URL or threat-intel sources are usable (NCSC/BACS, Swiss phishing lists)?
there is multiple platforms to check this kind of things but none has free api (or any api at all) so we cant forward to them in this process

How to inspect a live link safely, without exposing the user?
we could use a internal environement or have someone in certain layers check it by hand

What can be shared: hashed URL or number, sender domain, wording?
we can share everything we want because consent would be implied in a security service like this

Who validates reports to avoid poisoning and false alarms?
same as before, we could have a person in certain layers for problems that requires advising or can certify readings from the app

What false-positive rate is acceptable?
we dont have statistics yet. (false positives are low in fishing and high in cybersecurity)

When unsure, show a score, "can't tell", or refer to TCS?
the person in the advising layer could be in charge of that too. we can loop back certificates to the app to apply solutions afterward.

What would convince TCS this is reliable?
they dont have any solution so this would be the standard. would need to work on sampled phishing examples from tcs. the mockup is also the only thing showing how easy it could be to use

What do you want to see in the demo?
the usability path is the most important. as long as the concept is clear and the user-path to realise it is too, it should be good. we will need to describe from a mockup how it works (visualising the process makes the effect easy to understand)