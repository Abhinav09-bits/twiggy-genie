import { GoogleGenAI, type Content, type Part } from '@google/genai';
import { config } from '../config.ts';
import { AppError } from '../errors.ts';
import { FOREIGN, groq } from './groq.ts';
import { mockLlm } from './mock.ts';

export interface ToolSpec { name: string; description: string; schema: Record<string, unknown> }
export interface LlmRequest { system: string; contents: Content[]; tools: ToolSpec[]; onText(delta: string): void; signal?: AbortSignal; quick?: boolean }
export interface LlmResult { parts: Part[]; inputTokens: number; outputTokens: number }
export interface Llm { name: string; generate(req: LlmRequest): Promise<LlmResult> }

const KEEP = new Set(['type', 'properties', 'required', 'description', 'enum', 'items', 'minimum', 'maximum', 'anyOf']);
/** Gemini accepts a subset of JSON Schema, so drop the keywords it may reject. The MCP server still validates in full. */
export function simplifySchema(node: any): any {
  if (Array.isArray(node)) return node.map(simplifySchema);
  if (!node || typeof node !== 'object') return node;
  const out: any = {};
  for (const [k, v] of Object.entries(node)) {
    if (!KEEP.has(k)) continue;
    if (k === 'properties') out[k] = Object.fromEntries(Object.entries(v as object).map(([name, s]) => [name, simplifySchema(s)]));
    else out[k] = k === 'enum' || k === 'required' ? v : simplifySchema(v);
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Gemini 3 rejects tool calls it did not sign, so leave out steps that Groq made earlier in the chat. */
export function withoutForeignCalls(contents: Content[]): Content[] {
  return contents.flatMap((c) => {
    const parts = (c.parts ?? []).filter((p) => !(p.functionCall?.id ?? p.functionResponse?.id ?? '').startsWith(FOREIGN));
    return parts.length ? [{ ...c, parts }] : [];
  });
}

/** Gemini when it has a key, Groq as the backup when Gemini is busy or out of quota. */
export function pickLlm(): Llm {
  if (config.llm === 'mock') return mockLlm();
  if (config.llm === 'groq' || (!config.llm && !config.geminiKey && config.groqKey)) return groq();
  const main = gemini();
  if (!config.groqKey || config.llm === 'gemini') return main;
  const backup = groq();
  let backupUntil = 0;
  const both: Llm = {
    name: main.name,
    async generate(req) {
      if (Date.now() >= backupUntil) {
        let shown = false;
        try {
          both.name = main.name;
          return await main.generate({ ...req, quick: true, onText: (d) => { shown = true; req.onText(d); } });
        } catch (e) {
          if (shown || req.signal?.aborted) throw e;
          backupUntil = Date.now() + 5 * 60_000; // stay on one model for a while, rather than flip mid-order
        }
      }
      both.name = backup.name;
      return backup.generate(req);
    },
  };
  return both;
}

export function gemini(): Llm {
  if (!config.geminiKey) throw new AppError('NO_MODEL_KEY', 'Genie needs a model key. Set GEMINI_API_KEY or GROQ_API_KEY and restart the server.', 503);
  const ai = new GoogleGenAI({ apiKey: config.geminiKey });
  const model = config.geminiModel;
  return {
    name: model,
    async generate({ system, contents, tools, onText, signal, quick }) {
      for (let attempt = 0; ; attempt++) {
        let shown = false;
        try {
          const stream = await ai.models.generateContentStream({
            model, contents: withoutForeignCalls(contents),
            config: {
              systemInstruction: system,
              abortSignal: signal,
              ...(model.startsWith('gemini-3') ? { thinkingConfig: { thinkingLevel: 'LOW' as any } } : {}),
              ...(tools.length ? { tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: simplifySchema(t.schema) })) }] } : {}),
            },
          });
          const parts: Part[] = [];
          let inputTokens = 0, outputTokens = 0;
          for await (const chunk of stream) {
            const u = chunk.usageMetadata;
            if (u) { inputTokens = u.promptTokenCount ?? inputTokens; outputTokens = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0); }
            for (const p of chunk.candidates?.[0]?.content?.parts ?? []) {
              if (p.text && !p.thought) { shown = true; onText(p.text); }
              const last = parts.at(-1);
              // Join streamed text, but leave signed parts exactly as received: Gemini 3 checks them on replay.
              if (last?.text !== undefined && p.text !== undefined && !last.thoughtSignature && !p.thoughtSignature && !!last.thought === !!p.thought) last.text += p.text;
              else parts.push({ ...p });
            }
          }
          return { parts, inputTokens, outputTokens };
        } catch (e: any) {
          const busy = [429, 500, 503].includes(e?.status);
          if (signal?.aborted || shown || !busy || attempt >= (quick ? 0 : 3)) {
            console.error('Gemini call failed:', e?.status, e?.message);
            throw new AppError('MODEL_FAILED', busy ? 'Genie is busy right now. Wait a minute and try again.' : 'Genie could not reach its model. Try again.', 503);
          }
          await sleep(2000 * 2 ** attempt + Math.random() * 500);
        }
      }
    },
  };
}
