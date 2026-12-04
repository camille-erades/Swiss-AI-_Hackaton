// Known scam families that do not impersonate TCS directly (split: train / dev).
// Brands "Helvaria Bank" and "ParcelNord" are fictional. All domains are INVENTED. Never fetch.

import { AUTH, fromPool, num, L } from './helpers.mjs';
import { chf } from '../lib/text.mjs';

// ---------------------------------------------------------------- cloud storage full
export const cloudStorage = {
  family: 'cloud-storage-full',
  label: 'scam',
  brand: null,
  signals: ['urgency', 'threat_of_loss', 'payment_card_request'],
  explain: [
    'A "storage full" warning from an unknown sender that links to a free hosting page to take your card details.',
    'Threatens to delete your files unless you pay through a link that is not your cloud provider.',
  ],
  campaigns: [
    {
      id: 'cloud-w48-de',
      split: 'train',
      n: 9,
      start: '2026-11-25T04:20:00Z',
      channels: { email: 1 },
      langs: { de: 6, fr: 1, en: 1, it: 1 },
      mut: { zw: 0.3 },
      email: {
        from: fromPool({ de: ['Cloud-Speicher Service', 'Speicher-Benachrichtigung', 'Cloud Kundendienst'], fr: ['Service Cloud'], it: ['Servizio Cloud'], en: ['Cloud Storage Service'] }, ['support', 'billing', 'notice'], [L('kx-mailrelay-07.com', 'random'), L('orbitpine-solutions.com', 'unrelated'), L('vandelmo.net', 'random')]),
        auth: AUTH.messy,
      },
      linkCount: 1,
      links: [L('speicher-upgrade.web.app', 'free_hosting', ['abo/{{rand}}']), L('cloudspeicher-hilfe.pages.dev', 'free_hosting', ['{{rand}}']), L('pub-77e1a.r2.dev', 'free_hosting', ['storage/{{rand}}.html'])],
    },
    {
      id: 'cloud-w50-en',
      split: 'dev',
      n: 5,
      start: '2026-12-08T03:00:00Z',
      channels: { email: 1 },
      langs: { en: 2, de: 2, fr: 1 },
      email: {
        from: fromPool(['Cloud Billing Desk', 'Storage Account Team'], ['billing', 'accounts'], [L('trevalon-group.com', 'unrelated'), L('mailout.ferrowind.biz', 'unrelated')]),
        auth: AUTH.spoof,
      },
      links: [L('acct-storage-renew.netlify.app', 'free_hosting', ['{{rand}}']), L('cutt.ly', 'shortener')],
    },
  ],
  text: {
    email: {
      de: [
        { subject: ['Speicherplatz fast erschöpft ({98|99} %)', 'Ihre Fotos {werden gelöscht|gehen verloren} – bitte handeln', 'Abbuchung nicht möglich: Konto wird {heute|morgen} eingeschränkt'], body: '{{greet}}\n\nIhr Cloud-Speicher ist {fast voll|beinahe komplett belegt (99 %)}. Da Ihre letzte Zahlung {fehlgeschlagen ist|nicht verarbeitet werden konnte}, werden {Fotos, Videos und Dokumente|Ihre Dateien} {ab {{deadline}}|in Kürze} gelöscht.\n\nSichern Sie Ihre Dateien jetzt mit dem Upgrade für nur {{fee}} pro Monat:\n{{link}}\n\nIhr Cloud-Team', cta: ['Speicher erweitern', 'Dateien sichern', 'Zahlung aktualisieren'], sig: ['small_fee_request'] },
        { subject: ['Letzte Warnung: Ihr Abonnement endet heute'], body: '{{greet}}\n\nIhr Abonnement {endet heute|wurde gekündigt}. Ohne Verlängerung {wird Ihr Konto auf die kostenlose Stufe herabgesetzt|verlieren Sie den Zugriff auf Ihre Dateien}.\n\n{{link}}\n\nCloud-Speicher Support', cta: ['Abo verlängern'] },
      ],
      fr: [{ subject: ['Votre stockage est plein à 99 %', 'Dernier avis : vos fichiers seront supprimés'], body: '{{greet}},\n\nvotre espace cloud est presque plein et votre dernier paiement a échoué. Vos photos et documents seront supprimés le {{deadline}}.\n\nPassez à l’offre supérieure pour {{fee}} par mois :\n{{link}}\n\nService Cloud', cta: ['Sauvegarder mes fichiers'], sig: ['small_fee_request'] }],
      it: [{ subject: ['Il suo spazio di archiviazione è pieno al 99 %'], body: '{{greet}},\n\nlo spazio cloud è quasi pieno e l’ultimo pagamento non è andato a buon fine. Foto e documenti verranno eliminati il {{deadline}}.\n\nAggiorni il piano per {{fee}} al mese:\n{{link}}\n\nServizio Cloud', cta: ['Salva i miei file'], sig: ['small_fee_request'] }],
      en: [
        { subject: ['Your storage is {98|99}% full', 'Payment failed – your files are at risk', 'Action required: storage plan expires today'], body: '{{greet}},\n\nyour cloud storage is {almost full|99% full} and your last payment {failed|could not be processed}. Photos, videos and documents will be {deleted on {{deadline}}|removed soon}.\n\nKeep your files with the upgrade for only {{fee}} per month:\n{{link}}\n\nCloud Storage Team', cta: ['Upgrade storage', 'Update payment'], sig: ['small_fee_request'] },
      ],
    },
  },
};

