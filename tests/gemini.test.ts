import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { config } from '../server/config.ts';
import { groq, toMessages } from '../server/agent/groq.ts';
import { gemini, simplifySchema, withoutForeignCalls } from '../server/agent/llm.ts';

const seen: any[] = [];
let calls = 0;
const fake = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c)).on('end', () => {
    seen.push({ url: req.url, body: JSON.parse(body) });
    if (++calls === 1) { res.writeHead(503, { 'content-type': 'application/json' }).end('{"error":{"code":503,"message":"busy","status":"UNAVAILABLE"}}'); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (parts: any[], usageMetadata = {}) => res.write(`data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts } }], usageMetadata })}\r\n\r\n`);
    send([{ text: 'Look' }]); send([{ text: 'ing.' }]);
    send([{ functionCall: { id: 'c1', name: 'view_cart', args: {} }, thoughtSignature: 'c2ln' }], { promptTokenCount: 50, candidatesTokenCount: 7, thoughtsTokenCount: 3 });
    res.end();
  });
});
beforeAll(async () => {
  await new Promise<void>((r) => fake.listen(0, r));
  process.env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  config.geminiKey = 'test';
});
afterAll(() => { fake.close(); delete process.env.GOOGLE_GEMINI_BASE_URL; });

it('retries when busy, streams text and keeps the thought signature for replay', async () => {
  let text = '';
  const out = await gemini().generate({
    system: 'sys', contents: [{ role: 'user', parts: [{ text: 'hi' }] }], onText: (d) => (text += d),
    tools: [{ name: 'view_cart', description: 'd', schema: { $schema: 'x', type: 'object', properties: { title: { type: 'number', exclusiveMinimum: 0 } }, additionalProperties: false } }],
  });
  expect(calls).toBe(2);
  expect(text).toBe('Looking.');
  expect(out.parts).toEqual([{ text: 'Looking.' }, { functionCall: { id: 'c1', name: 'view_cart', args: {} }, thoughtSignature: 'c2ln' }]);
  expect(out).toMatchObject({ inputTokens: 50, outputTokens: 10 });
  expect(seen[1].url).toContain('streamGenerateContent');
  expect(JSON.stringify(seen[1].body.tools)).toContain('"parametersJsonSchema":{"type":"object","properties":{"title":{"type":"number"}}}');
});
it('drops only schema keywords, never property names', () => {
  expect(simplifySchema({ type: 'object', title: 'x', properties: { title: { type: 'string', maxLength: 3 } } })).toEqual({ type: 'object', properties: { title: { type: 'string' } } });
});

it('reads a Groq stream and can hand the chat back to Gemini', async () => {
  let asked: any;
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c)).on('end', () => {
      asked = JSON.parse(body);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (o: object) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      send({ choices: [{ delta: { content: 'Ek ' } }] }); send({ choices: [{ delta: { content: 'minute.' } }] });
      send({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'x1', function: { name: 'update_cart', arguments: '{"dish_id":' } }] } }] });
      send({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"D0001","quantity":2}' } }] } }] });
      send({ choices: [], usage: { prompt_tokens: 40, completion_tokens: 9 } });
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  config.groqKey = 'test';
  let text = '';
  const history = [{ role: 'user', parts: [{ text: 'dosa' }] }, { role: 'model', parts: [{ functionCall: { name: 'view_cart', args: {} } }] }, { role: 'user', parts: [{ functionResponse: { name: 'view_cart', response: { items: [] } } }] }];
  const out = await groq().generate({ system: 's', contents: history, tools: [], onText: (d) => (text += d) });
  server.close();
  expect(text).toBe('Ek minute.');
  expect(asked.messages[2].tool_calls[0].id).toBe(asked.messages[3].tool_call_id);
  expect(out).toMatchObject({ inputTokens: 40, outputTokens: 9 });
  expect(out.parts[1]!.functionCall).toEqual({ id: 'groq:x1', name: 'update_cart', args: { dish_id: 'D0001', quantity: 2 } });
  const mixed = [...history, { role: 'model', parts: out.parts }, { role: 'user', parts: [{ functionResponse: { id: 'groq:x1', name: 'update_cart', response: {} } }] }];
  expect(withoutForeignCalls(mixed)).toEqual([...history, { role: 'model', parts: [{ text: 'Ek minute.' }] }]);
  expect(toMessages('s', mixed).at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'groq:x1' });
});

it('gives up on a stalled call, obeys the wait Google asks for, and stops at the daily limit', async () => {
  const replies: ('hang' | 'minute' | 'day' | 'ok')[] = ['hang', 'minute', 'ok', 'minute', 'day'];
  let served = 0;
  const server = createServer((req, res) => {
    req.resume();
    const kind = replies[served++]!;
    if (kind === 'hang') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.flushHeaders(); return; }
    if (kind === 'ok') { res.writeHead(200, { 'content-type': 'text/event-stream' }).end('data: {"candidates":[{"content":{"role":"model","parts":[{"text":"hi"}]}}]}\r\n\r\n'); return; }
    const message = kind === 'day' ? 'Quota exceeded, quotaId: GenerateRequestsPerDayPerProjectPerModel-FreeTier' : 'Limit reached. Please retry in 0.2s.';
    res.writeHead(429, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { code: 429, message, status: 'RESOURCE_EXHAUSTED' } }));
  });
  await new Promise<void>((r) => server.listen(0, r));
  const before = process.env.GOOGLE_GEMINI_BASE_URL;
  process.env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const keep = [config.modelStallMs, config.modelMaxWaitMs] as const;
  config.modelStallMs = 300;
  const ask = () => gemini().generate({ system: 's', contents: [{ role: 'user', parts: [{ text: 'hi' }] }], tools: [], onText: () => {} });
  const out = await ask();
  expect(out.parts).toEqual([{ text: 'hi' }]);
  expect(out.waitedMs).toBeGreaterThanOrEqual(700);
  config.modelMaxWaitMs = 100;
  await expect(ask()).rejects.toMatchObject({ code: 'MODEL_BUSY' });
  await expect(ask()).rejects.toMatchObject({ code: 'MODEL_QUOTA' });
  [config.modelStallMs, config.modelMaxWaitMs] = keep;
  process.env.GOOGLE_GEMINI_BASE_URL = before;
  server.closeAllConnections(); server.close();
});
