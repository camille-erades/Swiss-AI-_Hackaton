// Campaign grouping + new-type (novelty) alert — workstream C.
//
// DEFAULT IMPLEMENTATION, meant to be replaced. Everything the rest of the app needs
// goes through the `CampaignEngine` interface below; swap `createDefaultCampaignEngine`
// for your own (embeddings, clustering, ...) in src/app.ts and nothing else changes.
//
// Default behaviour:
//   grouping: a report joins the most similar open campaign if similarity >= JOIN_THRESHOLD.
//             similarity = content-word Jaccard (stop words removed) + 0.1 * signal Jaccard + 0.15 * link-host overlap
//             (on train: other-family pairs p99 = 0.13 content-word similarity, same family+language median 0.57)
//             Online, the text part is max(content-word similarity, semantic similarity) where the semantic
//             similarity (engine/llmSemantic.ts: embeddings of text + English LLM fingerprint) also links
//             DE/FR/IT/EN variants; it never links a "legit" report with a non-legit one. Offline it is 0.
//   novelty:  alert 'new_type' when an untyped campaign with a "can't tell" report reaches
//             NEW_TYPE_MIN_REPORTS (2) non-legit reports; a lone "can't tell" is
//             only watched (report status 'watching'), not alerted; alert 'burst' when an untyped campaign reaches BURST_SIZE
//             non-legit reports. At most one open alert per campaign.
import type { Alert, Campaign, Report, VerdictLabel } from '../types.ts';
import type { Store } from '../store.ts';
import { jaccard, tokenSimilarity } from '../engine/text.ts';
import { defaultSemanticIndex, profileSimilarity, semanticKey } from '../engine/llmSemantic.ts';
import type { SemanticIndex } from '../engine/llmSemantic.ts';

export interface AssignResult {
  campaign: Campaign;
  /** True if the report started a new campaign. */
  created: boolean;
  /** Alert raised by this report, if any. */
  alert?: Alert;
}

export interface CampaignEngine {
  /** Put the report into a campaign (new or existing) and decide whether an analyst must be alerted. */
  assign(report: Report, store: Store): AssignResult;
}

export interface DefaultCampaignOptions {
  joinThreshold?: number;
  burstSize?: number;
  /** Non-legit reports needed before an unclear campaign raises a 'new_type' alert (default 2). */
  newTypeMinReports?: number;
  /** Semantic profiles written by the engine (online). Default: the process-wide index; pass `null` to disable. */
  semantic?: SemanticIndex | null;
}

export const JOIN_THRESHOLD = 0.3;
export const BURST_SIZE = 3;
/** A "can't tell" campaign alerts the analyst ('new_type') only once it has this many non-legit reports. */
export const NEW_TYPE_MIN_REPORTS = 2;

const NEUTRAL_SIGNALS = new Set(['no_links', 'no_sensitive_request', 'unknown_sender', 'no_brand_claim', 'insufficient_context']);

function signalSet(r: Report): Set<string> {
  return new Set(r.verdict.signals.filter((s) => !NEUTRAL_SIGNALS.has(s)));
}

function hostSet(r: Report): Set<string> {
  return new Set(r.links.map((l) => l.host).filter(Boolean));
}

function fullText(r: Report): string {
  return `${r.subject}\n${r.text}`;
}

export function reportSimilarity(a: Report, b: Report, semantic?: SemanticIndex): number {
  const text = tokenSimilarity(fullText(a), fullText(b));
  const sig = jaccard(signalSet(a), signalSet(b));
  const ha = hostSet(a);
  const hb = hostSet(b);
  const host = ha.size && hb.size ? jaccard(ha, hb) : 0;
  const offline = text + 0.1 * sig + 0.15 * host;
  // Cross-language (online): semantic similarity on the same scale, only between non-legit reports
  // (genuine service messages all "mean" similar things, and a genuine reminder resembles its fake copy).
  // No signal/host bonus on top: on train that merged neighbouring families (fake renewal vs fake ETI).
  if (semantic && a.verdict.verdict !== 'legit' && b.verdict.verdict !== 'legit') {
    const sem = profileSimilarity(semantic.get(semanticKey(a.subject, a.text)), semantic.get(semanticKey(b.subject, b.text)));
    return Math.max(offline, sem);
  }
  return offline;
}

