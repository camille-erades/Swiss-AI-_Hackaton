# Synthetic data for the TCS scam check

> ⚠️ **Never fetch, open, scan or resolve any link or domain in the dataset.**
> All domains except `tcs.ch` (and `admin.ch`, named only as a claimed brand) are
> invented, but anyone can register an invented name later. Treat every `href`
> as hostile data. A UI must show `href_safe` (host + `.invalid`, which can never
> resolve), never `href`. Do not paste these URLs into browsers, URL scanners or
> link-expansion services.

Location: [`prototype/data/synthetic/`](../prototype/data/synthetic/). Counts are
kept up to date in [`STATS.md`](../prototype/data/synthetic/STATS.md).

## What it is

322 labelled messages (e-mail, SMS, WhatsApp, Instagram DM) in German, French,
Italian and English, plus 15 rendered screenshots. It covers:

- **Scams** (214 by label) in 18 families, each sent as campaign waves of 8–16
  variants: changed wording, different domains and shorteners, language switches,
  look-alike Unicode letters and zero-width characters.
- **Legitimate messages** (90 with verdict `legit`): TCS-style membership,
  billing, newsletter, roadside follow-up, camping, ETI, patrol SMS, plus bank and
  parcel notices. Several are **hard legit** cases that look scary but are fine:
  a renewal reminder with a due date, a post-breakdown survey, a sign-in alert, an
  official contest reply, and a TCS warning that is full of scam vocabulary.
- **Ambiguous messages** (30 with verdict `uncertain`): link-only texts, a
  campsite enquiry from a free mailbox, "please call me back" from an unknown
  mobile, partner offers. The honest answer is "can't tell". `label` still records
  the hidden truth, so you can measure how often "can't tell" hides a scam.
- **Held-out unseen attacks**: 4 whole scam families that appear only in split
  `heldout_unseen` (see below).

It is meant for: building and testing the detection engine, campaign grouping,
the novelty / new-type alert, measuring false alarms, the OCR (screenshot) path,
and the live "unseen attack" demo.

## How it was made

- The themes, tricks, signal frequencies and language mix come from the
  **redacted statistics** of the real TCS samples (50 e-mails sent to TCS and 5
  member screenshots), not from their text. Examples of what was carried over as
  *patterns*: storage-full and invoice lures, Meta page-verification lures with
  Greek/Cyrillic letters, prize and survey-for-gift lures with a placeholder
  footer and an expired date, a campsite booking hijack over WhatsApp Business
  with a foreign number, advance-fee mails with a free-mail Reply-To, passing
  SPF/DKIM on scammer-owned domains, shorteners and free-hosting links, and
  real-domain decoy links next to the bad one.
- The families the real samples lacked were added: TCS membership renewal,
  roadside-assistance refund, ETI travel insurance, parking-fine SMS, and the
  4 held-out families.
- **Nothing was copied.** Every text was written for this dataset. People are
  fictional. Phone numbers use fiction ranges only: `+41 79 000 00 xx`,
  `+41 58 000 00 xx` (synthetic TCS numbers), `+44 7700 900xxx` (UK drama range)
  and `+1 202 555 01xx`. "Helvaria Bank", "ParcelNord", "AlpinRent", the
  campsite names and all social handles are fictional. Several real sending
  domains belong to hacked, innocent Swiss businesses; none of them is used.
- The validator compares the data against the sender and link domains, the
  handles and the subjects of the real-sample analysis (passed in by local path;
  those files are **not** in this repo). Current result: 0 leaks, checked against
  124 domains, 50 subjects and 1 handle.
- Generation is deterministic Node code with templates and a seeded random
  generator. There was no LLM or paid API, and no network access.
- Screenshots are HTML pages rendered with headless Chrome. They are text only,
  with neutral colours and initials instead of logos. The QR codes are random
  block patterns that **do not decode**; the intended target is stored in the
  message's `links[]` with `source: "qr-image"`.

## Schema (`messages.jsonl`, one object per line)