// ---------------------------------------------------------------- fake invoice
export const fakeInvoice = {
  family: 'fake-invoice',
  label: 'scam',
  brand: null,
  signals: ['unexpected_invoice'],
  explain: [
    'An invoice you did not expect with an HTML or archive attachment; such files can steal logins or install malware.',
    'Fake invoice: the "document" is an HTML/archive file, not a real PDF.',
  ],
  campaigns: [
    {
      id: 'invoice-w48',
      split: 'train',
      n: 7,
      start: '2026-11-26T09:30:00Z',
      channels: { email: 1 },
      langs: { de: 4, en: 2, fr: 1 },
      mut: { zw: 0.15 },
      email: {
        from: fromPool((rng) => rng.pick(['Buchhaltung', 'Accounts Payable', 'Comptabilité', 'Rechnungswesen']), ['rechnung', 'accounts', 'invoice', 'office'], [L('holzhandel-brennwald.ch', 'unrelated'), L('ostara-logistics.com', 'unrelated'), L('weinkeller-sennrueti.ch', 'unrelated')]),
        auth: AUTH.ownDomain,
        attachments: (rng, lang, v) => [rng.pick([
          { name: `Rechnung_${v.inv}.pdf.html`, mime: 'text/html' },
          { name: `Invoice_${v.inv}.htm`, mime: 'text/html' },
          { name: `Beleg_${v.inv}.svg`, mime: 'image/svg+xml' },
        ])],
      },
      vars: (rng) => ({ inv: `${rng.int(2026, 2026)}-${rng.digits(4)}`, big: chf(rng, 480, 4800), pw: rng.digits(4) }),
    },
    {
      id: 'invoice-w49-po',
      split: 'dev',
      n: 4,
      start: '2026-12-03T06:00:00Z',
      channels: { email: 1 },
      langs: { en: 2, de: 1, fr: 1 },
      email: {
        from: fromPool(['Purchasing Dept.', 'Einkauf'], ['po', 'purchase'], [L('zbravex-trading.com', 'random'), L('kalinor-industrial.net', 'random')]),
        auth: AUTH.messy,
        attachments: (rng, lang, v) => [rng.pick([
          { name: `PO-${v.inv} Pdf.arj`, mime: 'application/x-rar' },
          { name: `Order_${v.inv}.pdf.zip`, mime: 'application/zip' },
          { name: `Bestellung_${v.inv}.rar`, mime: 'application/x-rar' },
        ])],
      },
      vars: (rng) => ({ inv: `${rng.digits(4)}-${rng.digits(4)}`, big: chf(rng, 900, 9000), pw: rng.digits(4) }),
    },
  ],
  text: {
    email: {
      de: [{ subject: ['Rechnung {{inv}}', 'Offene Rechnung Nr. {{inv}} – {Zahlungserinnerung|bitte prüfen}', 'Re: Rechnung {{inv}}'], body: '{{greet}}\n\nanbei {erhalten Sie|senden wir Ihnen} die {Rechnung|offene Rechnung} Nr. {{inv}} über {{big}}. Bitte {begleichen Sie den Betrag bis {{deadline}}|prüfen Sie den Beleg im Anhang}.\n\n{Den Beleg finden Sie im Anhang.|Das Dokument ist geschützt, Passwort: {{pw}}}\n\nFreundliche Grüsse\n{{full}}\nBuchhaltung', noLink: true }],
      en: [{ subject: ['Invoice {{inv}}', 'Payment reminder – invoice {{inv}}', 'PO {{inv}} – please confirm'], body: '{{greet}},\n\nplease find attached {invoice|purchase order} {{inv}} for {{big}}. Kindly {settle by {{deadline}}|confirm receipt and processing}.\n\n{The document is attached.|Document password: {{pw}}}\n\nBest regards\n{{full}}\nAccounts', noLink: true }],
      fr: [{ subject: ['Facture {{inv}}', 'Rappel : facture {{inv}} impayée'], body: '{{greet}},\n\nvous trouverez ci-joint la facture n° {{inv}} d’un montant de {{big}}. Merci de la régler avant le {{deadline}}.\n\nMeilleures salutations\n{{full}}\nComptabilité', noLink: true }],
    },
  },
};

