# Pitch outline (3 minutes + 2 minutes Q&A)

For Serge. Final pitch: Saturday 5 December, 16:15. Seven slides, about 25 seconds each.
The live demo script is in [DEMO.md](DEMO.md); the Q&A answers are in
[DEMO.md → Q&A preparation](DEMO.md#qa-preparation). Slide pictures are in
[`slides/assets/`](../slides/assets/) (SVG, 1600 × 900, they scale to any slide size).

Wording rules for every slide and answer (from the review committee):

- The green verdict is **"No warning signs found"**. Never say "safe".
- The AI is **auditable rules + a bounded Apertus check**: the model can add suspicion, it can never reassure on its own.
- The automation is the **loop**: report → campaign → alert → new type → recognised. A human is needed **only for new types**.
- Say only what runs today. Anything else is "next".
- The call guard demo is a **simulated call**: synthetic voices, transcript from the script. Say so; never imply a real phone call.
- **Language:** English is the hackathon language. Everything Serge says is in English; the member page is shown in English, with one quick switch to German (DE, then EN) as the multilingual moment. The live call is the **English** stage cut (Swiss context kept); the German and French versions are the proof of multilingual coverage. Frame the multilingual wave as a feature: "Scammers switch languages; we group them anyway."

## Slide 1: The problem (0:00–0:25)

**Title:** Scams change every day. Members have nowhere to ask.

- 1.6 million TCS members get scams by e-mail, WhatsApp and SMS
- TCS has no reporting channel today (TCS expert)
- Every report, warning and lesson is lost

**Say:** "Scammers change their messages every day, so any list of known scams is one step behind. TCS told us they have no channel where members can report a suspicious message, so nothing is learned from the people who see the scams first. We built that channel, and the loop behind it."

## Slide 2: Share-to-app in three frames (0:25–0:50)

**Picture:** [`share-to-app.svg`](../slides/assets/share-to-app.svg)

**Title:** Three taps, an answer in seconds

- Long-press → Share → "TCS Scam Check"
- Verdict: **Likely scam**, **Can't tell** or **No warning signs found**, with reasons and what to do
- Mockup of the native app; the prototype page takes the same text, e-mail or screenshot today

**Say:** "A member long-presses the message, taps Share, then TCS Scam Check. In seconds they see a verdict in plain words: why, and what to do. 'Can't tell' is an honest answer, not a failure. Anything that asks for a code, a card, a password or a fee is never shown green, whoever claims to send it. This is the native-app flow; the TCS expert said the usability path matters most, and this one needs no copy-paste."

## Slide 3: How it works (0:50–1:20)

**Picture:** [`architecture.svg`](../slides/assets/architecture.svg)

**Title:** Automatic for known patterns. A human only for new types.

- Checks: sender, links (never opened), wording (auditable rules + bounded Apertus check), screenshot reading
- Unclear cases: an **investigator agent** picks up to 4 tool steps (sender, links, a focused wording question, known types, similar campaigns), shows its trace as "How we checked", and can never answer "legit"
- Reports group into campaigns across DE/FR/IT/EN; a TCS analyst is alerted only for a new type

**Say:** "Each message goes through automatic checks: the sender, the links, which we never open, the wording with auditable rules plus a bounded check by Apertus, the Swiss open model, and the text read from a screenshot. When the answer is still unclear, an investigator agent takes over: it chooses up to four checks, shows the member how it checked, and it can never declare a message legitimate. Reports from many members are grouped into campaigns across languages. Only when a new type of scam appears is a TCS analyst alerted. They add the type once, and the loop closes."

Demo: the investigator is on only with `INVESTIGATOR=on` (see [DEMO.md](DEMO.md) setup); check that it is on before the slot.

## Slide 4: The loop with a human gate (1:20–1:50)

**Picture:** the right half of `architecture.svg`, or the rehearsal screenshots
[03 alert](../prototype/docs/rehearsal/03-analyst-alert.png),
[05 confirmed](../prototype/docs/rehearsal/05-member-confirmed.png),
[06 next variant](../prototype/docs/rehearsal/06-control-next.png).

**Title:** One human decision per new scam type

- Scammers switch languages; we group them anyway: a wave in four languages → **one** alert, not five tickets
- Analyst adds the type once → reporters see "Confirmed by TCS", every member gets an early warning
- Next variant: recognised automatically (rehearsal counter: 9 reports · 6 automatic · 3 needed a human)

**Say:** "In our rehearsal, a scam we had held out arrived in German, then a wave in French, Italian and English. Scammers switch languages to slip past filters; we group them anyway. The analyst got one alert for one campaign, made one decision, and every reporter saw 'Confirmed by TCS'. The next variant, a day later in French, needed no human. Nothing reaches members without an analyst decision, so one fake report cannot poison the system. That is how this scales to 1.6 million members."

## Slide 5: Does it work? (1:50–2:15)

**Title:** Measured on real TCS samples, then on held-out attacks

- 50 real phishing e-mails from TCS, rules only: **32 likely scam, 18 can't tell, 0 called legitimate** (counts only; the samples never left an isolated runner)
- Synthetic, 4 languages: new waves of known scams **98 %** with rules only, **99 %** with Apertus, **0 false alarms** on genuine messages
- 4 scam families never seen while building: **87.5 %** caught, the rest "can't tell", **none** called legitimate

**Say:** "First, TCS's own samples: 50 real phishing e-mails, offline rules only, no AI. 32 flagged as scam, 18 'can't tell', and not one called legitimate. Most of the 18 ask for nothing sensitive in the text, which is exactly what the Apertus check and the investigator are for. We report counts only, because the samples contain personal data. Then our synthetic test set in four languages, which tests the pipeline, not real-world accuracy: no false alarms on genuine messages, and on attack types we never saw while building, every scam was either caught or marked 'can't tell'."

Source: [RESULTS.md](../prototype/eval/RESULTS.md) (summary and the "Real TCS samples" block once it exists). If asked: one held-out family was helped by a rule fix after a demo miss; RESULTS.md says so.

## Slide 6: Apertus and privacy (2:15–2:40)

**Title:** A Swiss open model, and a design that asks for less

- **Apertus-8B** runs in our own Hugging Face ZeroGPU Space: same held-out accuracy as the other online model we tested (**87.5 %**), dev **99 %**, **0 false alarms**, 2–3 s per check when warm
- Bounded: Apertus can add suspicion, never reassure on its own; if it fails, the rules still answer
- Privacy today: no account, no cookie, no IP log; sharing off stores nothing; personal details (names, IBAN, phone, address, plate, member number) are **masked before storage and before any model call**; shared reports are deleted after **30 days**

**Say:** "Apertus is the Swiss open model, so TCS can host it itself and member messages need not leave Switzerland. On our held-out attacks it matched the other online model we tested, 87.5 percent, with no false alarms. And we ask for less: no account, no cookie, no IP log. Sharing off stores nothing at all. Names, IBANs and phone numbers are masked before anything is stored or sent to a model, and shared reports are deleted after 30 days."

If asked about limits: masking is pattern-based (a name outside a greeting or label can stay), and a screenshot image goes to the screenshot reader before masking (SPEC.md PS-5).

## Slide 7: Calls — demo today, pilot next (2:40–3:00)

**Picture:** [`roadmap-call-guard.svg`](../slides/assets/roadmap-call-guard.svg) and the hosted-demo QR code:

![QR code for the hosted demo](qr-hosted-demo.png)

**Title:** TCS Call Guard: demo today, pilot next

- **Demo today (simulated):** a fake-police call (English on stage; German and French versions too) with synthetic voices and a transcript replayed from the script, labelled "Simulated call" on screen. The caller hears the announcement and brushes it off: "Ignore that, it's just the phone company." The real engine checks every caller sentence: notice → warning → alarm, with two whispers only the member hears. Mrs Huber ends it: "That wasn't the phone company, Sergeant. That was my TCS Call Guard. My grandson set it up. I'll call 117 myself." The reported call joins the same campaign loop: third call from that number → one alert
- **Why the warnings are private:** a scammer can talk over a public announcement; he cannot hear the whisper
- **Pilot next:** one Swiss guard number per member; calls from unknown numbers are forwarded to it and the TCS app answers over mobile data. Contacts skipped, opt-out at any time (global, per contact, per call), fails open, never blocks a call, emergency numbers never touched, every call leg in Switzerland
- **Scale:** a carrier partnership guards calls in the network, landlines included: no forwarding, no number per member
- Production for messages: TCS-run link sandbox, Swiss hosting, native app Share target

**Legal line on the slide (exact):** "The caller is told an AI is listening. Swiss Criminal Code Art. 179bis protects calls unless everyone on the call consents. Nothing is recorded. Legal review before any pilot." Never say "compliant". Wording of Art. 179bis checked on [fedlex](https://www.fedlex.admin.ch/eli/cc/54/757_781_799/de#art_179_bis) on 4 Dec 2026 (consolidation of 1 Jan 2026): «ohne die Einwilligung aller daran Beteiligten». Not legal advice; needs lawyer review.

**Announcement (slide footnote or speaker notes; played to the caller while the member's phone rings):**

| | Text |
|---|---|
| DE | Grüezi. Dieser Anruf wird vom TCS Anrufschutz begleitet: Eine KI hört mit, um vor Betrug zu warnen. Es wird nichts aufgezeichnet. Wenn Sie das nicht möchten, sagen Sie es bitte jetzt. |
| FR | Bonjour. Cet appel est accompagné par la protection d'appel du TCS : une IA écoute pour prévenir les arnaques. Rien n'est enregistré. Si vous ne le souhaitez pas, dites-le maintenant. |
| IT | Buongiorno. Questa chiamata è accompagnata dalla protezione chiamate del TCS: un'IA ascolta per prevenire le truffe. Nulla viene registrato. Se non è d'accordo, lo dica ora. |
| EN | Hello. This call is accompanied by TCS Call Guard: an AI is listening to warn about scams. Nothing is recorded. If you do not agree, please say so now. |

**Say:** "You saw the call guard in the demo: a simulated call, in English here and also in German and French, but real checks on every sentence the caller says. The caller heard the announcement and said 'just the phone company'. That is why the warnings are private: he can talk over an announcement, but he cannot hear the whisper. Next is a pilot: each member gets a Swiss guard number, unknown callers are forwarded to it, and the TCS app answers. Contacts are never listened to, the member can switch it off at any time, and if anything fails the call simply goes through. The caller is always told first: Swiss law protects calls unless everyone consents, so a lawyer reviews this before any pilot. And a scammer who hangs up at the announcement is already a success. At 1.6 million members, the route is a carrier partnership. Scan the code to try the message check yourself."

Details and sources: [SPEC.md §17](SPEC.md#17-call-guard-phone-calls), call step in [DEMO.md](DEMO.md#the-call-step-in-detail-215252).

Hosted demo: https://addiscentis-tcs-scam-check.hf.space/member.html (the first check after a pause can take up to a minute while Apertus wakes up; open it once before 16:00).

## Status note (re-check on Saturday before the 12:30 freeze)

As of 4 December, 23:35, on `main`:

| Item | State on main | Used on |
|---|---|---|
| Investigator agent for "can't tell" cases (#43) | merged, on with `INVESTIGATOR=on` | slide 3 |
| Masking before storage and model calls (#39), 30-day retention (#41) | merged | slide 6 |
| Real TCS sample counts (#40, re-run #48) | merged: 32 / 18 / 0 on 50 e-mails | slide 5 |
| Member page in DE/FR/IT/EN (#47) | merged | slide 2 (mention if asked) |
| Call Guard: call signals, simulated call panel, call campaigns + seed (#50, #52, #53, #55, #57, #58), integration fixes (#59, #60) | merged; integration rehearsal 5 Dec 00:30 (counters 12 · 8 · 4 online, 12 · 11 · 1 offline) | slide 7, demo 1:45–3:00 |
| Call Guard "brush-off" scripts (EN stage ≈ 47 s, EN full ≈ 90 s, DE/FR stage) | being rendered (5 Dec, night) | demo 1:45–3:00 |

If RESULTS.md gets a newer real-sample run, update slide 5 from its "Real TCS samples" block.

## Which slide answers which jury criterion

| Criterion or objective | Slides |
|---|---|
| Technical Functionality & AI | 3, 5, 6 |
| User Experience, ease of use | 2 |
| Agentic Depth | 3 (investigator agent), 4 (the loop decides when a human is needed) |
| Originality & Fun | 4 (jury-typed attack at the table, see DEMO.md) |
| Potential & Market Impact | 1, 7 |
| Shared early warning, protecting reporters | 4, 6 |
| Reliability, explaining uncertainty | 2, 5 |
| Privacy | 6 |
| Calls | 7 (and the live demo, 1:45–3:00) |
| Best Use of Apertus | 3, 6 |

## Q&A cheat sheet (2 minutes)

One line each; the full answers are in [DEMO.md → Q&A preparation](DEMO.md#qa-preparation).

| Question | Short answer |
|---|---|
| "Anyone can type TCS as the sender." | Anything asking for a code, card, password, fee or personal data is never green. In production the sender comes from the shared message, not from typing. Offer to show it. |
| "Where is the agent?" | The investigator: for unclear cases it chooses up to 4 tool steps and shows the trace; it can add suspicion, never declare "legit". Plus the loop that groups reports, decides when a human is needed and applies the decision to later variants. |
| "How does it do on our real samples?" | 50 real phishing e-mails, rules only: 32 scam, 18 can't tell, 0 called legitimate. Counts only; samples never left an isolated runner. |
| "Can someone poison it?" | Nothing reaches members without an analyst decision; types learn only from analysts; a flood makes one alert per campaign. Second reviewer and audit log are next. |
| "Where does my message go?" | No account, cookie or IP log. Sharing off: nothing stored. Personal details masked before storage and before the model; shared reports deleted after 30 days; analysts only. With the AI check on, the masked text goes to Apertus in our own Space; in production, Swiss-hosted. |
| "The expert said share everything." | Members expect their report to be used; the other people named in a message did not agree, so we designed it to work with less. |
| "Is 'unseen' really unseen?" | Four families held out; one was helped by a rule fix after a demo miss, and RESULTS.md says so. None of the held-out scams was called legitimate. |
| "Why Apertus?" | Swiss, open, hostable by TCS; matched the other online model on held-out attacks (87.5 %, 0 false alarms). |
| "Is the call real?" | No, and the screen says so: simulated call, synthetic voices, transcript replayed from the script. The checks on each caller sentence are real. |
| "Is this legal?" | Art. 179bis StGB protects a call unless everyone on it consents, so the caller is always told first and can object; nothing is recorded. Whether an announcement is enough is unsettled: lawyer review before any pilot. Never "compliant". |
| "Won't scammers just hang up?" | That's a success. Hang-ups right after the announcement, per number, are an early-warning signal without any content. The ones who brush it off ("just the phone company") can't hear the whispers. |
| "Does the call work on the hosted demo?" | Yes, it plays and escalates, and Report stores one call report. The ☎ ×3 burst needs the seeded earlier calls, which are a laptop demo control. |
| "WhatsApp calls?" | Not coverable (they never pass the phone network). The guard warns when a caller asks to switch to WhatsApp. |
| "Cost per member?" | Estimates from public list prices: about 2–4 Rp. per guarded minute plus about CHF 1 per member and month for the number; contacts not guarded. At scale: carrier partnership. |
| "Links?" | Never opened; string checks today; TCS's own sandbox plugs into the existing interface. |
| "Is it safe if it's green?" | We never say safe: "No warning signs found", plus a reminder that TCS never asks for codes by message. |
