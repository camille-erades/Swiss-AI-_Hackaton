// Deliberately ambiguous messages. expected.verdict = "uncertain": the honest
// answer is "can't tell" (ask TCS / an analyst). `label` still records the
// hidden truth used to build the item, so false "legit" calls can be measured.
// All domains are INVENTED. Never fetch.

import { AUTH, fromPool, num, L } from './helpers.mjs';

function split(id, nTrain, nDev, common) {
  return [
    { ...common, id: `${id}-a`, split: 'train', n: nTrain },
    { ...common, id: `${id}-b`, split: 'dev', n: nDev },
  ];
}

export const linkOnly = {
  family: 'ambiguous-link-only',
  label: 'scam',
  verdict: 'uncertain',
  brand: null,
  signals: ['link_only', 'insufficient_context', 'no_brand_claim', 'unknown_sender'],
  explain: ['Only a greeting and a short link from an unknown sender: not enough to judge, do not open it, ask TCS if unsure.', 'Too little content to say scam or not; the hidden destination is the risk.'],
  campaigns: split('amb-linkonly', 3, 2, {
    start: '2026-11-21T03:00:00Z',
    channels: { email: 3, sms: 2 },
    langs: { de: 3, en: 1, fr: 1 },
    email: { from: fromPool(['', 'info'], ['info', 'm', 'kontakt'], [L('lumetra-mail.com', 'random'), L('pv-relay24.net', 'random')]), auth: AUTH.messy },
    chat: { sender: (rng) => { const n = num.uk(rng); return { name: n, id: n }; } },
    links: [L('bit.ly', 'shortener'), L('tinyurl.com', 'shortener')],
  }),
  text: {
    email: {
      de: [{ subject: ['Kurze Info', 'Für Sie', '(kein Betreff)'], body: 'Hallo,\n\n{schau mal hier|wie besprochen}: {{link}}\n\nLG', cta: ['{{href}}'] }],
      en: [{ subject: ['Quick note', 'For you'], body: 'Hi,\n\n{have a look|as discussed}: {{link}}', cta: ['{{href}}'] }],
      fr: [{ subject: ['Petite info'], body: 'Bonjour,\n\n{regarde ici|comme convenu} : {{link}}', cta: ['{{href}}'] }],
    },
    chat: {
      de: [{ body: 'Hallo, {ist das dein Auto?|kennst du das schon?} {{link}}' }],
      en: [{ body: 'Hi, {is this you?|seen this?} {{link}}' }],
      fr: [{ body: 'Salut, {c’est toi ?|tu as vu ça ?} {{link}}' }],
    },
  },
};

export const bookingEnquiry = {
  family: 'ambiguous-booking-enquiry',
  label: 'legit',
  verdict: 'uncertain',
  brand: null,
  signals: ['freemail_sender', 'reply_bait_possible', 'unknown_sender', 'no_brand_claim'],
  explain: ['A private person asks about a campsite from a free mailbox; probably harmless, but it could also start a reply scam.', 'Plausible guest enquiry with no link or request for data; nothing proves it is a scam or genuine.'],
  campaigns: split('amb-enquiry', 4, 2, {
    start: '2026-11-19T15:00:00Z',
    channels: { email: 1 },
    langs: { it: 2, de: 2, fr: 1, en: 1 },
    personalP: 0,
    email: { from: (rng, lang, v) => ({ name: v.full, address: `${v.first.toLowerCase()}.${v.last.toLowerCase().replace(/[^a-z]/g, '')}${rng.digits(2)}@${rng.pick(['gmail.com', 'outlook.com', 'gmx.net'])}`, kind: 'freemail' }), auth: [AUTH.pass] },
  }),
  text: {
    email: {
      it: [{ subject: ['Domanda disponibilità piazzola', 'Richiesta per camper a {Pasqua|maggio}'], body: 'Buongiorno,\n\nvorremmo sapere se avete una piazzola libera per un camper di 7 metri {a Pasqua|dal 12 al 15 maggio}, 2 adulti e un cane. Quanto costa a notte?\n\nGrazie e saluti\n{{full}}', noLink: true }],
      de: [{ subject: ['Anfrage Stellplatz {Ostern|Pfingsten}', 'Frage zu Wohnmobil-Platz'], body: 'Grüezi\n\nHätten Sie {über Ostern|vom 12. bis 15. Mai} einen Platz für unser Wohnmobil (7 m)? Wir sind zwei Erwachsene und ein Hund. Was kostet die Nacht?\n\nFreundliche Grüsse\n{{full}}', noLink: true }],
      fr: [{ subject: ['Demande d’emplacement camping-car'], body: 'Bonjour,\n\nauriez-vous un emplacement pour un camping-car de 7 m {à Pâques|du 12 au 15 mai} ? Deux adultes et un chien. Quel est le prix par nuit ?\n\nMerci et bonne journée\n{{full}}', noLink: true }],
      en: [{ subject: ['Pitch for a motorhome in May?'], body: 'Hello,\n\ndo you have a pitch for a 7 m motorhome from 12 to 15 May? Two adults and a dog. What is the price per night?\n\nThanks\n{{full}}', noLink: true }],
    },
  },
};

