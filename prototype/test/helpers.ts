// Test helpers: start the app on a random port with an in-memory store. No network beyond localhost.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import { createApp } from '../src/server.ts';

export async function startTestServer(): Promise<{ base: string; server: Server; close: () => Promise<void> }> {
  const svc = createService({ store: new Store(), engine: { useLlm: false } });
  const server = createApp(svc);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    server,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

export async function api(base: string, method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}
