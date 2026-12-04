// Offline wording checks (keyword / regex) in DE / FR / IT / EN.
// Deterministic; also the fallback when no LLM is configured.
// Text is matched after normalisation: lower case, accents removed, zero-width removed, look-alikes folded.
import type { ParsedMessage } from '../types.ts';
import type { Hit } from './signals.ts';
import { countEmoji, normalizeForMatch } from './text.ts';
import { swissPatternChecks } from './patterns-swiss.ts';
import { callPatternChecks } from './patterns-call.ts';

type Rx = RegExp[];

const URGENCY: Rx = [
  /\b(within|in the next) \d+ ?(hours?|h|days?|minutes?)\b/, /\b(today|immediately|right away|urgent(ly)?|as soon as possible|asap|last (chance|reminder|notice|warning)|final (notice|reminder|warning)|before midnight|by tonight|tonight|expires?|deadline)\b/, /\bonly \d+ (places|spots|seats) left\b/, /\bby \d{1,2}[./]\d{1,2}[./]\d{2,4}\b/,
  /\b(innert|innerhalb( von)?) \d+ ?(stunden|std|h|tagen|minuten)\b/, /\b(heute|sofort|umgehend|dringend|unverzuglich|letzte (mahnung|erinnerung|chance|warnung)|bis spatestens|frist|heute abend|nur noch \d+)\b/, /\bbis (zum )?\d{1,2}\.\d{1,2}\.\d{2,4}\b/,
  /\b(sous|dans les|d'ici) \d+ ?(heures|h|jours|minutes)\b/, /\b(aujourd'hui|immediatement|urgent|au plus vite|dernier (avis|rappel|delai)|derniere (chance|relance)|avant minuit|ce soir|delai)\b/, /\bavant le \d{1,2}[./]\d{1,2}/, /\bjusqu'au \d{1,2}[./]\d{1,2}/,
  /\bentro (le )?\d+ ?(ore|giorni|minuti|h)\b/, /\bentro il \d{1,2}[./]\d{1,2}/, /\b(oggi|subito|immediatamente|urgente|ultimo (avviso|sollecito|richiamo)|ultima (possibilita|occasione)|stasera|scadenza)\b/,
];

const THREAT: Rx = [
  /\b(will|would) be (permanently )?(closed|deleted|blocked|suspended|deactivated|disabled|restricted|released|cancell?ed|terminated|removed|lost)\b/, /\b(lose|losing) (access|your|all)\b/, /\bno longer (active|covered|valid|protected)\b/, /\b(not|no longer) be covered\b/, /\bwould not be covered\b/, /\b(account|card|access) (has been|is|was) (temporarily )?(locked|suspended|blocked|restricted)\b/,
  /\b(wird|werden|wurde) (ihr\w* )?(\w+ )?(gesperrt|geloscht|deaktiviert|geschlossen|gekundigt|storniert|freigegeben|eingeschrankt|eingestellt|ausgesetzt)\b/, /\b(verfallt|verfallen|erlischt|verlieren)\b/, /\bnicht mehr (aktiv|gultig|versichert|geschutzt|gedeckt)\b/, /\b(gesperrt|blockiert)\b/,
  /\b(sera|seront|a ete|est) (definitivement )?(supprime|bloque|desactive|ferme|suspendu|resilie|annule|libere|restreint|perdu|efface)e?s?\b/, /\bperdre\b/, /\bne (serez|serait|seriez) plus (couvert|protege)/, /\bn'est plus (actif|active|valide)\b/, /\b(suspendu|bloque)e?\b/,
  /\b(sara|saranno|e stato|e stata|verra|verranno) (definitivamente )?(disattivat|bloccat|sospes|eliminat|chius|cancellat|annullat|limitat|rilasciat|pers)[oaie]\b/, /\bperdere\b/, /\bnon (e|sara|sarebbe) piu (attiv|valid|copert)[oa]\b/, /\bnon sarebbe coperto\b/, /\b(sospes|bloccat)[oa]\b/,
];

