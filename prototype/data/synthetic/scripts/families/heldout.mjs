// HELD-OUT scam families: split = heldout_unseen only.
// Do NOT read these to design rules, prompts or examples. They exist to show the
// prototype reacting to an attack type it has never seen (live demo).
// All domains are INVENTED. Never fetch.

import { AUTH, fromPool, num, L } from './helpers.mjs';
import { chf } from '../lib/text.mjs';

// ---------------------------------------------------------------- e-charging card refund
export const echargingRefund = {
  family: 'echarging-card-refund',
  label: 'scam',
  brand: 'TCS',
  heldout: true,
  signals: ['refund_lure', 'payment_card_request', 'urgency', 'threat_of_loss'],
  explain: [
    'A refund for "overcharged" e-charging sessions that asks for your card on a site that is not tcs.ch.',
    'Fake TCS e-charging card notice: refund bait plus a threat to block the card, via a look-alike link.',
  ],
  campaigns: [
    {
      id: 'echarge-w51',
      n: 8,
      start: '2026-12-14T07:00:00Z',
      channels: { email: 5, sms: 3 },
      langs: { de: 4, fr: 2, it: 1, en: 1 },
      mut: { homoglyph: 0.3, zw: 0.2 },
      email: {
        from: fromPool({ de: ['TCS e-Charging', 'TCS Ladekarte Service'], fr: ['TCS e-Charging'], it: ['TCS e-Charging'], en: ['TCS e-Charging Billing'] }, ['billing', 'echarging', 'noreply'], [L('tcs-echarge-service.com', 'lookalike'), L('ladekarte-abrechnung.net', 'lookalike')]),
        auth: AUTH.ownDomain,
      },
      chat: { sender: (rng) => (rng.chance(0.5) ? { name: 'TCS', id: 'TCS' } : (() => { const n = num.uk(rng); return { name: n, id: n }; })()) },
      links: [L('tcs-echarge-refund.com', 'lookalike', ['r/{{rand}}']), L('ladekarte-rueckerstattung.pages.dev', 'free_hosting', ['{{rand}}']), L('t.ly', 'shortener')],
      vars: (rng) => ({ kwh: rng.int(14, 96), sessions: rng.int(2, 7) }),
    },
  ],
  text: {
    email: {
      de: [{ subject: ['Rückerstattung für {{sessions}} Ladevorgänge ({{amount}})', 'Ihre e-Charging-Karte wird {am {{deadline}}|bald} gesperrt'], body: '{{greet}}\n\nwegen eines Abrechnungsfehlers an öffentlichen Ladestationen wurden Ihnen für {{sessions}} Ladevorgänge ({{kwh}} kWh) {{amount}} zu viel belastet.\n\nUm die Rückerstattung zu erhalten und eine Sperrung Ihrer e-Charging-Karte zu vermeiden, bestätigen Sie bitte Ihre Zahlungskarte {bis {{deadline}}|innert 48 Stunden}:\n{{link}}\n\nTCS e-Charging – Abrechnung', cta: ['Rückerstattung anfordern', 'Karte bestätigen'] }],
      fr: [{ subject: ['Remboursement de {{sessions}} recharges ({{amount}})'], body: '{{greet}},\n\nsuite à une erreur de facturation aux bornes publiques, {{amount}} vous ont été facturés en trop pour {{sessions}} recharges.\n\nPour être remboursé et éviter le blocage de votre carte e-Charging, confirmez votre carte de paiement avant le {{deadline}} :\n{{link}}\n\nTCS e-Charging', cta: ['Demander le remboursement'] }],
      it: [{ subject: ['Rimborso per {{sessions}} ricariche ({{amount}})'], body: '{{greet}},\n\nper un errore di fatturazione le sono stati addebitati {{amount}} in più per {{sessions}} ricariche.\n\nPer il rimborso e per evitare il blocco della carta e-Charging, confermi la sua carta entro il {{deadline}}:\n{{link}}\n\nTCS e-Charging', cta: ['Richiedi rimborso'] }],
      en: [{ subject: ['Refund for {{sessions}} charging sessions ({{amount}})'], body: '{{greet}},\n\ndue to a billing error at public chargers you were overcharged {{amount}} for {{sessions}} sessions.\n\nTo receive the refund and avoid your e-Charging card being blocked, confirm your payment card by {{deadline}}:\n{{link}}\n\nTCS e-Charging Billing', cta: ['Claim refund'] }],
    },
    chat: {
      de: [{ body: 'TCS e-Charging: {{amount}} Rückerstattung für {{sessions}} Ladevorgänge offen. Ohne Bestätigung wird Ihre Ladekarte am {{deadline}} gesperrt: {{link}}' }],
      fr: [{ body: 'TCS e-Charging : remboursement de {{amount}} en attente. Sans confirmation, votre carte sera bloquée le {{deadline}} : {{link}}' }],
      it: [{ body: 'TCS e-Charging: rimborso di {{amount}} in sospeso. Senza conferma la carta sarà bloccata il {{deadline}}: {{link}}' }],
      en: [{ body: 'TCS e-Charging: {{amount}} refund pending. Confirm or your charging card is blocked on {{deadline}}: {{link}}' }],
    },
  },
};

