// Signal catalogue: weight (risk score contribution) + plain-language English reason.
// Ids follow data/synthetic/signals.json; a few engine-only ids are added (ip_host, punycode_domain, ...).
// Positive weight = points to scam, negative = points to legit, 0 = context only.

export interface Hit {
  signal: string;
  /** Optional detail inserted into the reason, e.g. the domain or the matched phrase. */
  detail?: string;
  /** Override the catalogue weight (e.g. weaker when only seen by the LLM). */
  weight?: number;
}

export interface SignalDef {
  weight: number;
  text: (d?: string) => string;
}

const q = (d?: string) => (d ? ` (${d})` : '');

export const SIGNALS: Record<string, SignalDef> = {
  // --- sender ---
  spoofed_official_domain: { weight: 3, text: (d) => `The sender pretends to use an official address${q(d)}, but the e-mail failed the authenticity checks (SPF/DMARC).` },
  brand_domain_mismatch: { weight: 2, text: (d) => `The sender claims to be a known organisation, but the address is not one of its official domains${q(d)}.` },
  auth_fail: { weight: 1, text: (d) => `The e-mail failed sender authenticity checks${q(d)}.` },
  reply_to_mismatch: { weight: 1, text: (d) => `Replies would go to a different address than the sender${q(d)}.` },
  freemail_sender: { weight: 0.5, text: (d) => `Sent from a free mailbox${q(d)}.` },
  freemail_sender_brand: { weight: 2, text: (d) => `Claims to be an organisation but writes from a free mailbox${q(d)}. Companies use their own domain.` },
  freemail_reply_to: { weight: 1.5, text: (d) => `Replies would go to a free private mailbox${q(d)}.` },
  unrelated_sender_domain: { weight: 0.75, text: (d) => `The sending domain has nothing to do with the sender name or content${q(d)}.` },
  homoglyph_in_name: { weight: 2, text: (d) => `Look-alike letters from other alphabets are hidden in a name${q(d)}, a trick to imitate a real brand.` },
  zero_width_chars: { weight: 1.5, text: () => 'Invisible characters are hidden inside words, a trick to slip past spam filters.' },
  lookalike_handle: { weight: 2, text: (d) => `The account name imitates an official one but is not it${q(d)}.` },
  low_follower_account: { weight: 1, text: (d) => `The account claims to be a big brand but has very few followers or posts${q(d)}.` },
  unofficial_number: { weight: 1.5, text: (d) => `The message claims to come from an organisation, but the number is not one of its official numbers${q(d)}.` },
  foreign_number: { weight: 1, text: (d) => `Sent from a foreign phone number${q(d)}.` },
  whatsapp_name_mismatch: { weight: 1.5, text: (d) => `The WhatsApp Business name does not match the organisation named in the message${q(d)}.` },
  fake_reply_thread: { weight: 1, text: () => 'The subject pretends to be a reply ("Re:"/"Aw:") although there is no earlier conversation.' },
  all_caps_subject: { weight: 0.5, text: () => 'The subject is written in capital letters.' },
  emoji_heavy: { weight: 0.5, text: () => 'Lots of emoji, typical for prize lures.' },
  // --- links ---
  lookalike_domain: { weight: 2, text: (d) => `A link or address imitates a brand's domain but is not the real one${q(d)}.` },
  link_domain_unrelated: { weight: 1, text: (d) => `The link goes to a website that does not belong to the claimed sender${q(d)}.` },
  random_string_domain: { weight: 1, text: (d) => `The link goes to a random-looking web address${q(d)}.` },
  url_shortener: { weight: 1, text: (d) => `The link is hidden behind a URL shortener${q(d)}, so you cannot see where it really goes.` },
  free_hosting: { weight: 1.5, text: (d) => `The link points to a free hosting site${q(d)}; real companies do not run their payment pages there.` },
  link_text_mismatch: { weight: 2, text: (d) => `The link shows one address but actually leads somewhere else${q(d)}.` },
  ip_host: { weight: 2, text: (d) => `The link points to a bare IP address instead of a website name${q(d)}.` },
  punycode_domain: { weight: 2, text: (d) => `The web address uses special international letters to look like another site${q(d)}.` },
  suspicious_tld: { weight: 0.75, text: (d) => `The web address uses an ending that is often abused by scammers${q(d)}.` },
  fake_country_domain: { weight: 2, text: (d) => `The web address pretends to be Swiss (".ch") but is really registered elsewhere${q(d)}.` },
  qr_code_lure: { weight: 1.5, text: () => 'Asks you to scan a QR code to pay or log in.' },
  risky_attachment_html: { weight: 2.5, text: (d) => `The attachment is a web page pretending to be a document${q(d)}. Opening it can show a fake login page.` },
  risky_attachment_archive: { weight: 1.5, text: (d) => `The attachment is an archive file${q(d)}, often used to hide malware.` },
  double_extension: { weight: 2.5, text: (d) => `The attachment has a double file ending${q(d)} to hide what it really is.` },
  // --- wording ---
  urgency: { weight: 0.75, text: (d) => `Pressure to act quickly${q(d)}.` },
  threat_of_loss: { weight: 1, text: (d) => `Threatens that you will lose a service, cover, files or your account${q(d)}.` },
  prize_unexpected: { weight: 1.5, text: () => 'Announces a prize or gift you never entered for.' },
  survey_for_gift: { weight: 1.5, text: () => 'Offers a valuable gift for answering a short survey.' },
  small_fee_request: { weight: 1, text: (d) => `Asks for a small fee to unlock something${q(d)}.` },
  payment_card_request: { weight: 1.5, text: () => 'Asks you to enter or confirm your card or payment details.' },
  money_transfer_request: { weight: 1.5, text: (d) => `Asks you to send or transfer money${q(d)}. Check with the person on a number you already know before you pay.` },
  payment_request_link: { weight: 1.5, text: () => 'Asks you to pay through a link that does not go to an official website.' },
  official_sender_unofficial_link: { weight: 1.5, text: (d) => `The sender name looks official, but the link does not go to the official website${q(d)}. SMS and WhatsApp sender names can be faked.` },
  credential_request: { weight: 1.5, text: () => 'Asks you to log in or confirm your identity through a link.' },
  verification_code_request: { weight: 2.5, text: () => 'Asks you to send a code you received by SMS or app. Never share such codes: they give access to your account.' },
  personal_data_request: { weight: 1, text: () => 'Asks for personal data (address, date of birth, ID copy).' },
  refund_lure: { weight: 1, text: () => 'Promises a refund or reimbursement that you must claim.' },
  money_amount_large: { weight: 1, text: (d) => `Mentions a large sum of money${q(d)}.` },
  advance_fee_reply: { weight: 2, text: () => 'Asks you to reply with personal details to receive money.' },
  guaranteed_return: { weight: 2, text: () => 'Promises high or guaranteed investment returns.' },
  // --- no-link scam patterns (patterns-swiss.ts) ---
  family_new_number: { weight: 1.5, text: (d) => `Someone writes as your child or parent from a "new number"${q(d)}. Call the old number or ask a question only they can answer before you do anything.` },
  family_new_number_money: { weight: 3, text: (d) => `A "family member" with a new number asks for money${q(d)}. This is a common scam: call them on the number you already know before you pay anything.` },
  premium_callback: { weight: 2.5, text: (d) => `Asks you to call back a premium-rate number${q(d)}. Such calls cost several francs per minute.` },
  advance_fee: { weight: 3, text: (d) => `Promises money${q(d)} but asks you to pay a fee first. Genuine payouts never require a fee in advance.` },
  remote_access_request: { weight: 3, text: (d) => `Asks you to install a remote-access app or share its code${q(d)}. With it, someone can control your phone or computer and your e-banking.` },
  gift_card_payment: { weight: 3, text: (d) => `Asks you to pay with gift cards or send their codes${q(d)}. No company or authority accepts payment this way.` },
  crypto_investment: { weight: 2.5, text: (d) => `Promotes a crypto or trading investment with promised profits${q(d)}.` },
  fake_authority_money: { weight: 3, text: (d) => `Someone claiming to be the police or a bank security department asks you to move, withdraw or hand over money or valuables${q(d)}. Real police and banks never do this.` },
  parcel_customs_fee: { weight: 1, text: () => 'Says a parcel is held until you pay customs or a fee. Check in the official carrier app or website, not via the message.' },
  // --- phone calls (Call Guard, patterns-call.ts; channel 'call' only) ---
  call_authority_claim: { weight: 1, text: () => 'The caller says they are from the police, a prosecutor or a security department. Anyone can claim that on the phone.' },
  call_secrecy: { weight: 2, text: () => 'The caller asks you to tell no one, not even your bank or family. Real police never ask for secrecy.' },
  call_stay_on_line: { weight: 1.5, text: () => 'The caller insists that you must not hang up. You may always hang up and call back yourself.' },
  call_caller_id_proof: { weight: 2, text: () => 'The caller points to the number on your display as proof. A displayed number can be faked.' },
  call_bank_distrust: { weight: 2, text: () => 'The caller tells you not to trust your bank or its staff.' },
  call_switch_channel: { weight: 1, text: () => 'The caller wants to move the conversation to a messaging app.' },
  call_cash_handover: { weight: 3, text: () => 'The caller says someone will come to collect cash, jewellery or cards from you. Police and banks never collect money or valuables.' },
  call_safe_account: { weight: 3, text: () => 'The caller asks you to move money to a "safe account". No bank or authority does this.' },
  call_code_readout: { weight: 2.5, text: () => 'The caller asks you to read out a code, PIN or password. Never tell anyone such codes.' },
  call_shock_story: { weight: 1.5, text: () => 'The caller tells a shock story about a relative in an accident or in custody, or asks for bail.' },
  call_emergency_caller_id: { weight: 3, text: () => 'The caller ID shows an emergency number. Emergency services do not call from it: the number shown is faked.' },
  generic_greeting: { weight: 0.5, text: () => 'Generic greeting instead of your name.' },
  unexpected_booking: { weight: 0.75, text: () => 'Asks you to confirm or verify a booking.' },
  unexpected_invoice: { weight: 1, text: () => 'Invoice or payment demand that you may not recognise.' },
  fine_threat: { weight: 1, text: () => 'Threatens a fine, surcharge or legal steps.' },
  placeholder_footer: { weight: 1.5, text: () => 'The footer contains placeholder contact details instead of a real address.' },
  expired_offer: { weight: 1, text: (d) => `The offer date is already in the past${q(d)}.` },
  pretext_recent_service: { weight: 0.5, text: () => 'Refers to a recent service event to gain your trust.' },
  language_mismatch: { weight: 0.5, text: () => 'The language does not fit the sender.' },
  llm_suspicious_wording: { weight: 1, text: (d) => `The wording looks like a scam to the language model${q(d)}.` },
  llm_benign_wording: { weight: -0.5, text: () => 'The language model finds the wording normal for a genuine service message.' },
  // --- benign ---
  official_sender_domain: { weight: -3, text: (d) => `Sent from an official domain of the organisation, and the authenticity checks pass${q(d)}.` },
  auth_aligned: { weight: 0, text: () => 'SPF, DKIM and DMARC all pass.' },
  official_links_only: { weight: -1, text: () => "All links go to the organisation's official website." },
  official_number: { weight: -2.5, text: (d) => `Comes from an official number or sender name of the organisation${q(d)}.` },
  official_handle: { weight: -2.5, text: (d) => `Comes from the official account${q(d)}.` },
  points_to_official_app: { weight: -1, text: () => 'Tells you to use the official app or website yourself, or warns that the organisation never asks for codes or card details.' },
  no_sensitive_request: { weight: 0, text: () => 'Does not ask for payment, card details, passwords or codes.' },
  // --- neutral / context ---
  no_links: { weight: 0, text: () => 'Contains no links.' },
  link_only: { weight: 0.5, text: () => 'Contains little more than a link.' },
  insufficient_context: { weight: 0, text: () => 'There is too little content to judge.' },
  tracking_redirect: { weight: 0, text: (d) => `Links go through an e-mail click tracker${q(d)}, which is common in newsletters.` },
  unknown_link_domain: { weight: 0.25, text: (d) => `Links go to a domain we do not know${q(d)}.` },
  unknown_sender: { weight: 0, text: () => 'The sender is unknown.' },
  no_brand_claim: { weight: 0, text: () => 'Does not claim to be any organisation.' },
  known_type_match: { weight: 3, text: (d) => `Matches a scam type identified by TCS${q(d)}.` },
  ocr_not_connected: { weight: 0, text: () => 'Screenshot received, but reading text from images (OCR) is not connected yet. Please paste the message text instead.' },
  link_reputation: { weight: 2, text: (d) => `The link checking service reports this link as dangerous${q(d)}.` },
};