const CARD: Rx = [
  /\b(card (details|number|data|information)|credit card|debit card|payment (method|details|information))\b/, /\b(confirm|update|enter|verify|re-?enter) (your |the )?(card|payment)\b/, /\bcard (you|that you) (used|paid)\b/, /\b(cvv|cvc)\b/,
  /\b(kartendaten|kreditkarte|kartennummer|zahlungsdaten|zahlungsmethode|zahlungsmittel|karteninformationen)\b/, /\bkarte(, mit der| bestatigen| aktualisieren| hinterlegen| erneut)/, /\b(bestatigen|aktualisieren|hinterlegen) sie (bitte )?(ihre|die) karte\b/,
  /\b(donnees|coordonnees|informations|details) (de (votre )?carte|bancaires|de paiement)\b/, /\bcarte (bancaire|de credit)\b/, /\b(confirmez|mettez a jour|actualisez|saisissez) (votre|la) (carte|moyen de paiement)\b/, /\bmoyen de paiement\b/, /\bcarte (avec laquelle|utilisee)\b/,
  /\bdati (della )?carta\b/, /\bcarta di credito\b/, /\b(aggiorn|conferm|inserisc)\w* (i )?(dati|la carta|il metodo)/, /\bmetodo di pagamento\b/, /\bcarta (con cui|utilizzata)\b/,
];

const CREDENTIAL: Rx = [
  /\b(log ?in|sign ?in)\b/, /\b(confirm|verify|validate) (your )?(identity|account|details|login|reservation|booking|page|information)\b/, /\b(enter|confirm|reset) (your )?password\b/, /\breactivate (your )?(account|access)\b/, /\bappeal\b/,
  /\b(bestatigen|verifizieren|uberprufen) sie (bitte )?(ihre|ihr|die|den) (identitat|konto|angaben|daten|buchung|reservierung|zugang|seite|login)\b/, /\b(identitat|konto|buchung|reservierung) (bestatigen|verifizieren)\b/, /\b(anmelden|einloggen|passwort)\b/, /\beinspruch\b/,
  /\b(confirm|verifi)\w* (votre |vos |la )?(identite|compte|informations|reservation|donnees|acces|page)\b/, /\b(connectez-vous|se connecter|mot de passe|identifiant)\b/, /\bfaites appel\b/, /\bfaire appel\b/,
  /\b(conferm|verific)\w* (la |il |i |le )?(sua |tua |suoi |tuoi )?(identita|account|dati|prenotazione|accesso|pagina|credenziali)\b/, /\b(accedi|accedere|password|credenziali)\b/, /\bricorso\b/,
];

// Verification-code requests ("send us back the code you just got by SMS"). Strengthened from first
// principles in all four languages after a demo miss (see eval/RESULTS.md): more code nouns, "send /
// write back" verbs, and the context may sit in the previous sentence. "Enter the code (in the app)"
// is deliberately NOT a request: genuine two-factor messages say that.
const CODE_WORD = /\b(code|codes|codice|codici|pin|otp|tan|mtan|sms-?code|sms-?codes|(bestatigungs|verifizierungs|sicherheits|aktivierungs|freigabe|einmal|authentifizierungs|zugangs|login)-?codes?|codes? (de|di) (verification|confirmation|securite|verifica|conferma|sicurezza|accesso)|(verification|confirmation|security|one-time|login|access) codes?|einmalpasswort|mot de passe (unique|a usage unique)|password monouso)\b/;
const CODE_SEND = /\b(send|forward|tell|give|share|reply|text|provide|write|type (it|the code) here|senden|schicken|schreiben|weiterleiten|mitteilen|nennen|antworten|zurucksenden|zuruckschicken|zuruckschreiben|zuruck|ubermitteln|envoy|transmet|communiqu|renvoy|retourn|donne|indique|repond|ecriv|invi|inoltr|comunic|mand|rimand|rispond|riscriv|scriv|fornisc|dica|dirci|dite)\w*/;
const CODE_CONTEXT = /\b(received|receive|got|just|sent you|back|erhalten|bekommen|zugestellt|gesendet|eben|gerade|soeben|recu|recevez|recevrez|recevoir|envoye|vient|juste|ricevut|ricevera|ricevi|inviato|appena|sms|per sms|par sms|via sms|verification|confirmation|bestatigung|verifizierung|verifica|conferma|\d-digit|\d digits?|\d-stellig|\d-stelligen|a \d chiffres|\d chiffres|a \d cifre|\d cifre|sechsstellig\w*|six chiffres|sei cifre|six-digit)\b/;

