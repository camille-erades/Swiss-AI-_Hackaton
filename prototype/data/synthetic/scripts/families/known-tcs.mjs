// Known scam families that impersonate TCS (split: train / dev).
// All text written for this dataset. Domains other than tcs.ch are INVENTED. Never fetch.

import { AUTH, fromPool, num, L } from './helpers.mjs';
import { chf, dateStr, addDays } from '../lib/text.mjs';

const TCS_DECOY = { p: 0.35, text: 'Datenschutz', href: 'https://www.tcs.ch/de/ueber-uns/datenschutz.php' };

// ---------------------------------------------------------------- renewal
export const membershipRenewal = {
  family: 'tcs-membership-renewal',
  label: 'scam',
  brand: 'TCS',
  signals: ['urgency', 'threat_of_loss'],
  explain: [
    'Claims your TCS membership lapsed and asks for card details on a site that is not tcs.ch.',
    'A fake TCS renewal notice: the payment link leads to a look-alike domain, not tcs.ch.',
  ],
  campaigns: [
    {
      id: 'renewal-w48-mail',
      split: 'train',
      n: 10,
      start: '2026-11-23T07:10:00Z',
      channels: { email: 1 },
      langs: { de: 5, fr: 2, en: 2, it: 1 },
      mut: { homoglyph: 0.3, zw: 0.2, linkTextMismatch: 0.3 },
      displayUrl: 'https://www.tcs.ch/mitgliedschaft/verlaengern',
      decoy: TCS_DECOY,
      email: {
        from: fromPool(
          { de: ['TCS Mitgliederservice', 'TCS Touring Club Schweiz'], fr: ['TCS Service aux membres', 'TCS Touring Club Suisse'], it: ['TCS Servizio soci'], en: ['TCS Member Services'] },
          ['service', 'mitglieder', 'noreply', 'membres'],
          [L('tcs-mitgliederservice.com', 'lookalike'), L('tcs-member-portal.net', 'lookalike')],
        ),
        auth: AUTH.ownDomain,
      },
      links: [
        L('tcs-mitgliederservice.com', 'lookalike', ['renew/{{rand}}', 'konto/zahlung?id={{rand}}']),
        L('tcs-member-portal.net', 'lookalike', ['login/{{rand}}']),
        L('t.ly', 'shortener'),
      ],
    },
    {
      id: 'renewal-w50-sms',
      split: 'dev',
      n: 6,
      start: '2026-12-07T16:40:00Z',
      channels: { sms: 1 },
      langs: { de: 3, fr: 1, en: 1, it: 1 },
      chat: {
        sender: (rng) => (rng.chance(0.5) ? { name: 'TCS', id: 'TCS' } : (() => { const n = num.ch(rng); return { name: n, id: n }; })()),
      },
      links: [L('mytcs-erneuern.info', 'lookalike', ['m/{{rand}}']), L('tcs-renew-ch.com', 'lookalike', ['{{rand}}']), L('cutt.ly', 'shortener')],
    },
  ],
  text: {
    email: {
      de: [
        {
          subject: ['Ihre TCS-Mitgliedschaft {läuft heute ab|wurde pausiert|konnte nicht verlängert werden}', 'Letzte Erinnerung: Zahlung Ihrer Mitgliedschaft fehlgeschlagen', 'Aktion erforderlich – Mitgliedsnummer {{member}}'],
          body: '{{greet}}\n\ndie {jährliche|automatische} Verlängerung Ihrer TCS-Mitgliedschaft (Nr. {{member}}) konnte nicht {verarbeitet|abgeschlossen} werden, weil Ihre Zahlungsmethode {abgelehnt wurde|abgelaufen ist}.\n\nOhne Bestätigung bis {{deadline}} {werden Pannenhilfe und Schutzbrief deaktiviert|endet Ihr Schutz bei Pannen im In- und Ausland}.\n\nBitte aktualisieren Sie Ihre Kartendaten und begleichen Sie die Bearbeitungsgebühr von {{fee}}:\n{{link}}\n\nFreundliche Grüsse\nIhr TCS Mitgliederservice',
          cta: ['Mitgliedschaft jetzt verlängern', 'Zahlungsdaten aktualisieren', 'Hier bestätigen'],
          sig: ['payment_card_request', 'small_fee_request'],
        },
        {
          subject: ['Ihr TCS-Schutz wurde {vorübergehend|automatisch} gesperrt', 'Wichtig: offene Zahlung {{fee}}'],
          body: '{{greet}},\n\nIhre Mitgliedschaft wurde {vorübergehend gesperrt|automatisch pausiert}. Grund: {offene Zahlung|fehlgeschlagene Abbuchung} von {{fee}}.\n\nReaktivieren Sie Ihren Schutz {innerhalb von 24 Stunden|noch heute}, sonst verlieren Sie alle Vorteile:\n{{link}}\n\nTCS Kundenservice',
          cta: ['Schutz reaktivieren', 'Jetzt bezahlen'],
          sig: ['small_fee_request', 'payment_card_request'],
        },
      ],
      fr: [
        {
          subject: ['Votre adhésion TCS {expire aujourd’hui|a été suspendue|n’a pas pu être renouvelée}', 'Dernier rappel : échec du paiement de votre cotisation'],
          body: '{{greet}},\n\nle renouvellement {annuel|automatique} de votre adhésion TCS (n° {{member}}) n’a pas pu être {traité|finalisé} car votre moyen de paiement {a été refusé|a expiré}.\n\nSans confirmation avant le {{deadline}}, {le dépannage et le livret ETI seront désactivés|vous ne serez plus couvert en cas de panne}.\n\nMerci de mettre à jour votre carte et de régler les frais de traitement de {{fee}} :\n{{link}}\n\nMeilleures salutations\nService aux membres TCS',
          cta: ['Renouveler mon adhésion', 'Mettre à jour le paiement'],
          sig: ['payment_card_request', 'small_fee_request'],
        },
      ],
      it: [
        {
          subject: ['La sua affiliazione TCS {scade oggi|è stata sospesa}', 'Ultimo avviso: pagamento della quota non riuscito'],
          body: '{{greet}},\n\nil rinnovo della sua affiliazione TCS (n. {{member}}) non è andato a buon fine perché il metodo di pagamento {è stato rifiutato|è scaduto}.\n\nSenza conferma entro il {{deadline}} {il soccorso stradale sarà disattivato|la sua copertura in caso di guasto terminerà}.\n\nAggiorni i dati della carta e paghi la tassa di {{fee}}:\n{{link}}\n\nCordiali saluti\nServizio soci TCS',
          cta: ['Rinnova ora', 'Aggiorna il pagamento'],
          sig: ['payment_card_request', 'small_fee_request'],
        },
      ],
      en: [
        {
          subject: ['Your TCS membership {expires today|has been suspended}', 'Final reminder: membership payment failed'],
          body: '{{greet}},\n\nwe could not {process|complete} the renewal of your TCS membership (no. {{member}}) because your payment method {was declined|has expired}.\n\nIf you do not confirm by {{deadline}}, {roadside assistance will be switched off|your breakdown cover ends}.\n\nPlease update your card and pay the handling fee of {{fee}}:\n{{link}}\n\nKind regards\nTCS Member Services',
          cta: ['Renew membership', 'Update payment details'],
          sig: ['payment_card_request', 'small_fee_request'],
        },
      ],
    },
    chat: {
      de: [
        { body: 'TCS: Ihre Mitgliedschaft {ist abgelaufen|wurde gesperrt}. {Pannenhilfe deaktiviert.|Ihr Schutz endet heute.} Jetzt {{fee}} begleichen: {{link}}', sig: ['small_fee_request'] },
        { body: 'TCS-Info: Abbuchung fehlgeschlagen. Bitte Karte {bis {{deadline}}|heute} aktualisieren, sonst wird Ihr Schutzbrief gekündigt. {{link}}', sig: ['payment_card_request'] },
      ],
      fr: [{ body: 'TCS : votre adhésion {a expiré|est suspendue}. {Dépannage désactivé.|Votre protection prend fin aujourd’hui.} Réglez {{fee}} ici : {{link}}', sig: ['small_fee_request'] }],
      it: [{ body: 'TCS: la sua affiliazione {è scaduta|è stata sospesa}. Paghi {{fee}} entro oggi per mantenere il soccorso stradale: {{link}}', sig: ['small_fee_request'] }],
      en: [{ body: 'TCS: your membership {has expired|was suspended}. Roadside cover is off. Pay {{fee}} now: {{link}}', sig: ['small_fee_request'] }],
    },
  },
};

