// Swiss brands allow-list, look-alike checks before the tracker skip, and no-link scam patterns
// (patterns-swiss.ts). All messages written for this test (not dataset text); domains are made up
// except the brands' official ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/engine/index.ts';
import { loadBrands, officialBrandOfHost, brandsMentioned, brandTokenIn } from '../src/engine/brands.ts';
import { SIGNALS } from '../src/engine/signals.ts';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const NOW = new Date('2026-12-04T12:00:00Z');
const run = (text: string, extra: Record<string, unknown> = {}) =>
  analyze({ channel: 'sms', text, sender: { phone: '+41 79 555 01 23' }, ...extra } as any, { types: [], useLlm: false, now: NOW });

// ---------- brands ----------
const OFFICIAL: Array<[string, string]> = [
  ['www.post.ch', 'Swiss Post'], ['service.swisspost.ch', 'Swiss Post'], ['www.sbb.ch', 'SBB'], ['www.swisscom.ch', 'Swisscom'],
  ['www.sunrise.ch', 'Sunrise'], ['www.salt.ch', 'Salt'], ['www.twint.ch', 'TWINT'], ['www.postfinance.ch', 'PostFinance'],
  ['www.ubs.com', 'UBS'], ['www.raiffeisen.ch', 'Raiffeisen'], ['www.zkb.ch', 'Kantonalbank'], ['www.bcge.ch', 'Kantonalbank'],
  ['www.migros.ch', 'Migros'], ['www.coop.ch', 'Coop'], ['www.galaxus.ch', 'Digitec Galaxus'], ['www.digitec.ch', 'Digitec Galaxus'],
  ['www.estv.admin.ch', 'BAZG'], ['www.swisspass.ch', 'SwissPass'], ['www.serafe.ch', 'Serafe'], ['www.css.ch', 'CSS'],
  ['www.helsana.ch', 'Helsana'], ['www.swica.ch', 'Swica'], ['www.sanitas.com', 'Sanitas'], ['www.dhl.ch', 'DHL'],
  ['www.dpd.ch', 'DPD'], ['www.ups.com', 'UPS'],
];

test('brands: official domains of the main Swiss brands are on the allow-list', () => {
  const db = loadBrands();
  for (const [host, brand] of OFFICIAL) assert.equal(officialBrandOfHost(db, host)?.name, brand, host);
});

test('brands: look-alike hosts are recognised per brand', () => {
  const db = loadBrands();
  const LOOK: Array<[string, string]> = [
    ['post-ch-zustellung.com', 'Swiss Post'], ['swisspost-delivery.info', 'Swiss Post'], ['sbb-rueckerstattung.net', 'SBB'],
    ['swisscom-rechnung.top', 'Swisscom'], ['sunrise-bonus.xyz', 'Sunrise'], ['salt-kunde.online', 'Salt'], ['twint-gutschrift.app', 'TWINT'],
    ['postfinance-sicherheit.com', 'PostFinance'], ['ubs-secure-login.net', 'UBS'], ['raiffeisen-update.info', 'Raiffeisen'],
    ['zkb-verifizierung.com', 'Kantonalbank'], ['migros-cumulus-gewinn.shop', 'Migros'], ['coop-supercard.win', 'Coop'],
    ['galaxus-gewinnspiel.store', 'Digitec Galaxus'], ['estv-rueckerstattung.com', 'BAZG'], ['evignette-ch.shop', 'BAZG'],
    ['swisspass-abo.site', 'SwissPass'], ['serafe-rechnung.info', 'Serafe'], ['helsana-rueckerstattung.com', 'Helsana'],
    ['swica-praemie.net', 'Swica'], ['sanitas-refund.info', 'Sanitas'], ['dhl-zoll-ch.com', 'DHL'], ['dpd-paket.info', 'DPD'], ['ups-delivery-fee.com', 'UPS'],
  ];
  for (const [host, brand] of LOOK) assert.equal(brandTokenIn(db, host)?.name, brand, host);
});

test('brands: names in DE/FR/IT/EN text are recognised; common words are not', () => {
  const db = loadBrands();
  const name = (t: string) => brandsMentioned(db, t)[0]?.name;
  assert.equal(name('Die Post: Ihr Paket konnte nicht zugestellt werden.'), 'Swiss Post');
  assert.equal(name('La Poste : votre colis est en attente.'), 'Swiss Post');
  assert.equal(name('La Posta: il suo pacco è in giacenza.'), 'Swiss Post');
  assert.equal(name('Swiss Post: your parcel is waiting.'), 'Swiss Post');
  assert.equal(name('CFF: remboursement de votre billet.'), 'SBB');
  assert.equal(name('Zürcher Kantonalbank: Ihr Konto'), 'Kantonalbank');
  assert.equal(name('Banque Cantonale Vaudoise'), 'Kantonalbank');
  assert.equal(name('Ihre CSS Versicherung informiert'), 'CSS');
  assert.equal(name('Your UPS parcel is on its way'), 'UPS');
  assert.equal(name('e-vignette 2027 jetzt kaufen'), 'BAZG');
  // Common words must not claim a brand.
  assert.equal(name('Ups, ich habe mich verschrieben. Salt and pepper. Edit the CSS file. I will post it later.'), undefined);
});