/** Object pronouns that can stand for "the code" named in the previous sentence. */
const CODE_PRONOUN = /\b(ihn|diesen|le|lo|ce lo|me lo|glielo|it|that)\b/;

/**
 * A sentence asks for a code if it has a send-back verb and names the code (or refers to the code of
 * the previous sentence with a pronoun), with code context in it or in the sentence before.
 */
function asksForCode(sentences: string[]): boolean {
  return sentences.some((s, i) => {
    if (!CODE_SEND.test(s)) return false;
    const prev = i > 0 ? sentences[i - 1] : '';
    const names = CODE_WORD.test(s) || (CODE_PRONOUN.test(s) && CODE_WORD.test(prev));
    return names && (CODE_CONTEXT.test(s) || CODE_CONTEXT.test(prev));
  });
}

const PERSONAL_FIELDS = [/\b(date of birth|geburtsdatum|date de naissance|data di nascita)\b/, /\b(id copy|copy of (your )?(id|passport)|ausweiskopie|ausweis|reisepass|passport|passeport|piece d'identite|carte d'identite|documento d'identita|carta d'identita|copia del documento)\b/, /\b(phone number|telefonnummer|handynummer|numero de telephone|numero di telefono)\b/, /\b(address|adresse|indirizzo)\b/, /\b(iban|bank details|bankverbindung|coordonnees bancaires|coordinate bancarie)\b/, /\b(full name|name|nom|nome)\b/];

