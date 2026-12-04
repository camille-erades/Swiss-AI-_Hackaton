// HTTP routes of the attack simulator and the demo controls.
// Registered in server.ts with one line: `...simulatorRoutes(svc)` in the routes table.
//
//   POST /api/simulate          {mode, family|scenario|prompt|text, variants, languages, interval_ms, phase, legit, seed, wait}
//   GET  /api/simulate/status   plan summary, messages sent so far with verdicts, live counter
//   POST /api/demo/reset        clears the store and the simulator (demo only; off when
//                               NODE_ENV=production unless DEMO_CONTROLS=on; DEMO_CONTROLS=off disables it)
//   DEMO_CONTROLS=off also blocks POST /api/simulate (403) for a public demo.
import type { IncomingMessage } from 'node:http';
import type { Counters, Report, ReportInput } from '../types.ts';
import { createSimulator, SimulatorBusyError } from './index.ts';
import type { Simulator, SimulateRequest } from './index.ts';

export type RouteHandler = (req: IncomingMessage, params: string[], url: URL) => Promise<[number, unknown]>;
export type Route = [string, RegExp, RouteHandler];

/** What the simulator needs from the app service. `reset` is optional (POST /api/demo/reset answers 501 without it). */
export interface SimulatorHost {
  submitReport: (input: ReportInput) => Promise<Report>;
  counters: () => Counters;
  reset?: () => void;
}

async function readJson(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 256 * 1024) return Promise.reject(Object.assign(new Error('body too large'), { status: 413 }));
    chunks.push(c as Buffer);
  }
  const buf = Buffer.concat(chunks);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    return Promise.reject(Object.assign(new Error('invalid JSON'), { status: 400 }));
  }
}

export function demoControlsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = (env.DEMO_CONTROLS ?? '').toLowerCase();
  if (flag === 'off' || flag === '0' || flag === 'false') return false;
  if (flag === 'on' || flag === '1' || flag === 'true') return true;
  return env.NODE_ENV !== 'production';
}

/** True only when DEMO_CONTROLS is explicitly off (public demo): then POST /api/simulate is blocked too. */
export function demoControlsExplicitlyOff(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = (env.DEMO_CONTROLS ?? '').toLowerCase();
  return flag === 'off' || flag === '0' || flag === 'false';
}

export function simulatorRoutes(host: SimulatorHost, opts: { simulator?: Simulator; env?: NodeJS.ProcessEnv } = {}): Route[] {
  const sim = opts.simulator ?? createSimulator({ submit: (i) => host.submitReport(i), counters: () => host.counters() });
  const env = opts.env ?? process.env;

  const wrap = (fn: RouteHandler): RouteHandler => async (req, p, url) => {
    try {
      return await fn(req, p, url);
    } catch (err) {
      const e = err as Error & { status?: number };
      if (err instanceof SimulatorBusyError) return [409, { error: e.message, status: sim.status() }];
      return [e.status ?? 400, { error: e.message }];
    }
  };

  return [
    [
      'POST',
      /^\/api\/simulate$/,
      wrap(async (req) => {
        if (demoControlsExplicitlyOff(env)) return [403, { error: 'the attack simulator is disabled on this server (DEMO_CONTROLS=off)' }];
        const body = (await readJson(req)) as SimulateRequest;
        const status = await sim.simulate(body ?? {});
        return [status.running ? 202 : 200, status];
      }),
    ],
    ['GET', /^\/api\/simulate\/status$/, wrap(async () => [200, sim.status()])],
    [
      'POST',
      /^\/api\/demo\/reset$/,
      wrap(async () => {
        if (!demoControlsEnabled(env)) return [403, { error: 'demo reset is disabled (NODE_ENV=production or DEMO_CONTROLS=off)' }];
        if (!host.reset) return [501, { error: 'this server cannot reset its store' }];
        sim.reset();
        host.reset();
        return [200, { ok: true, counters: host.counters() }];
      }),
    ],
  ];
}