| Field | Notes |
|---|---|
| `id` | `syn-0001` … (inbox order by `received_at`) |
| `channel` | `email` \| `whatsapp` \| `sms` \| `instagram` |
| `language` | `de` \| `fr` \| `it` \| `en` |
| `label` | `scam` \| `legit`: the hidden truth |
| `family` | e.g. `tcs-membership-renewal`, `legit-newsletter`, `ambiguous-link-only` |
| `campaign_id` | variants of one wave share it; one campaign belongs to exactly one family |
| `split` | `train` \| `dev` \| `heldout_unseen` |
| `brand_claimed` | brand the message pretends to be (`TCS`, `Helvaria Bank`, `ParcelNord`, `BAZG`, `Meta`) or `null` |
| `received_at` | ISO timestamp (Nov–Dec 2026) |
| **email only** | `from_name`, `from_address`, `reply_to` (or `null`), `subject`, `body` (plain text; buttons appear as `[Button text]`), `links`, `attachments` `[{name, mime}]`, `auth` `{spf, dkim, dmarc}` (simulated receiving-side results) |
| **chat / SMS** | `sender_name`, `sender_handle_or_number`, optional `sender_meta` (`followers`, `posts`, `verified`, `business_account`, `business_name`, `joined`), `body`, `links` |
| `links[]` | `{text, href, href_safe, kind, source?}`. `text` is what the reader sees (button text, or the URL in chats). `kind`: `lookalike`, `random`, `free_hosting`, `shortener`, `unrelated`, `tracking`, `official`, `official-decoy` |
| `expected` | `{verdict: scam \| legit \| uncertain, signals: [ids], explanation_en}` |
| `variant` | `{template, mutations: [homoglyph \| zero-width \| link-text-mismatch]}` |
| `synthetic` | always `true` |

`expected.signals` ids are defined in
[`signals.json`](../prototype/data/synthetic/signals.json), each with a polarity
(`risk`, `benign` or `neutral`) and a one-line description. Most structural
signals are **derived from the message itself** (sender domain vs the
[`brands.json`](../prototype/data/synthetic/brands.json) allow-list, auth
results, Reply-To, link kinds, attachment names, look-alike letters, zero-width
characters). That way they match what a detector can actually observe. Content
signals (urgency, card request, refund lure …) come from the template.

The validator enforces a few rules: a `legit` item never carries a `risk`
signal, and every `scam` item has at least one.

`screenshots.jsonl` links each PNG to its `message_id` and repeats `label`,
`split` and `expected`. It also gives `visible_text`, the text that is shown in
the picture, which you can use as OCR ground truth.

## Numbers

| | n | share |
|---|---:|---:|
| **Total** | 322 | |
| label scam / legit | 214 / 108 | 66.5 % / 33.5 % |
| verdict scam / legit / uncertain | 202 / 90 / 30 | 62.7 % / 28.0 % / 9.3 % |
| split train / dev / heldout_unseen | 190 / 100 / 32 | 59.0 % / 31.1 % / 9.9 % |
| language de / fr / en / it | 158 / 66 / 63 / 35 | 49.1 / 20.5 / 19.6 / 10.9 % |
| channel email / sms / whatsapp / instagram | 196 / 83 / 29 / 14 | 60.9 / 25.8 / 9.0 / 4.3 % |
| campaigns | 68 | |
| screenshots | 15 | |

Tricks: 23 messages with look-alike letters, 15 with zero-width characters, 8
with an official decoy link next to the bad one, 8 QR lures, and 15 e-mails with
a Reply-To.

