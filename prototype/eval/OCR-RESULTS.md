# OCR evaluation (synthetic screenshots)

15 rendered screenshots (`data/synthetic/screenshots/`, ground truth in `screenshots.jsonl` + `messages.jsonl`).
Each screenshot is sent **alone** (no text, no sender, no channel), as a member would share it.
Verdicts use the offline wording rules, with no LLM wording check, to isolate the effect of OCR.
"Text baseline" is the same message pasted as text *with* the metadata a screenshot cannot show: e-mail authentication results and link targets hidden behind buttons.
Readers: **vision model** = a large open-weight vision-language model on a chat-completions endpoint (temperature 0). **On-device** = macOS built-in text recognition, offline.
Regenerate: `node --env-file=<secrets> --env-file=<settings> eval/ocr-eval.ts` (`--offline` for the on-device reader only). Readings are cached locally in `var/`.

## Summary

| reader | read OK | body CER (median) | body CER (mean) | full-text CER (mean) | visible links found | wrong link hosts | sender id found | app detected | QR flag correct | verdict = expected | text baseline = expected |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| vision model | 15/15 | 0.0 % | 0.8 % | 22.8 % | 4/4 | 0 | 13/15 | 15/15 | 15/15 | 11/15 | 13/15 |
| on-device (macOS) | 15/15 | 0.9 % | 2.8 % | 25.0 % | 4/4 | 0 | 13/15 | 15/15 | 14/15 | 11/15 | 13/15 |
| both (cross-check) | 15/15 | 0.0 % | 0.8 % | 22.8 % | 4/4 | 0 | 13/15 | 15/15 | 15/15 | 11/15 | 13/15 |

CER = character error rate (edit distance / reference length, whitespace collapsed). "Body" compares the message text the reader isolated with the dataset body. "Full text" compares all text read with the visible text, so app chrome such as times and dates counts as errors. Emoji count as characters.

Hidden truth: no screenshot of a real scam (label `scam`) was called "legit" by any reader:
- vision model: 0 scams called legit; 0 genuine messages called scam.
- on-device (macOS): 0 scams called legit; 0 genuine messages called scam.
- both (cross-check): 0 scams called legit; 0 genuine messages called scam.

## Per screenshot

| screenshot | expected | text baseline | vision model: verdict (body CER, links) | on-device (macOS): verdict (body CER, links) | both (cross-check): verdict (body CER, links) | OCR reasons (both (cross-check)) |
|---|---|---|---|---|---|---|
| shot-01-instagram-prize-giveaway.png | scam | scam | scam (0.0 %, 0/0) | scam (6.5 %, 0/0) | scam (0.0 %, 0/0) | ocr_read |
| shot-02-instagram-prize-giveaway.png | scam | scam | scam (0.0 %, 0/0) | scam (10.1 %, 0/0) | scam (0.0 %, 0/0) | ocr_read |
| shot-03-whatsapp-camping-booking.png | scam | scam | scam (0.0 %, 1/1) | scam (0.0 %, 1/1) | scam (0.0 %, 1/1) | ocr_read |
| shot-04-email-survey-gift.png | scam | scam | scam (0.0 %, 0/0) | scam (0.4 %, 0/0) | scam (0.0 %, 0/0) | ocr_read |
| shot-05-email-tcs-membership-renewal.png | scam | scam | scam (0.0 %, 0/0) | scam (0.0 %, 0/0) | scam (0.0 %, 0/0) | ocr_read |
| shot-06-email-meta-verification.png | scam | scam | scam (0.0 %, 0/0) | scam (1.3 %, 0/0) | scam (0.0 %, 0/0) | ocr_read |
| shot-07-sms-parcel-fee.png | scam | scam | scam (0.0 %, 1/1) | scam (1.6 %, 1/1) | scam (0.0 %, 1/1) | ocr_read |
| shot-08-sms-parking-fine.png | scam | scam | scam (0.0 %, 1/1) | scam (0.0 %, 1/1) | scam (0.0 %, 1/1) | ocr_read |
| shot-09-whatsapp-investment.png | scam | scam | scam (0.9 %, 1/1) | scam (1.9 %, 1/1) | scam (0.9 %, 1/1) | ocr_read |
| shot-10-whatsapp-legit-camping-confirmation.png | legit | legit | uncertain (0.0 %, 0/0) | uncertain (0.6 %, 0/0) | uncertain (0.0 %, 0/0) | ocr_read |
| shot-11-sms-legit-patrol-sms.png | legit | legit | legit (0.0 %, 0/0) | legit (0.9 %, 0/0) | legit (0.0 %, 0/0) | ocr_read |
| shot-12-email-legit-renewal-reminder.png | legit | legit | uncertain (0.0 %, 0/0) | uncertain (6.7 %, 0/0) | uncertain (0.0 %, 0/0) | ocr_read |
| shot-13-sms-ambiguous-callback-request.png | uncertain | uncertain | uncertain (0.0 %, 0/0) | uncertain (0.7 %, 0/0) | uncertain (0.0 %, 0/0) | ocr_read |
| shot-14-whatsapp-breakdown-verification-code.png | scam | uncertain | uncertain (0.0 %, 0/0) | uncertain (0.0 %, 0/0) | uncertain (0.0 %, 0/0) | ocr_read |
| shot-15-whatsapp-qr-parking-payment.png | scam | uncertain | uncertain (11.0 %, 0/0) | uncertain (11.0 %, 0/0) | uncertain (11.0 %, 0/0) | ocr_qr_code, ocr_read |

## Notes

- **Speed / cost** (first, uncached reading): vision model 7.0 s per screenshot, about 2597 tokens; on-device 0.2 s per screenshot, free, offline.
- **Misses are not reading errors.** Every reader reads the text almost perfectly. The verdict misses fall into two groups. (1) Genuine messages whose proof is not visible: a verified WhatsApp Business chat without its number, and an official e-mail without authentication results. These get "can't tell" instead of "legit", which is the honest answer. (2) Two held-out scam families (verification-code request, QR payment lure) that the offline rules also miss when the text is pasted ("text baseline"). Those depend on the wording check, not on OCR.
- **What a screenshot cannot show.** E-mail screenshots carry no SPF/DKIM/DMARC results, and a button hides its link target. A genuine e-mail from an official domain therefore cannot be confirmed as "legit" from a screenshot alone; the honest answer is "can't tell". A scam e-mail still gets caught on the sender domain and the wording.
- **QR codes** are detected and reported ("QR code present"), never decoded or opened. The synthetic QR codes do not decode by design.
- **Cross-check.** The on-device reader double-checks the vision model. If a web address is read differently, or fewer than 60 % of the words match, the member sees an "uncertain reading" reason. This guards against a model "correcting" a look-alike domain into the real one.
- Links read from images are hostile data: they are passed to the link checks like pasted links and never fetched.