test('links: a brand look-alike behind a tracker-style host is still flagged', async () => {
  const { verdict } = await run('Die Post: Ihr Paket wartet. Bestätigen Sie die Zustellung: https://click.post-ch-zustellung.com/a1', {});
  assert.ok(verdict.signals.includes('lookalike_domain'), verdict.signals.join(','));
  assert.ok(!verdict.signals.includes('tracking_redirect'));
  const fake = await run('SBB: Rückerstattung bereit https://links.sbb.ch-refund.com/x');
  assert.ok(fake.verdict.signals.includes('fake_country_domain'), fake.verdict.signals.join(','));
  assert.equal(fake.verdict.verdict, 'scam');
});

test('links: a genuine newsletter tracker without a brand name stays a tracker', async () => {
  const { verdict } = await run('Unser Wochenangebot ist da. Jetzt ansehen: https://click.mailer-example.com/abc');
  assert.ok(verdict.signals.includes('tracking_redirect'));
  assert.ok(!verdict.signals.includes('lookalike_domain'));
});

// ---------- no-link patterns, four languages each ----------
const SCAMS: Record<string, string[]> = {
  family_new_number_money: [
    'Hoi Mami, das isch mini neue Nummer, mis Handy isch kaputt. Chasch mer schnell e Rechnig vo 1850 Franke zahle? Ich gib dirs morn zrugg.',
    'Coucou maman, c\'est mon nouveau numéro, mon téléphone est cassé. Tu peux me faire un virement de 980 francs aujourd\'hui? Je te rembourse demain.',
    'Ciao mamma, questo è il mio nuovo numero, il mio telefono si è rotto. Puoi pagare una fattura di 1200 franchi per me? Te li ridò domani.',
    'Hi Dad, this is my new number, my old phone is broken. Can you pay a bill of 1400 francs for me today? I will pay you back tomorrow.',
  ],
  premium_callback: [
    'Ihr Paket konnte nicht zugestellt werden. Rufen Sie uns dringend an unter 0901 123 456, sonst geht es zurück.',
    'Votre colis est bloqué. Appelez immédiatement le 0906 555 123 pour organiser la livraison.',
    'Il suo conto sarà sospeso. Chiami subito il numero 0900 777 888 per evitare il blocco.',
    'You have missed a delivery. Call 0901 444 555 today or your parcel will be returned.',
  ],
  advance_fee: [
    'Sie sind Begünstigter einer Erbschaft von CHF 2.4 Millionen. Bitte überweisen Sie zuerst die Notargebühr von CHF 850.',
    'Vous êtes bénéficiaire d\'un héritage de 1,8 million. Veuillez d\'abord payer les frais de notaire de 690 francs par virement.',
    'Lei è beneficiario di una eredità di 3 milioni. Deve prima pagare le spese del notaio di 750 franchi tramite bonifico.',
    'You won the lottery: USD 1.5 million. To release the funds, pay the processing fee of 400 dollars by Western Union.',
  ],
  remote_access_request: [
    'Hier ist der Swisscom Support. Wir haben einen Virus auf Ihrem Gerät gefunden. Bitte installieren Sie AnyDesk und schicken Sie uns die Nummer.',
    'Service technique: votre ordinateur est infecté. Téléchargez TeamViewer et communiquez-nous le code affiché.',
    'Assistenza tecnica: il suo computer è a rischio. Scarichi AnyDesk e ci comunichi il codice.',
    'Bank support here: to protect your account, install TeamViewer QuickSupport and send us the ID shown on the screen.',
  ],
  gift_card_payment: [
    'Ihre offene Busse beträgt CHF 300. Bezahlen Sie heute mit Paysafecard und schicken Sie uns die Codes.',
    'Pour régler votre amende, achetez des cartes Google Play pour 250 francs et envoyez-nous les codes.',
    'Per saldare il debito acquisti carte regalo e ci invii una foto dei codici sul retro.',
    'Your tax debt must be paid today with Apple gift cards. Scratch the back and send us the codes.',
  ],
  crypto_investment: [
    'Investieren Sie jetzt in Bitcoin: garantiert 30 % pro Monat, ohne Risiko. Schreiben Sie unserem Berater auf WhatsApp.',
    'Plateforme crypto: revenu passif garanti, 5 % par jour sans risque. Contactez notre conseiller.',
    'Investi in criptovalute: rendimento garantito, raddoppia il tuo capitale in un mese.',
    'Join our crypto trading platform: guaranteed returns, double your money in 30 days, risk-free.',
  ],
  fake_authority_money: [
    'Hier spricht die Kantonspolizei. Ihr Konto wird von Betrügern benutzt. Überweisen Sie Ihre Ersparnisse sofort auf ein sicheres Konto.',
    'Ici la police cantonale. Retirez vos économies en espèces, un coursier passera les récupérer pour les protéger.',
    'Ufficio antifrode della sua banca: trasferisca subito i suoi risparmi su un conto sicuro.',
    'This is the fraud department of your bank. Your savings are at risk: transfer them to a safe account today.',
  ],
};