// ---------------------------------------------------------------- roadside refund
export const roadsideRefund = {
  family: 'roadside-refund',
  label: 'scam',
  brand: 'TCS',
  signals: ['refund_lure', 'payment_card_request'],
  explain: [
    'A refund for a breakdown call that needs your card details is a classic lure; TCS refunds never ask for your card on an outside site.',
    'Promises money back for a patrol intervention but sends you to a non-TCS site to enter card data.',
  ],
  campaigns: [
    {
      id: 'refund-w47-mail',
      split: 'train',
      n: 8,
      start: '2026-11-17T09:00:00Z',
      channels: { email: 1 },
      langs: { de: 4, fr: 2, en: 1, it: 1 },
      mut: { homoglyph: 0.35, zw: 0.15 },
      decoy: TCS_DECOY,
      email: {
        from: fromPool(
          { de: ['TCS Pannenhilfe', 'TCS Patrouille Abrechnung'], fr: ['TCS Dépannage', 'TCS Patrouille'], it: ['TCS Soccorso stradale'], en: ['TCS Roadside Assistance'] },
          ['abrechnung', 'refund', 'patrouille', 'no-reply'],
          [L('tcs-assistance-refund.com', 'lookalike'), L('pannenhilfe-gutschrift.ch.com', 'lookalike')],
        ),
        auth: AUTH.ownDomain,
      },
      links: [L('tcs-rueckerstattung.com', 'lookalike', ['gutschrift/{{rand}}', 'r/{{rand}}']), L('is.gd', 'shortener')],
    },
    {
      id: 'refund-w49-sms',
      split: 'dev',
      n: 5,
      start: '2026-12-01T12:00:00Z',
      channels: { sms: 1 },
      langs: { de: 2, fr: 1, en: 2 },
      chat: { sender: (rng) => { const n = num.uk(rng); return { name: n, id: n }; } },
      links: [L('patrouille-refund.info', 'random', ['{{rand}}']), L('bit.ly', 'shortener')],
    },
  ],
  text: {
    email: {
      de: [
        {
          subject: ['Rückerstattung Ihrer Pannenhilfe ({{amount}})', 'Doppelte Belastung – Ihre Gutschrift ist bereit', 'TCS Patrouille: Gutschrift {{ref}}'],
          body: '{{greet}}\n\nbei Ihrer {letzten|kürzlichen} Pannenhilfe wurde Ihre Karte {irrtümlich doppelt|fälschlicherweise} belastet. Wir erstatten Ihnen {{amount}} zurück.\n\nDamit wir die Gutschrift auslösen können, bestätigen Sie bitte {Ihre Kartendaten|die Karte, mit der Sie bezahlt haben} {bis {{deadline}}|innerhalb von 48 Stunden}:\n{{link}}\n\nNach Ablauf der Frist verfällt der Anspruch.\n\nTCS Pannenhilfe – Abrechnung',
          cta: ['Rückerstattung anfordern', 'Gutschrift bestätigen'],
          sig: ['urgency'],
        },
      ],
      fr: [
        {
          subject: ['Remboursement de votre dépannage ({{amount}})', 'Double débit : votre remboursement est prêt'],
          body: '{{greet}},\n\nlors de votre {dernier|récent} dépannage, votre carte a été débitée {deux fois par erreur|par erreur}. Nous vous remboursons {{amount}}.\n\nPour recevoir le montant, confirmez {vos données de carte|la carte utilisée} {avant le {{deadline}}|sous 48 heures} :\n{{link}}\n\nPassé ce délai, le remboursement sera annulé.\n\nTCS Dépannage – Facturation',
          cta: ['Demander le remboursement', 'Confirmer ma carte'],
          sig: ['urgency'],
        },
      ],
      it: [
        {
          subject: ['Rimborso del suo intervento di soccorso ({{amount}})'],
          body: '{{greet}},\n\ndurante il suo ultimo intervento di soccorso la carta è stata addebitata due volte. Le rimborsiamo {{amount}}.\n\nConfermi i dati della carta entro il {{deadline}} per ricevere l’accredito:\n{{link}}\n\nTCS Soccorso stradale',
          cta: ['Richiedi rimborso'],
          sig: ['urgency'],
        },
      ],
      en: [
        {
          subject: ['Refund for your roadside assistance ({{amount}})', 'You were charged twice – refund ready'],
          body: '{{greet}},\n\nyour card was {charged twice by mistake|incorrectly charged} for your {last|recent} breakdown call-out. We will refund {{amount}}.\n\nTo release the refund, please confirm {your card details|the card you paid with} {by {{deadline}}|within 48 hours}:\n{{link}}\n\nTCS Roadside Assistance – Billing',
          cta: ['Claim refund', 'Confirm card'],
          sig: ['urgency'],
        },
      ],
    },
    chat: {
      de: [{ body: 'TCS Pannendienst: Ihnen steht eine Rückerstattung von {{amount}} zu. {Bestätigen Sie|Fordern Sie} sie {bis {{deadline}}|heute noch} an: {{link}}', sig: ['urgency'] }],
      fr: [{ body: 'TCS Dépannage : un remboursement de {{amount}} vous attend. Confirmez-le {avant le {{deadline}}|aujourd’hui} : {{link}}', sig: ['urgency'] }],
      en: [{ body: 'TCS Roadside: a refund of {{amount}} is waiting for you. Claim it {by {{deadline}}|today}: {{link}}', sig: ['urgency'] }],
    },
  },
};

