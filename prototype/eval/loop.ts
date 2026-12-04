// Replays a split as one mixed message stream (time order) through the full app
// (engine + campaigns + alerts) with a simulated analyst:
//   on every open alert, the analyst looks at the campaign; if most of it is scam they add a
//   type from it (name only — examples and signals come from the campaign, no hand-written
//   keywords), otherwise they certify it safe.
// Measures how many later variants are recognised as the right type, wrong-type matches, and
// genuine messages wrongly matched to a type. Offline, in-memory.
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import { toInput } from './dataset.ts';
import type { DatasetMessage } from './dataset.ts';
import type { EngineOptions } from '../src/engine/index.ts';
import type { CampaignEngine } from '../src/campaigns/index.ts';

export interface FamilyLoop {
  family: string;
  n: number;
  scam_before_type: number;
  uncertain_before_type: number;
  legit_before_type: number;
  /** n-th message of this family at which its type was added (null = never). */
  type_added_after: number | null;
  after_type: number;
  recognised_after_type: number;
  wrong_type: number;
}

export interface StreamLoop {
  split: string;
  messages: number;
  alerts: number;
  types_added: number;
  certified_safe: number;
  campaigns: number;
  families: FamilyLoop[];
  /** Genuine (expected legit) or ambiguous messages that were matched to a scam type. */
  false_type_matches: number;
  non_scam_messages: number;
  counters: { reports: number; automatic: number; needed_human: number };
  /** Cross-language grouping quality (scam families only). */
  grouping: {
    /** Campaigns holding reports in more than one language. */
    multilingual_campaigns: number;
    /** Mean number of campaigns a scam family is spread over (1 = perfect). */
    campaigns_per_scam_family: number;
    /** Share of reports whose campaign's majority family is their own family. */
    purity: number;
  };
}

function majority(values: string[]): string {
  const c = new Map<string, number>();
  for (const v of values) c.set(v, (c.get(v) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

export async function simulateStream(split: string, messages: DatasetMessage[], deps: { engine?: EngineOptions; campaigns?: CampaignEngine; /** Print wrong-type matches (tuning, TRAIN only). */ debugWrongTypes?: boolean } = {}): Promise<StreamLoop> {
  const msgs = [...messages].sort((a, b) => a.received_at.localeCompare(b.received_at));
  const store = new Store();
  const svc = createService({ store, engine: deps.engine ?? { useLlm: false }, campaigns: deps.campaigns });
  const famOfReport = new Map<string, DatasetMessage>();
  const famOfType = new Map<string, string>();
  const typedFamilies = new Set<string>();
  const fam = new Map<string, FamilyLoop>();
  let typesAdded = 0;
  let certifiedSafe = 0;
  let falseType = 0;
  let nonScam = 0;
  let alerts = 0;

  for (const m of msgs) {
    if (m.expected.verdict === 'scam' && !fam.has(m.family)) {
      fam.set(m.family, { family: m.family, n: 0, scam_before_type: 0, uncertain_before_type: 0, legit_before_type: 0, type_added_after: null, after_type: 0, recognised_after_type: 0, wrong_type: 0 });
    }
    const rep = await svc.submitReport(toInput(m));
    famOfReport.set(rep.id, m);
    const f = fam.get(m.family);
    if (m.expected.verdict !== 'scam') {
      nonScam++;
      if (rep.verdict.type_id) falseType++;
    } else if (f) {
      f.n++;
      if (typedFamilies.has(m.family)) {
        f.after_type++;
        if (rep.verdict.type_id && famOfType.get(rep.verdict.type_id) === m.family) f.recognised_after_type++;
        else if (rep.verdict.type_id) f.wrong_type++;
      } else {
        if (rep.verdict.type_id) f.wrong_type++;
        if (rep.verdict.type_id && deps.debugWrongTypes) {
          const why = rep.verdict.reasons.find((r) => r.signal === 'known_type_match')?.text_en ?? '';
          console.log(`  wrong type: ${m.id} ${m.family}/${m.language} → type of ${famOfType.get(rep.verdict.type_id)} :: ${why.slice(0, 160)}`);
        }
        if (rep.verdict.verdict === 'scam') f.scam_before_type++;
        else if (rep.verdict.verdict === 'uncertain') f.uncertain_before_type++;
        else f.legit_before_type++;
      }
    }
    // Simulated analyst handles every open alert
    for (const a of svc.listAlerts('open')) {
      alerts++;
      const c = store.data.campaigns[a.campaign_id];
      const members = c.report_ids.map((id) => famOfReport.get(id)).filter((x): x is DatasetMessage => Boolean(x));
      const scamShare = members.filter((x) => x.expected.verdict === 'scam').length / Math.max(1, members.length);
      if (scamShare >= 0.5) {
        const family = majority(members.filter((x) => x.expected.verdict === 'scam').map((x) => x.family));
        const t = svc.addType({ name: `Type from ${c.id}`, warning_text: 'New scam type confirmed by TCS.', campaign_id: c.id, signals: c.top_signals });
        famOfType.set(t.id, family);
        typesAdded++;
        if (!typedFamilies.has(family)) {
          typedFamilies.add(family);
          const fl = fam.get(family);
          if (fl) fl.type_added_after = fl.n;
        }
      } else {
        svc.certifyCampaign(c.id, { verdict: 'safe' });
        certifiedSafe++;
      }
    }
  }
  // Grouping quality
  let multilingual = 0;
  let pure = 0;
  let total = 0;
  const campaignsOfFamily = new Map<string, Set<string>>();
  for (const c of Object.values(store.data.campaigns)) {
    const members = c.report_ids.map((id) => famOfReport.get(id)).filter((x): x is DatasetMessage => Boolean(x));
    if (new Set(members.map((x) => x.language)).size > 1) multilingual++;
    const maj = majority(members.map((x) => x.family));
    for (const x of members) {
      total++;
      if (x.family === maj) pure++;
      if (x.expected.verdict === 'scam') {
        if (!campaignsOfFamily.has(x.family)) campaignsOfFamily.set(x.family, new Set());
        campaignsOfFamily.get(x.family)!.add(c.id);
      }
    }
  }
  const spread = [...campaignsOfFamily.values()].map((s) => s.size);
  return {
    grouping: {
      multilingual_campaigns: multilingual,
      campaigns_per_scam_family: spread.length ? Math.round((spread.reduce((a, b) => a + b, 0) / spread.length) * 10) / 10 : 0,
      purity: total ? Math.round((pure / total) * 1000) / 1000 : 0,
    },
    split,
    messages: msgs.length,
    alerts,
    types_added: typesAdded,
    certified_safe: certifiedSafe,
    campaigns: Object.keys(store.data.campaigns).length,
    families: [...fam.values()].sort((a, b) => a.family.localeCompare(b.family)),
    false_type_matches: falseType,
    non_scam_messages: nonScam,
    counters: svc.counters(),
  };
}
