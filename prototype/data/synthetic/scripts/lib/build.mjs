// Turns family definitions (scripts/families/*.mjs) into message objects and
// derives the machine-readable expected signals from the message itself, so
// signals stay consistent with what a detector can actually observe.

import { makeRng, allocate } from './rng.mjs';
import { fill, homoglyph, zeroWidth, hasConfusable, hasZeroWidth, person, chf, dateStr, addDays, phone } from './text.mjs';
import { BRANDS, FREEMAIL, brandOf } from './vocab.mjs';

const GREET = {
  personal: {
    de: (p) => `Guten Tag ${p.first} ${p.last}`,
    fr: (p) => `Bonjour ${p.first} ${p.last}`,
    it: (p) => `Buongiorno ${p.first} ${p.last}`,
    en: (p) => `Dear ${p.first} ${p.last}`,
  },
  generic: {
    de: ['Sehr geehrte Kundin, sehr geehrter Kunde', 'Liebes Mitglied', 'Hallo', 'Sehr geehrte Damen und Herren'],
    fr: ['Chère cliente, cher client', 'Cher membre', 'Bonjour', 'Madame, Monsieur'],
    it: ['Gentile cliente', 'Caro socio', 'Salve', 'Gentili signore e signori'],
    en: ['Dear customer', 'Dear member', 'Hello', 'Dear Sir or Madam'],
  },
};

const CAMPS = ['TCS Camping Lago Verde', 'TCS Camping Bergsee', 'TCS Camping Rive du Lac', 'TCS Camping Waldrand', 'TCS Camping Riva Bella'];