// ---------------------------------------------------------------- ETI travel insurance
export const etiTravel = {
  family: 'eti-travel-insurance',
  label: 'scam',
  brand: 'TCS',
  signals: [],
  explain: [
    'Pretends your ETI travel cover is inactive and pushes you to pay on a site that is not tcs.ch.',
    'A fake ETI claim refund that uses an HTML attachment to collect your card details.',
  ],
  campaigns: [
    {
      id: 'eti-w46-renew',
      split: 'train',
      n: 7,
      start: '2026-11-12T06:30:00Z',
      channels: { email: 1 },
      langs: { de: 3, fr: 2, en: 1, it: 1 },
      mut: { homoglyph: 0.2, linkTextMismatch: 0.3 },
      displayUrl: 'https://www.tcs.ch/eti',
      email: {
        from: fromPool(['TCS ETI Schutzbrief', 'TCS Assurances ETI', 'ETI Travel Protection'], ['eti', 'versicherung', 'policy'], [L('eti-schutzbrief.net', 'lookalike'), L('tcs-eti-policy.com', 'lookalike')]),
        auth: AUTH.ownDomain,
      },
      links: [L('eti-schutzbrief.net', 'lookalike', ['aktivieren/{{rand}}', 'police/{{rand}}']), L('tinyurl.com', 'shortener')],
    },
    {
      id: 'eti-w49-claim',
      tag: 'claim',
      split: 'dev',
      n: 4,
      start: '2026-12-02T10:15:00Z',
      channels: { email: 1 },
      langs: { de: 2, fr: 1, en: 1 },
      email: {
        from: fromPool(['TCS Schadenabteilung', 'ETI Claims'], ['schaden', 'claims'], [L('kanzlei-ostring-partner.ch', 'unrelated'), L('vereinsportal-seewis.ch', 'unrelated')]),
        auth: AUTH.messy,
        attachments: (rng, lang, v) => [{ name: rng.pick([`ETI_Rueckerstattung_${v.ref}.html`, `Schadenfall_${v.ref}.pdf.html`, 'Claim_Form.htm']), mime: 'text/html' }],
      },
    },
  ],
  text: {
    email: {
      de: [
        {
          subject: ['Ihr ETI-Schutzbrief ist {nicht mehr aktiv|abgelaufen}', 'Vor Ihrer Reise: ETI-Deckung bestätigen'],
          body: '{{greet}}\n\nunsere Systeme zeigen, dass Ihr ETI-Schutzbrief {seit dem {{today}} nicht mehr aktiv ist|wegen einer fehlgeschlagenen Zahlung ausgesetzt wurde}. Bei einer Panne oder Krankheit im Ausland wären Sie {nicht gedeckt|ohne Schutz}.\n\nAktivieren Sie die Deckung {vor Ihrer nächsten Reise|innerhalb von 24 Stunden} für nur {{fee}}:\n{{link}}\n\nTCS Versicherungen',
          cta: ['Schutzbrief aktivieren', 'Deckung bestätigen'],
          sig: ['urgency', 'threat_of_loss', 'payment_card_request', 'small_fee_request'],
        },
        {
          subject: ['Rückerstattung Ihres Schadenfalls {{ref}}', 'Schadenfall {{ref}}: Auszahlung bereit'],
          body: '{{greet}}\n\nIhr Schadenfall {{ref}} wurde {geprüft|genehmigt}. Die Auszahlung von {{amount}} erfolgt, sobald Sie {das Formular im Anhang ausfüllen|Ihre Bankdaten im beigefügten Formular bestätigen}.\n\nDas Formular ist {nur 72 Stunden gültig|bis {{deadline}} gültig}.\n\nTCS Schadenabteilung',
          noLink: true,
          tag: 'claim',
          sig: ['refund_lure', 'urgency', 'payment_card_request'],
        },
      ],
      fr: [
        {
          subject: ['Votre livret ETI {n’est plus actif|a expiré}', 'Avant votre voyage : confirmez votre couverture ETI'],
          body: '{{greet}},\n\nnotre système indique que votre livret ETI {n’est plus actif depuis le {{today}}|a été suspendu suite à un paiement refusé}. En cas de panne ou de maladie à l’étranger, vous ne seriez pas couvert.\n\nRéactivez votre couverture pour seulement {{fee}} :\n{{link}}\n\nTCS Assurances',
          cta: ['Réactiver ma couverture'],
          sig: ['urgency', 'threat_of_loss', 'payment_card_request', 'small_fee_request'],
        },
        {
          subject: ['Remboursement de votre sinistre {{ref}}'],
          body: '{{greet}},\n\nvotre sinistre {{ref}} a été accepté. Le versement de {{amount}} sera effectué dès que vous aurez complété le formulaire en pièce jointe (valable 72 heures).\n\nTCS Service sinistres',
          noLink: true,
          tag: 'claim',
          sig: ['refund_lure', 'urgency', 'payment_card_request'],
        },
      ],
      it: [
        {
          subject: ['La sua copertura ETI non è più attiva'],
          body: '{{greet}},\n\nla sua copertura ETI risulta sospesa a causa di un pagamento non riuscito. In caso di guasto all’estero non sarebbe assicurato.\n\nRiattivi la copertura per soli {{fee}}:\n{{link}}\n\nTCS Assicurazioni',
          cta: ['Riattiva copertura'],
          sig: ['threat_of_loss', 'payment_card_request', 'small_fee_request'],
        },
      ],
      en: [
        {
          subject: ['Your ETI travel cover is {no longer active|suspended}'],
          body: '{{greet}},\n\nour records show that your ETI travel protection {lapsed on {{today}}|was suspended after a failed payment}. If you break down or fall ill abroad you {would not be covered|have no protection}.\n\nReactivate it {before your next trip|within 24 hours} for only {{fee}}:\n{{link}}\n\nTCS Insurance',
          cta: ['Reactivate cover'],
          sig: ['urgency', 'threat_of_loss', 'payment_card_request', 'small_fee_request'],
        },
        {
          subject: ['Claim {{ref}}: payout ready'],
          body: '{{greet}},\n\nyour claim {{ref}} has been approved. We will pay {{amount}} once you complete the attached form with your card details. The form expires in 72 hours.\n\nTCS Claims',
          noLink: true,
          tag: 'claim',
          sig: ['refund_lure', 'urgency', 'payment_card_request'],
        },
      ],
    },
  },
};

