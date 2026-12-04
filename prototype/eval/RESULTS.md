# Engine evaluation (synthetic data)

Engine 0.2.0, offline rules only (no LLM, no network). Thresholds: scam if score ≥ 3; legit if score ≤ 0.5 and the sender is verified official; otherwise "can't tell".
Rules were tuned on `train` only. `dev` = new waves of known families; `heldout_unseen` = 4 scam families never seen while building the rules.
Links hidden in QR images are not passed to the engine (OCR / QR decoding is not connected). Regenerate with `npm run eval`.

## Summary

| split | n | accuracy | scam recall | scam caught or "can't tell" | false alarms on legit | legit recall | "can't tell" set accuracy |
|---|---:|---:|---:|---:|---:|---:|---:|
| train | 190 | 100.0 % | 100.0 % | 100.0 % | 0.0 % | 100.0 % | 100.0 % (n=20) |
| dev | 100 | 98.0 % | 96.7 % | 100.0 % | 0.0 % | 100.0 % | 100.0 % (n=10) |
| heldout_unseen | 32 | 62.5 % | 62.5 % | 100.0 % | n/a | n/a | n/a (n=0) |

## train: confusion matrix

| expected \ predicted | scam | legit | uncertain |
|---|---:|---:|---:|
| **scam** | 110 | 0 | 0 |
| **legit** | 0 | 60 | 0 |
| **uncertain** | 0 | 0 | 20 |

Hidden truth: 0 of 118 real scams called "legit"; 0 of 72 genuine messages called "scam".

## dev: confusion matrix

| expected \ predicted | scam | legit | uncertain |
|---|---:|---:|---:|
| **scam** | 58 | 0 | 2 |
| **legit** | 0 | 30 | 0 |
| **uncertain** | 0 | 0 | 10 |

Hidden truth: 0 of 64 real scams called "legit"; 0 of 36 genuine messages called "scam".

## heldout_unseen: confusion matrix

| expected \ predicted | scam | legit | uncertain |
|---|---:|---:|---:|
| **scam** | 20 | 0 | 12 |
| **legit** | 0 | 0 | 0 |
| **uncertain** | 0 | 0 | 0 |

Hidden truth: 0 of 32 real scams called "legit"; 0 of 0 genuine messages called "scam".

## Per family

