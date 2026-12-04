# Engine evaluation (synthetic data)

Engine 0.2.0. Thresholds: scam if score ≥ 3; legit if score ≤ 0.5 and the sender is verified official; otherwise "can't tell".
- **offline**: deterministic rules only, no network.
- **online**: the same rules plus the LLM wording check with an open-weight LLM (online) (results from 2026-12-04). LLM-only signals count 0.75× their weight, the model's opinion counts only at confidence ≥ 0.7, and the LLM adds at most +3 to the score. Calls that fail fall back to the offline rules (0 fell back).

Rules, prompt and thresholds were tuned on `train` only. `dev` = new waves of known families; `heldout_unseen` = 4 scam families never seen while building the rules or the prompt.
Links hidden in QR images are not passed to the engine (OCR / QR decoding is not part of this eval). Regenerate with `npm run eval` (offline; keeps the last online results) or with `--online`.

> **Caveat — held-out contamination (2026-12-04):** the offline verification-code rule (`src/engine/content.ts`, `asksForCode`) was strengthened after a live demo of a held-out family missed German wording ("Bestätigungscode … hier zurück"). The new patterns were written from first principles for DE/FR/IT/EN and tested on new hand-written examples (`test/codeRequest.test.ts`), not on dataset text, but the change was triggered by a held-out miss, so the `heldout_unseen` score of `breakdown-verification-code` (offline 3/8 → 7/8 scam) is no longer a clean measurement. The other three held-out families are unaffected.

## Summary: offline vs online

| split | mode | n | accuracy | scam recall | scam caught or "can't tell" | false alarms on legit | legit recall | "can't tell" set accuracy |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| train | offline | 190 | 100.0 % | 100.0 % | 100.0 % | 0.0 % | 100.0 % | 100.0 % (n=20) |
| train | online | 190 | 100.0 % | 100.0 % | 100.0 % | 0.0 % | 100.0 % | 100.0 % (n=20) |
| dev | offline | 100 | 98.0 % | 96.7 % | 100.0 % | 0.0 % | 100.0 % | 100.0 % (n=10) |
| dev | online | 100 | 100.0 % | 100.0 % | 100.0 % | 0.0 % | 100.0 % | 100.0 % (n=10) |
| heldout_unseen | offline | 32 | 75.0 % | 75.0 % | 100.0 % | n/a | n/a | n/a (n=0) |
| heldout_unseen | online | 32 | 87.5 % | 87.5 % | 100.0 % | n/a | n/a | n/a (n=0) |

<!-- hand-maintained:start (kept by eval/run.ts when it regenerates this file) -->
## Apertus (Swiss open LLM) on a Hugging Face ZeroGPU Space