// ---------------------------------------------------------------- camping booking hijack
const BIZ = ['Alpine Stay Partners', 'Mobilhome Guest Desk', 'Lakeview Holiday Rentals', 'BlueWave Hospitality Ltd', 'Northgate Travel Services'];
export const campingBooking = {
  family: 'camping-booking',
  label: 'scam',
  brand: 'TCS',
  signals: ['unexpected_booking', 'urgency'],
  explain: [
    'A booking confirmation for a TCS campsite sent from an unrelated business account with a foreign number and a random link.',
    'Uses real-looking reservation details to push you to an unknown site; TCS Camping does not confirm bookings this way.',
  ],
  campaigns: [
    {
      id: 'camping-w45-wa',
      split: 'train',
      n: 9,
      start: '2026-11-05T13:00:00Z',
      channels: { whatsapp: 1 },
      langs: { en: 5, de: 2, it: 1, fr: 1 },
      mut: { zw: 0.2 },
      chat: {
        sender: (rng) => {
          const b = rng.pick(BIZ);
          const n = rng.chance(0.6) ? num.uk(rng) : num.us(rng);
          return { name: b, id: n, meta: { business_account: true, business_name: b, joined: rng.pick(['March 2026', 'August 2026', 'October 2026']) } };
        },
      },
      links: [L('rsvn-guestcheck.com', 'random', ['b/{{rand}}']), L('qvermo-bookstay.com', 'random', ['{{rand}}/confirm']), L('pitchverify-desk.net', 'random', ['r/{{rand}}'])],
      vars: (rng) => {
        const d = addDays('2027-05-01T00:00:00Z', rng.int(0, 120));
        return { checkin: dateStr(d), checkout: dateStr(addDays(d.toISOString(), rng.int(2, 7))) };
      },
    },
    {
      id: 'camping-w49-sms',
      split: 'dev',
      n: 5,
      start: '2026-12-03T18:20:00Z',
      channels: { sms: 1 },
      langs: { de: 2, it: 2, fr: 1 },
      chat: { sender: (rng) => { const n = num.uk(rng); return { name: n, id: n }; } },
      links: [L('camp-resa-verify.com', 'random', ['{{rand}}'])],
      vars: (rng) => {
        const d = addDays('2027-06-01T00:00:00Z', rng.int(0, 90));
        return { checkin: dateStr(d), checkout: dateStr(addDays(d.toISOString(), rng.int(2, 7))) };
      },
    },
  ],
  text: {
    chat: {
      en: [
        {
          body: 'Hello {{first}},\n\nthis is the guest team of {{camp}}. {Please verify|We need you to verify} your reservation details using the secure link below.\n\nArrival: {{checkin}}\nDeparture: {{checkout}}\nReservation: {{ref}}\n\nIf we do not hear from you {within 24 hours|by tomorrow}, the reservation will be released. Verification is free of charge.\n\n{{link}}',
          sig: ['language_mismatch'],
        },
      ],
      de: [{ body: 'Guten Tag {{first}}\n\nhier ist das Gäste-Team von {{camp}}. Bitte überprüfen Sie Ihre Reservation ({{checkin}} – {{checkout}}, Nr. {{ref}}) über den folgenden Link. Ohne Rückmeldung {innert 24 Stunden|bis morgen} wird der Platz freigegeben. Die Prüfung ist kostenlos.\n\n{{link}}' }],
      it: [{ body: 'Buongiorno {{first}},\n\nsiamo il team ospiti di {{camp}}. Verifichi la sua prenotazione ({{checkin}} – {{checkout}}, n. {{ref}}) tramite il link qui sotto. Senza risposta entro 24 ore la piazzola sarà liberata. La verifica è gratuita.\n\n{{link}}' }],
      fr: [{ body: 'Bonjour {{first}},\n\nici l’équipe d’accueil du {{camp}}. Merci de vérifier votre réservation ({{checkin}} – {{checkout}}, n° {{ref}}) via le lien ci-dessous. Sans réponse sous 24 heures, l’emplacement sera libéré. La vérification est gratuite.\n\n{{link}}' }],
    },
  },
};

