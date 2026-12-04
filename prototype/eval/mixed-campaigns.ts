// Tuning aid (TRAIN only): replays train online and lists campaigns that mix families.
//   node --env-file=<secrets> --env-file=<llm settings> eval/mixed-campaigns.ts
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import { createDefaultCampaignEngine } from '../src/campaigns/index.ts';
import { SemanticIndex } from '../src/engine/llmSemantic.ts';
import { loadMessages, toInput } from './dataset.ts';
import { onlineSetup } from './online.ts';

const setup = onlineSetup(dirname(fileURLToPath(import.meta.url)));
if (!setup) process.exit(2);
const semantic = new SemanticIndex();
const store = new Store();
const svc = createService({ store, engine: { wording: setup.wording, embedder: setup.embedder, semantic }, campaigns: createDefaultCampaignEngine({ semantic }) });
const train = loadMessages()
  .filter((m) => m.split === 'train')
  .sort((a, b) => a.received_at.localeCompare(b.received_at));
const fam = new Map<string, string>();
for (const m of train) {
  const r = await svc.submitReport(toInput(m));
  fam.set(r.id, `${m.family}/${m.language}/${r.verdict.verdict}`);
}
for (const c of Object.values(store.data.campaigns)) {
  const fs = c.report_ids.map((id) => fam.get(id)!);
  if (new Set(fs.map((f) => f.split('/')[0])).size > 1) console.log(c.id, fs.join(', '));
}