// ---------------------------------------------------------------- parcel fee
export const parcelFee = {
  family: 'parcel-fee',
  label: 'scam',
  brand: 'ParcelNord',
  signals: ['small_fee_request', 'payment_card_request', 'threat_of_loss'],
  explain: [
    'A parcel "customs fee" by SMS from a foreign number with a look-alike link; carriers do not collect fees this way.',
    'Small parcel fee plus a link to a fake carrier site: a common card-theft trick.',
  ],
  campaigns: [
    {
      id: 'parcel-w47-sms',
      split: 'train',
      n: 8,
      start: '2026-11-18T10:00:00Z',
      channels: { sms: 1 },
      langs: { de: 4, fr: 2, it: 1, en: 1 },
      mut: { zw: 0.25 },
      chat: { sender: (rng) => { const n = rng.chance(0.6) ? num.uk(rng) : num.us(rng); return { name: n, id: n }; } },
      links: [L('parcelnord-zustellung.com', 'lookalike', ['t/{{rand}}']), L('parcelnord-redelivery.info', 'lookalike', ['{{rand}}']), L('bit.ly', 'shortener'), L('tinyurl.com', 'shortener')],
      vars: (rng) => ({ tracking: `PN${rng.digits(9)}CH` }),
    },
    {
      id: 'parcel-w50-sms',
      split: 'dev',
      n: 4,
      start: '2026-12-10T11:00:00Z',
      channels: { sms: 1 },
      langs: { de: 2, fr: 1, it: 1 },
      chat: { sender: (rng) => { const n = num.ch(rng); return { name: n, id: n }; } },
      links: [L('pn-paket-ch.com', 'lookalike', ['{{rand}}']), L('zustell-termin.glitch.me', 'free_hosting', ['{{rand}}'])],
      vars: (rng) => ({ tracking: `PN${rng.digits(9)}CH` }),
    },
  ],
  text: {
    chat: {
      de: [
        { body: 'ParcelNord: Ihr Paket {{tracking}} {konnte nicht zugestellt werden|wartet im Verteilzentrum}. Offene Zollgebühr: {{fee}}. {Neue Zustellung planen|Jetzt bezahlen}: {{link}}' },
        { body: 'Ihre Sendung {{tracking}} wird {in 48h|morgen} zurückgeschickt, da {{fee}} Gebühren fehlen. Bezahlen: {{link}}', sig: ['urgency'] },
      ],
      fr: [{ body: 'ParcelNord : votre colis {{tracking}} {n’a pas pu être livré|est en attente}. Frais de douane : {{fee}}. Payer : {{link}}' }],
      it: [{ body: 'ParcelNord: il suo pacco {{tracking}} è in giacenza. Dazio da pagare: {{fee}}. Paga qui: {{link}}' }],
      en: [{ body: 'ParcelNord: your parcel {{tracking}} {could not be delivered|is on hold}. Customs fee due: {{fee}}. Pay now: {{link}}' }],
    },
  },
};