// ---------------------------------------------------------------- prize giveaway
const IG_FAKE = ['tcs_schweiz__offiziell', 'tcs.suisse.officiel_', 'touring.club_ch__', 'tcs_gewinnspiel.ch', 'tcs.schweiz.jubilaeum'];
export const prizeGiveaway = {
  family: 'prize-giveaway',
  label: 'scam',
  brand: 'TCS',
  signals: ['prize_unexpected', 'emoji_heavy'],
  explain: [
    'A prize you never entered for, from a copycat account with few followers; the real TCS account would never do this by DM.',
    'Fake TCS giveaway: look-alike handle, too-good prize and a small fee to "ship" it.',
  ],
  campaigns: [
    {
      id: 'prize-w44-ig',
      split: 'train',
      n: 9,
      start: '2026-10-30T23:10:00Z',
      channels: { instagram: 1 },
      langs: { de: 5, fr: 2, it: 1, en: 1 },
      mut: { homoglyph: 0.3 },
      chat: {
        sender: (rng) => ({
          name: rng.pick(['TCS - Touring Club Schweiz', 'TCS Schweiz ✅', 'TCS Suisse Officiel', 'Touring Club Schweiz']),
          id: '@' + rng.pick(IG_FAKE),
          meta: { followers: rng.int(80, 420), posts: rng.int(3, 12), verified: false },
        }),
      },
    },
    {
      id: 'prize-w48-mail',
      split: 'dev',
      n: 5,
      start: '2026-11-26T08:00:00Z',
      channels: { email: 1 },
      langs: { de: 3, fr: 1, en: 1 },
      email: {
        from: fromPool(['TCS Jubiläum', 'TCS Gewinnspiel', 'TCS Concours'], ['gewinn', 'win', 'concours'], [L('tcs-jubilaeum-gewinn.com', 'lookalike'), L('mailer.fahrschule-rotbach.ch', 'unrelated')]),
        auth: AUTH.ownDomain,
      },
      links: [L('tcs-jubilaeum-gewinn.com', 'lookalike', ['preis/{{rand}}']), L('gewinn-versand.netlify.app', 'free_hosting', ['{{rand}}'])],
    },
  ],
  text: {
    chat: {
      de: [
        { body: 'Hallo 👋 {Herzlichen Glückwunsch|Gratulation} 🎉🎉 Sie wurden bei unserer {Jubiläumsverlosung|Weihnachtsverlosung} {ausgelost|als Gewinner gezogen} 🇨🇭 Ihr Preis: {ein E-Bike|ein Smartphone der neusten Generation} + CHF {500|1000|1500} 💰 Bitte {antworten Sie mit Ihrer Wunschfarbe|nennen Sie uns Ihre Lieblingsfarbe}: Schwarz / Weiss / Blau / Rot 🎁', noLink: true },
        { body: '🎉 GEWONNEN 🎉 Liebes Mitglied, Sie sind einer von {3|5} Gewinnern unseres {Treue-Gewinnspiels|Adventskalenders} 🚗🎁 Für den Versand fällt nur eine Gebühr von {{fee}} an. Antworten Sie mit "JA" und wir senden Ihnen den Zahlungslink 🙏', noLink: true, sig: ['small_fee_request'] },
      ],
      fr: [{ body: 'Bonjour 👋 Félicitations 🎉🎉 Vous avez été tiré au sort lors de notre {concours de Noël|concours anniversaire} 🇨🇭 Votre prix : {un vélo électrique|un smartphone dernière génération} + CHF {500|1000} 💰 Répondez avec votre couleur préférée : noir / blanc / bleu 🎁', noLink: true }],
      it: [{ body: 'Ciao 👋 Complimenti 🎉🎉 È stato estratto nel nostro {concorso di Natale|concorso anniversario} 🇨🇭 Premio: {una e-bike|uno smartphone di ultima generazione} + CHF 1000 💰 Ci scriva il suo colore preferito: nero / bianco / blu 🎁', noLink: true }],
      en: [{ body: 'Hi 👋 Congratulations 🎉🎉 you were drawn in our {anniversary|Christmas} giveaway 🇨🇭 Your prize: {an e-bike|a brand-new smartphone} + CHF 1000 💰 Reply with your favourite colour: black / white / blue 🎁', noLink: true }],
    },
    email: {
      de: [
        {
          subject: ['🎁 Sie haben gewonnen! Ihr Jubiläumspreis wartet', 'Gewinnbenachrichtigung {{ref}}'],
          body: '{{greet}}\n\nzum Jubiläum haben wir unter allen Mitgliedern {ein E-Bike|einen Autokindersitz|ein Smartphone} verlost – und Sie {haben gewonnen|sind unter den Gewinnern}!\n\nBestätigen Sie Ihre Adresse und bezahlen Sie die Versandgebühr von {{fee}} {bis {{deadline}}|innerhalb von 48 Stunden}:\n{{link}}\n\nIhr TCS Team',
          cta: ['Preis anfordern', 'Gewinn bestätigen'],
          sig: ['small_fee_request', 'payment_card_request', 'urgency'],
        },
      ],
      fr: [{ subject: ['🎁 Vous avez gagné ! Votre prix vous attend'], body: '{{greet}},\n\npour notre anniversaire, nous avons tiré au sort {un vélo électrique|un smartphone} parmi nos membres – et vous avez gagné !\n\nConfirmez votre adresse et payez les frais d’envoi de {{fee}} sous 48 heures :\n{{link}}\n\nVotre équipe TCS', cta: ['Réclamer mon prix'], sig: ['small_fee_request', 'payment_card_request', 'urgency'] }],
      en: [{ subject: ['🎁 You won! Your anniversary prize is waiting'], body: '{{greet}},\n\nfor our anniversary we raffled {an e-bike|a smartphone} among all members – and you won!\n\nConfirm your address and pay the {{fee}} shipping fee within 48 hours:\n{{link}}\n\nYour TCS team', cta: ['Claim prize'], sig: ['small_fee_request', 'payment_card_request', 'urgency'] }],
    },
  },
};