function hostOf(addrOrUrl) {
  const s = addrOrUrl.includes('@') ? addrOrUrl.split('@')[1] : addrOrUrl.replace(/^https?:\/\//, '').split('/')[0];
  return s.toLowerCase();
}

function makeLink(entry, rng, vars) {
  let path;
  if (entry.kind === 'shortener') path = rng.alnum(rng.int(6, 8));
  else path = fill(rng.pick(entry.paths || ['{{rand}}']), { ...vars, rand: rng.alnum(rng.int(5, 9)).toLowerCase() }, rng);
  const href = `https://${entry.host}/${path}`;
  const official = !!brandOf(entry.host);
  const safeHost = official ? entry.host : `${entry.host}.invalid`;
  return { href, href_safe: `https://${safeHost}/${path}`, kind: entry.kind };
}

function isAllCaps(s) {
  const letters = s.replace(/[^\p{L}]/gu, '');
  return letters.length >= 6 && letters === letters.toUpperCase();
}

export function buildFamily(def, seedBase) {
  const out = [];
  for (const camp of def.campaigns) {
    const rng = makeRng(`${seedBase}:${def.family}:${camp.id}`);
    const langs = rng.shuffle(allocate(camp.n, camp.langs));
    const channels = rng.shuffle(allocate(camp.n, camp.channels));
    const labels = camp.labels ? rng.shuffle(allocate(camp.n, camp.labels)) : null;
    for (let i = 0; i < camp.n; i++) {
      out.push(buildOne(def, camp, { lang: langs[i], channel: channels[i], idx: i, rng, label: labels ? labels[i] : camp.label || def.label }));
    }
  }
  return out;
}

function buildOne(def, camp, { lang, channel, idx, rng, label }) {
  const p = person(lang, rng);
  // risk signals are recorded for scams and for ambiguous items (they are observable)
  const risky = def.label !== 'legit' || def.verdict === 'uncertain';
  const start = camp.start || '2026-11-20T08:00:00Z';
  const received = addDays(start, Math.floor(idx / 3), rng.int(0, 13));
  const personal = def.label === 'legit' ? rng.chance(camp.personalP ?? 0.9) : rng.chance(camp.personalP ?? 0.25);
  const vars = {
    lang,
    first: p.first,
    last: p.last,
    full: p.full,
    greet: personal ? GREET.personal[lang](p) : rng.pick(GREET.generic[lang]),
    deadline: dateStr(addDays(received.toISOString(), rng.int(1, 3)), lang),
    today: dateStr(received, lang),
    later: dateStr(addDays(received.toISOString(), rng.int(20, 120)), lang),
    ref: `${rng.pick(['TCS', 'REF', 'CH', 'N'])}-${rng.digits(6)}`,
    member: `${rng.digits(3)} ${rng.digits(3)} ${rng.digits(3)}`,
    fee: chf(rng, 1, 4),
    amount: chf(rng, 30, 140),
    camp: rng.pick(CAMPS),
    chphone: phone.ch(rng),
    plate: `${rng.pick(['ZH', 'BE', 'VD', 'TI', 'LU', 'GE', 'AG', 'SG'])} ${rng.int(10000, 899999)}`,
  };
  if (camp.vars) Object.assign(vars, camp.vars(rng, lang, vars));

  const textSet = def.text[channel] || def.text[channel === 'email' ? 'email' : 'chat'];
  if (!textSet || !textSet[lang]) throw new Error(`${def.family}/${camp.id}: no ${channel}/${lang} text`);
  // templates may carry a tag; a campaign only uses templates with its own tag
  const pool = textSet[lang].filter((t) => (t.tag || null) === (camp.tag || null));
  if (!pool.length) throw new Error(`${def.family}/${camp.id}: no ${channel}/${lang} template with tag ${camp.tag}`);
  const tpl = rng.pick(pool);

  const sig = new Set([...(def.signals || []), ...(camp.signals || []), ...(tpl.sig || [])]);
  const mutations = [];

  // links
  const links = [];
  const linkCount = tpl.noLink ? 0 : camp.links ? (camp.linkCount ?? 1) : 0;
  for (let k = 0; k < linkCount; k++) {
    const l = makeLink(rng.pick(camp.links), rng, vars);
    let text = l.href;
    if (channel === 'email') {
      text = fill(rng.pick(tpl.cta || ['Link']), { ...vars, href: l.href }, rng);
      if (camp.mut?.linkTextMismatch && rng.chance(camp.mut.linkTextMismatch) && camp.displayUrl) {
        text = fill(camp.displayUrl, vars, rng);
        mutations.push('link-text-mismatch');
        sig.add('link_text_mismatch');
      }
    }
    links.push({ text, href: l.href, href_safe: l.href_safe, kind: l.kind });
  }
  if (camp.decoy && channel === 'email' && rng.chance(camp.decoy.p)) {
    const d = camp.decoy;
    links.push({ text: d.text, href: d.href, href_safe: d.href, kind: 'official-decoy' });
  }
  const linkVar = links[0] ? (channel === 'email' ? `[${links[0].text}]` : links[0].href) : '';
  vars.link = linkVar;
  if (tpl.qr) {
    // the QR target is part of the image; record it so the OCR/QR path has ground truth
    const l = makeLink(rng.pick(camp.qrLinks), rng, vars);
    links.push({ text: '[QR code]', href: l.href, href_safe: l.href_safe, kind: l.kind, source: 'qr-image' });
  }

  let body = fill(tpl.body, vars, rng);
  let subject = tpl.subject ? fill(rng.pick(tpl.subject), vars, rng) : null;

  if (camp.mut?.zw && rng.chance(camp.mut.zw)) {
    body = zeroWidth(body, rng);
    if (subject && rng.chance(0.5)) subject = zeroWidth(subject, rng);
    mutations.push('zero-width');
  }

  const msg = { channel, language: lang };
  const brand = camp.brand === undefined ? def.brand : camp.brand;

  if (channel === 'email') {
    const from = camp.email.from(rng, lang, vars);
    let fromName = from.name;
    if (camp.mut?.homoglyph && rng.chance(camp.mut.homoglyph)) {
      fromName = homoglyph(fromName, rng);
      mutations.push('homoglyph');
    }
    const replyTo = camp.email.replyTo ? camp.email.replyTo(rng, lang, vars) : null;
    const auth = typeof camp.email.auth === 'function' ? camp.email.auth(rng) : rng.pick(camp.email.auth);
    const attachments = camp.email.attachments ? camp.email.attachments(rng, lang, vars, tpl) : [];
    Object.assign(msg, {
      from_name: fromName,
      from_address: from.address,
      reply_to: replyTo,
      subject,
      body,
      links,
      attachments,
      auth,
    });
    const fromHost = hostOf(from.address);
    const fromBrand = brandOf(fromHost);
    const authFail = ['fail', 'softfail'].includes(auth.spf) || auth.dmarc === 'fail';
    const authPass = auth.spf === 'pass' && auth.dkim === 'pass' && auth.dmarc === 'pass';
    if (authFail) sig.add('auth_fail');
    if (brand && risky) {
      if (fromBrand === brand) {
        if (authFail) sig.add('spoofed_official_domain');
      } else sig.add('brand_domain_mismatch');
    }
    if (from.kind === 'lookalike') sig.add('lookalike_domain');
    if (from.kind === 'unrelated') sig.add('unrelated_sender_domain');
    if (FREEMAIL.includes(fromHost)) sig.add('freemail_sender');
    if (replyTo) {
      const rh = hostOf(replyTo);
      if (rh !== fromHost) sig.add('reply_to_mismatch');
      if (FREEMAIL.includes(rh)) sig.add('freemail_reply_to');
    }
    if (hasConfusable(fromName) || hasConfusable(subject || '')) sig.add('homoglyph_in_name');
    if (isAllCaps(subject || '')) sig.add('all_caps_subject');
    if (/^(re|aw|tr|fwd?)\s*:/i.test(subject || '') && risky) sig.add('fake_reply_thread');
    for (const a of attachments) {
      const n = a.name.toLowerCase();
      if (/\.(html?|svg|shtml)$/.test(n)) sig.add('risky_attachment_html');
      if (/\.(zip|rar|arj|7z|iso|img)$/.test(n)) sig.add('risky_attachment_archive');
      if (/\.(pdf|docx?|xlsx?)\.[a-z0-9]+$/.test(n) || /pdf\.(arj|rar|zip)$/.test(n)) sig.add('double_extension');
    }
    if (fromBrand && authPass && (def.label === 'legit' || def.verdict === 'uncertain')) {
      sig.add('official_sender_domain');
      sig.add('auth_aligned');
    }
  } else {
    const s = camp.chat.sender(rng, lang, vars);
    let name = s.name;
    if (camp.mut?.homoglyph && rng.chance(camp.mut.homoglyph)) {
      name = homoglyph(name, rng);
      mutations.push('homoglyph');
    }
    Object.assign(msg, {
      sender_name: name,
      sender_handle_or_number: s.id,
      ...(s.meta ? { sender_meta: s.meta } : {}),
      body,
      links,
    });
    const b = brand ? BRANDS[brand] : null;
    if (hasConfusable(name)) sig.add('homoglyph_in_name');
    if (channel === 'instagram') {
      const official = b?.official_handles?.instagram || [];
      if (b && risky && !official.includes(s.id.replace(/^@/, ''))) sig.add('lookalike_handle');
      if (b && risky && s.meta && s.meta.followers < 1000) sig.add('low_follower_account');
      if (official.includes(s.id.replace(/^@/, '')) && def.label === 'legit') sig.add('official_handle');
    } else {
      const isNumber = /^\+\d/.test(s.id);
      if (isNumber) {
        if (b && risky && !b.official_numbers.includes(s.id)) sig.add('unofficial_number');
        if (!s.id.startsWith('+41')) sig.add('foreign_number');
        if (b && b.official_numbers.includes(s.id) && def.label === 'legit') sig.add('official_number');
      } else if (b && b.sms_sender_ids.includes(s.id) && def.label === 'legit') sig.add('official_number');
      if (channel === 'whatsapp' && s.meta?.business_name && b && risky && !s.meta.business_name.includes(brand)) {
        sig.add('whatsapp_name_mismatch');
      }
      if (s.known) sig.add('known_contact');
    }
  }

  if (hasZeroWidth(body) || hasZeroWidth(subject || '')) sig.add('zero_width_chars');
  if (tpl.body.includes('{{greet}}') && !personal && risky) sig.add('generic_greeting');

  for (const l of links) {
    if (l.kind === 'lookalike') sig.add('lookalike_domain');
    if (l.kind === 'random') sig.add('random_string_domain');
    if (l.kind === 'free_hosting') sig.add('free_hosting');
    if (l.kind === 'shortener') sig.add('url_shortener');
    if (['unrelated', 'random', 'free_hosting', 'lookalike'].includes(l.kind) && brand) sig.add('link_domain_unrelated');
    if (l.kind === 'tracking') sig.add('tracking_redirect');
  }
  if (links.length && links.every((l) => brandOf(hostOf(l.href)))) sig.add('official_links_only');
  if (tpl.qr) sig.add('qr_code_lure');
  if (!links.length) sig.add('no_links');
  if (def.label === 'legit' || label === 'legit') sig.delete('generic_greeting');

  const verdict = def.verdict || label;
  const explanation = fill(rng.pick(tpl.explain || def.explain), vars, rng);

  return {
    family: def.family,
    campaign_id: camp.id,
    split: def.heldout ? 'heldout_unseen' : camp.split,
    label,
    brand_claimed: brand || null,
    received_at: received.toISOString(),
    ...msg,
    expected: { verdict, signals: [...sig].sort(), explanation_en: explanation },
    variant: { template: textSet[lang].indexOf(tpl), mutations },
  };
}
