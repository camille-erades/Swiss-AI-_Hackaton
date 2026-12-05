# TCS Scam Check: architecture, with a close look at calls

An explainer of how the prototype works, checked against `main` at commit `81c0b54` (read on 5 Dec 2026). The Call Guard shown today is a simulation; real calls are a pilot design and are **not built**.

Every statement is taken from the docs or the code; where they differ, this page follows the code (see the last section). The same content as a standalone page: [architecture.html](architecture.html).

Status words used on this page: **built** · *simulated* · *pilot design* · *at scale* · *not planned*.

## 1. Summary

TCS Scam Check is one Node 24 TypeScript server with no dependencies. A member submits a suspicious message (text, e-mail or screenshot) and gets one of three answers with reasons: likely scam, looks legitimate, or can't tell. Fixed rules always run. An AI wording check (Apertus 8B on our own Hugging Face Space) and an investigator for unclear cases are optional and can only add evidence. Shared reports are masked, grouped into campaigns across languages, and a TCS analyst is alerted only for a new or fast-growing campaign. The analyst decides once (adds a scam type); that type is then recognised automatically, and members get a confirmation and an early warning. Shared reports are deleted after 30 days.

> **The call part in five sentences.** The Call Guard shown today is a simulation: the voices are synthetic and rendered in advance, and the transcript on screen is the written script, replayed in step with the audio. Nothing listens: no microphone, no telephony, no speech recognition. We analyse **words, not sound**: after each caller turn the page sends the caller's words so far to the real engine as a private, rules-only check, and turns the answer into a risk level 0 to 3 with pre-recorded whispers. After the call the member may report it; that report runs through the full pipeline and joins a call campaign grouped by the displayed number. Real calls are a pilot design (SPEC §17.1) and are not built.

## 2. Whole system and the loop

![System architecture: member page, one Node server with service, detection engine, campaigns and store, analyst console, and optional external models](img/architecture/1-system.svg)

Dashed boxes are optional. Without them the app runs offline on the rules alone.

1. **Report.** `POST /api/reports`. No account, no cookie; a `reporter` field is dropped.
2. **Verdict** with reasons, back to the member. With the share switch off, the flow stops here and nothing is stored.
3. **Campaign.** A shared report joins the most similar campaign (similarity ≥ 0.3) or starts a new one.
4. **Alert.** The analyst is alerted when an unclear campaign reaches 2 non-legitimate reports (new type) or any untyped campaign reaches 3 (burst). One open alert per campaign.
5. **Decision.** The analyst adds a scam type (name, signals, keywords, warning text) or marks the campaign safe.
6. **Loop back into the engine.** The new type becomes a known type. Later variants match it and are handled without a human.
7. **Loop back to members.** Reporters see “Confirmed by TCS”; all members see the warning in the early-warning feed.

## 3. How one report is decided

![Detection pipeline in eight steps with who decides and how long it takes](img/architecture/2-pipeline.svg)

The model can add evidence but never removes a rule hit. A scam verdict needs several independent signals or a known type. Times are from SPEC §12 and DEMO.md, on synthetic data.

## 4. Call Guard today: the demo

Three separate things happen at three different times. Only the middle column runs during the call, and it works on text.

![Call Guard demo: assets prepared once, live checks in the browser, and the report after the call](img/architecture/3-call-demo.svg)

Green outline = real code that runs in the demo. The red box lists what does not exist. In the hall, the “whisper” is simply a second clip played by the page while the call audio is turned down to 25 %.

**Turn, not sentence.** In the demo the check runs once after each caller turn, and a turn may hold several sentences. PITCH.md says “each caller sentence”. A check per finished sentence exists only in the pilot design, where speech-to-text delivers the sentences.

### What the engine reads in a call

Only text: the caller's turns, joined line by line, plus the claimed identity and the displayed number. Cues are fixed phrase lists in DE (with a few Swiss German spellings), FR, IT and EN.

| Group | Call signals (weight) |
|---|---|
| Context | authority claim: police, prosecutor, “fraud department” (1) |
| Pressure (7) | secrecy (2) · “don't hang up” (1.5) · “look at your display” (2) · “someone at your bank is involved” (2) · move to a messaging app (1) · shock story about a relative, bail (1.5) · displayed number is an emergency number such as 117 (3) |
| Critical (3 call signals) | cash or valuables pick-up (3) · “safe account” (3) · read out a code or PIN (2.5). Seven general signals also count as critical for calls, e.g. fake authority asks for money, remote access, gift cards, a money transfer. |