// ---------------------------------------------------------------- bank account lock
export const bankLock = {
  family: 'bank-account-lock',
  label: 'scam',
  brand: 'Helvaria Bank',
  signals: ['credential_request', 'threat_of_loss', 'urgency'],
  explain: [
    'Claims your bank account is locked and asks you to log in through a look-alike site; banks ask you to use their app instead.',
    'Bank-lock scare from a domain that is not the bank\'s, aimed at stealing your e-banking login.',
  ],
  campaigns: [
    {
      id: 'bank-w46',
      split: 'train',
      n: 7,
      start: '2026-11-11T19:00:00Z',
      channels: { email: 4, sms: 3 },
      langs: { de: 4, fr: 1, it: 1, en: 1 },
      mut: { homoglyph: 0.25, linkTextMismatch: 0.4 },
      displayUrl: 'https://www.helvaria-bank.ch/login',
      email: {
        from: (rng) => (rng.chance(0.4)
          ? { name: 'Helvaria Bank', address: 'service@helvaria-bank.ch', kind: 'official-spoofed' }
          : { name: rng.pick(['Helvaria Bank Sicherheit', 'Helvaria Bank Security']), address: `alert@${rng.pick(['helvaria-alerts.com', 'helvaria-secure-mail.net'])}`, kind: 'lookalike' }),
        auth: (rng) => rng.pick([{ spf: 'fail', dkim: 'none', dmarc: 'fail' }, { spf: 'softfail', dkim: 'none', dmarc: 'fail' }]),
      },
      chat: { sender: (rng) => (rng.chance(0.5) ? { name: 'Helvaria', id: 'Helvaria' } : (() => { const n = num.uk(rng); return { name: n, id: n }; })()) },
      links: [L('helvaria-sicherheit.com', 'lookalike', ['verify/{{rand}}']), L('helvaria-bank-login.net', 'lookalike', ['{{rand}}'])],
    },
    {
      id: 'bank-w49',
      split: 'dev',
      n: 4,
      start: '2026-12-04T20:30:00Z',
      channels: { email: 2, sms: 2 },
      langs: { de: 2, fr: 1, en: 1 },
      email: {
        from: () => ({ name: 'Helvaria Bank Kundendienst', address: 'kundendienst@hlvaria-bank.com', kind: 'lookalike' }),
        auth: AUTH.ownDomain,
      },
      chat: { sender: (rng) => { const n = num.ch(rng); return { name: n, id: n }; } },
      links: [L('secure-helvaria.info', 'lookalike', ['{{rand}}']), L('is.gd', 'shortener')],
    },
  ],
  text: {
    email: {
      de: [{ subject: ['Ihr Konto wurde {vorübergehend gesperrt|eingeschränkt}', 'Sicherheitswarnung: ungewöhnliche Anmeldung'], body: '{{greet}}\n\nwir haben {eine ungewöhnliche Anmeldung|verdächtige Aktivitäten} auf Ihrem E-Banking festgestellt und Ihr Konto {vorübergehend gesperrt|eingeschränkt}.\n\nBestätigen Sie Ihre Identität {innerhalb von 24 Stunden|bis {{deadline}}}, sonst wird das Konto {dauerhaft gesperrt|geschlossen}:\n{{link}}\n\nHelvaria Bank – Sicherheitsdienst', cta: ['Identität bestätigen', 'Konto entsperren'] }],
      fr: [{ subject: ['Votre compte a été temporairement bloqué'], body: '{{greet}},\n\nnous avons détecté une connexion inhabituelle et bloqué votre compte. Confirmez votre identité sous 24 heures, sinon le compte sera fermé :\n{{link}}\n\nHelvaria Bank – Sécurité', cta: ['Confirmer mon identité'] }],
      it: [{ subject: ['Il suo conto è stato bloccato'], body: '{{greet}},\n\nabbiamo rilevato un accesso sospetto e bloccato il suo conto. Confermi la sua identità entro 24 ore:\n{{link}}\n\nHelvaria Bank – Sicurezza', cta: ['Conferma identità'] }],
      en: [{ subject: ['Your account has been temporarily locked'], body: '{{greet}},\n\nwe noticed an unusual sign-in and locked your account. Confirm your identity within 24 hours or the account will be closed:\n{{link}}\n\nHelvaria Bank Security', cta: ['Confirm identity'] }],
    },
    chat: {
      de: [{ body: 'Helvaria: Ihr Konto wurde {gesperrt|eingeschränkt}. {Bestätigen Sie Ihre Identität|Entsperren} {innert 24h|heute}: {{link}}' }],
      fr: [{ body: 'Helvaria : votre compte est bloqué. Confirmez votre identité aujourd’hui : {{link}}' }],
      it: [{ body: 'Helvaria: il suo conto è bloccato. Confermi l’identità oggi: {{link}}' }],
      en: [{ body: 'Helvaria: your account is locked. Verify your identity today: {{link}}' }],
    },
  },
};

