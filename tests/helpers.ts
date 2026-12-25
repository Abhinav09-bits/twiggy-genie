import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import type { Llm } from '../server/agent/llm.ts';
import { mockLlm } from '../server/agent/mock.ts';

export async function startApp(llm: Llm = mockLlm()) {
  const db = await openDb({ url: process.env.TEST_DATABASE_URL ?? '', dir: '' });
  const server = createApp(db, { llm }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const token = async (profile: object) => {
    const res = await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(profile) });
    return ((await res.json()) as any).token as string;
  };
  const connect = async (t: string) => {
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${t}` } } }));
    await client.listTools(); // lets the client validate structuredContent against each output schema
    return async (name: string, args: object = {}): Promise<any> => {
      const r: any = await client.callTool({ name, arguments: args as any });
      try { return r.isError ? JSON.parse(r.content[0].text) : r.structuredContent; } catch { return { error: 'BAD_ARGUMENTS', message: r.content[0].text }; }
    };
  };
  const chat = async (t: string, message: string) => {
    const res = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: JSON.stringify({ message }) });
    const events = (await res.text()).split('\n\n').filter((x) => x.startsWith('data: ')).map((x) => JSON.parse(x.slice(6)));
    return { events, text: events.filter((e) => e.type === 'text').map((e) => e.delta).join(''), tools: events.filter((e) => e.type === 'tool_end').map((e) => e.trace) };
  };
  return { db, base, token, connect, chat, stop: async () => { server.closeAllConnections(); server.close(); await db.close(); } };
}