### From verdict to level

| Level | Rule (`rawLevel` in `call-guard-lib.js`) | Member gets |
|---|---|---|
| 3 alarm | verdict is scam *and* a critical signal or a known type | red card, End call button, whisper “handover” or “alarm” |
| 2 warning | verdict is scam, *or* two or more pressure signals | orange card, vibration, whisper “pressure” |
| 1 notice | score ≥ 1, *or* one pressure signal | amber step, one reason, a tip |
| 0 listening | otherwise | shield “Call Guard active” |

### The stage call, turn by turn

English stage cut, 47.9 s (`fake-police.en.stage`). We replayed its timeline through the offline engine to confirm the numbers; they match the `expect` levels 1, 2, 3 in the file.

| Turn ends | Caller says (short) | New signals | Score | Level |
|---:|---|---|---:|---|
| 11.5 s | “Sergeant Keller, Zurich cantonal police.” | authority claim | 1 | 1 notice (verdict: can't tell) |
| 21.0 s | “Tell no one, not even your bank. And don't hang up.” | secrecy, don't hang up | 4.5 | 2 warning (scam); whisper “pressure” at 21.1 s |
| 32.5 s | “A plain-clothes colleague will collect your cash and jewellery tonight.” | cash pick-up, urgency | 8.25 | 3 alarm; whisper “handover” at 32.7 s |

In our replay each rules-only check took under 20 ms inside the server process (no network). The repo also ships German and French stage cuts and longer English (95 s) and German (82 s) calls; all reach levels 1, 2, 3 in the same replay.

## 5. Call Guard pilot design: real calls (not built)

A normal app cannot hear a phone call on iPhone or Android. So the call must pass through something TCS controls. This is the design in SPEC §17.1. No part of it exists in code.

![Pilot design: call forwarding to a TCS guard number, contact check, announcement, speech-to-text, rules, and private warning, with a latency budget](img/architecture/4-call-pilot.svg)

This is the order of events. The next section shows the connections: where the two halves of the call meet and where the audio is copied.

## 6. How the AI gets the call audio (pilot design, not built)

**Today there is no connection at all.** The demo uses no telephony, no microphone and no speech-to-text. In the pilot design the app does not open an extra connection to the AI either. iPhone and Android do not let a third-party app hear a normal phone call, so the phone cannot add a listener. Instead the whole call is routed through a telephony platform that TCS controls. The AI listens there, not on the phone.

> **What comes from where.** The steps, numbers and weak points below are from SPEC §17.1–17.3. The spec does not say how the platform joins the two halves of the call or where the audio is copied. The bridge and the audio tap in the diagram are our technical reading of it.

![Pilot call path: the caller's leg arrives over the phone network at a telephony platform in Switzerland, which bridges it to the member's leg over mobile data. A copy of the caller's audio only goes to speech-to-text and the rules; the whisper is added on the member's leg only. Contacts are connected straight through.](img/architecture/5-call-audio-path.svg)

Lines in the diagram:

- blue: caller's leg and voice (phone network)
- magenta: member's leg and voice (mobile data)
- dashed: copy of the caller's audio
- orange: whisper, member only

The numbers match the steps below. The member's voice crosses the bridge to the caller and goes nowhere else.

1. **Forwarding, set once.** The member switches on unconditional call forwarding at their own carrier. Every incoming call to the member's normal number then goes to the member's personal TCS guard number. There is one Swiss number per member, so the platform knows whose call it is even when the forwarding information is lost on the way.
2. **The platform sits in the middle.** A telephony platform in Switzerland answers the caller's leg, opens a second leg to the member, and passes the audio between them (a back-to-back bridge). This is the “AI as a third party in a conference call” idea, with one difference: the AI is not a voice in a shared conference. It reads a copy of the audio that flows between the two legs. While the member's phone rings, the caller hears the announcement and can object. All legs start in Switzerland; a foreign bridge showing a Swiss number would itself look spoofed.
3. **The member's leg runs over mobile data into the TCS app.** A push wakes the app with the displayed number. The app checks the contacts and the “never guard” numbers on the phone; those calls are connected straight through, unheard. No answer from the app within 400 ms means: guard. The phone then rings on the normal call screen with “Answer with guard” and “Answer without guard”. Data is used, not a second phone call, for three reasons: a call to the member's own number would be forwarded back to the guard number in a loop; the platform gets one audio track per speaker, so it never has to tell voices apart by sound; and the app leg is a private path for whispers the caller cannot hear.
4. **Only the caller's track goes to speech-to-text.** The platform streams it, in memory and never stored, to speech-to-text hosted in Switzerland (0.4–1.2 s). Each finished sentence goes through the same rules as in the demo (under 50 ms) and gives a level. A pre-recorded whisper is then added on the member's leg only, with the screen card and vibration. Apertus runs in parallel (3–9 s) and can only raise the level. Budget: about 1–1.6 s from the end of a caller sentence to the warning. This is an estimate, not a measurement.
5. **Fails open.** If the guard on the platform or the speech-to-text fails, the call connects without the guard (a full platform outage is the first weak point below). The guard never blocks a call and never hangs up. Outgoing calls, including 112, 117, 118 and 144, are untouched, because forwarding applies to incoming calls only.

### Weak points of this path

- **Platform down while forwarding is on:** the member cannot be reached. This needs a failover at the carrier.
- **No mobile data:** the call goes to a guard mailbox and the member gets an SMS. The spec also prices a bridge to a second mobile number in place of the app leg: about 20 Rp. per minute, against 2–4 Rp. with the app leg (estimates).
- **Cost for the member:** the forwarded leg may be charged, more when roaming.
- **Telecom law:** bridging calls may make TCS a telecom service provider. To ask OFCOM.
- **Messaging-app calls:** WhatsApp, Signal, Telegram and FaceTime calls never pass the phone network, so they never reach the platform.

**At scale** (1.6 million members, landlines) the listening point moves into a Swiss carrier's network, like the carriers' existing call filters: no forwarding, no guard number per member and no app in the audio path.

## 7. Voice analysis: what is real

| Capability | Status | Note |
|---|---|---|
| Rules on the caller's words: 11 call signals plus the general ones, DE/FR/IT/EN | **built** | `src/engine/patterns-call.ts`; run only for channel “call” |
| Caller ID never counts as proof; a call is never “legitimate” | **built** | official-sender hits are removed for calls; an emergency number as caller ID is itself a signal |
| Private check per caller turn | **built** | rules only, nothing stored, id starts with `private-` |
| Risk level 0–3 that only goes up; choice of whisper | **built** | in the page, `call-guard-lib.js` |
| After-call report: masking, full pipeline, campaign by displayed number, analyst type, “Confirmed by TCS” | **built** | only if the member taps Report; 30-day retention |
| The call audio and the voices | *simulated* | synthetic, rendered once from the script by a text-to-speech service |
| The transcript | *simulated* | the script text, shown in step with the audio (`transcript_source: "script"`) |
| Announcement to the caller; whisper heard by the member only | *simulated* | the announcement is part of the audio file; whispers are clips played by the page |
| Hearing a real call: microphone, telephony, live speech-to-text | *pilot design* | forwarding to a per-member Swiss guard number; app leg over data |
| Contacts skipped, opt-outs, fail open, announcement on a real line | *pilot design* | SPEC §17.1–17.2 |
| AI model during the call | *pilot design* | Apertus beside the rules, can only raise the level. Today the model sees a call only in the after-call report. |
| “Caller hung up at the announcement” as a signal per number | *pilot design* | an idea in SPEC §17.1; needs no call content |
| Guard inside the carrier network; landlines | *at scale* | carrier partnership |
| Analysis of the voice itself: cloned or deepfake voice, stress or tone, speaker identity | *not planned* | not built and not mentioned in SPEC, PITCH, DEMO or README. The design looks at what the caller asks for, not how the voice sounds. |
| WhatsApp, Signal, Telegram, FaceTime calls | *not coverable* | they never pass the phone network; the rules only warn when a caller asks to switch |

### Main open risks

- **No real-call evaluation.** There is no call test set. The only call tests are our own scripts, a few benign calls and two seed calls. Call accuracy and false alarms are unknown.
- **The rules have only read clean script text.** They are fixed phrase lists. They have never seen speech-to-text output, with its errors and missing punctuation.
- **Swiss German is untested.** The design counts on speech-to-text writing Standard German; only a few dialect spellings are in the lists.
- **Legal.** Swiss Criminal Code Art. 179bis needs the consent of everyone on the call. The caller is told first and can object, and nothing is recorded. Whether an announcement counts as consent is unsettled. Open too: telecom-provider status of a TCS bridge, and a data-protection impact assessment. A lawyer must review before any pilot. We never say “compliant”.
- **Availability.** If the guard platform is down while forwarding is on, the member cannot be reached (needs carrier failover). Forwarding may cost the member, more when roaming.
- **Gaps by design.** A spoofed contact number skips the guard. Messaging-app calls cannot be covered.
- **Known rule gaps.** The French formal “Pouvez-vous me virer …” does not match the transfer cue (SPEC §17.5). In the English stage cut, “someone at your bank is helping them” does not fire the bank-distrust signal (our replay).
- **Cost figures** (2–4 Rp. per guarded minute, about CHF 1 per member and month) are estimates from public list prices, not re-checked.

## 8. Likely jury questions on the call part

**Is that a real call? Is the microphone on?**
No. It is a simulated call: synthetic voices made in advance, transcript replayed from the script. The screen says so. The check after each caller turn is the real engine.

**How does the AI get to hear a real call?**
Not through the phone: no app may listen to a normal call. In the pilot design the member forwards incoming calls to a personal TCS number. A telephony platform in Switzerland connects caller and member and passes a copy of the caller's audio to speech-to-text. None of this is built.

**Does “private check” mean everything stays on my phone?**
No. In the demo the caller's words go to our server for each check. The server stores and counts nothing. Only an explicit report enters the shared store. The member's own words never leave the page.

**What exactly do you analyse in a call?**
The caller's words as text, and the displayed number. We look for requests and pressure: secrecy, “don't hang up”, cash pick-up, “safe account”, reading out a code. Nothing about the sound of the voice.

**Can you detect a cloned or deepfake voice?**
No. It is not built and not planned. The checks look at what the caller asks for, and that stays the same whoever's voice it is.

**Does the AI model listen during the call?**
No. During the call only fixed rules run, so the answer is fast and nothing is stored. Apertus sees a call only if the member reports it afterwards, and then only the masked copy of the report.

**How accurate is it on real calls?**
We don't know. There is no call evaluation set yet; the tests are our own scripts. That is the first thing a pilot must measure.

**How fast would a warning be on a real call?**
The design estimate is about 1–1.6 s after the caller finishes a sentence. Most of it is speech-to-text; the rules take under 50 ms. It is not measured.

**Does it work in Swiss German?**
Untested. The rules read Standard German and a few dialect spellings. A pilot would have to test speech-to-text on dialect first.

**Is it legal to listen to a call?**
Art. 179bis of the Criminal Code protects a call unless everyone consents. So the caller is always told first and can object, and nothing is recorded. Whether that is enough is unsettled: legal review before any pilot.

## 9. Known differences between the docs and the code (to fix after the hackathon)

- **Level 2 in the stage call.** DEMO.md lists “secrecy, bank distrust, don't hang up”. The engine fires secrecy and don't hang up (score 4.5); bank distrust does not match this wording. The level is still 2.
- **Announcement text.** SPEC §17.2 gives a longer text with “Nothing is recorded”. The rendered stage call says: “This call is accompanied by TCS Call Guard: an AI is listening. If you do not agree, please say so now.”
- **Whisper limit.** SPEC §17.2 says at most 3 whispers, 8 s apart. In code this limit applies to the level-2 whisper only; the alarm whisper is always allowed, and a whisper is spoken only inside a slot of the timeline.
- **New-type alert.** SPEC §5.3 and §8.6 say one unclear report in a new campaign raises it. The code needs 2 reports (`NEW_TYPE_MIN_REPORTS = 2`), as SPEC PS-12 says.
- **Call selector.** DEMO.md says the German full call is in the selector. The selector has four calls; the German full call opens only by URL (`?call=fake-police.de.full`).
- **Test count.** SPEC NFR-6 says 17 test files; the repo has 45.
