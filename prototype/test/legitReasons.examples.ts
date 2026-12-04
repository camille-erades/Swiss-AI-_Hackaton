// Genuine TCS-style messages written for the "clearer reasons on legit verdicts" tests (not dataset text).
import type { ReportInput } from '../src/types.ts';

export const PATROL_SMS: Array<[string, string]> = [
  ['de', 'TCS: Ihr Patrouilleur ist unterwegs und trifft in etwa 25 Minuten ein. Fall CH-410233. Bitte bleiben Sie an einem sicheren Ort.'],
  ['fr', 'TCS : votre patrouilleur est en route, arrivée prévue dans environ 25 minutes. Dossier CH-410233. Restez en sécurité, à l\'écart de la route.'],
  ['it', 'TCS: il pattugliatore è in viaggio, arrivo previsto tra circa 25 minuti. Caso CH-410233. Rimanga in un luogo sicuro.'],
  ['en', 'TCS: your patrol is on the way, expected arrival in about 25 minutes. Case CH-410233. Please stay in a safe place.'],
];

export const patrolInput = (text: string): ReportInput => ({ channel: 'sms', text, sender: { handle_or_number: 'TCS' } });

const SURVEY_BODY: Record<string, string[]> = {
  de: [
    'Guten Tag Frau Keller',
    'Vor kurzem hat Ihnen unsere Patrouille geholfen. Wie zufrieden waren Sie mit der Pannenhilfe?',
    'Die Umfrage dauert etwa 3 Minuten und ist anonym. Sie finden sie in der TCS App unter "Meine Einsätze" oder auf https://www.tcs.ch/umfrage.',
    'Wir wünschen Ihnen weiterhin gute Fahrt.',
    'Freundliche Grüsse, Ihr TCS',
  ],
  fr: [
    'Bonjour Monsieur Rochat',
    'Notre patrouilleur vous a récemment dépanné. Dans quelle mesure étiez-vous satisfait de notre assistance ?',
    'Le sondage prend environ 3 minutes et reste anonyme. Vous le trouverez dans l\'app TCS ou sur https://www.tcs.ch/sondage.',
    'Bonne route et restez prudent.',
    'Meilleures salutations, votre TCS',
  ],
  it: [
    'Buongiorno signora Bernasconi',
    'Di recente la nostra pattuglia l\'ha aiutata. Quanto è stata soddisfatta del soccorso stradale?',
    'Il sondaggio dura circa 3 minuti ed è anonimo. Lo trova nell\'app TCS o su https://www.tcs.ch/sondaggio.',
    'Buon viaggio e guidi con prudenza.',
    'Cordiali saluti, il suo TCS',
  ],
  en: [
    'Hello Mr Meier',
    'Our patrol recently helped you after a breakdown. How satisfied were you with our roadside assistance?',
    'The survey takes about 3 minutes and is anonymous. You can find it in the TCS app or at https://www.tcs.ch/survey.',
    'Drive safely.',
    'Kind regards, your TCS',
  ],
};

export const SURVEY_LANGS = Object.keys(SURVEY_BODY);

export function surveyInput(lang: string): ReportInput {
  const raw = [
    'From: TCS <service@tcs.ch>',
    'To: member@example.test',
    'Subject: Your opinion on our roadside assistance',
    'Authentication-Results: mx.example.test; spf=pass smtp.mailfrom=tcs.ch; dkim=pass header.d=tcs.ch; dmarc=pass header.from=tcs.ch',
    '',
    ...SURVEY_BODY[lang],
  ].join('\n');
  return { channel: 'email', raw_email: raw };
}
