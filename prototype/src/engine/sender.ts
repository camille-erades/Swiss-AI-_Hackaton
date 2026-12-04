// Sender checks: brand in display name / handle vs domain / number, Reply-To, SPF/DKIM/DMARC,
// free mailboxes, look-alike handles, foreign numbers, WhatsApp Business name.
import type { ParsedMessage } from '../types.ts';
import type { Hit } from './signals.ts';
import type { BrandDb, BrandInfo } from './brands.ts';
import {
  baseDomain,
  brandTokenIn,
  brandsMentioned,
  domainMatches,
  isFreemail,
  countryCallingCode,
  isPhoneNumber,
  normalizeNumber,
  officialBrandOfHandle,
  officialBrandOfHost,
  officialBrandOfNumber,
  officialBrandOfSenderId,
} from './brands.ts';
import { cleanText, hasMixedScriptWord, normalizeForMatch, tokens } from './text.ts';
import { isEmergencyCallerId } from './patterns-call.ts';

export interface SenderFacts {
  /** Brand the sender identity claims (display name, handle, business name). */
  senderBrand?: BrandInfo;
  /** Brand claimed anywhere (sender or text). */
  claimedBrand?: BrandInfo;
  /** Sender verified as official for some brand (domain+auth, number, handle, sender id). */
  officialSender?: BrandInfo;
}

const FAIL = new Set(['fail', 'softfail', 'permerror', 'temperror']);

function isFail(v?: string): boolean {
  return Boolean(v && FAIL.has(v.toLowerCase()));
}

const ROLE_WORDS = /\b(service|support|team|kunden|client|cliente|kundendienst|buchhaltung|accounts?|billing|rechnung|factur|fattur|security|sicherheit|securite|sicurezza|admin|office|cloud|kredit|credit|noreply|no-reply|abo|abonnement|versicherung|assurance|assicurazion|patrouille|pannenhilfe|depannage|soccorso|camping|reservation|booking)\w*/;