const PRIZE: Rx = [
  /\b(you('ve| have)? (won|been (drawn|selected|chosen))|you were (drawn|selected|chosen)|you are (one of|among) .*winners?|congratulations|lucky winner)\b/,
  /\b(sie haben .*gewonnen|gewonnen|sie sind (einer|eine) (der|von) .*gewinner|sie wurden .*(ausgelost|ausgewahlt)|herzlichen gluckwunsch|gratulation|gluckspilz)\b/,
  /\b(vous avez (gagne|ete (tire|selectionne|choisi))|tire au sort|felicitations|vous etes (l'un|l'une|parmi) .*gagnants?|grand gagnant)\b/,
  /\b((ha|hai|avete) vinto|(e|sei) stat[oa] (estratt|selezionat|scelt)[oa]|congratulazioni|complimenti|fortunato vincitore)\b/,
];
const GIFT = /\b(gift|free|worth|valued at|reward|geschenk|gratis|kostenlos|im wert|belohnung|cadeau|gratuit|offert|d'une valeur|recompense|regalo|gratuito|omaggio|del valore|premio)\b/;
const SURVEY = /\b(survey|questionnaire|questions|umfrage|fragen|sondage|questionnaire|questions|sondaggio|questionario|domande)\b/;

const REFUND: Rx = [/\b(refund|reimburse\w*|credit note|money back|overpaid|charged twice|double (charge|payment))\b/, /\b(ruckerstattung|erstatten|zuruckerstatt\w*|gutschrift|ruckzahlung|doppelt (belastet|abgebucht)|zu viel bezahlt)\b/, /\b(rembours\w*|debite deux fois|trop percu|double (prelevement|debit))\b/, /\b(rimbors\w*|accredito|addebitat[oa] due volte|doppio addebito)\b/];

const INHERITANCE = /\b(inheritance|donation|donate|widow|lottery|beneficiary|next of kin|erbschaft|erbe|spenden|spende|witwe|lotterie|begunstigt\w*|heritage|don|veuve|lotterie|beneficiaire|eredita|donazione|donare|vedova|lotteria|beneficiario)\b/;
const REPLY_VERB = /\b(reply|respond|contact|write|antworten|antworten sie|kontaktieren|schreiben|repondez|repondre|contactez|ecrivez|rispond\w*|contatt\w*|scriv\w*)\b/;

const INVEST: Rx = [/\b(guaranteed|garantiert|garanti|garantit[oa]|sicher)\b.{0,40}\b(return|returns|profit|rendite|gewinn|rendement|profit|rendimento|guadagno|ertrag)\b/, /\b(return|returns|profit|rendite|gewinn|rendement|rendimento|guadagn\w*)\b.{0,40}\b(guaranteed|garantiert|garanti|garantit[oa])\b/, /\b\d+ ?% (per|pro|par|a|al|alla|in der|each|jede) ?(week|woche|semaine|settimana|month|monat|mois|mese|day|tag|jour|giorno)\b/, /\b(crypto|krypto|bitcoin|trading|forex)\b.{0,60}\b(profit|rendite|gewinn|rendement|guadagn|earn|verdien|gagne)/];

const GENERIC_GREETING = /^(dear (customer|member|client|user|sir|madam|sir or madam|account holder)|dear valued|hello|hi|sehr geehrte damen und herren|sehr geehrte kundin|sehr geehrter kunde|liebe kundin|lieber kunde|hallo|guten tag|madame, monsieur|madame monsieur|cher client|chere cliente|cher membre|cher utilisateur|bonjour|gentile cliente|gentili signore e signori|caro cliente|gentile utente|salve|buongiorno)[\s,.!]*$/;

const BOOKING = /\b(booking|reservation|buchung|reservierung|prenotazione|soggiorno|stay|sejour|aufenthalt)\b/;
const VERIFY = /\b(verify|confirm|validate|bestatigen|verifizieren|confirmer|verifier|valider|confermare|verificare|confermi|verifichi)\w*/;

const INVOICE = /\b(invoice|purchase order|bill|rechnung|bestellung|faktura|facture|bon de commande|fattura|ordine|ordinazione|po \d|po-\d|order \d)\w*/;
const INVOICE_ATTACHED = /\b(attached|attachment|please find|kindly confirm|anbei|im anhang|beigefugt|beiliegend|ci-joint|en piece jointe|veuillez trouver|in allegato|allegat[oa]|trova)\b/;

const FINE: Rx = [/\b(fine|penalty|surcharge|late fee|legal (action|steps|proceedings)|debt collect\w*|bailiff)\b/, /\b(busse|ordnungsbusse|bussgeld|strafe|mahngebuhr|zuschlag|betreibung|inkasso|rechtliche schritte|verzugszins)\b/, /\b(amende|contravention|penalite|majoration|poursuite|recouvrement|huissier)\b/, /\b(multa|sanzione|contravvenzione|maggiorazione|mora|recupero crediti)\b/];

const PLACEHOLDER: Rx = [/\b(musterstrasse|musterweg|musterstadt|rue exemple|rue de l'exemple|via esempio|example street|sample street)\b/, /\b0000 [a-z]+\b/, /\b(xxx|lorem ipsum)\b/];
const VALID_UNTIL = /\b(valid until|valid till|expires on|offer ends|gultig bis|angebot gultig|valable jusqu'au|valable jusqu'a|offre valable|valido fino al|valida fino al|offerta valida|scade il)\b/;

const PRETEXT: Rx = [/\byour (recent|last) (breakdown|repair|intervention|order|delivery|assistance|call)\b/, /\b(ihrer|ihre|ihrem) (letzten|kurzlichen) (pannenhilfe|panne|bestellung|lieferung|reparatur|einsatz)\b/, /\b(votre|vos) (derniere|recente|dernier) (intervention|panne|commande|livraison|depannage|assistance)\b/, /\b(suo|sua|tuo|tua) (ultimo|ultima|recente) (intervento|guasto|ordine|consegna|soccorso)\b/];

const NEGATION = /\b(never|will not ask|won't ask|do not (click|reply|share|give)|don't (click|reply|share)|nie|niemals|klicken sie nicht|geben sie .* nicht|jamais|ne cliquez pas|ne communiquez|mai|non cliccate|non clicchi|non comunich)\b/;
const NEVER_ASK = /\b(never ask|will never|nie (nach|per)|fragt nie|fragen (sie )?nie|niemals nach|ne (vous )?(demande|demandons|demandera) jamais|jamais (vos|votre|de)|non (chiede|chiediamo|chiedera) mai|mai (i|il|la|le|codici|password))\b/;
const OWN_APP = /\b(in (the|your) [\w-]*\s?app|in der [\w-]*\s?app|open the [\w-]*\s?app|offnen sie (die )?[\w-]*\s?app|dans l'(app|application)|ouvrez l'(app|application)|nell'(app|applicazione)|apra l'(app|applicazione)|directly in|direkt in der|directement dans|direttamente nell)\b/;

// A negation ("TCS never asks for codes") switches off the request rules only for its own clause. A later
// clause of the same sentence that issues its own request ("…, but send us the code back") still counts.
// Clauses that start with "or / and / nor" continue the negated list ("never your code, or your password").
const CLAUSE_SPLIT = /\s*[,;]\s*|\s+[-–—]\s+|\s+(?=\b(?:but|however|instead|aber|jedoch|sondern|doch|mais|cependant|pourtant|ma|pero|tuttavia|invece)\b)/;
const LIST_CONTINUATION = /^(or|and|nor|oder|und|noch|weder|ou|et|ni|o|e|ne|né)\b/;
const REQUEST_VERB = /\b(send|forward|reply|respond|enter|confirm|update|verify|validate|pay|provide|give|share|log ?in|sign ?in|click|tap|type|text|write|tell|senden|schicken|geben|bestatigen|aktualisieren|eingeben|verifizieren|zahlen|bezahlen|begleichen|antworten|klicken|tippen|teilen|mitteilen|schreiben|nennen|ubermitteln|anmelden|envoy|confirm|saisiss|indiqu|pay|regl|cliqu|communiqu|donnez|donner|repond|renvoy|transmet|ecriv|connect|invi|conferm|aggiorn|inserisc|pag|clicc|comunic|rispond|fornisc|mand|scriv|accedi|verific)\w*/;

/** The parts of the text the request rules look at: every sentence, minus clauses that a negation switches off. */
function positiveParts(sentences: string[]): string[] {
  const out: string[] = [];
  for (const s of sentences) {
    if (!NEGATION.test(s)) {
      out.push(s);
      continue;
    }
    for (const raw of s.split(CLAUSE_SPLIT)) {
      const c = raw.trim();
      if (!c || NEGATION.test(c) || LIST_CONTINUATION.test(c) || !REQUEST_VERB.test(c)) continue;
      out.push(c);
    }
  }
  return out;
}

function anyMatch(list: Rx, s: string): RegExpMatchArray | null {
  for (const re of list) {
    const m = s.match(re);
    if (m) return m;
  }
  return null;
}

function parseAmounts(s: string): number[] {
  const out: number[] = [];
  const re = /\b(?:chf|fr\.?|sfr\.?|eur|€|\$|usd)\s?(\d{1,3}(?:[’'`\s.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?:\s?(?:mio|million|millionen|millions|milioni))?|(\d{1,3}(?:[’'`\s.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s?(?:chf|fr\.|franken|francs|franchi|eur|euro|€)/g;
  for (const m of s.matchAll(re)) {
    const raw = (m[1] ?? m[2] ?? '').replace(/[’'`\s]/g, '');
    let num: number;
    // "1.500.000" or "1,500,000" thousands; "3.50" / "3,50" decimals
    if (/^\d{1,3}([.,]\d{3})+$/.test(raw)) num = Number(raw.replace(/[.,]/g, ''));
    else num = Number(raw.replace(',', '.'));
    if (/mio|million|milioni/.test(m[0])) num *= 1e6;
    if (Number.isFinite(num)) out.push(num);
  }
  return out;
}

function parseDates(s: string): Date[] {
  const out: Date[] = [];
  for (const m of s.matchAll(/\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/g)) {
    const d = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
    if (!Number.isNaN(d.getTime())) out.push(d);
  }
  return out;
}

export function splitSentences(s: string): string[] {
  return s.split(/(?<=[.!?:])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
}

const PAY_VERB = /\b(pay|payment|settle|pay now|zahlen|bezahlen|begleichen|zahlung|einzahlen|payer|paiement|reglez|regler|acquitter|paga|pagare|paghi|pagamento|saldare|salda)\b/;

// A person asks YOU to send them money ("schick mir bitte 1500 Franken", "peux-tu me virer 800 francs",
// "mandami 500 franchi", "can you send me 300 CHF"): informal first-person ask + an amount in a currency.
// Formal invoices ("überweisen Sie den Betrag") are not matched: they need the "me/mir/moi/mi" form.
const MONEY_TRANSFER_ASK = /\b(schick\w* (du )?(mir|uns)|send\w* (du )?(mir|uns)|uberweis\w* (du )?(mir|uns)|(kannst|konntest|chasch|chunnsch) du mir|leih\w* (du )?(mir|uns)|envoie[sz]?[- ](moi|nous)|vire[sz]?[- ](moi|nous)|prete[sz]?[- ](moi|nous)|(peux|pourrais|peut)[- ]tu me (virer|envoyer|preter|faire un virement)|mandami|inviami|prestami|mi (mandi|invii|presti|fai un bonifico)|(puoi|potresti) (mandarmi|inviarmi|prestarmi|farmi un bonifico)|send me|transfer me|wire me|lend me|(can|could) you (send|transfer|wire|lend)( me)?)\b/;
const MONEY_AMOUNT = /\b\d[\d'’.,]*\s?(franken|stutz|fr\.?|chf|francs?|franchi|euro|eur|dollars?)(?![a-z])|\b(chf|fr\.|eur)\s?\d[\d'’.,]*/;

export interface ContentOptions {
  /** True when every link is on an official domain (or there are no links). */
  linksOfficialOrNone: boolean;
  /** True when at least one link is NOT on an official domain. */
  hasUnofficialLink?: boolean;
  /** Reference date for "expired offer" (message received date or now). */
  now?: Date;
}

export function contentChecks(p: ParsedMessage, opts: ContentOptions): Hit[] {
  const hits: Hit[] = [];
  const add = (signal: string, detail?: string) => {
    if (!hits.some((h) => h.signal === signal)) hits.push({ signal, detail });
  };
  const full = normalizeForMatch(`${p.subject}\n${p.body_clean}`);
  const sentences = splitSentences(full);
  const positive = positiveParts(sentences);
  const posText = positive.join('\n');

  const u = anyMatch(URGENCY, full);
  if (u) add('urgency', `"${u[0]}"`);
  const t = anyMatch(THREAT, posText);
  if (t) add('threat_of_loss', `"${t[0]}"`);
  if (anyMatch(CARD, posText)) add('payment_card_request');
  const transferAsk = posText.match(MONEY_TRANSFER_ASK);
  const transferAmount = transferAsk ? posText.match(MONEY_AMOUNT) : null;
  if (transferAsk && transferAmount) add('money_transfer_request', `"${transferAsk[0]}" + "${transferAmount[0].trim()}"`);
  if (anyMatch(CREDENTIAL, posText)) add('credential_request');
  if (asksForCode(positive)) add('verification_code_request');

  const fieldsAsked = PERSONAL_FIELDS.filter((re) => re.test(posText)).length;
  const amounts = parseAmounts(full);
  const maxAmount = amounts.length ? Math.max(...amounts) : 0;
  const large = maxAmount >= 10000 || /\b(million|millionen|millions|milioni|mio\.)\b/.test(full);
  if (large) add('money_amount_large', maxAmount >= 10000 ? `CHF ${maxAmount.toLocaleString('en-US')}` : undefined);
  if (fieldsAsked >= 3 && !large) add('personal_data_request');
  if ((large || INHERITANCE.test(full)) && (REPLY_VERB.test(posText) && fieldsAsked >= 2)) add('advance_fee_reply');

  const small = amounts.filter((a) => a > 0 && a < 10);
  if (small.length && /\b(fee|fees|pay|payment|only|just|shipping|customs|gebuhr|zahlen|bezahlen|begleichen|nur|versand|zoll|frais|payer|reglez|seulement|livraison|douane|tassa|spese|pagare|paghi|solo|spedizione|dogana|al mese|pro monat|par mois|per month|month)\b/.test(posText)) {
    add('small_fee_request', `CHF ${small[0].toFixed(2)}`);
  }

  if (anyMatch(PRIZE, full)) add('prize_unexpected');
  if (SURVEY.test(full) && GIFT.test(full) && /\b(\d|five|three|funf|drei|cinq|trois|cinque|tre|quick|kurz|rapide|brev|minut)/.test(full)) add('survey_for_gift');
  if (anyMatch(REFUND, full)) add('refund_lure');
  if (anyMatch(INVEST, full)) add('guaranteed_return');

  const firstLine = normalizeForMatch(p.body_clean.trim().split(/\n/)[0] ?? '').trim();
  const wordCount = full.split(/\s+/).length;
  // A bare "Hi," in a two-line chat is normal; in a longer formal message it replaces your name.
  if (GENERIC_GREETING.test(firstLine) && (wordCount > 25 || !/^(hi|hello|hallo|bonjour|salve|buongiorno|guten tag)\b/.test(firstLine))) add('generic_greeting');

  // Payment demanded through a link that is not on an official domain.
  if (opts.hasUnofficialLink && amounts.length && positive.some((s) => PAY_VERB.test(s))) add('payment_request_link');

  if (positive.some((s) => BOOKING.test(s) && VERIFY.test(s))) add('unexpected_booking');
  if (INVOICE.test(full) && (INVOICE_ATTACHED.test(full) || p.attachments.length > 0)) add('unexpected_invoice');
  if (anyMatch(FINE, posText)) add('fine_threat');
  if (anyMatch(PLACEHOLDER, full)) add('placeholder_footer');
  if (anyMatch(PRETEXT, full)) add('pretext_recent_service');

  const ref = opts.now ?? new Date();
  for (const s of sentences) {
    if (!VALID_UNTIL.test(s)) continue;
    const past = parseDates(s).find((d) => d.getTime() < ref.getTime() - 86400000);
    if (past) add('expired_offer', past.toISOString().slice(0, 10));
  }

  if (countEmoji(`${p.subject} ${p.body}`) >= 4) add('emoji_heavy');

  // Attachments
  for (const a of p.attachments) {
    const n = a.name.toLowerCase();
    if (/\.(pdf|docx?|xlsx?|jpe?g|png|txt)\.(html?|svg|exe|js|scr|vbs|bat|cmd|lnk|iso)$/.test(n)) add('double_extension', a.name);
    if (/\.(html?|svg|shtml|xhtml)$/.test(n) || /text\/html|image\/svg/.test(a.mime ?? '')) add('risky_attachment_html', a.name);
    if (/\.(zip|rar|7z|arj|ace|gz|tar|iso|img|cab)$/.test(n)) add('risky_attachment_archive', a.name);
  }

  // No-link scam patterns (family "new number", premium call-back, gift cards, remote access, ...): patterns-swiss.ts
  for (const h of swissPatternChecks(full, posText)) if (!hits.some((x) => x.signal === h.signal)) hits.push(h);

  // Phone-call signals (Call Guard): channel 'call' only, so text and e-mail checks never change.
  if (p.channel === 'call') for (const h of callPatternChecks(full, posText)) if (!hits.some((x) => x.signal === h.signal)) hits.push(h);

  // Benign wording
  if (NEVER_ASK.test(full) || (opts.linksOfficialOrNone && OWN_APP.test(full))) add('points_to_official_app');
  const requests = ['payment_card_request', 'money_transfer_request', 'payment_request_link','credential_request', 'verification_code_request', 'small_fee_request', 'personal_data_request', 'advance_fee_reply'];
  if (!hits.some((h) => requests.includes(h.signal))) add('no_sensitive_request');
  return hits;
}