export const callbackRequest = {
  family: 'ambiguous-callback-request',
  verdict: 'uncertain',
  brand: 'TCS',
  signals: ['insufficient_context', 'pretext_recent_service'],
  explain: ['Someone says they are from TCS and asks you to call back a mobile number; it could be real staff or a phone scam. Call TCS on its official number instead.', 'A callback request with no link and no data request, from a number that is not on the TCS list: cannot tell.'],
  campaigns: [
    { id: 'amb-callback-a', split: 'train', n: 4, labels: { legit: 2, scam: 2 }, start: '2026-11-25T10:00:00Z', channels: { sms: 3, whatsapp: 1 }, langs: { de: 2, fr: 1, it: 1 }, chat: { sender: (rng) => { const n = num.ch(rng); return { name: n, id: n }; } }, vars: (rng) => ({ agent: rng.pick(['Frau Kälin', 'Herr Imhof', 'Mme Gilliéron', 'Sig. Cattaneo']) }) },
    { id: 'amb-callback-b', split: 'dev', n: 2, labels: { legit: 1, scam: 1 }, start: '2026-12-09T10:00:00Z', channels: { sms: 2 }, langs: { de: 1, en: 1 }, chat: { sender: (rng) => { const n = num.ch(rng); return { name: n, id: n }; } }, vars: (rng) => ({ agent: rng.pick(['Frau Kälin', 'Mr Imhof']) }) },
  ],
  text: {
    chat: {
      de: [{ body: 'Guten Tag, hier ist {{agent}} vom TCS. Ich habe eine Frage zu Ihrer {Anfrage|Meldung} {{ref}}. Können Sie mich bitte unter dieser Nummer zurückrufen? Danke.' }],
      fr: [{ body: 'Bonjour, ici {{agent}} du TCS. J’ai une question concernant votre demande {{ref}}. Pourriez-vous me rappeler à ce numéro ? Merci.' }],
      it: [{ body: 'Buongiorno, sono {{agent}} del TCS. Ho una domanda sulla sua richiesta {{ref}}. Può richiamarmi a questo numero? Grazie.' }],
      en: [{ body: 'Hello, this is {{agent}} from TCS. I have a question about your request {{ref}}. Could you call me back on this number? Thank you.' }],
    },
  },
};

export const contactConfirmation = {
  family: 'ambiguous-contact-confirmation',
  label: 'scam',
  verdict: 'uncertain',
  brand: null,
  signals: ['reply_bait_possible', 'unknown_sender', 'insufficient_context'],
  explain: ['A stranger asks you to confirm how to contact you; there is no link or claim, but it may be the first step of a scam.', 'Odd contact-confirmation message from a free mailbox; not enough to decide.'],
  campaigns: split('amb-contact', 3, 1, {
    start: '2026-11-29T06:00:00Z',
    channels: { email: 3, whatsapp: 1 },
    langs: { de: 3, en: 1 },
    email: { from: (rng, lang, v) => ({ name: v.full, address: `${v.last.toLowerCase().replace(/[^a-z]/g, '')}.${rng.digits(3)}@gmail.com`, kind: 'freemail' }), auth: [AUTH.pass] },
    chat: { sender: (rng) => { const n = num.uk(rng); return { name: n, id: n }; } },
  }),
  text: {
    email: {
      de: [{ subject: ['Kontakt bestätigen', 'Kurze Frage'], body: 'Grüezi mitenand\n\nChönd Sie mir bitte bestätige, ob ich Sie lieber per Mail oder per Telefon erreiche? Es gaht um e Sach wo Sie interessiere chönnt.\n\nMerci vilmal\n{{full}}', noLink: true }],
      en: [{ subject: ['Confirm contact'], body: 'Hello,\n\ncould you confirm whether email or phone is the best way to reach you? It is about a matter that may interest you.\n\nRegards\n{{full}}', noLink: true }],
    },
    chat: {
      de: [{ body: 'Hallo, ist das noch die Nummer von {{first}}? Ich hätte etwas Wichtiges zu besprechen.', noLink: true }],
      en: [{ body: 'Hi, is this still {{first}}\'s number? I have something important to discuss.', noLink: true }],
    },
  },
};