export function weightOf(h: Hit): number {
  return h.weight ?? SIGNALS[h.signal]?.weight ?? 0;
}

export function textOf(h: Hit): string {
  const def = SIGNALS[h.signal];
  return def ? def.text(h.detail) : h.detail ?? h.signal;
}

/**
 * Neutral wording for a risk signal that did not decide the verdict (the message was judged legit anyway).
 * Shown under "Also noticed (not decisive)": it states what the message contains, not a warning.
 */
const SOFT_TEXT: Record<string, (d?: string) => string> = {
  urgency: (d) => `Mentions a time or a deadline${q(d)}; common in genuine service messages too.`,
  threat_of_loss: (d) => `Mentions that something could end or change${q(d)}.`,
  generic_greeting: () => 'Uses a general greeting rather than your name.',
  credential_request: () => 'Mentions logging in, but sends you to the official app or website.',
  payment_card_request: () => 'Mentions a card or payment method, but sends you to the official app or website.',
  unexpected_booking: () => 'Mentions a booking or reservation.',
  unexpected_invoice: () => 'Mentions an invoice or order.',
  pretext_recent_service: () => 'Refers to a recent service, as genuine follow-ups do.',
  refund_lure: () => 'Mentions a refund or credit.',
  money_amount_large: (d) => `Mentions an amount of money${q(d)}.`,
  fine_threat: () => 'Mentions a fee, fine or surcharge.',
  emoji_heavy: () => 'Uses several emoji.',
  all_caps_subject: () => 'The subject is written in capital letters.',
  link_only: () => 'Short message with a link.',
  unknown_link_domain: (d) => `Has a link to a website we do not know${q(d)}.`,
  freemail_sender: (d) => `Sent from a free mailbox${q(d)}.`,
  foreign_number: (d) => `Sent from a foreign phone number${q(d)}.`,
  language_mismatch: () => 'The language is unusual for this sender.',
  llm_suspicious_wording: () => 'The language model had some doubts about the wording, but the other checks outweigh them.',
};

/** Reason text for a risk signal that the verdict did not rest on (see SOFT_TEXT). */
export function softTextOf(h: Hit): string {
  const soft = SOFT_TEXT[h.signal];
  return soft ? soft(h.detail) : textOf(h);
}
