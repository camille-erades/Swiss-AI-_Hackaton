// HTTP server: static files from prototype/public/ + JSON API. node:http only, no framework.
//
// Run: node src/server.ts   (PORT, STORE_FILE, LLM_* from env or prototype/.env)
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, posix, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.ts';
import { createService, HttpError } from './service.ts';
import type { Service, ServiceDeps } from './service.ts';
import type { ReportInput } from './types.ts';
import { parseMultipart } from './multipart.ts';
import { llmMode } from './engine/llm.ts';
import { simulatorRoutes } from './simulator/routes.ts';
import { ocrMode } from './engine/ocr.ts';
import { analystRoutes } from './analyst/routes.ts';
import { createPublicGuard } from './publicMode.ts';
import type { Blocked } from './publicMode.ts';
import { demoControlsEnabled } from './simulator/routes.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PROTOTYPE_DIR = resolve(HERE, '..');
const PUBLIC_DIR = join(PROTOTYPE_DIR, 'public');
const MAX_BODY = 12 * 1024 * 1024;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
};

function send(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body, null, 2);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(data);
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'body too large (max 12 MB)');
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage): Promise<any> {
  const buf = await readBody(req);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid JSON');
  }
}

/** POST /api/reports accepts JSON, or multipart/form-data with a `screenshot` file field. */
async function readReportInput(req: IncomingMessage): Promise<ReportInput> {
  const ct = req.headers['content-type'] ?? '';
  if (ct.startsWith('multipart/form-data')) {
    const boundary = ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!boundary) throw new HttpError(400, 'multipart boundary missing');
    const parts = parseMultipart(await readBody(req), boundary[1] ?? boundary[2]);
    const input: ReportInput = {};
    const fields: Record<string, string> = {};
    for (const p of parts) {
      if (p.filename !== undefined) {
        if (p.name === 'screenshot' || p.name === 'image' || p.name === 'file') {
          input.screenshot = { filename: p.filename, mime: p.contentType, size_bytes: p.data.length, data_base64: p.data.toString('base64') };
        }
      } else fields[p.name] = p.data.toString('utf8');
    }
    if (fields.channel) input.channel = fields.channel as ReportInput['channel'];
    if (fields.text) input.text = fields.text;
    if (fields.raw_email) input.raw_email = fields.raw_email;
    if (fields.subject) input.subject = fields.subject;
    if (fields.share_with_tcs) input.share_with_tcs = ['1', 'true', 'on', 'yes'].includes(fields.share_with_tcs.toLowerCase());
    if (fields.sender) {
      try {
        input.sender = JSON.parse(fields.sender);
      } catch {
        input.sender = { handle_or_number: fields.sender };
      }
    }
    if (fields.links) input.links = fields.links.split(/\s+/).filter(Boolean);
    return input;
  }
  if (ct.startsWith('image/')) {
    const data = await readBody(req);
    return { screenshot: { mime: ct, size_bytes: data.length, data_base64: data.toString('base64') } };
  }
  return readJson(req);
}

async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  // "/" opens the member page (the dev page stays at /dev.html, behind the analyst password in public mode).
  if (rel === '/index.html' && !existsSync(join(PUBLIC_DIR, 'index.html'))) rel = '/member.html';
  const file = normalize(join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'forbidden' });
  try {
    const st = await stat(file);
    if (st.isDirectory()) return serveStatic(req, res, `${pathname}/`);
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream' });
    res.end(await readFile(file));
  } catch {
    send(res, 404, { error: 'not found' });
  }
}

type Handler = (req: IncomingMessage, params: string[], url: URL) => Promise<[number, unknown]>;