// ---------------------------------------------------------------- survey for gift
const FOOTERS = ['Beispielstrasse 1 · 0000 Musterhausen', 'Musterweg 12 | 9999 Ortschaft', 'Rue Exemple 5, 0000 Ville', 'Via Esempio 3, 0000 Località'];
export const surveyGift = {
  family: 'survey-gift',
  label: 'scam',
  brand: 'TCS',
  signals: ['survey_for_gift', 'placeholder_footer', 'expired_offer'],
  explain: [
    'A free emergency kit for a short survey, sent by a mailbox that has nothing to do with TCS and with a placeholder footer.',
    'Survey-for-gift lure in TCS colours; these usually end with a card form for "shipping".',
  ],
  campaigns: [
    {
      id: 'survey-w48-kit',
      split: 'train',
      n: 8,
      start: '2026-11-24T05:50:00Z',
      channels: { email: 1 },
      langs: { de: 4, fr: 1, it: 1, en: 2 },
      mut: { zw: 0.25, homoglyph: 0.2 },
      email: {
        from: fromPool(['TCS', 'TCS KundenService', 'TCS Professionell'], ['service-team001', 'kundenaktion', 'noreply-0007'], [L('gartenbau-quellmatt.ch', 'unrelated'), L('velowerkstatt-lindenhof.ch', 'unrelated'), L('malerbetrieb-sonnhalden.ch', 'unrelated')]),
        auth: AUTH.ownDomain,
      },
      links: [L('umfrage-kundenaktion.com', 'random', ['s/{{rand}}']), L('kit-bonus-ch.pages.dev', 'free_hosting', ['{{rand}}'])],
      vars: (rng) => ({ giftvalue: chf(rng, 89, 149, false), expired: rng.pick(['30.09.2026', '31.10.2026', '31.12.2025']), footer: rng.pick(FOOTERS) }),
    },
    {
      id: 'survey-w50-winter',
      split: 'dev',
      n: 4,
      start: '2026-12-08T07:00:00Z',
      channels: { email: 1 },
      langs: { de: 2, fr: 1, en: 1 },
      email: {
        from: fromPool(['TCS Winteraktion', 'TCS Service Client'], ['info', 'aktion2026'], [L('immobilien-taubenried.ch', 'unrelated'), L('mail.akademia-varnow.edu.pl', 'unrelated')]),
        auth: AUTH.messy,
      },
      links: [L('winterpaket-umfrage.web.app', 'free_hosting', ['{{rand}}'])],
      vars: (rng) => ({ giftvalue: chf(rng, 99, 179, false), expired: rng.pick(['30.11.2026', '15.11.2026']), footer: rng.pick(FOOTERS) }),
    },
  ],
  text: {
    email: {
      de: [
        {
          subject: ['Ihr Gratis-{Notfallset|Winterpaket} {wartet auf Ihre Bestätigung|ist reserviert}', 'Exklusive Kundenaktion: 2 Minuten, 1 Geschenk'],
          body: '{{greet}}\n\nals Dankeschön für Ihre Treue {verschenken|reservieren} wir Ihnen {ein Notfall-Set fürs Auto|einen Pannen-Notfallkoffer|ein Winter-Notfallpaket} im Wert von {{giftvalue}}.\n\nBeantworten Sie nur {5|6|7} kurze Fragen (ca. 2 Minuten). Lieferung {innert 3–5 Werktagen|kostenlos nach Hause}.\n\n{{link}}\n\nAngebot gültig bis {{expired}}\n\nTCS KundenService\n{{footer}}',
          cta: ['Umfrage starten', 'Jetzt Geschenk sichern'],
        },
        {
          subject: ['Letzte Chance: Ihr Geschenk im Wert von {{giftvalue}}'],
          body: '{{greet}}\n\nSie wurden für unsere Zufriedenheitsumfrage ausgewählt. Als Belohnung erhalten Sie {ein Notfall-Set|ein Starthilfe-Kit} im Wert von {{giftvalue}} – Sie bezahlen nur den Versand von {{fee}}.\n\n{{link}}\n\nGültig bis {{expired}}\n{{footer}}',
          cta: ['Belohnung anfordern'],
          sig: ['small_fee_request', 'payment_card_request'],
        },
      ],
      fr: [{ subject: ['Votre kit d’urgence gratuit vous attend', 'Offre exclusive : 2 minutes, 1 cadeau'], body: '{{greet}},\n\npour vous remercier de votre fidélité, nous vous offrons {un kit d’urgence auto|une trousse de secours} d’une valeur de {{giftvalue}}.\n\nRépondez simplement à {5|6} questions (2 minutes). Livraison sous 3 à 5 jours ouvrables.\n\n{{link}}\n\nOffre valable jusqu’au {{expired}}\n\nService client TCS\n{{footer}}', cta: ['Commencer le sondage'] }],
      it: [{ subject: ['Il suo kit di emergenza gratuito la aspetta'], body: '{{greet}},\n\ncome ringraziamento per la sua fedeltà le regaliamo un kit di emergenza per l’auto del valore di {{giftvalue}}.\n\nRisponda a 6 brevi domande (2 minuti). Consegna in 3–5 giorni lavorativi.\n\n{{link}}\n\nOfferta valida fino al {{expired}}\n{{footer}}', cta: ['Inizia il sondaggio'] }],
      en: [{ subject: ['Your free emergency kit is waiting'], body: '{{greet}},\n\nas a thank-you for your loyalty we are giving you {a car emergency kit|a roadside safety pack} worth {{giftvalue}}.\n\nJust answer {5|6} quick questions (2 minutes). Delivery in 3–5 working days.\n\n{{link}}\n\nOffer valid until {{expired}}\n\nTCS Customer Service\n{{footer}}', cta: ['Start survey'] }],
    },
  },
};

