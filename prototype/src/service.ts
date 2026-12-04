// Application service: the report → verdict → campaign → alert → type loop.
// HTTP-free so it can be tested and reused (server.ts is a thin layer on top).
import type { Alert, Campaign, Counters, FeedItem, Report, ReportInput, ScamType, Verdict } from './types.ts';
import type { Store } from './store.ts';
import type { CampaignEngine } from './campaigns/index.ts';
import { createDefaultCampaignEngine } from './campaigns/index.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { analyze } from './engine/index.ts';
import { similarFromStore } from './engine/investigator/index.ts';
import type { EngineOptions } from './engine/index.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface ServiceDeps {
  store: Store;
  campaigns?: CampaignEngine;
  engine?: EngineOptions;
  now?: () => Date;
}

export interface NewTypeInput {
  name: string;
  signals?: string[] | string;
  keywords?: string[] | string;
  warning_text: string;
  campaign_id?: string;
  examples?: string[];
}

function toList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  return [];
}

export function createService(deps: ServiceDeps) {
  const store = deps.store;
  const campaigns = deps.campaigns ?? createDefaultCampaignEngine();
  const now = deps.now ?? (() => new Date());

  function types(): ScamType[] {
    return Object.values(store.data.types);
  }

  function counters(): Counters {
    const reports = Object.values(store.data.reports);
    const human = reports.filter((r) => r.handled_by === 'human').length;
    return { reports: reports.length, automatic: reports.length - human, needed_human: human };
  }

  async function submitReport(input: ReportInput): Promise<Report> {
    if (!input || typeof input !== 'object') throw new HttpError(400, 'JSON body required');
    const hasContent = Boolean(input.text?.trim() || input.raw_email?.trim() || input.screenshot || (input.links && input.links.length));
    if (!hasContent) throw new HttpError(400, 'Provide text, raw_email, links or a screenshot');
    // Privacy: anything about the reporting member is dropped here and never stored.
    const { reporter: _dropped, ...clean } = input;

    // Privacy: the member's "Share with TCS" switch. Only an explicit `false` makes a private check:
    // the member gets a verdict (known types included), but the report is not stored, grouped into a
    // campaign, alerted, counted, put in the feed or used as an example of a type. Omitted = shared
    // (the member page always sends the value; API clients such as the simulator, the CLI and the
    // evaluation have always been grouped).
    // Call Guard (channel 'call'): only an explicit `true` shares; omitted = private. The private check after
    // each caller turn runs the rules only (no model, no embeddings, no investigator) so it answers fast;
    // the one shared report at the end of the call runs the full pipeline as for messages.
    const isCall = clean.channel === 'call';
    const shared = isCall ? clean.share_with_tcs === true : clean.share_with_tcs !== false;
    const callRulesOnly: EngineOptions = isCall && !shared ? { useLlm: false, investigator: false } : {};

    const { parsed, verdict } = await analyze(clean, { types: types(), similarCampaigns: similarFromStore(store.data), ...(deps.engine ?? {}), ...callRulesOnly });
    const report: Report = {
      // Random, unguessable ids: GET /api/reports/:id stays open for the member's own report.
      id: shared ? `rep-${randomBytes(12).toString('hex')}` : `private-${randomUUID()}`,
      created_at: now().toISOString(),
      channel: parsed.channel,
      subject: parsed.subject,
      text: parsed.body,
      sender: {
        name: parsed.from_name,
        address: parsed.from_address,
        handle_or_number: parsed.handle_or_number,
        reply_to: parsed.reply_to,
      },
      links: parsed.links,
      attachments: parsed.attachments,
      // Privacy: only type and size; the file name ("IMG_… Anna.png") is not kept.
      screenshot: clean.screenshot ? { mime: clean.screenshot.mime, size_bytes: clean.screenshot.size_bytes } : undefined,
      share_with_tcs: shared,
      verdict,
      status: 'auto',
      handled_by: 'automatic',
    };
    if (!shared) return report; // answered to the member only; GET /api/reports/:id answers 404
    store.data.reports[report.id] = report;

    const { campaign, alert } = campaigns.assign(report, store);
    report.verdict.campaign_id = campaign.id;
    // Loop-back via the campaign: a variant grouped into a campaign the analyst already typed
    // inherits that type even if the engine's own type matcher missed it.
    if (!report.verdict.type_id && campaign.type_id && report.verdict.verdict !== 'legit') {
      const t = store.data.types[campaign.type_id];
      if (t) applyType(report.verdict, t, 'Grouped with a campaign that TCS has identified as this scam type.');
    }
    // Types learn only from analyst decisions (POST /api/types with a campaign). A single report is never
    // added as a type example on its own: one anonymous report that mixes scam text with a genuine TCS
    // message could otherwise teach the type to flag the genuine one (poisoning).
    if (campaign.status === 'certified_scam') report.status = 'confirmed_scam';
    const openAlert = alert ?? Object.values(store.data.alerts).find((a) => a.campaign_id === campaign.id && a.status === 'open');
    if (openAlert) {
      report.handled_by = 'human';
      if (report.status === 'auto') report.status = 'needs_review';
      // Reports that were only watched in this campaign now go to the analyst too.
      if (alert) {
        for (const id of campaign.report_ids) {
          const r = store.data.reports[id];
          if (r?.status === 'watching') {
            r.status = 'needs_review';
            r.handled_by = 'human';
          }
        }
      }
    } else if (report.verdict.verdict === 'uncertain' && report.status === 'auto') {
      // A lone "can't tell": kept in the queue and watched; an analyst is alerted once similar reports arrive.
      report.status = 'watching';
    }
    store.save();
    return report;
  }

  function applyType(v: Verdict, t: ScamType, why: string): void {
    v.type_id = t.id;
    v.type_name = t.name;
    v.warning_text = t.warning_text;
    if (v.verdict !== 'scam') {
      v.verdict = 'scam';
      v.confidence = Math.max(v.confidence, 0.8);
    }
    if (!v.reasons.some((r) => r.signal === 'known_type_match')) {
      v.reasons.unshift({ signal: 'known_type_match', text_en: `Known scam type "${t.name}". ${why}`, weight: 3 });
      v.signals.push('known_type_match');
    }
  }

  function getReport(id: string): Report {
    const r = store.data.reports[id];
    if (!r) throw new HttpError(404, 'report not found');
    return r;
  }

  /**
   * GET /api/reports/:id (open, the member page polls its own report): the report plus how many shared
   * reports are in its campaign ("4 other members reported this too"), so the member page never needs
   * the analyst-only campaign routes.
   */
  function memberReport(id: string): Report & { campaign_report_count: number } {
    const r = getReport(id);
    const c = r.verdict.campaign_id ? store.data.campaigns[r.verdict.campaign_id] : undefined;
    return { ...r, campaign_report_count: c ? c.report_ids.length : 1 };
  }

  function listAlerts(status?: string): Array<Alert & { campaign?: Campaign; report?: Report }> {
    return Object.values(store.data.alerts)
      .filter((a) => !status || status === 'all' || a.status === status)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((a) => ({ ...a, campaign: store.data.campaigns[a.campaign_id], report: store.data.reports[a.report_id] }));
  }

  function resolveAlerts(campaignId: string): void {
    for (const a of Object.values(store.data.alerts)) if (a.campaign_id === campaignId) a.status = 'resolved';
  }

  function addType(body: NewTypeInput): ScamType {
    if (!body || typeof body.name !== 'string' || !body.name.trim()) throw new HttpError(400, 'name is required');
    if (typeof body.warning_text !== 'string' || !body.warning_text.trim()) throw new HttpError(400, 'warning_text is required');
    const campaign = body.campaign_id ? store.data.campaigns[body.campaign_id] : undefined;
    if (body.campaign_id && !campaign) throw new HttpError(404, 'campaign not found');

    const examples = toList(body.examples);
    if (campaign) {
      for (const id of campaign.report_ids.slice(0, 20)) {
        const r = store.data.reports[id];
        if (r) examples.push(`${r.subject}\n${r.text}`.trim());
      }
    }
    const t: ScamType = {
      id: store.nextId('type'),
      name: body.name.trim(),
      signals: toList(body.signals),
      keywords: toList(body.keywords),
      warning_text: body.warning_text.trim(),
      examples,
      created_at: now().toISOString(),
      source_campaign_id: campaign?.id,
    };
    store.data.types[t.id] = t;

    if (campaign) {
      campaign.type_id = t.id;
      campaign.status = 'certified_scam';
      resolveAlerts(campaign.id);
      for (const id of campaign.report_ids) {
        const r = store.data.reports[id];
        if (!r) continue;
        applyType(r.verdict, t, 'Confirmed by a TCS analyst.');
        r.status = 'confirmed_scam';
      }
    }
    const item: FeedItem = {
      id: store.nextId('feed'),
      created_at: t.created_at,
      kind: 'new_type',
      title: `New scam type: ${t.name}`,
      warning_text: t.warning_text,
      type_id: t.id,
      campaign_id: campaign?.id,
    };
    store.data.feed.unshift(item);
    store.save();
    return t;
  }

  function certifyCampaign(id: string, body: { verdict?: string; warning_text?: string; title?: string }): Campaign {
    const c = store.data.campaigns[id];
    if (!c) throw new HttpError(404, 'campaign not found');
    const v = String(body?.verdict ?? '').toLowerCase();
    if (!['scam', 'safe', 'legit'].includes(v)) throw new HttpError(400, 'verdict must be "scam" or "safe"');
    const isScam = v === 'scam';
    c.status = isScam ? 'certified_scam' : 'certified_safe';
    resolveAlerts(c.id);
    for (const rid of c.report_ids) {
      const r = store.data.reports[rid];
      if (!r) continue;
      r.status = isScam ? 'confirmed_scam' : 'confirmed_safe';
    }
    const t = c.type_id ? store.data.types[c.type_id] : undefined;
    store.data.feed.unshift({
      id: store.nextId('feed'),
      created_at: now().toISOString(),
      kind: isScam ? 'certified_scam' : 'certified_safe',
      // Public feed: the type name or a neutral label, never the campaign label (which is member message text).
      title: body?.title ?? (isScam ? `Confirmed scam: ${t?.name ?? 'a reported message'}` : 'Confirmed safe: a reported message is genuine'),
      warning_text: body?.warning_text ?? t?.warning_text ?? (isScam ? 'TCS confirmed this message is a scam. Do not click links or reply.' : 'TCS checked this message: it is genuine.'),
      type_id: c.type_id,
      campaign_id: c.id,
    });
    store.save();
    return c;
  }

  function feed() {
    // report_count: shared reports in the item's campaign ("reported by n members"), so the open member
    // page does not need the analyst-only campaign routes.
    const items = store.data.feed.slice(0, 50).map((it) => {
      const c = it.campaign_id ? store.data.campaigns[it.campaign_id] : undefined;
      return { ...it, report_count: c ? c.report_ids.length : 0 };
    });
    return { items, counters: counters() };
  }

  function listCampaigns(): Campaign[] {
    return Object.values(store.data.campaigns).sort((a, b) => b.last_seen.localeCompare(a.last_seen));
  }

  function getCampaign(id: string) {
    const c = store.data.campaigns[id];
    if (!c) throw new HttpError(404, 'campaign not found');
    return { ...c, reports: c.report_ids.map((r) => store.data.reports[r]).filter(Boolean) };
  }

  function listReports(): Report[] {
    return Object.values(store.data.reports).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  /**
   * Retention (env RETENTION_DAYS, see server.ts): delete shared reports older than `days` days. Campaigns
   * left without reports are deleted with their alerts; an alert whose report was deleted points to the
   * campaign's newest remaining report. Types (analyst decisions, masked examples) and the feed stay.
   */
  function purgeExpired(days: number): { reports: number; campaigns: number; alerts: number } {
    const removed = { reports: 0, campaigns: 0, alerts: 0 };
    if (!(days > 0)) return removed;
    const cutoff = new Date(now().getTime() - days * 86_400_000).toISOString();
    for (const [id, r] of Object.entries(store.data.reports)) {
      if (r.created_at < cutoff) {
        delete store.data.reports[id];
        removed.reports++;
      }
    }
    if (!removed.reports) return removed;
    for (const [id, c] of Object.entries(store.data.campaigns)) {
      c.report_ids = c.report_ids.filter((rid) => store.data.reports[rid]);
      if (!c.report_ids.length) {
        delete store.data.campaigns[id];
        removed.campaigns++;
      }
    }
    for (const [id, a] of Object.entries(store.data.alerts)) {
      const c = store.data.campaigns[a.campaign_id];
      if (!c) {
        delete store.data.alerts[id];
        removed.alerts++;
      } else if (!store.data.reports[a.report_id]) a.report_id = c.report_ids[c.report_ids.length - 1];
    }
    store.save();
    return removed;
  }

  /** Clear all reports, campaigns, types, alerts and the feed (demo reset; used by POST /api/demo/reset). */
  function reset(): void {
    store.reset();
  }

  return { submitReport, getReport, memberReport, listAlerts, addType, certifyCampaign, feed, counters, listCampaigns, getCampaign, listReports, types, reset, purgeExpired };
}

export type Service = ReturnType<typeof createService>;