// ---------------------------------------------------------------- Meta page verification
const PAGES = ['TCS Sektion Seeland', 'TCS Camping', 'TCS Fahrtraining', 'TCS Section Vaud', 'TCS Sezione Ticino'];
export const metaVerification = {
  family: 'meta-verification',
  label: 'scam',
  brand: 'Meta',
  signals: ['credential_request', 'urgency'],
  explain: [
    'A "page will be deactivated" notice in the name of Meta, sent from an unrelated domain and linking to a free hosting page.',
    'Fake Meta badge/appeal mail: the sender name uses look-alike letters and the link is not on a Meta domain.',
  ],
  campaigns: [
    {
      id: 'meta-w48-appeal',
      split: 'train',
      n: 7,
      start: '2026-11-27T02:00:00Z',
      channels: { email: 1 },
      langs: { de: 4, fr: 1, en: 2 },
      mut: { homoglyph: 0.7 },
      email: {
        from: fromPool(['Meta Business Support', 'Meta for Business', 'Meta Pages Team'], ['support', 'case', 'noreply'], [L('nordhaven-homes.com', 'unrelated'), L('greyfield-sales.com', 'unrelated'), L('mail.sekolah-tunas.sch.id', 'unrelated')]),
        auth: AUTH.ownDomain,
      },
      links: [L('page-review-appeal.web.app', 'free_hosting', ['case/{{rand}}']), L('meta-pagereview-center.com', 'lookalike', ['{{rand}}'])],
      vars: (rng) => ({ page: rng.pick(PAGES), caseno: rng.digits(12) }),
    },
    {
      id: 'meta-w50-badge',
      split: 'dev',
      n: 3,
      start: '2026-12-09T14:00:00Z',
      channels: { email: 1 },
      langs: { fr: 1, de: 1, en: 1 },
      tag: 'badge',
      email: {
        from: fromPool(['Meta Verified', 'Meta Badge Team'], ['badge', 'verified'], [L('updates.verified-badgecenter.com', 'lookalike')]),
        auth: AUTH.messy,
      },
      links: [L('badge-verify.netlify.app', 'free_hosting', ['{{rand}}']), L('tinyurl.com', 'shortener')],
      vars: (rng) => ({ page: rng.pick(PAGES), caseno: rng.digits(12) }),
    },
  ],
  text: {
    email: {
      de: [
        { subject: ['Identitätsprüfung nötig: Ihre Seite «{{page}}» wird eingeschränkt', 'Letzte Warnung zu Ihrer Seite {{page}}'], body: '{{greet}}\n\nIhre Seite «{{page}}» hat {gegen unsere Gemeinschaftsstandards verstossen|Urheberrechtsbeschwerden erhalten}. Falls Sie dies für einen Fehler halten, legen Sie {innerhalb von 24 Stunden|bis {{deadline}}} Einspruch ein, sonst wird die Seite {deaktiviert|dauerhaft gelöscht}.\n\nFall-Nr.: {{caseno}}\n{{link}}\n\nMeta Business Support', cta: ['Einspruch einlegen', 'Seite überprüfen'], sig: ['threat_of_loss'] },
        { tag: 'badge', subject: ['🎉 Ihre Seite «{{page}}» erhält das blaue Abzeichen'], body: '{{greet}}\n\ngute Nachrichten: «{{page}}» erfüllt die Kriterien für das Verifizierungsabzeichen. Bestätigen Sie die Inhaberschaft {innerhalb von 48 Stunden|bis {{deadline}}}:\n{{link}}\n\nMeta Verified', cta: ['Abzeichen aktivieren'], sig: ['prize_unexpected', 'emoji_heavy'] },
      ],
      fr: [
        { subject: ['Vérification requise : votre page « {{page}} » sera restreinte'], body: '{{greet}},\n\nvotre page « {{page}} » a enfreint nos règles. Si vous pensez qu’il s’agit d’une erreur, faites appel sous 24 heures, sinon la page sera désactivée.\n\nDossier n° {{caseno}}\n{{link}}\n\nMeta Business Support', cta: ['Faire appel'], sig: ['threat_of_loss'] },
        { tag: 'badge', subject: ['Badge de vérification : « {{page}} » est éligible 🎉'], body: '{{greet}},\n\nvotre page remplit les critères du badge de vérification. Confirmez la propriété sous 48 heures :\n{{link}}\n\nMeta Verified', cta: ['Activer le badge'], sig: ['prize_unexpected', 'emoji_heavy'] },
      ],
      en: [
        { subject: ['Action required: your page "{{page}}" will be restricted'], body: '{{greet}},\n\nyour page "{{page}}" {violated our community standards|received copyright complaints}. If you think this is a mistake, appeal within 24 hours or the page will be deactivated.\n\nCase no. {{caseno}}\n{{link}}\n\nMeta Business Support', cta: ['Submit appeal'], sig: ['threat_of_loss'] },
        { tag: 'badge', subject: ['🎉 "{{page}}" is eligible for the blue badge'], body: '{{greet}},\n\ngood news: "{{page}}" meets the criteria for verification. Confirm ownership within 48 hours:\n{{link}}\n\nMeta Verified', cta: ['Activate badge'], sig: ['prize_unexpected', 'emoji_heavy'] },
      ],
    },
  },
};

