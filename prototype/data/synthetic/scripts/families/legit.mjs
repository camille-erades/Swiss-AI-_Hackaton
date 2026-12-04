// Legitimate (harmless) messages, used to measure false alarms.
// Written in the style of TCS service mail, NOT copied from real TCS mail.
// TCS links use tcs.ch paths that may not exist; other brands are fictional.

import { AUTH, L } from './helpers.mjs';

// path language follows the message language
const TCS_LINKS = (paths) => [L('www.tcs.ch', 'official', paths.map((p) => p.replace(/^(de|fr|it|en)\//, '{{lang}}/')))];
const tcsFrom = (locals, names) => (rng, lang) => ({ name: typeof names === 'string' ? names : names[lang] || names.de, address: `${rng.pick(locals)}@tcs.ch`, kind: 'official' });
const tcsSms = () => ({ name: 'TCS', id: 'TCS' });

// two "campaigns" per legit family: a train part and a dev part (same style)
function split(id, nTrain, nDev, common) {
  return [
    { ...common, id: `${id}-a`, split: 'train', n: nTrain },
    { ...common, id: `${id}-b`, split: 'dev', n: nDev, start: common.startDev || common.start },
  ];
}

export const membershipConfirmation = {
  family: 'legit-membership-confirmation',
  label: 'legit',
  brand: 'TCS',
  signals: ['no_sensitive_request', 'known_reference'],
  explain: ['A normal TCS membership confirmation from tcs.ch that asks for nothing.', 'Confirmation from the official TCS domain with your member number and no request for data or money.'],
  campaigns: split('legit-memconf', 6, 3, {
    start: '2026-11-03T09:00:00Z',
    startDev: '2026-12-01T09:00:00Z',
    channels: { email: 1 },
    langs: { de: 5, fr: 1, it: 1, en: 2 },
    email: { from: tcsFrom(['members', 'noreply'], { de: 'TCS Mitgliederservice', fr: 'TCS Service aux membres', it: 'TCS Servizio soci', en: 'TCS Member Services' }), auth: [AUTH.pass] },
    links: TCS_LINKS(['de/mitgliedschaft/mein-tcs.php', 'fr/adhesion/mon-tcs.php']),
  }),
  text: {
    email: {
      de: [{ subject: ['Willkommen beim TCS – Ihre Mitgliedschaft ist aktiv', 'Bestätigung Ihrer Mitgliedschaft {{member}}'], body: '{{greet}}\n\nvielen Dank für Ihr Vertrauen. Ihre Mitgliedschaft (Nr. {{member}}) ist ab sofort aktiv. Ihre digitale Mitgliederkarte finden Sie in der TCS-App.\n\nAlle Leistungen und Ihre Daten sehen Sie jederzeit unter {{link}}.\n\nFreundliche Grüsse\nTCS Mitgliederservice', cta: ['Mein TCS'] }],
      fr: [{ subject: ['Bienvenue au TCS – votre adhésion est active'], body: '{{greet}},\n\nmerci de votre confiance. Votre adhésion (n° {{member}}) est active dès aujourd’hui. Votre carte de membre numérique se trouve dans l’app TCS.\n\nVos prestations : {{link}}\n\nMeilleures salutations\nService aux membres TCS', cta: ['Mon TCS'] }],
      it: [{ subject: ['Benvenuto al TCS – la sua affiliazione è attiva'], body: '{{greet}},\n\ngrazie per la fiducia. La sua affiliazione (n. {{member}}) è attiva. La tessera digitale è disponibile nell’app TCS.\n\nTutte le prestazioni: {{link}}\n\nCordiali saluti\nServizio soci TCS', cta: ['Il mio TCS'] }],
      en: [{ subject: ['Welcome to TCS – your membership is active'], body: '{{greet}},\n\nthank you for joining. Your membership (no. {{member}}) is now active. Your digital member card is in the TCS app.\n\nSee your benefits any time at {{link}}.\n\nKind regards\nTCS Member Services', cta: ['My TCS'] }],
    },
  },
};

export const renewalReminder = {
  family: 'legit-renewal-reminder',
  label: 'legit',
  brand: 'TCS',
  signals: ['no_sensitive_request', 'known_reference', 'scary_but_benign', 'points_to_official_app'],
  explain: ['A genuine-looking renewal reminder: it has a deadline but comes from tcs.ch, links only to tcs.ch and asks for no card data.', 'Hard case: a real invoice reminder with a due date, but sender, links and attachment are all normal.'],
  campaigns: split('legit-renew', 6, 3, {
    start: '2026-11-10T08:00:00Z',
    startDev: '2026-12-02T08:00:00Z',
    channels: { email: 1 },
    langs: { de: 5, fr: 1, it: 1, en: 2 },
    email: {
      from: tcsFrom(['billing', 'noreply'], { de: 'TCS Rechnungsdienst', fr: 'TCS Facturation', it: 'TCS Fatturazione', en: 'TCS Billing' }),
      auth: [AUTH.pass],
      attachments: (rng, lang) => [{ name: { de: 'Rechnung_Mitgliedschaft_2027.pdf', fr: 'Facture_adhesion_2027.pdf', it: 'Fattura_affiliazione_2027.pdf', en: 'Membership_invoice_2027.pdf' }[lang], mime: 'application/pdf' }],
    },
    links: TCS_LINKS(['de/mitgliedschaft/rechnung.php', 'fr/adhesion/facture.php']),
  }),
  text: {
    email: {
      de: [{ subject: ['Erinnerung: Ihre Mitgliederrechnung 2027 ist {am {{later}}|bald} fällig', 'Ihre TCS-Rechnung 2027'], body: '{{greet}}\n\nIhre Mitgliedschaft (Nr. {{member}}) verlängert sich per 1. Januar. Die Rechnung mit QR-Einzahlungsschein liegt als PDF bei und ist bis {{later}} zahlbar.\n\nSie können auch in der TCS-App oder unter {{link}} bezahlen. Bitte beachten Sie: Der TCS fragt nie per E-Mail oder SMS nach Ihren Kartendaten.\n\nFreundliche Grüsse\nTCS Rechnungsdienst', cta: ['Rechnung online ansehen'] }],
      fr: [{ subject: ['Rappel : votre facture de membre 2027 arrive à échéance'], body: '{{greet}},\n\nvotre adhésion (n° {{member}}) se renouvelle au 1er janvier. La facture avec QR-facture est jointe en PDF, payable jusqu’au {{later}}.\n\nVous pouvez aussi payer dans l’app TCS ou sur {{link}}. Le TCS ne vous demande jamais vos données de carte par e-mail ou SMS.\n\nMeilleures salutations\nTCS Facturation', cta: ['Voir ma facture'] }],
      it: [{ subject: ['Promemoria: fattura affiliazione 2027'], body: '{{greet}},\n\nla sua affiliazione (n. {{member}}) si rinnova il 1° gennaio. La fattura con QR è allegata in PDF ed è pagabile entro il {{later}}.\n\nPuò pagare anche nell’app TCS o su {{link}}. Il TCS non chiede mai i dati della carta via e-mail o SMS.\n\nCordiali saluti\nTCS Fatturazione', cta: ['Vedi fattura'] }],
      en: [{ subject: ['Reminder: your 2027 membership invoice is due'], body: '{{greet}},\n\nyour membership (no. {{member}}) renews on 1 January. The invoice with a QR-bill is attached as a PDF and is payable by {{later}}.\n\nYou can also pay in the TCS app or at {{link}}. TCS never asks for card details by email or SMS.\n\nKind regards\nTCS Billing', cta: ['View invoice'] }],
    },
  },
};

export const newsletter = {
  family: 'legit-newsletter',
  label: 'legit',
  brand: 'TCS',
  signals: ['no_sensitive_request'],
  explain: ['A regular TCS newsletter from tcs.ch with only tcs.ch links and no request.', 'Ordinary newsletter content (tips, tests, events) from the official domain.'],
  campaigns: split('legit-news', 7, 3, {
    start: '2026-11-06T06:00:00Z',
    startDev: '2026-12-04T06:00:00Z',
    channels: { email: 1 },
    langs: { de: 5, fr: 2, it: 1, en: 2 },
    personalP: 0.5,
    linkCount: 2,
    email: { from: tcsFrom(['newsletter', 'news'], { de: 'TCS Newsletter', fr: 'TCS Newsletter', it: 'TCS Newsletter', en: 'TCS Newsletter' }), auth: [AUTH.pass] },
    links: TCS_LINKS(['de/testberichte/reifen/winterreifen.php', 'de/tipps/winter-fahren.php', 'fr/tests/pneus-hiver.php', 'it/consigli/inverno.php', 'de/camping/angebote.php']),
  }),
  text: {
    email: {
      de: [{ subject: ['{Winterreifen-Test 2026|Sicher durch den Winter}: die Resultate', 'Ihr TCS-Newsletter {Dezember|November}'], body: '{{greet}}\n\nin dieser Ausgabe: {unser grosser Winterreifen-Test|Tipps für Fahrten bei Schnee und Eis|Neuigkeiten von unseren Campingplätzen}, dazu Kurse im Fahrtrainingszentrum und Veranstaltungen Ihrer Sektion.\n\nMehr lesen: {{link}}\n\nIhr TCS\n\nSie erhalten diesen Newsletter, weil Sie ihn abonniert haben. Abmelden können Sie sich jederzeit in Ihrem Profil.', cta: ['Zum Artikel', 'Mehr erfahren'] }],
      fr: [{ subject: ['Test pneus d’hiver 2026 : les résultats', 'Votre newsletter TCS de {décembre|novembre}'], body: '{{greet}},\n\nau sommaire : {notre test de pneus d’hiver|conseils pour rouler sur la neige|nouveautés de nos campings}, cours de conduite et événements de votre section.\n\nLire la suite : {{link}}\n\nVotre TCS\n\nVous recevez cette newsletter car vous y êtes abonné. Désinscription possible dans votre profil.', cta: ['Lire l’article'] }],
      it: [{ subject: ['Test pneumatici invernali 2026: i risultati'], body: '{{greet}},\n\nin questo numero: il nostro test di pneumatici invernali, consigli per guidare sulla neve e gli eventi della sua sezione.\n\nContinua a leggere: {{link}}\n\nIl suo TCS\n\nPuò disiscriversi in qualsiasi momento nel suo profilo.', cta: ['Leggi l’articolo'] }],
      en: [{ subject: ['Winter tyre test 2026: the results'], body: '{{greet}},\n\nin this issue: {our winter tyre test|tips for driving in snow|news from our campsites}, plus driving courses and events in your section.\n\nRead more: {{link}}\n\nYour TCS\n\nYou receive this newsletter because you subscribed. Unsubscribe any time in your profile.', cta: ['Read article'] }],
    },
  },
};

export const roadsideFollowup = {
  family: 'legit-roadside-followup',
  label: 'legit',
  brand: 'TCS',
  signals: ['no_sensitive_request', 'known_reference', 'scary_but_benign'],
  explain: ['A real follow-up survey after a breakdown: official sender, tcs.ch link, no gift and no payment.', 'Hard case: a survey after a patrol intervention, but it asks for nothing sensitive and stays on tcs.ch.'],
  campaigns: split('legit-roadside', 6, 3, {
    start: '2026-11-08T17:00:00Z',
    startDev: '2026-12-05T17:00:00Z',
    channels: { email: 6, sms: 3 },
    langs: { de: 5, fr: 1, it: 1, en: 2 },
    email: { from: tcsFrom(['assistance', 'feedback'], { de: 'TCS Pannenhilfe', fr: 'TCS Dépannage', it: 'TCS Soccorso stradale', en: 'TCS Roadside Assistance' }), auth: [AUTH.pass] },
    chat: { sender: tcsSms },
    links: TCS_LINKS(['de/feedback/einsatz.php?f={{ref}}', 'fr/feedback/intervention.php?f={{ref}}']),
  }),
  text: {
    email: {
      de: [{ subject: ['Wie zufrieden waren Sie mit unserer Pannenhilfe?', 'Ihr Einsatz {{ref}}: Ihre Meinung zählt'], body: '{{greet}}\n\n{gestern|am {{today}}} war unsere Patrouille für Sie im Einsatz (Fall {{ref}}). Wir hoffen, Sie sind gut weitergekommen.\n\nWenn Sie mögen, beantworten Sie 3 kurze Fragen zu unserem Einsatz: {{link}}\n\nDie Umfrage ist freiwillig und anonym. Rechnungen zum Einsatz finden Sie in der TCS-App.\n\nFreundliche Grüsse\nTCS Pannenhilfe', cta: ['Zur Umfrage'] }],
      fr: [{ subject: ['Êtes-vous satisfait de notre dépannage ?'], body: '{{greet}},\n\nnotre patrouille est intervenue pour vous (dossier {{ref}}). Si vous le souhaitez, répondez à 3 questions : {{link}}\n\nLe sondage est facultatif et anonyme.\n\nMeilleures salutations\nTCS Dépannage', cta: ['Répondre au sondage'] }],
      it: [{ subject: ['È soddisfatto del nostro soccorso stradale?'], body: '{{greet}},\n\nla nostra pattuglia è intervenuta per lei (pratica {{ref}}). Se vuole, risponda a 3 domande: {{link}}\n\nIl sondaggio è facoltativo e anonimo.\n\nCordiali saluti\nTCS Soccorso stradale', cta: ['Al sondaggio'] }],
      en: [{ subject: ['How was our roadside assistance?'], body: '{{greet}},\n\nour patrol helped you recently (case {{ref}}). If you like, answer 3 short questions: {{link}}\n\nThe survey is optional and anonymous.\n\nKind regards\nTCS Roadside Assistance', cta: ['Take the survey'] }],
    },
    chat: {
      de: [{ body: 'TCS: Danke, dass Sie uns gerufen haben (Fall {{ref}}). Freiwillige 1-Minuten-Umfrage: {{link}}' }],
      fr: [{ body: 'TCS : merci de nous avoir appelés (dossier {{ref}}). Sondage facultatif d’une minute : {{link}}' }],
      it: [{ body: 'TCS: grazie per averci chiamato (pratica {{ref}}). Sondaggio facoltativo di 1 minuto: {{link}}' }],
      en: [{ body: 'TCS: thanks for calling us (case {{ref}}). Optional 1-minute survey: {{link}}' }],
    },
  },
};

export const campingConfirmation = {
  family: 'legit-camping-confirmation',
  label: 'legit',
  brand: 'TCS',
  signals: ['no_sensitive_request', 'known_reference'],
  explain: ['A normal TCS Camping booking confirmation from the official channel; payment details are only in your account.', 'Booking confirmation with your reference from an official TCS sender and no link outside tcs.ch.'],
  campaigns: split('legit-camping', 6, 3, {
    start: '2026-11-04T10:00:00Z',
    startDev: '2026-12-06T10:00:00Z',
    channels: { email: 6, whatsapp: 3 },
    langs: { de: 4, fr: 2, it: 2, en: 1 },
    email: { from: tcsFrom(['camping', 'reservation'], { de: 'TCS Camping', fr: 'TCS Camping', it: 'TCS Camping', en: 'TCS Camping' }), auth: [AUTH.pass] },
    chat: { sender: () => ({ name: 'TCS Camping', id: '+41 58 000 00 11', meta: { business_account: true, business_name: 'TCS Camping', verified_business: true } }) },
    links: TCS_LINKS(['de/camping/meine-buchungen.php', 'it/camping/le-mie-prenotazioni.php']),
    vars: (rng) => ({ checkin: `${rng.int(10, 28)}.0${rng.int(5, 8)}.2027`, nights: rng.int(2, 7) }),
  }),
  text: {
    email: {
      de: [{ subject: ['Buchungsbestätigung {{ref}} – {{camp}}'], body: '{{greet}}\n\nvielen Dank für Ihre Buchung im {{camp}}.\n\nAnreise: {{checkin}}\nNächte: {{nights}}\nBuchungsnummer: {{ref}}\n\nDie Anzahlung wurde mit Ihrer bei der Buchung gewählten Zahlungsart beglichen. Details und Stornobedingungen finden Sie unter {{link}}.\n\nWir freuen uns auf Sie!\nIhr TCS Camping Team', cta: ['Meine Buchungen'] }],
      fr: [{ subject: ['Confirmation de réservation {{ref}} – {{camp}}'], body: '{{greet}},\n\nmerci pour votre réservation au {{camp}}.\n\nArrivée : {{checkin}}\nNuits : {{nights}}\nN° de réservation : {{ref}}\n\nL’acompte a été réglé avec le moyen de paiement choisi. Détails : {{link}}\n\nÀ bientôt !\nVotre équipe TCS Camping', cta: ['Mes réservations'] }],
      it: [{ subject: ['Conferma di prenotazione {{ref}} – {{camp}}'], body: '{{greet}},\n\ngrazie per la prenotazione al {{camp}}.\n\nArrivo: {{checkin}}\nNotti: {{nights}}\nN. prenotazione: {{ref}}\n\nL’acconto è stato pagato con il metodo scelto. Dettagli: {{link}}\n\nA presto!\nIl team TCS Camping', cta: ['Le mie prenotazioni'] }],
      en: [{ subject: ['Booking confirmation {{ref}} – {{camp}}'], body: '{{greet}},\n\nthank you for booking at {{camp}}.\n\nArrival: {{checkin}}\nNights: {{nights}}\nBooking no.: {{ref}}\n\nThe deposit was paid with the method you chose when booking. Details: {{link}}\n\nSee you soon!\nTCS Camping', cta: ['My bookings'] }],
    },
    chat: {
      de: [{ body: 'Hallo {{first}}, hier ist TCS Camping. Ihre Buchung {{ref}} im {{camp}} ab {{checkin}} ist bestätigt. Check-in ab 14 Uhr. Sie müssen nichts weiter tun. Gute Reise!', noLink: true }],
      fr: [{ body: 'Bonjour {{first}}, ici TCS Camping. Votre réservation {{ref}} au {{camp}} dès le {{checkin}} est confirmée. Arrivée dès 14 h. Rien d’autre à faire. Bon voyage !', noLink: true }],
      it: [{ body: 'Ciao {{first}}, qui TCS Camping. La prenotazione {{ref}} al {{camp}} dal {{checkin}} è confermata. Check-in dalle 14. Non deve fare altro. Buon viaggio!', noLink: true }],
      en: [{ body: 'Hi {{first}}, this is TCS Camping. Your booking {{ref}} at {{camp}} from {{checkin}} is confirmed. Check-in from 2 pm. Nothing else to do. Safe travels!', noLink: true }],
    },
  },
};

export const bankNotice = {
  family: 'legit-bank-notice',
  label: 'legit',
  brand: 'Helvaria Bank',
  signals: ['no_sensitive_request', 'points_to_official_app'],
  explain: ['A routine bank notice that tells you to look in the app yourself and contains no login link.', 'Normal bank information from the bank\'s own domain, asking for nothing.'],
  campaigns: split('legit-bank', 5, 3, {
    start: '2026-11-02T07:00:00Z',
    startDev: '2026-12-02T07:00:00Z',
    channels: { email: 5, sms: 3 },
    langs: { de: 4, fr: 2, it: 1, en: 1 },
    email: { from: () => ({ name: 'Helvaria Bank', address: 'info@helvaria-bank.ch', kind: 'official' }), auth: [AUTH.pass] },
    chat: { sender: () => ({ name: 'Helvaria', id: 'Helvaria' }) },
  }),
  text: {
    email: {
      de: [{ subject: ['Ihr Kontoauszug {November|Oktober} ist bereit', 'Wichtige Information zu unseren Gebühren 2027'], body: '{{greet}}\n\n{Ihr Kontoauszug steht im E-Banking bereit.|Per 1. Januar passen wir einzelne Gebühren an; die Übersicht finden Sie im E-Banking unter «Dokumente».}\n\nBitte melden Sie sich wie gewohnt über unsere App oder die von Ihnen gespeicherte Adresse an. Wir senden Ihnen nie Links zur Anmeldung.\n\nFreundliche Grüsse\nHelvaria Bank', noLink: true }],
      fr: [{ subject: ['Votre relevé de compte est disponible'], body: '{{greet}},\n\nvotre relevé est disponible dans l’e-banking. Connectez-vous comme d’habitude via notre app. Nous ne vous envoyons jamais de lien de connexion.\n\nMeilleures salutations\nHelvaria Bank', noLink: true }],
      it: [{ subject: ['Il suo estratto conto è disponibile'], body: '{{greet}},\n\nl’estratto conto è disponibile nell’e-banking. Acceda come sempre tramite la nostra app. Non inviamo mai link di accesso.\n\nCordiali saluti\nHelvaria Bank', noLink: true }],
      en: [{ subject: ['Your statement is ready'], body: '{{greet}},\n\nyour statement is available in e-banking. Please log in as usual through our app. We never send login links.\n\nKind regards\nHelvaria Bank', noLink: true }],
    },
    chat: {
      de: [{ body: 'Helvaria: Ihre Zahlung von {{amount}} an {{last}} AG wurde ausgeführt. Fragen? Bitte direkt in der App melden.', noLink: true }],
      fr: [{ body: 'Helvaria : votre paiement de {{amount}} a été exécuté. Questions ? Directement dans l’app.', noLink: true }],
      it: [{ body: 'Helvaria: il suo pagamento di {{amount}} è stato eseguito. Domande? Direttamente nell’app.', noLink: true }],
      en: [{ body: 'Helvaria: your payment of {{amount}} was executed. Questions? Please use the app.', noLink: true }],
    },
  },
};

export const patrolSms = {
  family: 'legit-patrol-sms',
  label: 'legit',
  brand: 'TCS',
  signals: ['no_sensitive_request', 'known_reference'],
  explain: ['A normal status SMS after you called for help: arrival time, case number, no link and no request.', 'Patrol on-the-way message from TCS that asks for nothing.'],
  campaigns: split('legit-patrol', 5, 3, {
    start: '2026-11-09T16:00:00Z',
    startDev: '2026-12-03T16:00:00Z',
    channels: { sms: 1 },
    langs: { de: 4, fr: 2, it: 1, en: 1 },
    chat: { sender: (rng) => (rng.chance(0.6) ? tcsSms() : { name: 'TCS', id: '+41 58 000 00 10' }) },
  }),
  text: {
    chat: {
      de: [{ body: 'TCS: Ihr Patrouilleur ist unterwegs. Voraussichtliche Ankunft in ca. {20|25|35} Min. Fall {{ref}}. Bitte bleiben Sie an einem sicheren Ort.', noLink: true }],
      fr: [{ body: 'TCS : votre patrouilleur est en route. Arrivée prévue dans env. {20|30} min. Dossier {{ref}}. Restez en lieu sûr.', noLink: true }],
      it: [{ body: 'TCS: il pattugliatore è in viaggio. Arrivo previsto tra circa {20|30} min. Pratica {{ref}}. Resti in un luogo sicuro.', noLink: true }],
      en: [{ body: 'TCS: your patrol is on the way, arriving in about {20|30} min. Case {{ref}}. Please wait in a safe place.', noLink: true }],
    },
  },
};

export const etiNotice = {
  family: 'legit-eti-notice',
  label: 'legit',
  brand: 'TCS',
  signals: ['no_sensitive_request', 'known_reference'],
  explain: ['A normal ETI claim acknowledgement from tcs.ch with a case number and no request.', 'Official ETI notice; it only points to your account on tcs.ch.'],
  campaigns: split('legit-eti', 5, 2, {
    start: '2026-11-13T11:00:00Z',
    startDev: '2026-12-09T11:00:00Z',
    channels: { email: 1 },
    langs: { de: 3, fr: 1, it: 1, en: 2 },
    email: { from: tcsFrom(['eti', 'claims'], { de: 'TCS Versicherungen', fr: 'TCS Assurances', it: 'TCS Assicurazioni', en: 'TCS Insurance' }), auth: [AUTH.pass] },
    links: TCS_LINKS(['de/versicherungen/meine-faelle.php']),
  }),
  text: {
    email: {
      de: [{ subject: ['Eingangsbestätigung Schadenfall {{ref}}'], body: '{{greet}}\n\nwir haben Ihre Schadenmeldung {{ref}} erhalten. Wir prüfen die Unterlagen und melden uns innert {10|14} Arbeitstagen. Eine allfällige Rückerstattung erfolgt auf das Konto, das Sie in der Meldung angegeben haben.\n\nStatus: {{link}}\n\nFreundliche Grüsse\nTCS Versicherungen', cta: ['Status ansehen'] }],
      fr: [{ subject: ['Accusé de réception du sinistre {{ref}}'], body: '{{greet}},\n\nnous avons bien reçu votre déclaration {{ref}}. Nous vous répondrons sous 10 jours ouvrables. Un éventuel remboursement sera versé sur le compte indiqué dans la déclaration.\n\nStatut : {{link}}\n\nTCS Assurances', cta: ['Voir le statut'] }],
      it: [{ subject: ['Conferma di ricezione sinistro {{ref}}'], body: '{{greet}},\n\nabbiamo ricevuto la sua notifica {{ref}}. Le risponderemo entro 10 giorni lavorativi.\n\nStato: {{link}}\n\nTCS Assicurazioni', cta: ['Vedi stato'] }],
      en: [{ subject: ['Claim {{ref}} received'], body: '{{greet}},\n\nwe have received your claim {{ref}} and will reply within 10 working days. Any refund goes to the account you gave in the claim.\n\nStatus: {{link}}\n\nTCS Insurance', cta: ['View status'] }],
    },
  },
};

export const securityAlert = {
  family: 'legit-security-alert',
  label: 'legit',
  brand: 'TCS',
  signals: ['no_sensitive_request', 'points_to_official_app', 'scary_but_benign'],
  explain: ['A real sign-in alert: it warns you but contains no link and tells you to act in the app yourself.', 'Hard case: security wording, but no link, no code request and an official sender.'],
  campaigns: split('legit-secalert', 4, 2, {
    start: '2026-11-15T21:00:00Z',
    startDev: '2026-12-07T21:00:00Z',
    channels: { email: 4, sms: 2 },
    langs: { de: 3, fr: 1, en: 1, it: 1 },
    email: { from: tcsFrom(['security', 'noreply'], 'TCS Konto'), auth: [AUTH.pass] },
    chat: { sender: tcsSms },
  }),
  text: {
    email: {
      de: [{ subject: ['Neue Anmeldung bei Ihrem TCS-Konto'], body: '{{greet}}\n\nam {{today}} hat sich jemand auf einem neuen Gerät ({iPhone|Android|Windows-PC}) bei Ihrem TCS-Konto angemeldet.\n\nWaren Sie das? Dann müssen Sie nichts tun. Falls nicht, öffnen Sie die TCS-App selbst und ändern Sie Ihr Passwort unter «Profil». Wir fragen Sie nie nach Codes oder Passwörtern.\n\nTCS', noLink: true }],
      fr: [{ subject: ['Nouvelle connexion à votre compte TCS'], body: '{{greet}},\n\nune connexion depuis un nouvel appareil a eu lieu le {{today}}. Si c’était vous, rien à faire. Sinon, ouvrez vous-même l’app TCS et changez votre mot de passe. Nous ne demandons jamais de code.\n\nTCS', noLink: true }],
      it: [{ subject: ['Nuovo accesso al suo conto TCS'], body: '{{greet}},\n\nil {{today}} è avvenuto un accesso da un nuovo dispositivo. Se era lei, non deve fare nulla. Altrimenti apra l’app TCS e cambi la password. Non chiediamo mai codici.\n\nTCS', noLink: true }],
      en: [{ subject: ['New sign-in to your TCS account'], body: '{{greet}},\n\nsomeone signed in to your TCS account from a new device on {{today}}. If this was you, do nothing. If not, open the TCS app yourself and change your password. We never ask for codes.\n\nTCS', noLink: true }],
    },
    chat: {
      de: [{ body: 'TCS: Ihr Anmeldecode lautet {{code}}. Geben Sie ihn nur in der TCS-App ein und teilen Sie ihn mit niemandem – auch nicht mit TCS-Mitarbeitenden.', noLink: true }],
      fr: [{ body: 'TCS : votre code de connexion est {{code}}. Saisissez-le uniquement dans l’app TCS et ne le partagez avec personne, pas même le TCS.', noLink: true }],
      it: [{ body: 'TCS: il suo codice di accesso è {{code}}. Lo inserisca solo nell’app TCS e non lo condivida con nessuno.', noLink: true }],
      en: [{ body: 'TCS: your sign-in code is {{code}}. Enter it only in the TCS app and never share it with anyone, not even TCS staff.', noLink: true }],
    },
  },
};
securityAlert.campaigns.forEach((c) => (c.vars = (rng) => ({ code: rng.digits(6) })));

export const parcelNotice = {
  family: 'legit-parcel-notice',
  label: 'legit',
  brand: 'ParcelNord',
  signals: ['no_sensitive_request'],
  explain: ['A normal delivery notice from the carrier\'s own sender with a link to its own domain and no fee.', 'Delivery update that asks for no payment and links only to the carrier.'],
  campaigns: split('legit-parcel', 4, 2, {
    start: '2026-11-14T09:00:00Z',
    startDev: '2026-12-08T09:00:00Z',
    channels: { sms: 1 },
    langs: { de: 3, fr: 1, it: 1, en: 1 },
    chat: { sender: () => ({ name: 'ParcelNord', id: 'ParcelNord' }) },
    links: [L('www.parcelnord.ch', 'official', ['t/{{tracking}}'])],
    vars: (rng) => ({ tracking: `PN${rng.digits(9)}CH` }),
  }),
  text: {
    chat: {
      de: [{ body: 'ParcelNord: Ihr Paket {{tracking}} wird {heute|morgen} zwischen {9 und 12|13 und 17} Uhr zugestellt. Zustellung ändern: {{link}}' }],
      fr: [{ body: 'ParcelNord : votre colis {{tracking}} sera livré {aujourd’hui|demain} entre 9 h et 12 h. Modifier : {{link}}' }],
      it: [{ body: 'ParcelNord: il suo pacco {{tracking}} sarà consegnato {oggi|domani} tra le 9 e le 12. Modifica: {{link}}' }],
      en: [{ body: 'ParcelNord: your parcel {{tracking}} arrives {today|tomorrow} between 9 and 12. Change delivery: {{link}}' }],
    },
  },
};

export const officialContest = {
  family: 'legit-official-contest',
  label: 'legit',
  brand: 'TCS',
  signals: ['no_sensitive_request', 'scary_but_benign'],
  explain: ['A contest reply from the official, verified TCS account that explicitly asks for no fee or data.', 'Hard case: prize wording, but it comes from the official account and points only to tcs.ch.'],
  campaigns: split('legit-contest', 3, 2, {
    start: '2026-11-20T12:00:00Z',
    startDev: '2026-12-11T12:00:00Z',
    channels: { instagram: 1 },
    langs: { de: 2, fr: 2, it: 1 },
    chat: { sender: () => ({ name: 'TCS Touring Club Schweiz', id: '@tcs.synthetic.official', meta: { followers: 118400, posts: 2140, verified: true } }) },
    links: TCS_LINKS(['de/wettbewerb/teilnahmebedingungen.php']),
  }),
  text: {
    chat: {
      de: [{ body: 'Danke fürs Mitmachen bei unserem Adventswettbewerb! 🎄 Die Gewinner werden am {{later}} ausgelost und öffentlich in unserem Beitrag bekanntgegeben. Wir fragen nie nach Gebühren oder Kartendaten. Teilnahmebedingungen: {{link}}' }],
      fr: [{ body: 'Merci d’avoir participé à notre concours de l’Avent ! 🎄 Les gagnants seront tirés au sort le {{later}} et annoncés publiquement dans notre publication. Nous ne demandons jamais de frais ni de données de carte. Conditions : {{link}}' }],
      it: [{ body: 'Grazie per aver partecipato al nostro concorso dell’Avvento! 🎄 I vincitori saranno estratti il {{later}} e annunciati pubblicamente. Non chiediamo mai tasse o dati della carta. Condizioni: {{link}}' }],
    },
  },
};

export const scamWarning = {
  family: 'legit-scam-warning',
  label: 'legit',
  brand: 'TCS',
  signals: ['no_sensitive_request', 'scary_but_benign'],
  explain: ['A real TCS warning about scams: it mentions fake SMS and card data but asks you for nothing.', 'Hard case: full of scam vocabulary because it is a warning, sent from tcs.ch with tcs.ch links only.'],
  campaigns: split('legit-warning', 3, 1, {
    start: '2026-11-28T08:00:00Z',
    startDev: '2026-12-12T08:00:00Z',
    channels: { email: 1 },
    langs: { de: 2, fr: 1, it: 1 },
    personalP: 0.5,
    email: { from: tcsFrom(['newsletter'], 'TCS'), auth: [AUTH.pass] },
    links: TCS_LINKS(['de/sicherheit/betrug-erkennen.php']),
  }),
  text: {
    email: {
      de: [{ subject: ['Achtung: falsche TCS-SMS im Umlauf'], body: '{{greet}}\n\nzurzeit erhalten Mitglieder SMS und E-Mails, die angeblich vom TCS stammen und eine «Rückerstattung» oder eine «abgelaufene Mitgliedschaft» melden. Diese Nachrichten sind gefälscht.\n\nDer TCS fragt nie per SMS, WhatsApp oder E-Mail nach Kartendaten, Passwörtern oder Codes. Klicken Sie nicht auf solche Links.\n\nSo erkennen Sie Betrug: {{link}}\n\nIhr TCS', cta: ['Betrug erkennen'] }],
      fr: [{ subject: ['Attention : faux SMS au nom du TCS'], body: '{{greet}},\n\ndes membres reçoivent actuellement des SMS et e-mails prétendant venir du TCS et annonçant un « remboursement » ou une « adhésion expirée ». Ces messages sont faux.\n\nLe TCS ne demande jamais vos données de carte, mots de passe ou codes. Ne cliquez pas sur ces liens.\n\nReconnaître la fraude : {{link}}\n\nVotre TCS', cta: ['Reconnaître la fraude'] }],
      it: [{ subject: ['Attenzione: falsi SMS a nome del TCS'], body: '{{greet}},\n\nalcuni soci ricevono SMS ed e-mail che sembrano del TCS e annunciano un «rimborso» o un’«affiliazione scaduta». Sono falsi.\n\nIl TCS non chiede mai dati della carta, password o codici. Non clicchi su questi link.\n\nCome riconoscere le truffe: {{link}}\n\nIl suo TCS', cta: ['Riconoscere le truffe'] }],
    },
  },
};