function label(r: Report): string {
  const base = r.subject || r.text;
  return base.replace(/\s+/g, ' ').trim().slice(0, 80);
}

function refreshStats(c: Campaign, store: Store): void {
  const counts: Record<VerdictLabel, number> = { scam: 0, legit: 0, uncertain: 0 };
  const sig: Record<string, number> = {};
  for (const id of c.report_ids) {
    const r = store.data.reports[id];
    if (!r) continue;
    counts[r.verdict.verdict]++;
    for (const s of signalSet(r)) sig[s] = (sig[s] ?? 0) + 1;
  }
  c.verdict_counts = counts;
  c.top_signals = Object.entries(sig)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 6)
    .map(([s]) => s);
}

export function createDefaultCampaignEngine(opts: DefaultCampaignOptions = {}): CampaignEngine {
  const joinThreshold = opts.joinThreshold ?? JOIN_THRESHOLD;
  const burstSize = opts.burstSize ?? BURST_SIZE;
  const newTypeMin = opts.newTypeMinReports ?? NEW_TYPE_MIN_REPORTS;
  const semantic = opts.semantic === null ? undefined : (opts.semantic ?? defaultSemanticIndex);

  return {
    assign(report, store) {
      // 1. find the best matching campaign (compare against up to 5 most recent members)
      let best: Campaign | undefined;
      let bestSim = 0;
      for (const c of Object.values(store.data.campaigns)) {
        if (c.status === 'certified_safe') continue;
        // A report recognised as a known type goes to that type's campaign if one exists.
        if (report.verdict.type_id && c.type_id === report.verdict.type_id) {
          best = c;
          bestSim = 1;
          break;
        }
        for (const id of c.report_ids.slice(-5)) {
          const other = store.data.reports[id];
          if (!other) continue;
          const s = reportSimilarity(report, other, semantic);
          if (s > bestSim) {
            bestSim = s;
            best = c;
          }
        }
      }

      let created = false;
      let campaign: Campaign;
      if (best && bestSim >= joinThreshold) {
        campaign = best;
        campaign.report_ids.push(report.id);
        campaign.last_seen = report.created_at;
      } else {
        created = true;
        campaign = {
          id: store.nextId('cmp'),
          report_ids: [report.id],
          first_seen: report.created_at,
          last_seen: report.created_at,
          status: 'open',
          type_id: report.verdict.type_id,
          label: label(report),
          top_signals: [],
          verdict_counts: { scam: 0, legit: 0, uncertain: 0 },
        };
        store.data.campaigns[campaign.id] = campaign;
      }
      refreshStats(campaign, store);

      // 2. novelty / burst alert
      let alert: Alert | undefined;
      const known = Boolean(report.verdict.type_id || campaign.type_id);
      const hasOpenAlert = Object.values(store.data.alerts).some((a) => a.campaign_id === campaign.id && a.status === 'open');
      if (!known && !hasOpenAlert && campaign.status === 'open') {
        const nonLegit = campaign.verdict_counts.scam + campaign.verdict_counts.uncertain;
        // A lone "can't tell" is only watched (no alert): an analyst is called once a similar report joins it.
        const unclear = campaign.report_ids.some((id) => store.data.reports[id]?.verdict.verdict === 'uncertain');
        if (unclear && nonLegit >= newTypeMin && nonLegit < burstSize) {
          alert = {
            id: store.nextId('alr'),
            kind: 'new_type',
            campaign_id: campaign.id,
            report_id: report.id,
            created_at: report.created_at,
            status: 'open',
            reason_en: `${nonLegit} similar reports that match no known scam type, and the engine cannot tell. Please review.`,
          };
        } else if (nonLegit >= burstSize) {
          alert = {
            id: store.nextId('alr'),
            kind: 'burst',
            campaign_id: campaign.id,
            report_id: report.id,
            created_at: report.created_at,
            status: 'open',
            reason_en: `${nonLegit} similar reports of an unknown type in one campaign. Possibly a new scam type — please review and add it.`,
          };
        }
        if (alert) store.data.alerts[alert.id] = alert;
      }
      return { campaign, created, alert };
    },
  };
}
