import type { Content, Part } from '@google/genai';
import { config } from '../config.ts';
import { AppError } from '../errors.ts';
import { simplifySchema, sleep, stallGuard, type Llm } from './llm.ts';

/** Marks tool calls made by Groq in a chat history that is otherwise stored in Gemini's format. */
export const FOREIGN = 'groq:';

export function toMessages(system: string, contents: Content[]): any[] {
  const out: any[] = [{ role: 'system', content: system }];
  contents.forEach((c, i) => {
    const parts = c.parts ?? [];
    const text = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('');
    const calls = parts.filter((p) => p.functionCall);
    const results = parts.filter((p) => p.functionResponse);
    // Gemini may leave ids out. A result always follows its call, in the same order, so position is enough.
    if (calls.length) out.push({ role: 'assistant', content: text || null, tool_calls: calls.map((p, j) => ({ id: p.functionCall!.id ?? `c${i}_${j}`, type: 'function', function: { name: p.functionCall!.name, arguments: JSON.stringify(p.functionCall!.args ?? {}) } })) });
    else if (results.length) results.forEach((p, j) => out.push({ role: 'tool', tool_call_id: p.functionResponse!.id ?? `c${i - 1}_${j}`, content: JSON.stringify(p.functionResponse!.response) }));
    else if (text) out.push({ role: c.role === 'model' ? 'assistant' : 'user', content: text });
  });
  return out;
}

export function groq(): Llm {
  if (!config.groqKey) throw new AppError('NO_MODEL_KEY', 'Set GROQ_API_KEY and restart the server.', 503);
  const url = `${process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1'}/chat/completions`;
  return {
    name: config.groqModel,
    async generate({ system, contents, tools, onText, mustUse, signal }) {
      const body = JSON.stringify({
        model: config.groqModel, stream: true, stream_options: { include_usage: true }, messages: toMessages(system, contents),
        ...(config.groqModel.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
        ...(tools.length && mustUse ? { tool_choice: 'required' } : {}),
        ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: simplifySchema(t.schema) } })) } : {}),
      });
      for (let attempt = 0; ; attempt++) {
        let status = 0, shown = false;
        const guard = stallGuard(signal);
        try {
          const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${config.groqKey}` }, body, signal: guard.signal });
          status = res.status;
          if (!res.ok || !res.body) throw new Error((await res.text()).slice(0, 300));
          let text = '', buffer = '', inputTokens = 0, outputTokens = 0;
          const calls: { id: string; name: string; args: string }[] = [];
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            guard.alive();
            buffer += value;
            const lines = buffer.split('\n');
            buffer = lines.pop()!;
            for (const line of lines) {
              if (!line.startsWith('data: ') || line.includes('[DONE]')) continue;
              const chunk = JSON.parse(line.slice(6));
              if (chunk.error) throw new Error(chunk.error.message);
              const usage = chunk.usage ?? chunk.x_groq?.usage;
              if (usage) { inputTokens = usage.prompt_tokens; outputTokens = usage.completion_tokens; }
              const delta = chunk.choices?.[0]?.delta;
              if (delta?.content) { text += delta.content; shown = true; onText(delta.content); }
              for (const t of delta?.tool_calls ?? []) {
                const call = (calls[t.index ?? 0] ??= { id: '', name: '', args: '' });
                if (t.id) call.id = t.id;
                if (t.function?.name) call.name = t.function.name;
                call.args += t.function?.arguments ?? '';
              }
            }
          }
          const parts: Part[] = text ? [{ text }] : [];
          for (const c of calls.filter(Boolean)) parts.push({ functionCall: { id: FOREIGN + c.id, name: c.name, args: JSON.parse(c.args || '{}') } });
          return { parts, inputTokens, outputTokens };
        } catch (e: any) {
          // 400 here is usually a malformed tool call from the model, which a retry fixes.
          const retry = !signal?.aborted && !shown && attempt < 3 && (guard.stalled() || status === 200 || status === 400 || status === 429 || status >= 500);
          if (!retry) {
            console.error('Groq call failed:', status, e?.message);
            throw new AppError(status === 429 ? 'MODEL_BUSY' : 'MODEL_FAILED', status === 429 ? 'Genie is busy right now. Wait a minute and try again.' : 'Genie could not reach its model. Try again.', 503);
          }
          await sleep(status === 429 ? 4000 * 2 ** attempt : 300);
        } finally {
          guard.stop();
        }
      }
    },
  };
}