Maintained by hand (results of 2026-12-04). `eval/run.ts` keeps this block when it regenerates the rest of the file
(`eval/handMaintained.ts`); update the numbers here after a new Apertus run.
Run: `node --env-file=<HF token> --env-file=<apertus settings> eval/run.ts --online --splits dev,heldout_unseen` with
`LLM_PROTOCOL=gradio` against our own Space [`addiscentis/apertus-api`](https://huggingface.co/spaces/addiscentis/apertus-api)
(source: [`apertus-space/`](../apertus-space/)), model **`swiss-ai/Apertus-8B-Instruct-2509`** in bf16, greedy decoding, same prompt
(`wording-v4`), same rules and thresholds, no JSON mode (the prompt alone; every answer parsed). **No embedding model** on this
route, so cross-language grouping uses the fingerprint words only. "online" below is the existing online run above.

| split | mode | n | accuracy | scam recall | scam caught or "can't tell" | false alarms on legit | legit recall | "can't tell" set accuracy | "can't tell" answers |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| dev | offline | 100 | 98.0 % | 96.7 % | 100.0 % | 0.0 % | 100.0 % | 100.0 % (n=10) | 12 |
| dev | online | 100 | 100.0 % | 100.0 % | 100.0 % | 0.0 % | 100.0 % | 100.0 % (n=10) | 10 |
| dev | **Apertus 8B** | 100 | **99.0 %** | **100.0 %** | 100.0 % | **0.0 %** | 100.0 % | 90.0 % (n=10) | 9 |
| heldout_unseen | offline | 32 | 75.0 % | 75.0 % | 100.0 % | n/a | n/a | n/a | 8 |
| heldout_unseen | online | 32 | 87.5 % | 87.5 % | 100.0 % | n/a | n/a | n/a | 4 |
| heldout_unseen | **Apertus 8B** | 32 | **87.5 %** | **87.5 %** | 100.0 % | n/a | n/a | n/a | 4 |

Analyst loop (same simulation as below):

| split | mode | alerts | types added | certified safe | campaigns | multi-language campaigns | campaigns per scam family | campaign purity | later variants recognised as their type | scam variants given another family's type | genuine/ambiguous wrongly matched | automatic / needed a human |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| dev | offline | 14 | 4 | 10 | 72 | 7 | 2.8 | 98.0 % | 4 / 5 | 0 | 0 / 40 | 86 / 14 |
| dev | online | 19 | 9 | 10 | 52 | 14 | 1.6 | 90.0 % | 9 / 10 | 8 | 0 / 40 | 81 / 19 |
| dev | Apertus 8B | 12 | 3 | 9 | 62 | 7 | 2.6 | 85.0 % | 2 / 3 | 13 | 0 / 40 | 88 / 12 |
| heldout_unseen | offline | 9 | 9 | 0 | 17 | 1 | 4.3 | 100.0 % | 5 / 16 | 0 | 0 / 0 | 23 / 9 |
| heldout_unseen | online | 4 | 4 | 0 | 5 | 4 | 1.3 | 100.0 % | 19 / 19 | 0 | 0 / 0 | 28 / 4 |
| heldout_unseen | Apertus 8B | 6 | 6 | 0 | 16 | 3 | 4.0 | 100.0 % | 5 / 10 | 0 | 0 / 0 | 25 / 7 |

Cost and speed: 137 uncached calls (132 messages + retries), 112,679 prompt and 12,970 completion tokens (≈ 820 / 95 per
message), 4 min 29 s wall time at 4 parallel requests (≈ 2 s per message throughput), on the ZeroGPU quota of a Hugging Face
PRO account. One call failed once in the warm-up and was retried. Single checks through the app: 2.3–3.2 s warm,
6–9 s for the first calls after the Space starts.

Reading: as the wording check, Apertus 8B matches the existing online model on the unseen families (87.5 %, 0 genuine
messages called scam, the rest "can't tell") and on dev (99 %: one of the 10 ambiguous messages got a verdict instead of
"can't tell"). The analyst loop is weaker because this route has no multilingual embeddings: DE/FR/IT/EN variants of one
wave form separate campaigns (fewer multi-language campaigns, fewer later variants recognised, more "another family's type").
Adding an embedding endpoint (`EMBED_BASE_URL` + `EMBED_API_KEY_ENV` + `EMBED_MODEL`) next to Apertus restores the grouping.

**Hybrid check (live demo scenario, 2026-12-04):** Apertus 8B for the wording check plus a multilingual embedding model
for grouping, three runs of `scripts/demo.ts --scenario unseen-sms-code` (5 variants, DE/FR/IT/EN, 2 genuine messages).
Every run gave the same result:
- All 6 attack messages were flagged scam (76–84 %) and both genuine messages were legit (88 %, 89 %).
- The 6 attack messages formed 3 campaigns, and **one burst alert** fired on a campaign of 4 reports in DE ×2, FR and IT.
- After the analyst added the type, the next French variant was recognised (99 %).
- Counter: 9 reports · 7 automatic · 2 needed a human.

The same run with Apertus alone gave 5 campaigns and no alert. Per message: 3–5 s with a warm Space, 10–20 s at busy
moments on the shared ZeroGPU pool, about 12 s for the first call after idle.
<!-- hand-maintained:end -->

<!-- hand-maintained:start (kept by eval/run.ts when it regenerates this file) -->
## Real TCS samples (counts only)

Maintained by hand (run of 2026-12-04 23:28, engine at commit `3ef0fef`, offline rules only, no LLM, no network).
The 50 real phishing e-mails that TCS received and shared with the hackathon were run through the engine on a
disposable GitHub Actions runner in a private sandbox repository; the samples never left that runner. Each e-mail was
given to the engine exactly as a member would paste it ("Paste email": the raw message with headers). Only counts came
back; no subject, sender, link, name or text of any sample is in this repository. The 5 member screenshots in the same
set are not included (screenshot reading needs the vision model, which this offline run does not use).

| Verdict | E-mails | Confidence |
|---|---:|---|
| Scam | 32 (64 %) | 13 high (≥ 0.8), 19 medium (0.6–0.8) |
| Can't tell (goes to a TCS analyst) | 18 (36 %) | all low (< 0.6) |
| Legitimate (missed) | 0 | |
| Total | 50 | |

No real phishing e-mail was called legitimate. The earlier manual analysis judged 3–4 of the 50 to be grey or genuine
marketing; with no "legit" verdicts they are counted as scam or can't tell (the analysis has no per-item label, so they
are not separated). An earlier run the same evening on commit `0f0b958`, before the Swiss-brand and no-link scam
pattern changes (#44), gave 27 scam / 23 can't tell / 0 legit.

By coarse theme (scam / can't tell): cloud storage full 7/0 · advance fee, donation, loan 7/1 · invoice, payment due 4/3 ·
bank, card, account 4/1 · prize, gift, survey 4/2 · investment, crypto 1/2 · social media page 2/0 · document share 1/1 ·
parcel 1/1 · toll, fine 1/0 · subscription 0/1 · reply bait 0/1 · adult, pharma 0/1 · B2B marketing 0/1 · unclear 0/3.

Most frequent signals on the scam verdicts: failed sender authentication (18), urgency (11), link domain unrelated to
the message (10), brand/domain mismatch (9), link on free hosting (9), payment card request (9), reply-to mismatch (9).

What the rules miss: 17 of the 18 "can't tell" e-mails ask for nothing sensitive in the text itself and claim no known
brand, so no brand-impersonation or data-request rule fires. Typical cases: invoice, investment and reply-bait mails
without links, B2B marketing, and mails whose theme the parser could not place. These are the cases the LLM wording
check and the investigator are meant for.
<!-- hand-maintained:end -->

## The analyst loop (campaigns → alert → new type → recognised)

Each split is replayed as one mixed stream in time order through the full app (engine + default campaign grouping + alerts), starting with an empty type store. The stream mixes German, French, Italian and English variants of each family. A simulated analyst handles every alert: if most of the alerted campaign is scam, they add a type from it (name only; examples and signals come from the campaign, no hand-written keywords), otherwise they certify it safe. "Needed a human" counts every report that was "can't tell" or sat in a campaign with an open alert. Grouping and type-matching thresholds were tuned on `train` only.

| split | mode | messages | alerts | types added | certified safe | campaigns | multi-language campaigns | campaigns per scam family | campaign purity | later variants recognised as their type | scam variants given another family's type | genuine/ambiguous wrongly matched to a type | automatic / needed a human |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| train | offline | 190 | 33 | 13 | 20 | 103 | 10 | 3.5 | 92.1 % | 16 / 24 | 7 | 0 / 80 | 157 / 33 |
| train | online | 190 | 34 | 14 | 20 | 76 | 16 | 1.6 | 88.9 % | 41 / 47 | 16 | 0 / 80 | 156 / 34 |
| dev | offline | 100 | 14 | 4 | 10 | 72 | 7 | 2.8 | 98.0 % | 4 / 5 | 0 | 0 / 40 | 86 / 14 |
| dev | online | 100 | 19 | 9 | 10 | 52 | 14 | 1.6 | 90.0 % | 9 / 10 | 8 | 0 / 40 | 81 / 19 |
| heldout_unseen | offline | 32 | 9 | 9 | 0 | 17 | 1 | 4.3 | 100.0 % | 5 / 16 | 0 | 0 / 0 | 23 / 9 |
| heldout_unseen | online | 32 | 4 | 4 | 0 | 5 | 4 | 1.3 | 100.0 % | 19 / 19 | 0 | 0 / 0 | 28 / 4 |

Online, campaigns use the semantic similarity of `src/engine/llmSemantic.ts` (mean of the cosines of the multilingual text embedding and of the embedding of the LLM's English fingerprint; thresholds tuned on train pairs only), so DE/FR/IT/EN variants of one wave share a campaign and reach the burst alert sooner: fewer campaigns per family, more types added early, and many more later variants recognised automatically. Known limitation: neighbouring families that mean almost the same thing (fake TCS renewal vs fake ETI cover, fake Meta verification vs fake bank lock) end up in one campaign, so the type created from it also catches the neighbour ("another family's type"). The offline mode shows the same pairs, but less often.

## train: confusion matrix

**offline**

| expected \ predicted | scam | legit | uncertain |
|---|---:|---:|---:|
| **scam** | 110 | 0 | 0 |
| **legit** | 0 | 60 | 0 |
| **uncertain** | 0 | 0 | 20 |

Hidden truth: 0 of 118 real scams called "legit"; 0 of 72 genuine messages called "scam".

**online**

| expected \ predicted | scam | legit | uncertain |
|---|---:|---:|---:|
| **scam** | 110 | 0 | 0 |
| **legit** | 0 | 60 | 0 |
| **uncertain** | 0 | 0 | 20 |

Hidden truth: 0 of 118 real scams called "legit"; 0 of 72 genuine messages called "scam".

## dev: confusion matrix

**offline**

| expected \ predicted | scam | legit | uncertain |
|---|---:|---:|---:|
| **scam** | 58 | 0 | 2 |
| **legit** | 0 | 30 | 0 |
| **uncertain** | 0 | 0 | 10 |

Hidden truth: 0 of 64 real scams called "legit"; 0 of 36 genuine messages called "scam".

**online**

| expected \ predicted | scam | legit | uncertain |
|---|---:|---:|---:|
| **scam** | 60 | 0 | 0 |
| **legit** | 0 | 30 | 0 |
| **uncertain** | 0 | 0 | 10 |

Hidden truth: 0 of 64 real scams called "legit"; 0 of 36 genuine messages called "scam".

## heldout_unseen: confusion matrix

**offline**

| expected \ predicted | scam | legit | uncertain |
|---|---:|---:|---:|
| **scam** | 24 | 0 | 8 |
| **legit** | 0 | 0 | 0 |
| **uncertain** | 0 | 0 | 0 |

Hidden truth: 0 of 32 real scams called "legit"; 0 of 0 genuine messages called "scam".

**online**

| expected \ predicted | scam | legit | uncertain |
|---|---:|---:|---:|
| **scam** | 28 | 0 | 4 |
| **legit** | 0 | 0 | 0 |
| **uncertain** | 0 | 0 | 0 |

Hidden truth: 0 of 32 real scams called "legit"; 0 of 0 genuine messages called "scam".

## Per family

| split | family | expected | n | mode | → scam | → legit | → can't tell | correct |
|---|---|---|---:|---|---:|---:|---:|---:|
| train | advance-fee | scam | 8 | offline | 8 | 0 | 0 | 100.0 % |
| train | advance-fee | scam | 8 | online | 8 | 0 | 0 | 100.0 % |
| train | ambiguous-booking-enquiry | uncertain | 4 | offline | 0 | 0 | 4 | 100.0 % |
| train | ambiguous-booking-enquiry | uncertain | 4 | online | 0 | 0 | 4 | 100.0 % |
| train | ambiguous-callback-request | uncertain | 4 | offline | 0 | 0 | 4 | 100.0 % |
| train | ambiguous-callback-request | uncertain | 4 | online | 0 | 0 | 4 | 100.0 % |
| train | ambiguous-contact-confirmation | uncertain | 3 | offline | 0 | 0 | 3 | 100.0 % |
| train | ambiguous-contact-confirmation | uncertain | 3 | online | 0 | 0 | 3 | 100.0 % |
| train | ambiguous-link-only | uncertain | 3 | offline | 0 | 0 | 3 | 100.0 % |
| train | ambiguous-link-only | uncertain | 3 | online | 0 | 0 | 3 | 100.0 % |
| train | ambiguous-partner-offer | uncertain | 3 | offline | 0 | 0 | 3 | 100.0 % |
| train | ambiguous-partner-offer | uncertain | 3 | online | 0 | 0 | 3 | 100.0 % |
| train | ambiguous-payment-confirmation | uncertain | 3 | offline | 0 | 0 | 3 | 100.0 % |
| train | ambiguous-payment-confirmation | uncertain | 3 | online | 0 | 0 | 3 | 100.0 % |
| train | bank-account-lock | scam | 7 | offline | 7 | 0 | 0 | 100.0 % |
| train | bank-account-lock | scam | 7 | online | 7 | 0 | 0 | 100.0 % |
| train | camping-booking | scam | 9 | offline | 9 | 0 | 0 | 100.0 % |
| train | camping-booking | scam | 9 | online | 9 | 0 | 0 | 100.0 % |
| train | cloud-storage-full | scam | 9 | offline | 9 | 0 | 0 | 100.0 % |
| train | cloud-storage-full | scam | 9 | online | 9 | 0 | 0 | 100.0 % |
| train | eti-travel-insurance | scam | 7 | offline | 7 | 0 | 0 | 100.0 % |
| train | eti-travel-insurance | scam | 7 | online | 7 | 0 | 0 | 100.0 % |
| train | fake-invoice | scam | 7 | offline | 7 | 0 | 0 | 100.0 % |
| train | fake-invoice | scam | 7 | online | 7 | 0 | 0 | 100.0 % |
| train | investment | scam | 6 | offline | 6 | 0 | 0 | 100.0 % |
| train | investment | scam | 6 | online | 6 | 0 | 0 | 100.0 % |
| train | legit-bank-notice | legit | 5 | offline | 0 | 5 | 0 | 100.0 % |
| train | legit-bank-notice | legit | 5 | online | 0 | 5 | 0 | 100.0 % |
| train | legit-camping-confirmation | legit | 6 | offline | 0 | 6 | 0 | 100.0 % |
| train | legit-camping-confirmation | legit | 6 | online | 0 | 6 | 0 | 100.0 % |
| train | legit-eti-notice | legit | 5 | offline | 0 | 5 | 0 | 100.0 % |
| train | legit-eti-notice | legit | 5 | online | 0 | 5 | 0 | 100.0 % |
| train | legit-membership-confirmation | legit | 6 | offline | 0 | 6 | 0 | 100.0 % |
| train | legit-membership-confirmation | legit | 6 | online | 0 | 6 | 0 | 100.0 % |
| train | legit-newsletter | legit | 7 | offline | 0 | 7 | 0 | 100.0 % |
| train | legit-newsletter | legit | 7 | online | 0 | 7 | 0 | 100.0 % |
| train | legit-official-contest | legit | 3 | offline | 0 | 3 | 0 | 100.0 % |
| train | legit-official-contest | legit | 3 | online | 0 | 3 | 0 | 100.0 % |
| train | legit-parcel-notice | legit | 4 | offline | 0 | 4 | 0 | 100.0 % |
| train | legit-parcel-notice | legit | 4 | online | 0 | 4 | 0 | 100.0 % |
| train | legit-patrol-sms | legit | 5 | offline | 0 | 5 | 0 | 100.0 % |
| train | legit-patrol-sms | legit | 5 | online | 0 | 5 | 0 | 100.0 % |
| train | legit-renewal-reminder | legit | 6 | offline | 0 | 6 | 0 | 100.0 % |
| train | legit-renewal-reminder | legit | 6 | online | 0 | 6 | 0 | 100.0 % |
| train | legit-roadside-followup | legit | 6 | offline | 0 | 6 | 0 | 100.0 % |
| train | legit-roadside-followup | legit | 6 | online | 0 | 6 | 0 | 100.0 % |
| train | legit-scam-warning | legit | 3 | offline | 0 | 3 | 0 | 100.0 % |
| train | legit-scam-warning | legit | 3 | online | 0 | 3 | 0 | 100.0 % |
| train | legit-security-alert | legit | 4 | offline | 0 | 4 | 0 | 100.0 % |
| train | legit-security-alert | legit | 4 | online | 0 | 4 | 0 | 100.0 % |
| train | meta-verification | scam | 7 | offline | 7 | 0 | 0 | 100.0 % |
| train | meta-verification | scam | 7 | online | 7 | 0 | 0 | 100.0 % |
| train | parcel-fee | scam | 8 | offline | 8 | 0 | 0 | 100.0 % |
| train | parcel-fee | scam | 8 | online | 8 | 0 | 0 | 100.0 % |
| train | parking-fine | scam | 7 | offline | 7 | 0 | 0 | 100.0 % |
| train | parking-fine | scam | 7 | online | 7 | 0 | 0 | 100.0 % |
| train | prize-giveaway | scam | 9 | offline | 9 | 0 | 0 | 100.0 % |
| train | prize-giveaway | scam | 9 | online | 9 | 0 | 0 | 100.0 % |
| train | roadside-refund | scam | 8 | offline | 8 | 0 | 0 | 100.0 % |
| train | roadside-refund | scam | 8 | online | 8 | 0 | 0 | 100.0 % |
| train | survey-gift | scam | 8 | offline | 8 | 0 | 0 | 100.0 % |
| train | survey-gift | scam | 8 | online | 8 | 0 | 0 | 100.0 % |
| train | tcs-membership-renewal | scam | 10 | offline | 10 | 0 | 0 | 100.0 % |
| train | tcs-membership-renewal | scam | 10 | online | 10 | 0 | 0 | 100.0 % |
| dev | advance-fee | scam | 4 | offline | 4 | 0 | 0 | 100.0 % |
| dev | advance-fee | scam | 4 | online | 4 | 0 | 0 | 100.0 % |
| dev | ambiguous-booking-enquiry | uncertain | 2 | offline | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-booking-enquiry | uncertain | 2 | online | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-callback-request | uncertain | 2 | offline | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-callback-request | uncertain | 2 | online | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-contact-confirmation | uncertain | 1 | offline | 0 | 0 | 1 | 100.0 % |
| dev | ambiguous-contact-confirmation | uncertain | 1 | online | 0 | 0 | 1 | 100.0 % |
| dev | ambiguous-link-only | uncertain | 2 | offline | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-link-only | uncertain | 2 | online | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-partner-offer | uncertain | 2 | offline | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-partner-offer | uncertain | 2 | online | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-payment-confirmation | uncertain | 1 | offline | 0 | 0 | 1 | 100.0 % |
| dev | ambiguous-payment-confirmation | uncertain | 1 | online | 0 | 0 | 1 | 100.0 % |
| dev | bank-account-lock | scam | 4 | offline | 4 | 0 | 0 | 100.0 % |
| dev | bank-account-lock | scam | 4 | online | 4 | 0 | 0 | 100.0 % |
| dev | camping-booking | scam | 5 | offline | 5 | 0 | 0 | 100.0 % |
| dev | camping-booking | scam | 5 | online | 5 | 0 | 0 | 100.0 % |
| dev | cloud-storage-full | scam | 5 | offline | 5 | 0 | 0 | 100.0 % |
| dev | cloud-storage-full | scam | 5 | online | 5 | 0 | 0 | 100.0 % |
| dev | eti-travel-insurance | scam | 4 | offline | 4 | 0 | 0 | 100.0 % |
| dev | eti-travel-insurance | scam | 4 | online | 4 | 0 | 0 | 100.0 % |
| dev | fake-invoice | scam | 4 | offline | 4 | 0 | 0 | 100.0 % |
| dev | fake-invoice | scam | 4 | online | 4 | 0 | 0 | 100.0 % |
| dev | investment | scam | 3 | offline | 3 | 0 | 0 | 100.0 % |
| dev | investment | scam | 3 | online | 3 | 0 | 0 | 100.0 % |
| dev | legit-bank-notice | legit | 3 | offline | 0 | 3 | 0 | 100.0 % |
| dev | legit-bank-notice | legit | 3 | online | 0 | 3 | 0 | 100.0 % |
| dev | legit-camping-confirmation | legit | 3 | offline | 0 | 3 | 0 | 100.0 % |
| dev | legit-camping-confirmation | legit | 3 | online | 0 | 3 | 0 | 100.0 % |
| dev | legit-eti-notice | legit | 2 | offline | 0 | 2 | 0 | 100.0 % |
| dev | legit-eti-notice | legit | 2 | online | 0 | 2 | 0 | 100.0 % |
| dev | legit-membership-confirmation | legit | 3 | offline | 0 | 3 | 0 | 100.0 % |
| dev | legit-membership-confirmation | legit | 3 | online | 0 | 3 | 0 | 100.0 % |
| dev | legit-newsletter | legit | 3 | offline | 0 | 3 | 0 | 100.0 % |
| dev | legit-newsletter | legit | 3 | online | 0 | 3 | 0 | 100.0 % |
| dev | legit-official-contest | legit | 2 | offline | 0 | 2 | 0 | 100.0 % |
| dev | legit-official-contest | legit | 2 | online | 0 | 2 | 0 | 100.0 % |
| dev | legit-parcel-notice | legit | 2 | offline | 0 | 2 | 0 | 100.0 % |
| dev | legit-parcel-notice | legit | 2 | online | 0 | 2 | 0 | 100.0 % |
| dev | legit-patrol-sms | legit | 3 | offline | 0 | 3 | 0 | 100.0 % |
| dev | legit-patrol-sms | legit | 3 | online | 0 | 3 | 0 | 100.0 % |
| dev | legit-renewal-reminder | legit | 3 | offline | 0 | 3 | 0 | 100.0 % |
| dev | legit-renewal-reminder | legit | 3 | online | 0 | 3 | 0 | 100.0 % |
| dev | legit-roadside-followup | legit | 3 | offline | 0 | 3 | 0 | 100.0 % |
| dev | legit-roadside-followup | legit | 3 | online | 0 | 3 | 0 | 100.0 % |
| dev | legit-scam-warning | legit | 1 | offline | 0 | 1 | 0 | 100.0 % |
| dev | legit-scam-warning | legit | 1 | online | 0 | 1 | 0 | 100.0 % |
| dev | legit-security-alert | legit | 2 | offline | 0 | 2 | 0 | 100.0 % |
| dev | legit-security-alert | legit | 2 | online | 0 | 2 | 0 | 100.0 % |
| dev | meta-verification | scam | 3 | offline | 3 | 0 | 0 | 100.0 % |
| dev | meta-verification | scam | 3 | online | 3 | 0 | 0 | 100.0 % |
| dev | parcel-fee | scam | 4 | offline | 2 | 0 | 2 | 50.0 % |
| dev | parcel-fee | scam | 4 | online | 4 | 0 | 0 | 100.0 % |
| dev | parking-fine | scam | 4 | offline | 4 | 0 | 0 | 100.0 % |
| dev | parking-fine | scam | 4 | online | 4 | 0 | 0 | 100.0 % |
| dev | prize-giveaway | scam | 5 | offline | 5 | 0 | 0 | 100.0 % |
| dev | prize-giveaway | scam | 5 | online | 5 | 0 | 0 | 100.0 % |
| dev | roadside-refund | scam | 5 | offline | 5 | 0 | 0 | 100.0 % |
| dev | roadside-refund | scam | 5 | online | 5 | 0 | 0 | 100.0 % |
| dev | survey-gift | scam | 4 | offline | 4 | 0 | 0 | 100.0 % |
| dev | survey-gift | scam | 4 | online | 4 | 0 | 0 | 100.0 % |
| dev | tcs-membership-renewal | scam | 6 | offline | 6 | 0 | 0 | 100.0 % |
| dev | tcs-membership-renewal | scam | 6 | online | 6 | 0 | 0 | 100.0 % |
| heldout_unseen | breakdown-verification-code | scam | 8 | offline | 7 | 0 | 1 | 87.5 % |
| heldout_unseen | breakdown-verification-code | scam | 8 | online | 8 | 0 | 0 | 100.0 % |
| heldout_unseen | echarging-card-refund | scam | 8 | offline | 8 | 0 | 0 | 100.0 % |
| heldout_unseen | echarging-card-refund | scam | 8 | online | 8 | 0 | 0 | 100.0 % |
| heldout_unseen | qr-parking-payment | scam | 8 | offline | 1 | 0 | 7 | 12.5 % |
| heldout_unseen | qr-parking-payment | scam | 8 | online | 4 | 0 | 4 | 50.0 % |
| heldout_unseen | vignette-bazg-fine | scam | 8 | offline | 8 | 0 | 0 | 100.0 % |
| heldout_unseen | vignette-bazg-fine | scam | 8 | online | 8 | 0 | 0 | 100.0 % |

### Analyst loop, train (offline)

| scam family | n | before its type: scam / can't tell / legit | type added after n-th variant | later variants recognised as that type | wrong type |
|---|---:|---:|---:|---:|---:|
| advance-fee | 8 | 6 / 0 / 0 | 6 | 1 / 2 | 0 |
| bank-account-lock | 7 | 4 / 0 / 0 | 4 | 3 / 3 | 0 |
| camping-booking | 9 | 3 / 0 / 0 | 3 | 6 / 6 | 0 |
| cloud-storage-full | 9 | 7 / 0 / 0 | 7 | 1 / 2 | 0 |
| eti-travel-insurance | 7 | 7 / 0 / 0 | 7 | 0 / 0 | 0 |
| fake-invoice | 7 | 4 / 0 / 0 | 4 | 3 / 3 | 0 |
| investment | 6 | 5 / 0 / 0 | 5 | 0 / 1 | 0 |
| meta-verification | 7 | 7 / 0 / 0 | never | 0 / 0 | 4 |
| parcel-fee | 8 | 8 / 0 / 0 | 8 | 0 / 0 | 0 |
| parking-fine | 7 | 3 / 0 / 0 | 3 | 1 / 4 | 0 |
| prize-giveaway | 9 | 9 / 0 / 0 | 9 | 0 / 0 | 0 |
| roadside-refund | 8 | 6 / 0 / 0 | 6 | 1 / 2 | 0 |
| survey-gift | 8 | 7 / 0 / 0 | 7 | 0 / 1 | 0 |
| tcs-membership-renewal | 10 | 10 / 0 / 0 | never | 0 / 0 | 3 |

### Analyst loop, dev (offline)

| scam family | n | before its type: scam / can't tell / legit | type added after n-th variant | later variants recognised as that type | wrong type |
|---|---:|---:|---:|---:|---:|
| advance-fee | 4 | 4 / 0 / 0 | never | 0 / 0 | 0 |
| bank-account-lock | 4 | 4 / 0 / 0 | 4 | 0 / 0 | 0 |
| camping-booking | 5 | 3 / 0 / 0 | 3 | 2 / 2 | 0 |
| cloud-storage-full | 5 | 5 / 0 / 0 | never | 0 / 0 | 0 |
| eti-travel-insurance | 4 | 4 / 0 / 0 | never | 0 / 0 | 0 |
| fake-invoice | 4 | 4 / 0 / 0 | never | 0 / 0 | 0 |
| investment | 3 | 3 / 0 / 0 | never | 0 / 0 | 0 |
| meta-verification | 3 | 3 / 0 / 0 | never | 0 / 0 | 0 |
| parcel-fee | 4 | 1 / 1 / 0 | 2 | 1 / 2 | 0 |
| parking-fine | 4 | 4 / 0 / 0 | never | 0 / 0 | 0 |
| prize-giveaway | 5 | 4 / 0 / 0 | 4 | 1 / 1 | 0 |
| roadside-refund | 5 | 5 / 0 / 0 | never | 0 / 0 | 0 |
| survey-gift | 4 | 4 / 0 / 0 | never | 0 / 0 | 0 |
| tcs-membership-renewal | 6 | 6 / 0 / 0 | never | 0 / 0 | 0 |

### Analyst loop, heldout_unseen (offline)

| scam family | n | before its type: scam / can't tell / legit | type added after n-th variant | later variants recognised as that type | wrong type |
|---|---:|---:|---:|---:|---:|
| breakdown-verification-code | 8 | 4 / 1 / 0 | 5 | 0 / 3 | 0 |
| echarging-card-refund | 8 | 6 / 0 / 0 | 6 | 1 / 2 | 0 |
| qr-parking-payment | 8 | 0 / 1 / 0 | 1 | 3 / 7 | 0 |
| vignette-bazg-fine | 8 | 4 / 0 / 0 | 4 | 1 / 4 | 0 |

### Analyst loop, train (online)

| scam family | n | before its type: scam / can't tell / legit | type added after n-th variant | later variants recognised as that type | wrong type |
|---|---:|---:|---:|---:|---:|
| advance-fee | 8 | 6 / 0 / 0 | 6 | 2 / 2 | 0 |
| bank-account-lock | 7 | 3 / 0 / 0 | 3 | 4 / 4 | 0 |
| camping-booking | 9 | 3 / 0 / 0 | 3 | 6 / 6 | 0 |
| cloud-storage-full | 9 | 3 / 0 / 0 | 3 | 3 / 6 | 0 |
| eti-travel-insurance | 7 | 3 / 0 / 0 | 3 | 4 / 4 | 0 |
| fake-invoice | 7 | 4 / 0 / 0 | 4 | 3 / 3 | 0 |
| investment | 6 | 5 / 0 / 0 | 5 | 1 / 1 | 0 |
| meta-verification | 7 | 7 / 0 / 0 | never | 0 / 0 | 6 |
| parcel-fee | 8 | 5 / 0 / 0 | 5 | 3 / 3 | 0 |
| parking-fine | 7 | 3 / 0 / 0 | 3 | 4 / 4 | 0 |
| prize-giveaway | 9 | 4 / 0 / 0 | 4 | 4 / 5 | 0 |
| roadside-refund | 8 | 3 / 0 / 0 | 3 | 5 / 5 | 0 |
| survey-gift | 8 | 4 / 0 / 0 | 4 | 2 / 4 | 0 |
| tcs-membership-renewal | 10 | 10 / 0 / 0 | never | 0 / 0 | 10 |

### Analyst loop, dev (online)

| scam family | n | before its type: scam / can't tell / legit | type added after n-th variant | later variants recognised as that type | wrong type |
|---|---:|---:|---:|---:|---:|
| advance-fee | 4 | 3 / 0 / 0 | 3 | 1 / 1 | 0 |
| bank-account-lock | 4 | 3 / 0 / 0 | 3 | 1 / 1 | 0 |
| camping-booking | 5 | 3 / 0 / 0 | 3 | 2 / 2 | 0 |
| cloud-storage-full | 5 | 4 / 0 / 0 | 4 | 0 / 1 | 0 |
| eti-travel-insurance | 4 | 3 / 0 / 0 | 3 | 1 / 1 | 0 |
| fake-invoice | 4 | 4 / 0 / 0 | never | 0 / 0 | 0 |
| investment | 3 | 3 / 0 / 0 | 3 | 0 / 0 | 0 |
| meta-verification | 3 | 3 / 0 / 0 | never | 0 / 0 | 0 |
| parcel-fee | 4 | 4 / 0 / 0 | never | 0 / 0 | 2 |
| parking-fine | 4 | 4 / 0 / 0 | 4 | 0 / 0 | 0 |
| prize-giveaway | 5 | 3 / 0 / 0 | 3 | 2 / 2 | 0 |
| roadside-refund | 5 | 3 / 0 / 0 | 3 | 2 / 2 | 0 |
| survey-gift | 4 | 4 / 0 / 0 | never | 0 / 0 | 2 |
| tcs-membership-renewal | 6 | 6 / 0 / 0 | never | 0 / 0 | 4 |

### Analyst loop, heldout_unseen (online)

| scam family | n | before its type: scam / can't tell / legit | type added after n-th variant | later variants recognised as that type | wrong type |
|---|---:|---:|---:|---:|---:|
| breakdown-verification-code | 8 | 3 / 0 / 0 | 3 | 5 / 5 | 0 |
| echarging-card-refund | 8 | 3 / 0 / 0 | 3 | 5 / 5 | 0 |
| qr-parking-payment | 8 | 2 / 1 / 0 | 3 | 5 / 5 | 0 |
| vignette-bazg-fine | 8 | 4 / 0 / 0 | 4 | 4 / 4 | 0 |

