// Signal vocabulary (written to signals.json) and the synthetic brand allow-list
// (written to brands.json). polarity: risk | benign | neutral.

export const SIGNALS = {
  // sender / header
  brand_domain_mismatch: ['risk', 'Sender name claims a brand but the sending domain is not on that brand\'s allow-list.'],
  spoofed_official_domain: ['risk', 'From address uses an official domain but SPF/DMARC fail.'],
  auth_fail: ['risk', 'SPF, DKIM or DMARC failed.'],
  reply_to_mismatch: ['risk', 'Reply-To is on a different domain than From.'],
  freemail_sender: ['risk', 'Sent from a free mailbox (gmail, outlook, ...).'],
  freemail_reply_to: ['risk', 'Replies go to a free mailbox.'],
  unrelated_sender_domain: ['risk', 'Sending domain has nothing to do with the content (e.g. a carpentry or university mailbox).'],
  homoglyph_in_name: ['risk', 'Look-alike Greek/Cyrillic letters inside a Latin brand or sender name.'],
  zero_width_chars: ['risk', 'Invisible zero-width characters inserted into words.'],
  lookalike_handle: ['risk', 'Social handle imitates the official one (extra underscores, dots, suffixes).'],
  low_follower_account: ['risk', 'Account claiming a big brand has very few followers or posts.'],
  unofficial_number: ['risk', 'Message claims a brand but comes from a number not on its allow-list.'],
  foreign_number: ['risk', 'Foreign country code for a Swiss service.'],
  whatsapp_name_mismatch: ['risk', 'WhatsApp Business name does not match the brand claimed in the text.'],
  fake_reply_thread: ['risk', 'Subject starts with Re:/Aw: but there is no earlier conversation.'],
  all_caps_subject: ['risk', 'Subject written in capitals.'],
  emoji_heavy: ['risk', 'Many emoji, typical for prize lures.'],
  // links
  lookalike_domain: ['risk', 'Link or sender domain contains the brand name but is not the brand\'s domain.'],
  link_domain_unrelated: ['risk', 'Link points to a domain unrelated to the claimed sender.'],
  random_string_domain: ['risk', 'Link domain is a random-looking string.'],
  url_shortener: ['risk', 'Link hidden behind a URL shortener.'],
  free_hosting: ['risk', 'Link on a free hosting / app platform sub-domain.'],
  link_text_mismatch: ['risk', 'Visible link text shows one address, the real target is another.'],
  qr_code_lure: ['risk', 'Asks you to scan a QR code to pay or log in.'],
  // attachments
  risky_attachment_html: ['risk', 'HTML/SVG attachment pretending to be a document.'],
  risky_attachment_archive: ['risk', 'Archive attachment (.zip/.rar/.arj) on an invoice or order.'],
  double_extension: ['risk', 'File name with a double extension such as .pdf.html.'],
  // content
  urgency: ['risk', 'Pressure to act now (today, 24 h, 48 h).'],
  threat_of_loss: ['risk', 'Threat of losing a service, cover, files or account.'],
  prize_unexpected: ['risk', 'A prize or gift you never entered for.'],
  survey_for_gift: ['risk', 'Short survey in exchange for a valuable gift.'],
  small_fee_request: ['risk', 'Asks for a small fee (shipping, customs, renewal) to unlock something.'],
  payment_card_request: ['risk', 'Asks you to enter or confirm card details.'],
  credential_request: ['risk', 'Asks you to log in or confirm your identity via a link.'],
  verification_code_request: ['risk', 'Asks you to send back a code you received by SMS/app.'],
  refund_lure: ['risk', 'Promises a refund or reimbursement you must claim.'],
  money_amount_large: ['risk', 'Large sums of money (donation, inheritance, lottery).'],
  advance_fee_reply: ['risk', 'Asks you to reply with personal details to receive money.'],
  guaranteed_return: ['risk', 'Promises high or guaranteed investment returns.'],
  generic_greeting: ['risk', 'Generic greeting instead of your name.'],
  unexpected_booking: ['risk', 'Confirms or asks about a booking you may not recognise.'],
  language_mismatch: ['risk', 'Language does not fit the sender or context.'],
  placeholder_footer: ['risk', 'Placeholder address or contact data in the footer.'],
  expired_offer: ['risk', 'Offer date already expired or inconsistent.'],
  unexpected_invoice: ['risk', 'Invoice or payment demand for something you did not order.'],
  pretext_recent_service: ['risk', 'Refers to a recent real-looking service event to gain trust.'],
  fine_threat: ['risk', 'Threatens a fine, surcharge or legal step.'],
  // benign evidence
  official_sender_domain: ['benign', 'Sending domain is on the brand allow-list and authentication passes.'],
  auth_aligned: ['benign', 'SPF, DKIM and DMARC pass and align with the From domain.'],
  official_links_only: ['benign', 'All links point to the brand\'s official domain.'],
  no_links: ['neutral', 'Contains no links (common in harmless mail, but also in reply-based scams).'],
  no_sensitive_request: ['benign', 'Asks for no payment, card, password or code.'],
  official_handle: ['benign', 'Comes from the official, verified social account.'],
  official_number: ['benign', 'Comes from a number on the brand allow-list.'],
  known_reference: ['benign', 'Mentions a reference that the member can check in the official app.'],
  points_to_official_app: ['benign', 'Tells you to act in the official app or website yourself, not through a link.'],
  known_contact: ['benign', 'From a personal contact already in the address book.'],
  scary_but_benign: ['neutral', 'Contains deadline or warning wording that is normal for this kind of message.'],
  // uncertainty
  insufficient_context: ['neutral', 'Too little content to decide.'],
  link_only: ['neutral', 'Only a link and a greeting.'],
  unknown_sender: ['neutral', 'Sender is unknown and not clearly impersonating anyone.'],
  no_brand_claim: ['neutral', 'Does not claim to be any brand.'],
  reply_bait_possible: ['neutral', 'Could be harmless or a first contact to start a scam conversation.'],
  tracking_redirect: ['neutral', 'Links go through an e-mail-marketing click tracker.'],
};

