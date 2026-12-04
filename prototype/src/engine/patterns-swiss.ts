// Scam patterns that need no link (DE/FR/IT/EN), written from first principles:
// family emergency from a "new number", call-back to a premium-rate number, advance fee,
// remote-access app, gift-card payment, crypto "investment", fake police / bank security
// department, parcel customs fee.
//
// Each pattern needs an anchor (what the story is) AND an ask (what you must do), so a genuine
// message that only mentions the topic ("Hoi Mami, das ist meine neue Nummer", "never install
// AnyDesk at our request") does not reach "scam". Called from content.ts on the normalised text
// (lower case, accents removed) and on the non-negated sentences.
import type { Hit } from './signals.ts';

// --- family emergency: "Hoi Mami, neue Nummer" ---
const FAMILY = /\b(hoi|hallo|hey|hi|salut|coucou|ciao|hello)?\s*(mami|mama|mueti|mami|papi|papa|vati|maman|mamma|mum|mom|mummy|dad|daddy|babbo)\b/;
const NEW_NUMBER = /\b(neue|neui|nei) (handy)?nummer|\bnummer (geandert|gewechselt)|\b(handy|telefon|natel) (ist )?(kaputt|verloren|ins wasser)|\bnew (phone )?number|\bmy (phone|old phone) (is )?(broken|lost|died)|\bnouveau (numero|portable)|\bnouveau num\b|\bmon (telephone|portable) (est )?(casse|perdu|tombe)|\bnuovo numero|\bil mio (telefono|cellulare) (si e )?(rotto|perso)|\bho cambiato numero/;
const MONEY_ASK = /\b(uberweis\w*|uberweisung|zahl\w*|bezahl\w*|rechnung\w*|geld|leih\w*|vorstrecken|twint|virement|vire[rz]?|paye[rz]?|facture|argent|preter|bonifico|pagar\w*|paga|fattura|soldi|prestare|transfer|send (me )?money|pay|bill|invoice|lend|iban)\b/;

// --- call back a premium-rate number (Swiss 0900/0901/0906, +41 90x) ---
const PREMIUM_NUMBER = /(\+41|0041)\s?90[016]\b|(^|[^\d])090[016][\s\d]{6,}/;
const CALL_ASK = /\b(rufen sie|ruf\w* (sie )?(uns |mich )?(\w+ )?(an|zuruck)|anrufen|zuruckrufen|call|ring|appelez|appeler|rappelez|rappeler|chiami|chiamate|richiami|chiamare|telefonare)\b/;

// --- advance fee ---
const ADVANCE_STORY = /\b(erbschaft|erbe|nachlass|lotterie\w*|gewinn\w* von|entschadigung|inheritance|beneficiary|next of kin|lottery|unclaimed|compensation fund|heritage|beneficiaire|loterie|indemnisation|eredita|beneficiario|lotteria|risarcimento)\b/;
const ADVANCE_FEE = /\b(gebuhr\w*|bearbeitungsgebuhr|notar\w*|vorab|steuer\w* (vorab|im voraus)|fee|fees|processing|release|clearance|notary|frais|honoraires|notaire|spese|tassa|commissione|notaio)\b/;

// --- remote-access apps ---
const REMOTE_APP = /\b(anydesk|any desk|teamviewer|team viewer|quicksupport|quick support|rustdesk|supremo|ultraviewer|logmein|splashtop|airdroid)\b/;
const INSTALL_ASK = /\b(install\w*|download\w*|herunterlad\w*|laden sie|telecharge\w*|install\w*|scaric\w*|code|id|nummer|numero|number|zugriff|acces|accesso|access)\b/;

// --- gift-card payment ---
// Prepaid cards that are not a shop's own voucher: paying a bill with them is a scam pattern.
const PREPAID_CARD = /\b(google play|apple (gift ?card|karte|card)|itunes|paysafe ?card|steam ?(card|karte|guthaben|gift)|amazon(-| )(gutschein|gift ?card|carte cadeau|buono)\w*)\b/;
// Any gift card: only "send us the code / a photo of the card" counts (shops' own vouchers are normal).
const GIFT_CARD = /\b(gift ?cards?|geschenkkarte\w*|gutscheinkarte\w*|guthabenkarte\w*|cartes? cadeaux?|carte regalo|carta regalo|buoni regalo)\b/;
const GIFT_PAY = /\b(bezahl\w*|zahl\w*|beglei\w*|pay|paid|settle|payer|reglez|regler|payez|pagare|paga|saldare)\b/;
const GIFT_SEND = /\b(schick\w*|send\w*|ubermittel\w*|mitteil\w*|teilen sie|envoye[rz]|communique[rz]|invi\w*|mand\w*|comunic\w*)\b/;
const GIFT_CODE = /\b(code|codes|codice|codici|nummer|numero|number|foto|photo|rubbel\w*|scratch|gratte[rz]?|grattare)\b/;