// ---------------------------------------------------------------- advance fee
export const advanceFee = {
  family: 'advance-fee',
  label: 'scam',
  brand: null,
  signals: ['money_amount_large', 'advance_fee_reply'],
  explain: [
    'Offers a large sum of money from a stranger and asks you to reply to a different mailbox: a classic advance-fee scam.',
    'Donation/loan story with a big amount and a free-mail reply address; there is no money, only fees later.',
  ],
  campaigns: [
    {
      id: 'advfee-w48',
      split: 'train',
      n: 8,
      start: '2026-11-22T22:00:00Z',
      channels: { email: 1 },
      langs: { en: 3, de: 3, fr: 1, it: 1 },
      email: {
        from: fromPool((rng, lang) => (lang === 'de' ? rng.pick(['Stiftung Hilfe für Alle', 'Frau Margarethe Vollrath', 'Kreditservice']) : rng.pick(['Mrs. Helen Ashworth', 'Barrister James Okoro-Smith', 'Foundation Desk'])), ['info', 'office', 'director', 'mail'], [L('etu.univ-lormont.fr', 'unrelated'), L('kantara-media.biz', 'unrelated'), L('alum.tecnologico-sur.edu.mx', 'unrelated')]),
        replyTo: (rng) => `${rng.pick(['claims.office', 'foundation.desk', 'privat.kontakt', 'fiduciary.agent'])}${rng.digits(2)}@${rng.pick(['gmail.com', 'outlook.com', 'proton.me'])}`,
        auth: AUTH.ownDomain,
      },
      vars: (rng) => ({ money: rng.pick(['EUR 2,850,000.00', 'USD 950,000', 'CHF 1’500’000', '€1.200.000,00']) }),
    },
    {
      id: 'advfee-w50-loan',
      split: 'dev',
      n: 4,
      start: '2026-12-08T23:30:00Z',
      channels: { email: 1 },
      langs: { de: 2, en: 1, fr: 1 },
      tag: 'loan',
      email: {
        from: fromPool(['Kredit Express', 'Quick Finance Europe'], ['kredit', 'loans'], [L('eurofin-direkt.eu', 'random')]),
        replyTo: (rng) => `kredit.service${rng.digits(2)}@gmail.com`,
        auth: AUTH.spoof,
      },
      vars: (rng) => ({ money: rng.pick(['CHF 50’000', 'EUR 30.000', 'CHF 100’000']) }),
    },
  ],
  text: {
    email: {
      en: [
        { subject: ['A GIFT OF {{money}} FOR YOU', 'Re: your inheritance file', 'URGENT REPLY NEEDED', 'Confidential proposal'], body: '{{greet}},\n\nI am {a philanthropist|the executor of a late client’s estate} and I have decided to {donate|transfer} {{money}} to you. {Your email was selected in a random draw.|You share the surname of my late client.}\n\nPlease reply to my private address with your full name, address, phone and a copy of your ID so the bank can release the funds.\n\nGod bless,\n{{full}}', noLink: true },
        { tag: 'loan', subject: ['FAST LOANS – MONEY IN 48 HOURS', 'Loan up to {{money}} without credit check'], body: '{{greet}},\n\ndo you need money? We grant loans up to {{money}} at 2 % interest, no credit check, paid out within 48 hours.\n\nReply with the amount, duration and your phone number. A small processing fee is due after approval.\n\n{{full}}\nLoan advisor', noLink: true, sig: ['small_fee_request'] },
      ],
      de: [
        { subject: ['Spende in Höhe von {{money}}', 'Re: Aw: Ihre Erbschaft', 'Vertrauliche Mitteilung'], body: '{{greet}}\n\nich bin {eine wohlhabende Witwe|Notar eines verstorbenen Kunden} und möchte Ihnen {{money}} {spenden|überweisen}. Ihre E-Mail-Adresse wurde {zufällig ausgewählt|von einer Stiftung empfohlen}.\n\nBitte antworten Sie an meine private Adresse mit Name, Adresse, Telefonnummer und einer Ausweiskopie.\n\nHerzliche Grüsse\n{{full}}', noLink: true },
        { tag: 'loan', subject: ['KREDIT OHNE BONITÄTSPRÜFUNG – SOFORTZUSAGE','Kredit bis {{money}} in 48 Stunden'], body: '{{greet}}\n\nbenötigen Sie Geld? Wir vergeben Kredite bis {{money}} zu 2 % Zins, ohne Betreibungsauszug, Auszahlung in 48 Stunden.\n\nAntworten Sie mit Betrag, Laufzeit und Telefonnummer. Eine kleine Bearbeitungsgebühr wird nach Zusage fällig.\n\n{{full}}\nKreditberater', noLink: true, sig: ['small_fee_request'] },
      ],
      fr: [
        { subject: ['Don de {{money}} en votre faveur', 'Re: votre héritage'], body: '{{greet}},\n\nje suis {une veuve sans héritiers|notaire d’un client décédé} et je souhaite vous faire un don de {{money}}. Répondez à mon adresse privée avec vos coordonnées complètes et une copie de votre pièce d’identité.\n\nCordialement,\n{{full}}', noLink: true },
        { tag: 'loan', subject: ['PRÊT RAPIDE SANS CONDITIONS'], body: '{{greet}},\n\nnous accordons des prêts jusqu’à {{money}} à 2 %, versés en 48 heures. Répondez avec le montant et votre numéro de téléphone. Des frais de dossier sont dus après accord.\n\n{{full}}', noLink: true, sig: ['small_fee_request'] },
      ],
      it: [{ subject: ['Donazione di {{money}} per lei'], body: '{{greet}},\n\nsono {una vedova senza eredi|il notaio di un cliente defunto} e desidero donarle {{money}}. Risponda al mio indirizzo privato con nome, indirizzo, telefono e copia di un documento d’identità.\n\nCordiali saluti,\n{{full}}', noLink: true }],
    },
  },
};