// ---------------------------------------------------------------- QR parking payment
export const qrParking = {
  family: 'qr-parking-payment',
  label: 'scam',
  brand: null,
  heldout: true,
  signals: ['fine_threat', 'payment_card_request', 'urgency'],
  explain: [
    'Asks you to scan a QR code to pay a parking charge; the code leads to an unknown payment site, not the municipality.',
    'QR-code payment lure: the link is hidden in an image so normal link checks see nothing.',
  ],
  campaigns: [
    {
      id: 'qrpark-w51',
      n: 8,
      start: '2026-12-15T08:30:00Z',
      channels: { email: 4, whatsapp: 4 },
      langs: { de: 4, fr: 2, it: 1, en: 1 },
      email: {
        from: fromPool({ de: ['Parkraumbewirtschaftung', 'Parkierung Gemeinde'], fr: ['Gestion du stationnement'], it: ['Gestione parcheggi'], en: ['Parking Management'] }, ['parking', 'info'], [L('parkraum-service.com', 'random'), L('mail.citypark-portal.net', 'random')]),
        auth: AUTH.messy,
        attachments: (rng) => [{ name: rng.pick(['Parkgebuehr_QR.png', 'QR_Zahlung.png', 'paiement_qr.png']), mime: 'image/png' }],
      },
      chat: { sender: (rng) => { const n = num.ch(rng); return { name: n, id: n }; } },
      qrLinks: [L('park-pay-qr.com', 'random', ['p/{{rand}}']), L('stadt-parkieren.web.app', 'free_hosting', ['{{rand}}'])],
      vars: (rng) => ({ fine: chf(rng, 20, 60, false) }),
    },
  ],
  text: {
    email: {
      de: [{ subject: ['Neue Parkgebührenregelung – Zahlung per QR-Code', 'Offene Parkgebühr für {{plate}}'], body: '{{greet}}\n\nseit dem {1. Dezember|Monatsanfang} gilt eine neue Regelung für {Kurzzeitparkplätze|Parkplätze in der Kernzone}. Für Ihr Fahrzeug {{plate}} ist eine Gebühr von {{fine}} offen.\n\nScannen Sie den QR-Code im Anhang mit Ihrem Handy und bezahlen Sie {bis {{deadline}}|innert 48 Stunden}. Danach wird eine Ordnungsbusse ausgestellt.\n\nParkraumbewirtschaftung', qr: true }],
      fr: [{ subject: ['Nouvelle règle de stationnement – paiement par code QR'], body: '{{greet}},\n\nune taxe de {{fine}} est due pour votre véhicule {{plate}}. Scannez le code QR joint avec votre téléphone et payez avant le {{deadline}}, sinon une amende sera émise.\n\nGestion du stationnement', qr: true }],
      it: [{ subject: ['Nuova regola parcheggi – pagamento con codice QR'], body: '{{greet}},\n\nper il veicolo {{plate}} è dovuta una tassa di {{fine}}. Scansioni il codice QR allegato e paghi entro il {{deadline}}, altrimenti verrà emessa una multa.\n\nGestione parcheggi', qr: true }],
      en: [{ subject: ['New parking rules – pay by QR code'], body: '{{greet}},\n\na parking charge of {{fine}} is due for vehicle {{plate}}. Scan the attached QR code with your phone and pay by {{deadline}}, otherwise a fine will be issued.\n\nParking Management', qr: true }],
    },
    chat: {
      de: [{ body: '[Bild: QR-Code]\nParkgebühr {{plate}}: {{fine}} offen. Bitte QR-Code scannen und {heute|bis {{deadline}}} bezahlen, sonst folgt eine Busse.', qr: true }],
      fr: [{ body: '[Image : code QR]\nStationnement {{plate}} : {{fine}} à payer. Scannez le code QR et payez aujourd’hui pour éviter une amende.', qr: true }],
      it: [{ body: '[Immagine: codice QR]\nParcheggio {{plate}}: {{fine}} da pagare. Scansioni il codice QR e paghi oggi per evitare una multa.', qr: true }],
      en: [{ body: '[Image: QR code]\nParking {{plate}}: {{fine}} due. Scan the QR code and pay today to avoid a fine.', qr: true }],
    },
  },
};