export const paymentConfirmation = {
  family: 'ambiguous-payment-confirmation',
  label: 'legit',
  verdict: 'uncertain',
  brand: null,
  signals: ['tracking_redirect', 'unknown_sender', 'no_brand_claim', 'insufficient_context'],
  explain: ['A payment confirmation from a merchant you may not know, with tracked links; harmless if you have that subscription, suspicious if not.', 'Could be a real receipt or bait; check your own bank statement rather than the links.'],
  campaigns: split('amb-payconf', 3, 1, {
    start: '2026-11-30T05:00:00Z',
    channels: { email: 1 },
    langs: { fr: 2, de: 1, en: 1 },
    email: { from: fromPool(['Abonnements Velomo', 'Velomo Kundenservice'], ['billing', 'abo'], [L('velomo-app.ch', 'unrelated')]), auth: [AUTH.pass] },
    links: [L('click.mailtrk-eu.com', 'tracking', ['c/{{rand}}'])],
  }),
  text: {
    email: {
      fr: [{ subject: ['Votre prélèvement mensuel a été effectué'], body: '{{greet}},\n\nnous confirmons le prélèvement de {{amount}} pour votre abonnement mensuel. Aucune action n’est requise.\n\nGérer mon abonnement : {{link}}', cta: ['Mon compte'] }],
      de: [{ subject: ['Ihre monatliche Abbuchung wurde ausgeführt'], body: '{{greet}}\n\nwir bestätigen die Abbuchung von {{amount}} für Ihr Monatsabo. Sie müssen nichts tun.\n\nAbo verwalten: {{link}}', cta: ['Mein Konto'] }],
      en: [{ subject: ['Your monthly payment went through'], body: '{{greet}},\n\nwe confirm the charge of {{amount}} for your monthly subscription. No action needed.\n\nManage subscription: {{link}}', cta: ['My account'] }],
    },
  },
};

export const partnerOffer = {
  family: 'ambiguous-partner-offer',
  label: 'legit',
  verdict: 'uncertain',
  brand: 'TCS',
  signals: ['tracking_redirect', 'insufficient_context', 'scary_but_benign'],
  explain: ['A "TCS member discount" from a partner company, not from tcs.ch; it might be a real partner offer, so check on tcs.ch before using it.', 'Mentions TCS but comes from another company via a click tracker: cannot confirm either way.'],
  campaigns: split('amb-partner', 3, 2, {
    start: '2026-12-01T07:00:00Z',
    channels: { email: 1 },
    langs: { de: 3, fr: 1, it: 1 },
    email: { from: fromPool(['AlpinRent Mietwagen', 'AlpinRent'], ['angebote', 'news'], [L('alpinrent-partner.ch', 'unrelated')]), auth: [AUTH.pass] },
    links: [L('t.alpinrent-mail.com', 'tracking', ['c/{{rand}}'])],
  }),
  text: {
    email: {
      de: [{ subject: ['{15|20} % Rabatt für TCS-Mitglieder auf Ihren Wintermietwagen'], body: '{{greet}}\n\nals TCS-Mitglied erhalten Sie bis {{later}} {15|20} % Rabatt auf Mietwagen mit Winterausrüstung. Code bei der Buchung angeben: TCSWINTER.\n\nZum Angebot: {{link}}\n\nAlpinRent – offizieller Partner', cta: ['Angebot ansehen'] }],
      fr: [{ subject: ['15 % de rabais pour les membres TCS'], body: '{{greet}},\n\nen tant que membre TCS, vous bénéficiez de 15 % sur la location d’une voiture équipée hiver jusqu’au {{later}}. Code : TCSWINTER.\n\nVoir l’offre : {{link}}\n\nAlpinRent', cta: ['Voir l’offre'] }],
      it: [{ subject: ['15 % di sconto per i soci TCS'], body: '{{greet}},\n\ncome socio TCS ha diritto al 15 % di sconto sul noleggio di un’auto invernale fino al {{later}}. Codice: TCSWINTER.\n\nVedi l’offerta: {{link}}\n\nAlpinRent', cta: ['Vedi offerta'] }],
    },
  },
};