// --- crypto "investment" ---
const CRYPTO = /\b(bitcoin|btc|krypto\w*|crypto\w*|cripto\w*|ethereum|usdt|tether|trading[- ]?(plattform|platform|plateforme|piattaforma|bot|konto|account)|forex)\b/;
const PROFIT_PROMISE = /\b(garantiert\w*|guaranteed|garanti\w*|passives einkommen|passive income|revenu passif|reddito passivo|verdoppel\w*|double your|doublez|doppia|raddoppi\w*|ohne risiko|risk[- ]free|sans risque|senza rischi\w*)\b|\d+\s?% (pro|per|par|al|a) (tag|day|jour|giorno|woche|week|semaine|settimana|monat|month|mois|mese)\b/;

// --- fake police / bank security department ---
// Bare "Police" is left out: in German and French it also means an insurance policy.
const AUTHORITY = /\b(polizei|kantonspolizei|kapo|fedpol|interpol|polizia|police (officer|department|cantonale|federale|municipale|judiciaire)|the police|la police|sicherheitsabteilung|betrugsabteilung|sicherheitsdienst|security (department|team)|fraud (department|team)|service (de )?(securite|fraude|anti-?fraude)|servizio (sicurezza|antifrode)|ufficio antifrode)\b/;
const AUTHORITY_ASK = /\b(sicheres konto|sicherheitskonto|safe account|secure account|compte (securise|de securite|sur)|conto (sicuro|di sicurezza)|bargeld|cash|especes|contanti|abheben|abholen|withdraw|retirer|prelevare|ritirare|kurier|courier|coursier|corriere|uberweis\w*|transfer\w*|virement|bonifico|wertsachen|schmuck|valuables|bijoux|gioielli|ersparnisse|savings|economies|risparmi)\b/;

// --- parcel customs fee ---
const PARCEL = /\b(paket|sendung|lieferung|parcel|package|shipment|delivery|colis|envoi|livraison|pacco|spedizione|consegna)\b/;
const CUSTOMS = /\b(zoll\w*|einfuhr\w*|customs|import (duty|tax|fee)|douane|dedouanement|droits? de douane|dogana\w*|sdoganamento)\b/;
const FEE = /\b(gebuhr\w*|bezahl\w*|zahl\w*|fee|fees|pay|charge|frais|paye[rz]?|payez|tass[ae]|spese|pagare|paga)\b|\b(chf|fr\.?)\s?\d/;

function m(re: RegExp, s: string): string | undefined {
  return s.match(re)?.[0]?.trim();
}

/**
 * @param full normalised subject + body
 * @param posText normalised non-negated sentences (a warning like "never install AnyDesk" is left out)
 */
export function swissPatternChecks(full: string, posText: string): Hit[] {
  const hits: Hit[] = [];

  // Family emergency: the anchor alone is a weak, explained signal; with a money ask it is a scam pattern.
  const fam = m(FAMILY, full);
  const newNum = m(NEW_NUMBER, full);
  if (fam && newNum) {
    const ask = m(MONEY_ASK, posText);
    hits.push(ask
      ? { signal: 'family_new_number_money', detail: `"${newNum}" + "${ask}"` }
      : { signal: 'family_new_number', detail: `"${newNum}"` });
  }

  const prem = m(PREMIUM_NUMBER, full);
  if (prem && CALL_ASK.test(posText)) hits.push({ signal: 'premium_callback', detail: prem });

  const story = m(ADVANCE_STORY, full);
  if (story && ADVANCE_FEE.test(posText) && PAY_OR_SEND.test(posText)) hits.push({ signal: 'advance_fee', detail: `"${story}"` });

  const app = m(REMOTE_APP, posText);
  if (app && INSTALL_ASK.test(posText)) hits.push({ signal: 'remote_access_request', detail: app });

  const prepaid = m(PREPAID_CARD, posText);
  const gift = prepaid ?? m(GIFT_CARD, posText);
  const sendsCode = GIFT_SEND.test(posText) && GIFT_CODE.test(posText);
  if (gift && (sendsCode || (prepaid && GIFT_PAY.test(posText)))) hits.push({ signal: 'gift_card_payment', detail: gift });

  const coin = m(CRYPTO, full);
  const promise = m(PROFIT_PROMISE, full);
  if (coin && promise) hits.push({ signal: 'crypto_investment', detail: `"${coin}" + "${promise}"` });

  const auth = m(AUTHORITY, posText);
  const authAsk = auth ? m(AUTHORITY_ASK, posText) : undefined;
  if (auth && authAsk) hits.push({ signal: 'fake_authority_money', detail: `"${auth}" + "${authAsk}"` });

  if (PARCEL.test(full) && CUSTOMS.test(full) && FEE.test(posText)) hits.push({ signal: 'parcel_customs_fee' });

  return hits;
}

const PAY_OR_SEND = /\b(zahl\w*|bezahl\w*|uberweis\w*|pay|send|transfer|wire|payer|payez|virement|envoye[rz]|pagare|paga|bonifico|invia\w*|western union|moneygram|bitcoin)\b/;
