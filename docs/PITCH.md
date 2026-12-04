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
- Unclear cases: an investigator agent takes a few bounded extra steps (**say "next" unless it has merged; see the status note below**)
- Reports group into campaigns across DE/FR/IT/EN; a TCS analyst is alerted only for a new type

**Say:** "Each message goes through automatic checks: the sender, the links, which we never open, the wording with auditable rules plus a bounded check by Apertus, the Swiss open model, and the text read from a screenshot. Reports from many members are grouped into campaigns across languages. Only when a new type of scam appears is a TCS analyst alerted. They add the type once, and the loop closes."

## Slide 4: The loop with a human gate (1:20–1:50)

**Picture:** the right half of `architecture.svg`, or the rehearsal screenshots
[03 alert](../prototype/docs/rehearsal/03-analyst-alert.png),
[05 confirmed](../prototype/docs/rehearsal/05-member-confirmed.png),
[06 next variant](../prototype/docs/rehearsal/06-control-next.png).

**Title:** One human decision per new scam type

- A wave in four languages → **one** alert, not five tickets
- Analyst adds the type once → reporters see "Confirmed by TCS", every member gets an early warning
- Next variant: recognised automatically (rehearsal counter: 9 reports · 6 automatic · 3 needed a human)

**Say:** "In our rehearsal, a scam we had held out arrived in German, then a wave in French, Italian and English. The analyst got one alert for one campaign, made one decision, and every reporter saw 'Confirmed by TCS'. The next variant, a day later in French, needed no human. Nothing reaches members without an analyst decision, so one fake report cannot poison the system. That is how this scales to 1.6 million members."

## Slide 5: Does it work? (1:50–2:15)

**Title:** Measured on real TCS samples, then on held-out attacks