// ---------------------------------------------------------------- parking fine (SMS)
export const parkingFine = {
  family: 'parking-fine',
  label: 'scam',
  brand: null,
  signals: ['fine_threat', 'urgency', 'payment_card_request'],
  explain: [
    'Parking fines in Switzerland arrive by post with a QR-bill, not as an SMS with a payment link.',
    'Threatens a surcharge unless you pay a small fine through an unknown website today.',
  ],
  campaigns: [
    {
      id: 'parking-w47-sms',
      split: 'train',
      n: 7,
      start: '2026-11-19T07:45:00Z',
      channels: { sms: 1 },
      langs: { de: 4, fr: 2, it: 1 },
      mut: { zw: 0.2 },
      chat: { sender: (rng) => (rng.chance(0.4) ? { name: 'Parkdienst', id: 'Parkdienst' } : (() => { const n = num.ch(rng); return { name: n, id: n }; })()) },
      links: [L('parkbusse-online.com', 'random', ['p/{{rand}}']), L('ordnungsbusse-zahlen.info', 'random', ['{{rand}}']), L('t.ly', 'shortener')],
      vars: (rng) => ({ fine: chf(rng, 40, 80, false), surcharge: chf(rng, 120, 250, false) }),
    },
    {
      id: 'parking-w50-sms',
      split: 'dev',
      n: 4,
      start: '2026-12-09T08:10:00Z',
      channels: { sms: 1 },
      langs: { de: 2, en: 1, fr: 1 },
      chat: { sender: (rng) => { const n = num.uk(rng); return { name: n, id: n }; } },
      links: [L('parking-ch-pay.com', 'random', ['{{rand}}']), L('is.gd', 'shortener')],
      vars: (rng) => ({ fine: chf(rng, 40, 80, false), surcharge: chf(rng, 120, 250, false) }),
    },
  ],
  text: {
    chat: {
      de: [
        { body: 'Parkierungsbusse {{ref}} für {{plate}} ist {unbezahlt|überfällig}: {{fine}}. Ohne Zahlung bis {{deadline}} {wird eine Mahngebühr von {{surcharge}} erhoben|geht der Fall an die Betreibung}. Zahlung: {{link}}' },
        { body: 'Ordnungsbusse: Ihr Fahrzeug {{plate}} wurde {am {{today}}|gestern} falsch parkiert erfasst. Bitte {{fine}} {heute|innert 24h} begleichen: {{link}}' },
      ],
      fr: [{ body: 'Amende de stationnement {{ref}} ({{plate}}) {impayée|en retard} : {{fine}}. Sans paiement avant le {{deadline}}, des frais de {{surcharge}} s’ajoutent. Payer : {{link}}' }],
      it: [{ body: 'Multa di parcheggio {{ref}} per {{plate}} non pagata: {{fine}}. Senza pagamento entro il {{deadline}} verrà aggiunta una tassa di {{surcharge}}. Paga qui: {{link}}' }],
      en: [{ body: 'Parking fine {{ref}} for {{plate}} is overdue: {{fine}}. Pay by {{deadline}} to avoid a {{surcharge}} surcharge: {{link}}' }],
    },
  },
};