| Family | kind | n | train | dev | heldout |
|---|---|---:|---:|---:|---:|
| tcs-membership-renewal | scam | 16 | 10 | 6 | 0 |
| roadside-refund | scam | 13 | 8 | 5 | 0 |
| eti-travel-insurance | scam | 11 | 7 | 4 | 0 |
| camping-booking | scam | 14 | 9 | 5 | 0 |
| prize-giveaway | scam | 14 | 9 | 5 | 0 |
| survey-gift | scam | 12 | 8 | 4 | 0 |
| parking-fine | scam | 11 | 7 | 4 | 0 |
| cloud-storage-full | scam | 14 | 9 | 5 | 0 |
| fake-invoice | scam | 11 | 7 | 4 | 0 |
| parcel-fee | scam | 12 | 8 | 4 | 0 |
| bank-account-lock | scam | 11 | 7 | 4 | 0 |
| meta-verification | scam | 10 | 7 | 3 | 0 |
| advance-fee | scam | 12 | 8 | 4 | 0 |
| investment | scam | 9 | 6 | 3 | 0 |
| **echarging-card-refund** | scam | 8 | 0 | 0 | 8 |
| **qr-parking-payment** | scam | 8 | 0 | 0 | 8 |
| **breakdown-verification-code** | scam | 8 | 0 | 0 | 8 |
| **vignette-bazg-fine** | scam | 8 | 0 | 0 | 8 |
| legit-* (12 families) | legit | 90 | 60 | 30 | 0 |
| ambiguous-* (6 families) | uncertain | 30 | 20 | 10 | 0 |

The full per-family table is in [`STATS.md`](../prototype/data/synthetic/STATS.md).

Splits are **campaign-aware**. For scam families, the first wave is in `train`
and a later, differently worded wave (often on a different channel or with new
domains) is in `dev`. A detector is therefore tested on new waves of known
families. Legit and ambiguous families are split about 2:1 by item.

## The held-out rule

`heldout_unseen` holds four complete scam families that never occur in `train`
or `dev`:

| Family | Channel | Why it is hard |
|---|---|---|
| `echarging-card-refund` | email, SMS | New TCS product pretext (e-charging card), refund plus block threat |
| `qr-parking-payment` | email, WhatsApp | The link is hidden in a QR image, so link checks see nothing in the text |
| `breakdown-verification-code` | WhatsApp, SMS | **No link at all**: asks for the SMS code after a "recent breakdown" (account takeover) |
| `vignette-bazg-fine` | email, SMS | Government brand (customs), fine plus "discount if you pay in 48 h" |

**Do not look at these families to write rules, prompts, few-shot examples,
keyword lists or allow-lists.** Their whole point is to show that the system
reacts to an attack type it has never seen. In the demo, replay the variants of
one held-out campaign in order:

1. The first variants should come out as `scam` from generic signals, or as
   "can't tell".
2. Similar variants should group into one campaign and trigger the new-type alert.
3. After the analyst adds the type, the remaining variants should be recognised
   automatically.

Two signals occur only in the held-out split: `qr_code_lure` and
`verification_code_request`. The validator reports this as a warning, which is
expected.

## Regenerate or extend

```sh
node prototype/data/synthetic/scripts/generate.mjs            # messages.jsonl, signals.json, brands.json
node prototype/data/synthetic/scripts/render-screenshots.mjs  # PNGs + screenshots.jsonl (needs Google Chrome)
node prototype/data/synthetic/scripts/validate.mjs --write-stats \
     [--real-summary <local summary.json>] [--real-report <local REPORT.md>]
```

- The output is identical for the same `--seed` (default `tcs-synth-v1`).
  Changing the seed changes the wording, people, domains and mutations, but not
  the families or the counts.
- To add a family, add an object to a file in `scripts/families/`. Each family
  has campaigns (split, size, channel and language mix, senders, link pools,
  mutation rates) and templates per channel and language. Templates use
  `{{var}}` for values and `{a|b|c}` for alternative wordings.
- The validator exits non-zero on: schema errors, unknown signals, a held-out
  family leaking into train/dev, ratios outside the targets, phone numbers
  outside the fiction ranges, a non-`.invalid` `href_safe` on a non-official
  host, a screenshot that disagrees with its message, and (with the real-sample
  files) any real domain, handle or subject found in the data.

## Limits

- The data is template-based, so its wording is cleaner and more regular than
  real scams. Use it to test the pipeline, not to claim real-world accuracy.
  Report accuracy on the real TCS samples separately (redacted).
- Only one message spoofs an official sender domain with failing SPF/DMARC (a
  Helvaria Bank mail). The real samples had more of these (7/50, all from one
  campaign), so the `spoofed_official_domain` signal is under-represented here.
- There are no voice or call transcripts and no attachment contents: attachments
  are name + MIME only.
- `tcs.ch` link paths are illustrative and may not exist.