for (const [signal, msgs] of Object.entries(SCAMS)) {
  test(`no-link pattern ${signal}: detected in DE/FR/IT/EN with an explicit reason`, async () => {
    for (const text of msgs) {
      const { verdict } = await run(text);
      assert.ok(verdict.signals.includes(signal), `${signal} missing for: ${text}\n${verdict.signals.join(',')}`);
      assert.ok(verdict.reasons.some((r) => r.signal === signal), `no reason shown for ${signal}`);
      assert.equal(verdict.verdict, 'scam', `${text} → ${verdict.verdict} (${verdict.score})`);
    }
  });
}

test('no-link pattern parcel_customs_fee: reason in DE/FR/IT/EN, never "legit"', async () => {
  const msgs = [
    'Ihr Paket ist beim Zoll. Bitte bezahlen Sie die Zollgebühr von CHF 3.40, damit wir liefern können.',
    'Votre colis est retenu à la douane. Veuillez payer les frais de CHF 2.90.',
    'Il suo pacco è fermo in dogana. Deve pagare la tassa di CHF 3.10.',
    'Your parcel is held at customs. Please pay the fee of CHF 2.80 to release it.',
  ];
  for (const text of msgs) {
    const { verdict } = await run(text);
    assert.ok(verdict.signals.includes('parcel_customs_fee'), text);
    assert.notEqual(verdict.verdict, 'legit');
  }
});

test('family "new number" without a money ask: explained, but not called scam', async () => {
  for (const text of [
    'Hoi Mami, das isch mini neue Nummer. Bis am Sunntig!',
    'Coucou maman, voici mon nouveau numéro. À dimanche!',
    'Ciao mamma, questo è il mio nuovo numero. A domenica!',
    'Hi Mom, this is my new number. See you Sunday!',
  ]) {
    const { verdict } = await run(text);
    assert.ok(verdict.signals.includes('family_new_number'), text);
    assert.equal(verdict.verdict, 'uncertain', text);
  }
});

test('genuine messages that only mention the topics are not called scam', async () => {
  const GENUINE = [
    // Bank warnings (negated)
    'Wichtig: Wir fragen Sie nie, AnyDesk oder TeamViewer zu installieren. Geben Sie niemals Codes weiter.',
    'Important: nous ne vous demanderons jamais d\'installer TeamViewer. Ne communiquez jamais de code.',
    // Shop voucher, insurance policy, normal parcel notice, crypto news
    'Migros: Verschenken Sie Freude! Geschenkkarten gibt es in jeder Filiale.',
    'Ihre neue Police für 2027 ist im Kundenportal verfügbar. Die Prämie wird wie gewohnt per Überweisung bezahlt.',
    'Ihr Paket ist unterwegs und wird morgen zugestellt.',
    'Der Bitcoin-Kurs ist diese Woche um 5 % gefallen, meldet die Zeitung.',
    'Die Polizei sucht Zeugen für einen Unfall auf der A1 bei Kirchberg.',
  ];
  for (const text of GENUINE) {
    const { verdict } = await run(text);
    assert.notEqual(verdict.verdict, 'scam', `${text} → ${verdict.signals.join(',')}`);
  }
});

test('signals: new pattern signals are in the catalogue and in signals.json', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const json = JSON.parse(readFileSync(join(here, '..', 'data', 'synthetic', 'signals.json'), 'utf8'));
  for (const id of ['family_new_number', 'family_new_number_money', 'premium_callback', 'advance_fee', 'remote_access_request', 'gift_card_payment', 'crypto_investment', 'fake_authority_money', 'parcel_customs_fee']) {
    assert.ok(SIGNALS[id], id);
    assert.equal(json[id]?.polarity, 'risk', id);
  }
});
