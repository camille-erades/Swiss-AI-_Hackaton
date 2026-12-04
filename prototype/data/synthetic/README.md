# Synthetic scam / legit message set

> ⚠️ **Never fetch, open or resolve any link or domain in this folder.**
> Every domain except `tcs.ch` (and `admin.ch`, named only as a claimed brand) is
> invented for this dataset, but invented names can still be registered by
> somebody else at any time. Treat every `href` as hostile data.
> In a UI, render **`href_safe`** (the same URL with `.invalid` appended to the
> host, which can never resolve), never `href`. Do not paste these URLs into
> browsers, scanners or URL-expansion services.

All messages are **synthetic** (`"synthetic": true`). They were written for the
Swiss {ai} Weeks TCS challenge, using only the *statistics* of the redacted TCS
sample analysis (themes, tricks, languages, signal frequencies). No real text,
sender, domain, name, phone number or URL was copied. People are fictional;
phone numbers use fiction ranges (`+41 79 000 00 xx`, `+41 58 000 00 xx`,
`+44 7700 900xxx`, `+1 202 555 01xx`). "Helvaria Bank", "ParcelNord", "AlpinRent"
and all campsite names are fictional. No logos are used anywhere.

Full documentation: [`docs/synthetic-data.md`](../../../docs/synthetic-data.md).
Counts: [`STATS.md`](STATS.md).

## Files

| File | What |
|---|---|
| `messages.jsonl` | 322 messages, one JSON object per line |
| `screenshots/*.png` | 15 rendered chat / e-mail screenshots (OCR input path) |
| `screenshots/html/*.html` | the HTML each PNG was rendered from |
| `screenshots.jsonl` | sidecar: PNG → message id + ground truth + visible text |
| `signals.json` | vocabulary of `expected.signals` ids (risk / benign / neutral) |
| `brands.json` | synthetic allow-list: official domains, handles, numbers, shorteners |
| `STATS.md`, `stats.json` | counts per split, label, verdict, language, channel, family |
| `scripts/` | generator, validator, screenshot renderer |

## Held-out rule

Split `heldout_unseen` holds 4 whole scam families that never appear in
`train` or `dev`: `echarging-card-refund`, `qr-parking-payment`,
`breakdown-verification-code`, `vignette-bazg-fine`. **Do not look at them to
write rules, prompts, few-shot examples or allow-lists.** They exist for the live
"unseen attack" demo and for measuring generalisation.

## Regenerate

```sh
node prototype/data/synthetic/scripts/generate.mjs            # messages.jsonl, signals.json, brands.json
node prototype/data/synthetic/scripts/render-screenshots.mjs  # PNGs + screenshots.jsonl (needs Google Chrome)
node prototype/data/synthetic/scripts/validate.mjs --write-stats
```

Output is deterministic for a given `--seed` (default `tcs-synth-v1`).
