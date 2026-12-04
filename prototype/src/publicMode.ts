// Protections for hosting the prototype publicly. All OFF unless set in the environment, so a
// local run behaves exactly as before.
//
//   ANALYST_PASSWORD=<secret>   the analyst console (/analyst.html), the demo control and dev pages, the
//                               analyst / operator writes (POST /api/types, POST /api/campaigns/:id/certify,
//                               POST /api/simulate, POST /api/demo/reset) and the read routes that list
//                               members' messages (GET /api/reports, /api/alerts, /api/campaigns[/…],
//                               /api/types, /api/simulate/status) need HTTP Basic auth with this password
//                               (any user name). Member pages and endpoints stay open: POST /api/reports,
//                               GET /api/reports/:id (random id), /api/feed, /api/stats, /api/health.
//                               The password is never logged or returned.
//   RATE_LIMIT_PER_MIN=<n>      at most n POST /api/reports per client IP per minute (429 after that).
//   RATE_LIMIT_PROXY_HOPS=<n>   how many trusted proxies sit in front of the app (default 1). The
//                               client IP is the n-th X-Forwarded-For entry from the right, so a
//                               client cannot dodge the limit by sending its own X-Forwarded-For.
//   DEMO_CONTROLS=off           (see simulator/routes.ts) also blocks POST /api/simulate.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export interface Blocked {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
  /** Send `body` as an HTML page instead of JSON. */
  html?: boolean;
}

const ANALYST_PAGES = new Set(['/analyst.html', '/demo-control.html', '/dev.html']);
/**
 * Read routes that list or show members' shared messages (text, senders, type examples). With a
 * password set they need it too. GET /api/reports/:id stays open: the member page polls its own
 * report, and shared report ids are random (not guessable).
 */
const ANALYST_READS: RegExp[] = [
  /^\/api\/reports\/?$/,
  /^\/api\/alerts\/?$/,
  /^\/api\/campaigns(\/.*)?$/,
  /^\/api\/types\/?$/,
  /^\/api\/simulate\/status\/?$/,
];
const ANALYST_WRITES: RegExp[] = [
  /^\/api\/types$/,
  /^\/api\/campaigns\/[^/]+\/certify$/,
  /^\/api\/simulate$/,
  /^\/api\/demo\/reset$/,
];
const REALM = 'TCS analyst console';

const LOGIN_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>TCS Analyst console - sign in</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#1d2433}
h1{font-size:1.4rem}a{color:#0b57d0}</style></head>
<body><h1>TCS Analyst console</h1>
<p>This page is for TCS analysts. Reload it and enter the analyst password (any user name).</p>
<p>Members: please use the <a href="/member.html">member page</a>.</p></body></html>
`;

function digest(s: string): Buffer {
  return createHash('sha256').update(s, 'utf8').digest();
}

/** Constant-time check of an `Authorization: Basic ...` header against the password (user name ignored). */
export function basicAuthMatches(header: string | undefined, password: string): boolean {
  if (!header) return false;
  const m = header.match(/^Basic\s+([A-Za-z0-9+/=]+)\s*$/i);
  if (!m) return false;
  const decoded = Buffer.from(m[1], 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) return false;
  return timingSafeEqual(digest(decoded.slice(colon + 1)), digest(password));
}

/** Client IP: the `hops`-th X-Forwarded-For entry from the right (the one our trusted proxy saw), else the socket address. */
export function clientIp(req: IncomingMessage, hops = 1): string {
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff) ? xff.join(',') : xff;
  if (raw && hops > 0) {
    const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length) return parts[Math.max(0, parts.length - hops)];
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

export interface RateLimiter {
  /** Counts one request; returns 0 when allowed, else the seconds until the next one is allowed. */
  hit(key: string, now?: number): number;
}

/** Sliding window of 60 s per key, in memory. Old entries are dropped as they expire. */
export function createRateLimiter(perMin: number, windowMs = 60_000): RateLimiter {
  const hits = new Map<string, number[]>();
  let lastSweep = 0;
  return {
    hit(key, now = Date.now()) {
      if (now - lastSweep > windowMs) {
        for (const [k, ts] of hits) if (!ts.length || now - ts[ts.length - 1] >= windowMs) hits.delete(k);
        lastSweep = now;
      }
      const ts = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (ts.length >= perMin) {
        hits.set(key, ts);
        return Math.max(1, Math.ceil((ts[0] + windowMs - now) / 1000));
      }
      ts.push(now);
      hits.set(key, ts);
      return 0;
    },
  };
}

export interface PublicGuard {
  /** Returns a response to send instead of handling the request, or undefined to go on. */
  check(req: IncomingMessage, pathname: string): Blocked | undefined;
  /** For /api/health: which protections are on (no secrets). */
  summary(): { analyst_password: boolean; rate_limit_per_min: number | null };
}

export function createPublicGuard(env: NodeJS.ProcessEnv = process.env): PublicGuard {
  const password = env.ANALYST_PASSWORD ? String(env.ANALYST_PASSWORD) : '';
  const perMin = Math.floor(Number(env.RATE_LIMIT_PER_MIN ?? ''));
  const limit = Number.isFinite(perMin) && perMin > 0 ? perMin : 0;
  const hopsRaw = Math.floor(Number(env.RATE_LIMIT_PROXY_HOPS ?? '1'));
  const hops = Number.isFinite(hopsRaw) && hopsRaw >= 0 ? hopsRaw : 1;
  const limiter = limit ? createRateLimiter(limit) : undefined;
  let loggedXff = false;

  return {
    summary: () => ({ analyst_password: Boolean(password), rate_limit_per_min: limit || null }),
    check(req, pathname) {
      const method = req.method ?? 'GET';
      if (password) {
        const page = (method === 'GET' || method === 'HEAD') && ANALYST_PAGES.has(pathname);
        const write = method === 'POST' && ANALYST_WRITES.some((re) => re.test(pathname));
        const read = (method === 'GET' || method === 'HEAD') && ANALYST_READS.some((re) => re.test(pathname));
        if ((page || write || read) &&!basicAuthMatches(req.headers.authorization, password)) {
          if (page) {
            return { status: 401, html: true, body: LOGIN_PAGE, headers: { 'www-authenticate': `Basic realm="${REALM}", charset="UTF-8"` } };
          }
          return { status: 401, body: { error: 'analyst password required (reload the analyst console and sign in)' } };
        }
      }
      if (limiter && method === 'POST' && pathname === '/api/reports') {
        if (!loggedXff) {
          // Once, to check the proxy setup. Never the addresses themselves.
          const xff = req.headers['x-forwarded-for'];
          const n = xff ? String(xff).split(',').filter((s) => s.trim()).length : 0;
          console.log(`[rate-limit] ${limit}/min per client; X-Forwarded-For entries on first report: ${n}; trusted proxy hops: ${hops}`);
          loggedXff = true;
        }
        const wait = limiter.hit(clientIp(req, hops));
        if (wait) {
          return {
            status: 429,
            headers: { 'retry-after': String(wait) },
            body: { error: `Too many checks from your connection in the last minute. Please wait ${wait} s and try again.`, retry_after_s: wait },
          };
        }
      }
      return undefined;
    },
  };
}