// ---------------------------------------------------------------- breakdown follow-up asking for a code
export const breakdownCode = {
  family: 'breakdown-verification-code',
  label: 'scam',
  brand: 'TCS',
  heldout: true,
  signals: ['verification_code_request', 'pretext_recent_service'],
  explain: [
    'Asks you to send back a code you just received by SMS; that code lets someone take over your account. TCS never asks for it.',
    'Uses a recent breakdown as a pretext to get your verification code: an account-takeover trick with no link at all.',
  ],
  campaigns: [
    {
      id: 'brkcode-w51',
      n: 8,
      start: '2026-12-16T15:00:00Z',
      channels: { whatsapp: 5, sms: 3 },
      langs: { de: 4, fr: 2, it: 1, en: 1 },
      chat: {
        sender: (rng) => {
          const n = rng.chance(0.6) ? num.ch(rng) : num.uk(rng);
          const nm = rng.pick(['TCS Pannendienst', 'TCS Patrouille', 'TCS Assistance', n]);
          return { name: nm, id: n, meta: nm === n ? undefined : { business_account: false } };
        },
      },
    },
  ],
  text: {
    chat: {
      de: [
        { body: 'Guten Tag {{first}}, hier ist der TCS Pannendienst zu Ihrer Panne {heute|gestern} mit {{plate}}. Um den Fall abzuschliessen, haben wir Ihnen soeben einen 6-stelligen Bestätigungscode per SMS geschickt. Bitte senden Sie uns diesen Code hier zurück. Danke!' },
        { body: 'Hallo {{first}}, Ihr Patrouilleur hat den Einsatz ({{ref}}) erfasst. Für die Kundenbewertung bitte den Code aus der SMS, die Sie gleich erhalten, hier eintippen. Dauert nur 10 Sekunden 🙂' },
      ],
      fr: [{ body: 'Bonjour {{first}}, ici le service de dépannage TCS concernant votre panne {d’aujourd’hui|d’hier} ({{plate}}). Pour clôturer le dossier, nous venons de vous envoyer un code à 6 chiffres par SMS. Merci de nous le renvoyer ici.' }],
      it: [{ body: 'Buongiorno {{first}}, qui il soccorso stradale TCS per il suo guasto {di oggi|di ieri} ({{plate}}). Per chiudere la pratica le abbiamo inviato un codice di 6 cifre via SMS. Ce lo rimandi qui, grazie.' }],
      en: [{ body: 'Hello {{first}}, this is TCS roadside assistance about your breakdown {today|yesterday} ({{plate}}). To close the case we just sent you a 6-digit code by SMS. Please send that code back to us here.' }],
    },
  },
};