// ---------------------------------------------------------------- investment
export const investment = {
  family: 'investment',
  label: 'scam',
  brand: null,
  signals: ['guaranteed_return', 'urgency'],
  explain: [
    'Promises high guaranteed returns from an unknown contact; real investments never guarantee 8 % a week.',
    'Investment pitch via WhatsApp from a foreign number with "guaranteed" profits and a deadline.',
  ],
  campaigns: [
    {
      id: 'invest-w47-wa',
      split: 'train',
      n: 6,
      start: '2026-11-16T17:00:00Z',
      channels: { whatsapp: 1 },
      langs: { de: 3, en: 2, fr: 1 },
      chat: {
        sender: (rng) => {
          const n = rng.chance(0.5) ? num.uk(rng) : num.us(rng);
          const b = rng.pick(['Alpen Capital Club', 'Swiss Wealth Circle', 'Prime Yield Group']);
          return { name: b, id: n, meta: { business_account: true, business_name: b } };
        },
      },
      links: [L('alpencap-club.com', 'random', ['join/{{rand}}']), L('yieldcircle-app.netlify.app', 'free_hosting', ['{{rand}}'])],
      vars: (rng) => ({ pct: rng.pick(['8 %', '12 %', '15 %']), min: rng.pick(['CHF 250', 'CHF 500']) }),
    },
    {
      id: 'invest-w50-mail',
      split: 'dev',
      n: 3,
      start: '2026-12-10T12:00:00Z',
      channels: { email: 1 },
      langs: { de: 1, en: 1, it: 1 },
      email: {
        from: fromPool(['Investment Desk', 'Private Equity Partners'], ['desk', 'invest'], [L('newhaven-proto.net', 'random')]),
        replyTo: (rng) => `invest.partner${rng.digits(2)}@outlook.com`,
        auth: AUTH.messy,
      },
      vars: (rng) => ({ pct: rng.pick(['8 %', '12 %']), min: 'CHF 1000' }),
    },
  ],
  text: {
    chat: {
      de: [{ body: 'Guten Tag 👋 Ich bin {Laura|Sandra|Marco} vom {{min}}-Startprogramm. Unsere Mitglieder erzielen {{pct}} Rendite pro Woche, {garantiert|risikofrei}. Nur noch {3|5} Plätze frei bis heute Abend. Hier anmelden: {{link}}' }],
      en: [{ body: 'Hello 👋 I\'m {Laura|Daniel} from our starter programme. Members earn {{pct}} per week, {guaranteed|risk-free}. Minimum {{min}}. Only {3|5} places left today: {{link}}' }],
      fr: [{ body: 'Bonjour 👋 nos membres gagnent {{pct}} par semaine, garanti. Dès {{min}}. Plus que 3 places aujourd’hui : {{link}}' }],
    },
    email: {
      de: [{ subject: ['INVESTITIONSVORSCHLAG', 'Garantierte {{pct}} pro Woche'], body: '{{greet}}\n\nwir suchen Partner für ein {Rohstoff-|Krypto-}Projekt mit garantierter Rendite von {{pct}} pro Woche ab {{min}}. Das Angebot gilt nur bis {{deadline}}.\n\nAntworten Sie für die Unterlagen.\n\n{{full}}', noLink: true }],
      en: [{ subject: ['PARTNERSHIP OPPORTUNITY', 'Guaranteed {{pct}} weekly'], body: '{{greet}},\n\nwe are looking for partners for a {commodities|crypto} project with a guaranteed return of {{pct}} per week from {{min}}. The offer closes on {{deadline}}.\n\nReply to receive the documents.\n\n{{full}}', noLink: true }],
      it: [{ subject: ['PROPOSTA DI INVESTIMENTO'], body: '{{greet}},\n\ncerchiamo partner per un progetto con rendimento garantito del {{pct}} a settimana a partire da {{min}}. Offerta valida fino al {{deadline}}.\n\nRisponda per ricevere i documenti.\n\n{{full}}', noLink: true }],
    },
  },
};