function sendBlocked(res: ServerResponse, b: Blocked): void {
  for (const [k, v] of Object.entries(b.headers ?? {})) res.setHeader(k, v);
  if (!b.html) return send(res, b.status, b.body);
  res.writeHead(b.status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(String(b.body));
}

/** `opts.env` (default process.env) sets the optional public-hosting protections, see publicMode.ts. */
export function createApp(svc: Service, opts: { env?: NodeJS.ProcessEnv } = {}): Server {
  const env = opts.env ?? process.env;
  const guard = createPublicGuard(env);
  const routes: Array<[string, RegExp, Handler]> = [
    ['GET', /^\/api\/health$/, async () => [200, { ok: true, llm: llmMode(), ocr: ocrMode(), demo_controls: demoControlsEnabled(env), ...guard.summary() }]],
    ['POST', /^\/api\/reports$/, async (req) => [201, await svc.submitReport(await readReportInput(req))]],
    ['GET', /^\/api\/reports$/, async () => [200, svc.listReports()]],
    ['GET', /^\/api\/reports\/([^/]+)$/, async (_q, p) => [200, svc.memberReport(p[0])]],
    ['GET', /^\/api\/alerts$/, async (_q, _p, url) => [200, svc.listAlerts(url.searchParams.get('status') ?? 'open')]],
    ['GET', /^\/api\/types$/, async () => [200, svc.types()]],
    ['POST', /^\/api\/types$/, async (req) => [201, svc.addType(await readJson(req))]],
    ['GET', /^\/api\/campaigns$/, async () => [200, svc.listCampaigns()]],
    ['GET', /^\/api\/campaigns\/([^/]+)$/, async (_q, p) => [200, svc.getCampaign(p[0])]],
    ['POST', /^\/api\/campaigns\/([^/]+)\/certify$/, async (req, p) => [200, svc.certifyCampaign(p[0], await readJson(req))]],
    ['GET', /^\/api\/feed$/, async () => [200, svc.feed()]],
    ['GET', /^\/api\/stats$/, async () => [200, svc.counters()]],
    // Attack simulator + demo reset (workstream F): POST /api/simulate, GET /api/simulate/status, POST /api/demo/reset
    ...simulatorRoutes(svc, { env }),
    // Analyst console helpers (read-only): GET /api/signals, GET /api/campaigns/:id/insight
    ...analystRoutes(svc),
  ];

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) {
        if (req.method === 'OPTIONS') {
          res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST' });
          return res.end();
        }
        const blocked = guard.check(req, url.pathname);
        if (blocked) return sendBlocked(res, blocked);
        for (const [method, re, handler] of routes) {
          const m = url.pathname.match(re);
          if (m && req.method === method) {
            const [status, body] = await handler(req, m.slice(1), url);
            res.setHeader('access-control-allow-origin', '*');
            return send(res, status, body);
          }
        }
        return send(res, 404, { error: 'unknown API route' });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
      // A URL path, not a file path: posix rules on every OS. On Windows normalize() turns "/dev.html" into
      // "\dev.html", which the analyst-page check never matched; backslashes count as "/" for the same reason.
      const pagePath = posix.normalize(decodeURIComponent(url.pathname).replace(/\\/g, '/')).toLowerCase();
      const blockedPage = guard.check(req, pagePath);
      if (blockedPage) return sendBlocked(res, blockedPage);
      return serveStatic(req, res, url.pathname);
    } catch (err) {
      if (err instanceof HttpError) return send(res, err.status, { error: err.message });
      console.error('[server]', err);
      return send(res, 500, { error: 'internal error' });
    }
  });
}

export const DEFAULT_RETENTION_DAYS = 30;

export function startServer(deps?: Partial<ServiceDeps>, port = Number(process.env.PORT ?? 3000)): Server {
  const store = deps?.store ?? new Store(process.env.STORE_FILE ?? join(PROTOTYPE_DIR, 'var', 'store.json'));
  const svc = createService({ ...deps, store });
  const server = createApp(svc);
  // Retention: shared reports older than RETENTION_DAYS (default 30; 0 = keep forever) are deleted at
  // start and every hour.
  const days = Number(process.env.RETENTION_DAYS ?? DEFAULT_RETENTION_DAYS);
  if (days > 0) {
    const purge = () => {
      const n = svc.purgeExpired(days);
      if (n.reports) console.log(`[retention] deleted ${n.reports} reports older than ${days} days (${n.campaigns} campaigns, ${n.alerts} alerts)`);
    };
    purge();
    setInterval(purge, 3_600_000).unref();
  }
  server.listen(port, () => console.log(`TCS scam check running on http://localhost:${port}  (dev page: /dev.html)`));
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Env files: `node --env-file=a --env-file=b src/server.ts` (Node loads them), or
  // `npm start -- --env-file=a --env-file=b` (loaded here), plus prototype/.env if present.
  // Values already set are not overwritten. File contents are never logged.
  for (const arg of process.argv.slice(2)) {
    const m = arg.match(/^--env-file=(.+)$/);
    if (!m) continue;
    if (existsSync(m[1])) process.loadEnvFile(m[1]);
    else console.warn('[env] env file not found (ignored)');
  }
  const envFile = join(PROTOTYPE_DIR, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  startServer();
  console.log(`LLM wording check: ${llmMode()}`);
  console.log(`Screenshot reading (OCR): ${ocrMode()}`);
}