- Real TCS samples: **<to be filled from RESULTS.md 'Real TCS samples'>** (counts only: scam / can't tell / no warning signs; samples never leave the isolated environment)
- Synthetic, 4 languages: new waves of known scams **98 %** with rules only, **99 %** with Apertus, **0 false alarms** on genuine messages
- 4 scam families never seen while building: **87.5 %** caught, the rest "can't tell", **none** called legitimate

**Say:** "First, TCS's own samples: [counts]. We report counts only, because the samples contain personal data. Then our synthetic test set in four languages, which tests the pipeline, not real-world accuracy: no false alarms on genuine messages, and on attack types we never saw while building, every scam was either caught or marked 'can't tell'."

Source: [RESULTS.md](../prototype/eval/RESULTS.md) (summary and the "Real TCS samples" block once it exists). If asked: one held-out family was helped by a rule fix after a demo miss; RESULTS.md says so.

## Slide 6: Apertus and privacy (2:15–2:40)

**Title:** A Swiss open model, and a design that asks for less

- **Apertus-8B** runs in our own Hugging Face ZeroGPU Space: same held-out accuracy as the other online model we tested (**87.5 %**), dev **99 %**, **0 false alarms**, 2–3 s per check when warm
- Bounded: Apertus can add suspicion, never reassure on its own; if it fails, the rules still answer
- Privacy today: no account, no cookie, no IP log; sharing off stores nothing; sharing on keeps the message as pasted, visible only to analysts. **Next:** mask names and numbers before storage, a retention limit (**update if the masking PR has merged; see the status note below**)

**Say:** "Apertus is the Swiss open model, so TCS can host it itself and member messages need not leave Switzerland. On our held-out attacks it matched the other online model we tested, 87.5 percent, with no false alarms. And we ask for less: no account, no cookie, no IP log. Sharing off stores nothing at all. Sharing on keeps the message for the analysts. Masking before storage is the next step."

## Slide 7: Roadmap and calls (2:40–3:00)

**Picture:** [`roadmap-call-guard.svg`](../slides/assets/roadmap-call-guard.svg) and the hosted-demo QR code:

![QR code for the hosted demo](qr-hosted-demo.png)

**Title:** From prototype to 1.6 million members, calls included

- Production: TCS-run link sandbox, Swiss hosting, native app Share target
- **AI call guard:** the member adds the TCS guard to a call (cloud-telephony pilot); it announces itself to the caller, then checks the live transcript with the same loop
- Swiss law (Art. 179bis StGB) requires the consent of all participants for listening in, hence the announcement (**verify wording on fedlex.admin.ch before the slide is final**)

**Say:** "Next: TCS runs the link sandbox behind our interface, everything is hosted in Switzerland, and the native app puts TCS Scam Check in the Share menu. Then calls: a member adds the TCS guard to a suspicious call. It announces itself to both sides, as Swiss law requires consent from everyone on the call, and a scammer who hangs up is already a success. Same checks, same loop. Scan the code to try it yourself."

Hosted demo: https://addiscentis-tcs-scam-check.hf.space/member.html (the first check after a pause can take up to a minute while Apertus wakes up; open it once before 16:00).

## Status note (fill in on Saturday before 12:30 freeze)

As of 4 December, 23:35, on `main`:

| Item | State on main | What Serge says |
|---|---|---|
| Investigator agent for "can't tell" cases | not merged | "next: an investigator agent for unclear cases" |
| Masking before storage | not merged | "masking before storage is the next step" |
| Real TCS sample counts | pending | fill slide 5 from RESULTS.md "Real TCS samples" |

If an item merges, change the "Say" lines on slides 3 and 6, and remove the dashed "next" look of the investigator box in `architecture.svg` only if you want it to read as shipped.

## Which slide answers which jury criterion

| Criterion or objective | Slides |
|---|---|
| Technical Functionality & AI | 3, 5, 6 |
| User Experience, ease of use | 2 |
| Agentic Depth | 3, 4 (the loop decides when a human is needed; investigator if merged) |
| Originality & Fun | 4 (jury-typed attack at the table, see DEMO.md) |
| Potential & Market Impact | 1, 7 |
| Shared early warning, protecting reporters | 4, 6 |
| Reliability, explaining uncertainty | 2, 5 |
| Privacy | 6 |
| Calls | 7 |
| Best Use of Apertus | 3, 6 |

## Q&A cheat sheet (2 minutes)

One line each; the full answers are in [DEMO.md → Q&A preparation](DEMO.md#qa-preparation).

| Question | Short answer |
|---|---|
| "Anyone can type TCS as the sender." | Anything asking for a code, card, password, fee or personal data is never green. In production the sender comes from the shared message, not from typing. Offer to show it. |
| "Where is the agent?" | Rules with a bounded model by design; the autonomous part is the loop that groups reports, decides when a human is needed and applies the decision to later variants. (Investigator: only if merged.) |
| "How does it do on our real samples?" | Give the slide 5 counts. Counts only, samples never leave the isolated environment. |
| "Can someone poison it?" | Nothing reaches members without an analyst decision; types learn only from analysts; a flood makes one alert per campaign. Second reviewer and audit log are next. |
| "Where does my message go?" | No account, cookie or IP log. Sharing off: nothing stored. Sharing on: kept as pasted, analysts only. With the AI check on, the text goes to Apertus in our own Space; in production, Swiss-hosted with masking first. |
| "The expert said share everything." | Members expect their report to be used; the other people named in a message did not agree, so we designed it to work with less. |
| "Is 'unseen' really unseen?" | Four families held out; one was helped by a rule fix after a demo miss, and RESULTS.md says so. None of the held-out scams was called legitimate. |
| "Why Apertus?" | Swiss, open, hostable by TCS; matched the other online model on held-out attacks (87.5 %, 0 false alarms). |
| "Calls?" | Roadmap: an announced call guard, same checks on the transcript. Consent of all participants under Swiss law. |
| "Links?" | Never opened; string checks today; TCS's own sandbox plugs into the existing interface. |
| "Is it safe if it's green?" | We never say safe: "No warning signs found", plus a reminder that TCS never asks for codes by message. |
