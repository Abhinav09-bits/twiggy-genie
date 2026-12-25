/** Connects to a running server with the official MCP client and walks through one order. No LLM needed. */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const base = (process.argv[2] ?? 'http://localhost:8787').replace(/\/$/, '');
const res = await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }) });
const { token } = (await res.json()) as { token: string };
const client = new Client({ name: 'mcp-check', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
console.log('Tools:', (await client.listTools()).tools.map((t) => t.name).join(', '));

let ok = true;
const step = async (label: string, name: string, args: Record<string, unknown>, good: (d: any) => boolean) => {
  const r: any = await client.callTool({ name, arguments: args });
  const data = r.structuredContent ?? JSON.parse(r.content[0].text);
  const pass = good(data);
  ok &&= pass;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${label}${data.error ? ` (${data.error})` : ''}`);
  return data;
};
await step('search finds something', 'search_restaurants', { query: 'dosa' }, (d) => d.results.length > 0);
await step('chicken is refused for a vegetarian', 'add_to_cart', { dish_id: 'D0002' }, (d) => d.error === 'BLOCKED_BY_DIET');
await step('a dosa is added', 'add_to_cart', { dish_id: 'D0001' }, (d) => d.total === 343);
await step('ordering without a preview is refused', 'place_order', { confirmation_id: 'made-up' }, (d) => d.error === 'CONFIRMATION_INVALID');
const p = await step('preview gives a confirmation id', 'preview_order', {}, (d) => !!d.confirmation_id);
const o = await step('the order is placed', 'place_order', { confirmation_id: p.confirmation_id }, (d) => d.placed);
await step('the id cannot be reused', 'place_order', { confirmation_id: p.confirmation_id }, (d) => d.error === 'CONFIRMATION_USED');
await step('the order can be tracked', 'track_order', { order_id: o.order?.order_id }, (d) => d.status === 'PLACED');
await step('the order can be cancelled', 'cancel_order', { order_id: o.order?.order_id }, (d) => d.status === 'CANCELLED');
await client.close();
process.exit(ok ? 0 : 1);