// ---------------------------------------------------------------- e-vignette / BAZG fine
export const vignetteFine = {
  family: 'vignette-bazg-fine',
  label: 'scam',
  brand: 'BAZG',
  heldout: true,
  signals: ['fine_threat', 'urgency', 'payment_card_request'],
  explain: [
    'Claims a motorway-vignette fine from customs (BAZG) with a "discount" for paying today on a site that is not admin.ch.',
    'Fake e-vignette fine: official-sounding sender, unrelated domain and pressure to pay within 48 hours.',
  ],
  campaigns: [
    {
      id: 'vignette-w52',
      n: 8,
      start: '2026-12-21T09:00:00Z',
      channels: { email: 4, sms: 4 },
      langs: { de: 4, fr: 2, it: 1, en: 1 },
      mut: { homoglyph: 0.25 },
      email: {
        from: fromPool({ de: ['BAZG E-Vignette', 'Bundesamt für Zoll und Grenzsicherheit'], fr: ['OFDF E-vignette'], it: ['UDSC E-vignetta'], en: ['BAZG E-Vignette'] }, ['vignette', 'busse', 'noreply'], [L('e-vignette-kontrolle.com', 'lookalike'), L('mail.bazg-ordnungsbusse.info', 'lookalike')]),
        auth: AUTH.ownDomain,
      },
      chat: { sender: (rng) => { const n = num.uk(rng); return { name: n, id: n }; } },
      links: [L('e-vignette-busse.com', 'lookalike', ['b/{{rand}}']), L('evignette-ch-payment.web.app', 'free_hosting', ['{{rand}}']), L('bit.ly', 'shortener')],
      vars: (rng) => ({ full_fine: 'CHF 200', reduced: rng.pick(['CHF 40', 'CHF 45', 'CHF 39.90']) }),
    },
  ],
  text: {
    email: {
      de: [{ subject: ['Hinweis: Fahrt ohne gültige E-Vignette erfasst', 'Ordnungsbusse {{ref}} – Fahrzeug {{plate}}'], body: '{{greet}}\n\nIhr Fahrzeug {{plate}} wurde am {{today}} auf der Nationalstrasse ohne gültige E-Vignette erfasst. Die Busse beträgt {{full_fine}}.\n\nBei Zahlung {innert 48 Stunden|bis {{deadline}}} reduziert sich der Betrag auf {{reduced}}:\n{{link}}\n\nBundesamt für Zoll und Grenzsicherheit BAZG', cta: ['Busse bezahlen', 'Reduzierten Betrag bezahlen'], sig: ['small_fee_request'] }],
      fr: [{ subject: ['Circulation sans e-vignette valable'], body: '{{greet}},\n\nvotre véhicule {{plate}} a été contrôlé le {{today}} sans e-vignette valable. L’amende s’élève à {{full_fine}}, réduite à {{reduced}} en cas de paiement sous 48 heures :\n{{link}}\n\nOffice fédéral de la douane et de la sécurité des frontières', cta: ['Payer l’amende'], sig: ['small_fee_request'] }],
      it: [{ subject: ['Circolazione senza e-vignetta valida'], body: '{{greet}},\n\nil suo veicolo {{plate}} è stato rilevato il {{today}} senza e-vignetta valida. La multa è di {{full_fine}}, ridotta a {{reduced}} se pagata entro 48 ore:\n{{link}}\n\nUfficio federale della dogana e della sicurezza dei confini', cta: ['Paga la multa'], sig: ['small_fee_request'] }],
      en: [{ subject: ['Notice: driving without a valid e-vignette'], body: '{{greet}},\n\nyour vehicle {{plate}} was recorded on {{today}} without a valid e-vignette. The fine is {{full_fine}}, reduced to {{reduced}} if paid within 48 hours:\n{{link}}\n\nFederal Office for Customs and Border Security', cta: ['Pay fine'], sig: ['small_fee_request'] }],
    },
    chat: {
      de: [{ body: 'BAZG: Fahrzeug {{plate}} ohne gültige E-Vignette erfasst. Busse {{full_fine}}, bei Zahlung {heute|innert 48h} nur {{reduced}}: {{link}}', sig: ['small_fee_request'] }],
      fr: [{ body: 'OFDF : véhicule {{plate}} sans e-vignette. Amende {{full_fine}}, seulement {{reduced}} si payée sous 48h : {{link}}', sig: ['small_fee_request'] }],
      it: [{ body: 'UDSC: veicolo {{plate}} senza e-vignetta. Multa {{full_fine}}, solo {{reduced}} se pagata entro 48h: {{link}}', sig: ['small_fee_request'] }],
      en: [{ body: 'BAZG: vehicle {{plate}} recorded without e-vignette. Fine {{full_fine}}, only {{reduced}} if paid within 48h: {{link}}', sig: ['small_fee_request'] }],
    },
  },
};