export function senderChecks(p: ParsedMessage, db: BrandDb): { hits: Hit[]; facts: SenderFacts } {
  const hits: Hit[] = [];
  const facts: SenderFacts = {};
  const displayName = p.from_name || '';
  const handle = p.handle_or_number || '';
  const bizName = p.sender_meta?.business_name ?? '';
  const senderIdentity = `${displayName} ${bizName} ${handle.startsWith('@') ? handle.replace(/[_.]+/g, ' ') : ''}`;
  facts.senderBrand = brandsMentioned(db, senderIdentity)[0] ?? (handle.startsWith('@') ? brandTokenIn(db, handle) : undefined);
  const textBrands = brandsMentioned(db, `${p.subject}\n${p.body_clean}`);
  facts.claimedBrand = facts.senderBrand ?? textBrands[0];

  // Look-alike letters / invisible characters in the sender name or the text
  const rawAll = `${displayName} ${bizName} ${p.subject} ${p.body}`;
  if (hasMixedScriptWord(rawAll)) {
    const word = rawAll.split(/\s+/).find((w) => hasMixedScriptWord(w));
    hits.push({ signal: 'homoglyph_in_name', detail: word ? `"${cleanText(word)}"` : undefined });
  }

  // ---------- e-mail ----------
  if (p.from_address) {
    const dom = p.from_domain;
    const official = officialBrandOfHost(db, dom);
    const authFail = isFail(p.auth.spf) || isFail(p.auth.dmarc) || isFail(p.auth.dkim);
    const allPass = p.auth.spf === 'pass' && p.auth.dmarc === 'pass' && (p.auth.dkim === 'pass' || p.auth.dkim === undefined);
    if (official) {
      if (authFail) hits.push({ signal: 'spoofed_official_domain', detail: dom });
      else if (allPass) {
        facts.officialSender = official;
        hits.push({ signal: 'official_sender_domain', detail: dom });
        hits.push({ signal: 'auth_aligned' });
      }
    } else if (authFail) {
      const failedEntries = Object.entries(p.auth).filter(([, v]) => isFail(v));
      const failed = failedEntries.map(([k, v]) => `${k.toUpperCase()} ${v}`);
      // A lone SPF "softfail" is weaker evidence than a hard fail.
      const onlySoft = failedEntries.every(([, v]) => v === 'softfail');
      hits.push({ signal: 'auth_fail', detail: failed.join(', '), weight: onlySoft ? 0.5 : undefined });
    }

    const freemail = isFreemail(db, dom);
    if (facts.senderBrand && !official) {
      if (freemail) hits.push({ signal: 'freemail_sender_brand', detail: dom });
      else hits.push({ signal: 'brand_domain_mismatch', detail: `${facts.senderBrand.name} ≠ ${dom}` });
      if (brandTokenIn(db, dom)) hits.push({ signal: 'lookalike_domain', detail: dom });
    } else if (freemail) {
      hits.push({ signal: 'freemail_sender', detail: dom });
    } else if (!official && !facts.senderBrand) {
      // Unrelated: a role-like display name ("Accounts", "Cloud Service") on a domain that shares nothing with it.
      const nameToks = new Set(tokens(displayName));
      const domToks = tokens(dom.replace(/\./g, ' '));
      const shares = domToks.some((t) => [...nameToks].some((n) => n.includes(t) || t.includes(n)));
      if (!shares && ROLE_WORDS.test(normalizeForMatch(displayName))) hits.push({ signal: 'unrelated_sender_domain', detail: dom });
    }
    if (/\.ch\.[a-z]{2,}$/.test(dom)) hits.push({ signal: 'fake_country_domain', detail: dom });

    if (p.reply_to) {
      const rdom = p.reply_to.split('@')[1] ?? '';
      if (rdom && baseDomain(rdom) !== baseDomain(dom)) {
        hits.push({ signal: 'reply_to_mismatch', detail: `${dom} → ${rdom}` });
        if (isFreemail(db, rdom)) hits.push({ signal: 'freemail_reply_to', detail: rdom });
      }
    }
    if (/^\s*(re|aw|fw|fwd|wg|tr|r)\s*:/i.test(p.subject) && !/^>|\n>|wrote:|schrieb:|a écrit|ha scritto|-----original/i.test(p.body)) {
      hits.push({ signal: 'fake_reply_thread' });
    }
    const letters = p.subject.replace(/[^A-Za-zÀ-ÿ]/g, '');
    if (letters.length >= 8 && letters === letters.toUpperCase()) hits.push({ signal: 'all_caps_subject' });
  }

  // ---------- chat / SMS / social ----------
  if (!p.from_address && handle) {
    if (handle.startsWith('@')) {
      const off = officialBrandOfHandle(db, handle);
      if (off) {
        facts.officialSender = off;
        hits.push({ signal: 'official_handle', detail: handle });
      } else {
        const imitated = brandTokenIn(db, handle) ?? facts.senderBrand;
        if (imitated) hits.push({ signal: 'lookalike_handle', detail: handle });
        const m = p.sender_meta;
        if (imitated && m && ((m.followers ?? 1e9) < 5000 || (m.posts ?? 1e9) < 50) && !m.verified) {
          hits.push({ signal: 'low_follower_account', detail: `${m.followers ?? '?'} followers` });
        }
      }
    } else if (isPhoneNumber(handle)) {
      const off = officialBrandOfNumber(db, handle);
      const nn = normalizeNumber(handle);
      if (off) {
        facts.officialSender = off;
        hits.push({ signal: 'official_number', detail: handle });
      } else {
        if (facts.claimedBrand) hits.push({ signal: 'unofficial_number', detail: handle });
        if (nn.startsWith('+') && !nn.startsWith('+41') && !nn.startsWith('+423')) hits.push({ signal: 'foreign_number', detail: countryCallingCode(nn) ?? nn.slice(0, 3) });
      }
    } else {
      // Alphanumeric SMS sender id, e.g. "TCS"
      const off = officialBrandOfSenderId(db, handle);
      if (off) {
        facts.officialSender = off;
        hits.push({ signal: 'official_number', detail: `sender "${handle}"` });
      }
    }
    if (bizName && p.sender_meta?.business_account) {
      const bizBrand = brandsMentioned(db, bizName)[0];
      const textBrand = textBrands[0];
      if (textBrand && bizBrand?.name !== textBrand.name) hits.push({ signal: 'whatsapp_name_mismatch', detail: `"${bizName}" vs ${textBrand.name}` });
    }
  }

  // Call Guard: an emergency short number (117, 112, ...) shown as caller ID is faked. Calls only.
  if (p.channel === 'call' && handle && isEmergencyCallerId(handle)) hits.push({ signal: 'call_emergency_caller_id' });

  // Official sender but the text claims a different brand → don't treat as official for that brand.
  if (facts.officialSender && facts.claimedBrand && facts.officialSender.name !== facts.claimedBrand.name) {
    const ok = facts.claimedBrand.official_domains.some((d) => domainMatches(p.from_domain, d));
    if (!ok && facts.senderBrand && facts.senderBrand.name !== facts.officialSender.name) facts.officialSender = undefined;
  }
  return { hits, facts };
}