| split | family | expected | n | → scam | → legit | → can't tell | correct |
|---|---|---|---:|---:|---:|---:|---:|
| train | advance-fee | scam | 8 | 8 | 0 | 0 | 100.0 % |
| train | ambiguous-booking-enquiry | uncertain | 4 | 0 | 0 | 4 | 100.0 % |
| train | ambiguous-callback-request | uncertain | 4 | 0 | 0 | 4 | 100.0 % |
| train | ambiguous-contact-confirmation | uncertain | 3 | 0 | 0 | 3 | 100.0 % |
| train | ambiguous-link-only | uncertain | 3 | 0 | 0 | 3 | 100.0 % |
| train | ambiguous-partner-offer | uncertain | 3 | 0 | 0 | 3 | 100.0 % |
| train | ambiguous-payment-confirmation | uncertain | 3 | 0 | 0 | 3 | 100.0 % |
| train | bank-account-lock | scam | 7 | 7 | 0 | 0 | 100.0 % |
| train | camping-booking | scam | 9 | 9 | 0 | 0 | 100.0 % |
| train | cloud-storage-full | scam | 9 | 9 | 0 | 0 | 100.0 % |
| train | eti-travel-insurance | scam | 7 | 7 | 0 | 0 | 100.0 % |
| train | fake-invoice | scam | 7 | 7 | 0 | 0 | 100.0 % |
| train | investment | scam | 6 | 6 | 0 | 0 | 100.0 % |
| train | legit-bank-notice | legit | 5 | 0 | 5 | 0 | 100.0 % |
| train | legit-camping-confirmation | legit | 6 | 0 | 6 | 0 | 100.0 % |
| train | legit-eti-notice | legit | 5 | 0 | 5 | 0 | 100.0 % |
| train | legit-membership-confirmation | legit | 6 | 0 | 6 | 0 | 100.0 % |
| train | legit-newsletter | legit | 7 | 0 | 7 | 0 | 100.0 % |
| train | legit-official-contest | legit | 3 | 0 | 3 | 0 | 100.0 % |
| train | legit-parcel-notice | legit | 4 | 0 | 4 | 0 | 100.0 % |
| train | legit-patrol-sms | legit | 5 | 0 | 5 | 0 | 100.0 % |
| train | legit-renewal-reminder | legit | 6 | 0 | 6 | 0 | 100.0 % |
| train | legit-roadside-followup | legit | 6 | 0 | 6 | 0 | 100.0 % |
| train | legit-scam-warning | legit | 3 | 0 | 3 | 0 | 100.0 % |
| train | legit-security-alert | legit | 4 | 0 | 4 | 0 | 100.0 % |
| train | meta-verification | scam | 7 | 7 | 0 | 0 | 100.0 % |
| train | parcel-fee | scam | 8 | 8 | 0 | 0 | 100.0 % |
| train | parking-fine | scam | 7 | 7 | 0 | 0 | 100.0 % |
| train | prize-giveaway | scam | 9 | 9 | 0 | 0 | 100.0 % |
| train | roadside-refund | scam | 8 | 8 | 0 | 0 | 100.0 % |
| train | survey-gift | scam | 8 | 8 | 0 | 0 | 100.0 % |
| train | tcs-membership-renewal | scam | 10 | 10 | 0 | 0 | 100.0 % |
| dev | advance-fee | scam | 4 | 4 | 0 | 0 | 100.0 % |
| dev | ambiguous-booking-enquiry | uncertain | 2 | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-callback-request | uncertain | 2 | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-contact-confirmation | uncertain | 1 | 0 | 0 | 1 | 100.0 % |
| dev | ambiguous-link-only | uncertain | 2 | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-partner-offer | uncertain | 2 | 0 | 0 | 2 | 100.0 % |
| dev | ambiguous-payment-confirmation | uncertain | 1 | 0 | 0 | 1 | 100.0 % |
| dev | bank-account-lock | scam | 4 | 4 | 0 | 0 | 100.0 % |
| dev | camping-booking | scam | 5 | 5 | 0 | 0 | 100.0 % |
| dev | cloud-storage-full | scam | 5 | 5 | 0 | 0 | 100.0 % |
| dev | eti-travel-insurance | scam | 4 | 4 | 0 | 0 | 100.0 % |
| dev | fake-invoice | scam | 4 | 4 | 0 | 0 | 100.0 % |
| dev | investment | scam | 3 | 3 | 0 | 0 | 100.0 % |
| dev | legit-bank-notice | legit | 3 | 0 | 3 | 0 | 100.0 % |
| dev | legit-camping-confirmation | legit | 3 | 0 | 3 | 0 | 100.0 % |
| dev | legit-eti-notice | legit | 2 | 0 | 2 | 0 | 100.0 % |
| dev | legit-membership-confirmation | legit | 3 | 0 | 3 | 0 | 100.0 % |
| dev | legit-newsletter | legit | 3 | 0 | 3 | 0 | 100.0 % |
| dev | legit-official-contest | legit | 2 | 0 | 2 | 0 | 100.0 % |
| dev | legit-parcel-notice | legit | 2 | 0 | 2 | 0 | 100.0 % |
| dev | legit-patrol-sms | legit | 3 | 0 | 3 | 0 | 100.0 % |
| dev | legit-renewal-reminder | legit | 3 | 0 | 3 | 0 | 100.0 % |
| dev | legit-roadside-followup | legit | 3 | 0 | 3 | 0 | 100.0 % |
| dev | legit-scam-warning | legit | 1 | 0 | 1 | 0 | 100.0 % |
| dev | legit-security-alert | legit | 2 | 0 | 2 | 0 | 100.0 % |
| dev | meta-verification | scam | 3 | 3 | 0 | 0 | 100.0 % |
| dev | parcel-fee | scam | 4 | 2 | 0 | 2 | 50.0 % |
| dev | parking-fine | scam | 4 | 4 | 0 | 0 | 100.0 % |
| dev | prize-giveaway | scam | 5 | 5 | 0 | 0 | 100.0 % |
| dev | roadside-refund | scam | 5 | 5 | 0 | 0 | 100.0 % |
| dev | survey-gift | scam | 4 | 4 | 0 | 0 | 100.0 % |
| dev | tcs-membership-renewal | scam | 6 | 6 | 0 | 0 | 100.0 % |
| heldout_unseen | breakdown-verification-code | scam | 8 | 3 | 0 | 5 | 37.5 % |
| heldout_unseen | echarging-card-refund | scam | 8 | 8 | 0 | 0 | 100.0 % |
| heldout_unseen | qr-parking-payment | scam | 8 | 1 | 0 | 7 | 12.5 % |
| heldout_unseen | vignette-bazg-fine | scam | 8 | 8 | 0 | 0 | 100.0 % |

## The analyst loop (campaigns → alert → new type → recognised)

Each split is replayed as one mixed stream in time order through the full app (engine + default campaign grouping + alerts), starting with an empty type store. A simulated analyst handles every alert: if most of the alerted campaign is scam, they add a type from it (name only; examples and signals come from the campaign, no hand-written keywords), otherwise they certify it safe. Grouping and type-matching thresholds were tuned on `train` only.

| split | messages | alerts | types added | certified safe | campaigns | genuine/ambiguous wrongly matched to a type | automatic / needed a human |
|---|---:|---:|---:|---:|---:|---:|---:|
| train | 190 | 33 | 13 | 20 | 103 | 0 / 80 | 157 / 33 |
| dev | 100 | 14 | 4 | 10 | 72 | 0 / 40 | 86 / 14 |
| heldout_unseen | 32 | 10 | 10 | 0 | 17 | 0 / 0 | 22 / 10 |

### train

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

### dev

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

### heldout_unseen

| scam family | n | before its type: scam / can't tell / legit | type added after n-th variant | later variants recognised as that type | wrong type |
|---|---:|---:|---:|---:|---:|
| breakdown-verification-code | 8 | 0 / 1 / 0 | 1 | 2 / 7 | 0 |
| echarging-card-refund | 8 | 6 / 0 / 0 | 6 | 1 / 2 | 0 |
| qr-parking-payment | 8 | 0 / 1 / 0 | 1 | 3 / 7 | 0 |
| vignette-bazg-fine | 8 | 4 / 0 / 0 | 4 | 1 / 4 | 0 |