// Synthetic allow-list. TCS uses its real public domain tcs.ch; every other
// brand, handle and number below is fictional and exists only in this dataset.
export const BRANDS = {
  TCS: {
    official_domains: ['tcs.ch'],
    official_handles: { instagram: ['tcs.synthetic.official'] },
    official_numbers: ['+41 58 000 00 10', '+41 58 000 00 11'],
    sms_sender_ids: ['TCS'],
    note: 'Domain tcs.ch is real. Handles and numbers are SYNTHETIC placeholders, not real TCS accounts.',
  },
  'Helvaria Bank': {
    official_domains: ['helvaria-bank.ch'],
    official_numbers: ['+41 58 000 00 20'],
    sms_sender_ids: ['Helvaria'],
    note: 'Fictional bank.',
  },
  ParcelNord: {
    official_domains: ['parcelnord.ch'],
    official_numbers: [],
    sms_sender_ids: ['ParcelNord'],
    note: 'Fictional parcel carrier.',
  },
  BAZG: {
    official_domains: ['admin.ch'],
    official_numbers: [],
    sms_sender_ids: [],
    note: 'Swiss federal customs. Real domain admin.ch; used only as the claimed brand in held-out scams.',
  },
  Meta: {
    official_domains: ['facebookmail.com', 'meta.com'],
    official_numbers: [],
    sms_sender_ids: [],
    note: 'Claimed brand in page-verification scams. No real Meta mail is in the dataset.',
  },
};

export const SHORTENERS = ['bit.ly', 'tinyurl.com', 't.ly', 'cutt.ly', 'is.gd'];
export const FREE_HOSTING_SUFFIXES = ['pages.dev', 'web.app', 'r2.dev', 'netlify.app', 'glitch.me'];
export const FREEMAIL = ['gmail.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'gmx.net', 'proton.me'];

export function brandOf(host) {
  for (const [name, b] of Object.entries(BRANDS)) {
    if (b.official_domains.some((d) => host === d || host.endsWith('.' + d))) return name;
  }
  return null;
}
