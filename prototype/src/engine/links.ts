// Link checks: shorteners, free hosting, IP hosts, punycode / mixed-script look-alikes, brand in
// a non-official domain, link text vs real target, suspicious TLDs, random-looking domains.
// Only looks at the strings. NEVER fetches a link.
import type { LinkRef, ParsedMessage } from '../types.ts';
import type { Hit } from './signals.ts';
import type { BrandDb } from './brands.ts';
import type { SenderFacts } from './sender.ts';
import { SUSPICIOUS_TLDS, baseDomain, brandTokenIn, domainMatches, isFreeHosting, isShortener, officialBrandOfHost } from './brands.ts';
import { hostOf } from './parse.ts';

const TRACKER_RE = /^(click|clicks|t|trk|track|tracking|link|links|email|mail|e|r|go|l)\.|(^|[.-])(mailtrk|trk|track|click|clicks|links|sendgrid|mailchimp|list-manage|mcusercontent|hubspot|sparkpost|mandrillapp|rs6)([.-]|$)/;

/** Does a domain label look like random characters? (e.g. "kx7qz9ra", "xjwqpt") */
export function looksRandom(label: string): boolean {
  const l = label.toLowerCase().replace(/-/g, '');
  if (l.length < 6) return false;
  const digits = (l.match(/\d/g) ?? []).length;
  const vowels = (l.match(/[aeiouy]/g) ?? []).length;
  if (digits >= 2 && digits < l.length && /[a-z]/.test(l)) return true;
  if (vowels / l.length < 0.2) return true;
  if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(l)) return true;
  return false;
}

function linkTextHost(text: string): string {
  const t = text.trim().replace(/^\[|\]$/g, '');
  if (/^(https?:\/\/|www\.)/i.test(t)) return hostOf(t);
  const m = t.match(/^([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i);
  return m ? hostOf(t) : '';
}

export function linkChecks(p: ParsedMessage, db: BrandDb, facts: SenderFacts): Hit[] {
  const hits: Hit[] = [];
  const links: LinkRef[] = p.links;
  const seen = new Set<string>();
  const add = (h: Hit) => {
    const k = h.signal;
    if (seen.has(k)) return;
    seen.add(k);
    hits.push(h);
  };

  if (links.length === 0) {
    add({ signal: 'no_links' });
    return hits;
  }

  const brand = facts.claimedBrand;
  let officialCount = 0;
  let trackerCount = 0;
  for (const l of links) {
    const host = l.host;
    if (!host) continue;
    const official = officialBrandOfHost(db, host);
    if (official) {
      officialCount++;
      // Visible text shows another address than the real target?
      const th = linkTextHost(l.text);
      if (th && !domainMatches(host, baseDomain(th)) && baseDomain(th) !== baseDomain(host)) add({ signal: 'link_text_mismatch', detail: `${th} → ${host}` });
      continue;
    }
    const th = linkTextHost(l.text);
    if (th && baseDomain(th) !== baseDomain(host)) add({ signal: 'link_text_mismatch', detail: `shows ${th}, goes to ${host}` });

    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')) add({ signal: 'ip_host', detail: host });
    if (host.split('.').some((lab) => lab.startsWith('xn--')) || /[^\x00-\x7f]/.test(host)) add({ signal: 'punycode_domain', detail: host });
    if (isShortener(db, host)) {
      add({ signal: 'url_shortener', detail: host });
      continue;
    }
    // Look-alike / brand-in-subdomain and fake ".ch" checks run BEFORE the click-tracker skip:
    // "click.post-ch-zoll.com" must not pass as a newsletter tracker. A tracker that carries the
    // verified sender's own brand stays a tracker.
    const imitated = brandTokenIn(db, host);
    const fakeCh = /\.ch\.[a-z]{2,}$/.test(host) || /\.ch-[a-z0-9-]+\.[a-z]{2,}$/.test(host);
    const ownBrandTracker = imitated && facts.officialSender?.name === imitated.name;
    if (TRACKER_RE.test(host) && (!imitated || ownBrandTracker) && !fakeCh) {
      trackerCount++;
      add({ signal: 'tracking_redirect', detail: host });
      continue;
    }
    if (isFreeHosting(db, host)) add({ signal: 'free_hosting', detail: host });
    if (fakeCh) add({ signal: 'fake_country_domain', detail: host });

    if (imitated) add({ signal: 'lookalike_domain', detail: host });
    else if (brand) add({ signal: 'link_domain_unrelated', detail: host });

    const tld = host.split('.').pop() ?? '';
    if (SUSPICIOUS_TLDS.includes(tld)) add({ signal: 'suspicious_tld', detail: `.${tld}` });
    const labels = baseDomain(host).split('.');
    const sld = labels[0] ?? '';
    if (looksRandom(sld) || host.split('.').some((lab) => lab.length >= 8 && looksRandom(lab))) add({ signal: 'random_string_domain', detail: host });
    if (!imitated && !brand) add({ signal: 'unknown_link_domain', detail: host });
  }

  if (officialCount === links.length) add({ signal: 'official_links_only' });
  if (trackerCount === links.length) {
    // all links behind a tracker: neither good nor bad
  }

  // Message is little more than a link
  const words = p.body_clean.replace(/https?:\/\/\S+|www\.\S+|\[[^\]]*\]/g, ' ').split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w));
  if (words.length <= 6) add({ signal: 'link_only' });
  return hits;
}
