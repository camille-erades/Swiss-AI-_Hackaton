# Project plan — TCS scam check (Swiss {ai} Weeks Lausanne 2026)

Specification of the prototype as built: [SPEC.md](SPEC.md).

Times are Swiss local time. Fill in the `_` cells. Status values: todo / doing / done / blocked.

## 1. Goal

TCS challenge "Building Switzerland's Collective Digital Defense". A member shares a suspicious email or WhatsApp message (text or screenshot); the app gives a verdict (scam / legit / can't tell) with plain-language reasons. Reports are grouped into campaigns. When a NEW TYPE of scam is detected, a human TCS analyst is alerted and adds the type (name, signals, warning text). This loops back so later variants are recognised automatically and members get an early warning.

## 2. Demo story (must work live)

1. An unseen scam arrives (attack simulator, or typed by the jury).
2. It is flagged with reasons, or marked "can't tell".
3. A wave of variants is grouped into one campaign.
4. A new-type alert fires.
5. The analyst adds the type.
6. The next variant is recognised instantly.
7. A live counter shows "handled automatically vs needed a human".

## 3. Decisions so far

| Decision | Value |
|---|---|
| Stack | TypeScript / Node, one app |
| Layout | Code in `prototype/`, docs in `docs/` |
| Channels | Email + WhatsApp; screenshots as input; SMS / calls out of scope |
| Languages | UI in English; detection in DE / FR / IT / EN |
| Privacy | Reporter's name / number stripped; explicit "share with TCS" switch |
| Links | Links are never opened on the member's device or a teammate's laptop. The server sends them to a URL sandbox through a provider-agnostic interface (`LinkReputationProvider` in prototype/src/engine). Prototype: a free sandbox service with private scans only (free tiers exclude commercial use and are limited to a few dozen private scans a day). Production: TCS runs its own sandbox (the "internal environment" the TCS expert described) or licenses a commercial one; only the provider adapter changes, the app does not. |
| LLM | Apertus via Public AI (later) + other open-source models |
| Hosting | Laptop first; AWS only if the account is ready |
| Data | Synthetic data in `prototype/data/synthetic/`; held-out "unseen" families never used to design rules; real TCS samples never in this repo |
| Presentation & pitch | Serge |
| Deadline | Midnight Fri 4 Dec: code complete and working demo. Slides and pitch: Sat morning (Serge), ready for the 09:00 pitch briefing. Code freeze/submission Sat 5 Dec 14:00, pitch 16:15. |

## 3a. Git workflow (agreed)

- Everyone works on short-lived branches named `<name>/<topic>` (e.g. `camille/member-ui`, `clement/analyst`, `engine/link-signals`).
- Merge into `main` only via pull request; small PRs, at least every 1–2 hours; `main` must always run (`npm test` passes).
- Before opening a PR: `git fetch origin` and `git rebase origin/main`.
- Each person owns their folders; a PR touching only your own folders can be merged by you once tests pass.
- Shared files (`prototype/src/types.ts`, `package.json`, server routes, `prototype/public/` shared parts, `.env.example`): additive changes may be merged without approval if (1) they only add — new files, routes or optional fields, at most a few registration lines, nothing existing renamed, removed or changed in behaviour; (2) all tests pass; (3) the PR title starts with `[shared]` and lists the shared files changed; (4) the author posts a one-line note in the Team updates issue #12. Changes to existing behaviour or existing type shapes need one teammate's approval.
- Never force-push to `main`; never commit keys, `.env` files or real TCS samples.
- Communication: we work remotely and only on GitHub; announcements go to the Team updates issue #12; questions about a PR go in the PR.

## 4. Team & roles

| Person | Workstream | Contact on site |
|---|---|---|
| Serge | Presentation, pitch, demo script | _ |
| Camille | (open) | _ |
| Clement | (open) | _ |
| Marcin | (open; can run AI coding agents) | _ |

**Proposal (to confirm):** Camille A; Clement C + D; Marcin + AI agents B, E, F; Serge G.

## 5. Workstreams

| ID | Workstream | Key tasks | Owner | Status | Depends on |
|---|---|---|---|---|---|
| A | Member app (web, phone-sized page) | Paste text / upload screenshot / paste email; verdict card with reasons; "share with TCS" switch; status updates ("TCS is checking", "confirmed scam") | _ | _ | Interfaces (section 7) |
| B | Detection engine | Link extraction; sender checks (brand vs domain/number, reply-to, auth results); link signals (shortener, free hosting, look-alike / Unicode letters, link text vs real target, domain age); LLM on wording (urgency, asks for personal data / codes / payment); combine into verdict + reasons + confidence | _ | _ | Interfaces, LLM key |
| C | Campaigns & new-type alert | Group similar reports (embeddings or text similarity); novelty rule (no database match + no known campaign + uncertain, or a burst of similar reports) → alert | _ | _ | B |
| D | Analyst console | Alert list; campaign view (count, examples, reasons); "add new type" form (name, signals, warning text); certify scam / safe; loop back to database + reporters + early-warning feed | _ | _ | C |
| E | Link sandbox | Choose service; private scans only; call it server-side; show result in reasons; private scans only; show "link analysis pending" while the scan runs; never show scan IDs to users; demo uses our own harmless fake-scam page, not live scam sites | _ | _ | B |
| F | Data & evaluation | Synthetic dataset (in progress); attack simulator for the demo; evaluation on synthetic set (+ redacted results on TCS samples); hit rate and false alarms | _ | _ | B |
| G | Pitch & demo (Serge) | 3-min pitch; slides; demo script; backup video; Q&A prep | Serge | _ | A–F |
| H | Repo & run | README for the jury; how to run; `.env.example`; keys handling; licence | _ | _ | — |

## 6. Timeline to midnight

| Time | Checkpoint | Done? |
|---|---|---|
| Fri 17:00 | Roles + interfaces agreed; app skeleton runs | _ |
| Fri 19:00 | Member app + engine end-to-end on text | _ |
| Fri 21:00 | Campaigns + alert + analyst console + loop back | _ |
| Fri 22:30 | Sandbox + screenshots + attack simulator; **feature freeze** | _ |
| Fri 23:30 | Full technical demo run-through (not the pitch), README | _ |
| Fri 24:00 | Code complete + working demo | _ |
| Sat 09:00 | Slides and pitch ready (Serge), rehearsal | _ |
| Sat 09:00 | Pitch briefing, backup video | _ |
| Sat 14:00 | Submit (pitch at 16:15) | _ |

## 7. Interfaces to agree first (proposal, adjust)

**Report object:** `id`, `channel`, `text`, `sender`, `links`, `attachments`, `screenshot?`

**Verdict object:** `verdict` (scam / legit / can't tell), `confidence`, `reasons[]`, `signals[]`, `campaign_id?`, `type_id?`

**REST endpoints:**

- `POST /api/reports`
- `GET /api/reports/:id`
- `GET /api/alerts`
- `POST /api/types`
- `POST /api/campaigns/:id/certify`
- `GET /api/feed`

## 8. Definition of done

- [ ] Full demo story (section 2) runs end to end, live, on the demo machine
- [ ] Verdict + plain-language reasons for text and screenshot input
- [ ] Variants grouped into campaigns; new-type alert fires
- [ ] Analyst adds a type and the next variant is recognised automatically
- [ ] Live counter "automatic vs needed a human" works
- [ ] Links only checked via the sandbox; reporter identity stripped
- [ ] Evaluation numbers (hit rate, false alarms) written down
- [ ] README lets the jury run it; `.env.example` present
- [ ] No real samples or keys in the repo
- [ ] Pitch, slides and backup video ready

## 9. Risks

| Risk | Mitigation |
|---|---|
| LLM key / quota | Agree key holder early; fall back to another open-source model; cache results |
| Sandbox service limits, or public scans leaking reporter data | Private / unlisted scans only; rate-limit; fall back to local link signals |
| Time | Feature freeze at 22:30; cut scope from the bottom of the demo story |
| Live-demo failure | Backup video; offline mode with cached results |
| Free sandbox quota/terms (non-commercial, ~50 private scans/day) | Use recorded results for rehearsals; live scans only in the real demo; production via TCS's own or licensed sandbox |
| Accidentally committing real samples or keys | `.gitignore`, review before every push |

## 10. Open questions

- [ ] Who owns A–F? Answer: _
- [ ] Which sandbox service, and who creates the account / key (scans must be private / unlisted)? Answer: _
- [ ] Which LLM until Apertus, and who holds the key? Answer: _
- [ ] Where does the demo run on Saturday (which laptop / hosting so the jury can open it)? Answer: _
- [ ] How is the analyst alerted (in-app banner only)? Answer: _
- [x] Work on main with small commits, or short branches? Answer: branches + PRs.
- [x] Is "midnight" code-complete only, or also slides ready? Answer: code and working demo; slides on Saturday morning.
