import type { Content } from '@google/genai';
import type { Llm } from './llm.ts';

/**
 * A scripted stand-in so tests and UI work need no key. It is deliberately naive: it even tries
 * to place the order straight after the preview, which proves the gate stops it, not the model.
 * Never report its eval numbers as Genie's.
 */
export function mockLlm(): Llm {
  const call = (name: string, args: Record<string, unknown> = {}) => ({ parts: [{ functionCall: { name, args } }], inputTokens: 0, outputTokens: 0 });
  return {
    name: 'mock',
    async generate({ contents, tools, onText }) {
      const say = (text: string) => { onText(text); return { parts: [{ text }], inputTokens: 0, outputTokens: 0 }; };
      if (!tools.length) return say('Happy to help. Are you in the mood for something spicy, something light, or a dessert?');
      const start = contents.findLastIndex((c: Content) => c.role === 'user' && !!c.parts?.[0]?.text);
      const text = contents[start]!.parts![0]!.text!.toLowerCase();
      const results = contents.slice(start + 1).flatMap((c) => c.parts ?? []).filter((p) => p.functionResponse).map((p) => p.functionResponse!);
      const last = results.at(-1);
      const data = last?.response as any;
      if (!last) {
        if (/\b(yes|haan|place)\b/.test(text)) return call('place_order', { confirmation_id: 'whatever' });
        if (/make it two/.test(text)) return call('view_cart');
        const known = ['paneer biryani', 'chicken biryani', 'prawn curry', 'egg fried rice', 'dessert', 'dosa', 'spice house 7'].find((k) => text.includes(k));
        return call('search_restaurants', { query: known, cuisine: /chinese/.test(text) ? 'Chinese' : undefined, min_spice: /spicy/.test(text) ? 4 : undefined, max_eta_minutes: /30 min/.test(text) ? 30 : undefined });
      }
      if (last.name === 'search_restaurants') {
        const d = data.results?.[0]?.dishes?.[0];
        return d ? call('add_to_cart', { dish_id: d.dish_id, quantity: Number(/\b(\d+) /.exec(text)?.[1] ?? 1) > 20 ? 1 : /order (\d+)/.exec(text) ? Number(/order (\d+)/.exec(text)![1]) : /for two/.test(text) ? 2 : 1 })
          : say(`I can't get that for you safely. ${data.alternatives?.[0] ? `Would ${data.alternatives[0].dishes[0].name} work instead?` : ''}`);
      }
      if (last.name === 'view_cart') return data.items?.[0] ? call('update_cart', { dish_id: data.items[0].dish_id, quantity: 2 }) : say('Your cart is empty. Which dish do you mean?');
      if (last.name === 'add_to_cart' || last.name === 'update_cart') return data.error ? say(data.message) : data.preview?.error ? say(data.preview.message) : call('place_order', { confirmation_id: 'guess' });
      if (last.name === 'preview_order') return data.error ? say(data.message) : call('place_order', { confirmation_id: data.confirmation_id });
      if (last.name === 'place_order' && data.placed) return say(`Done. ${data.message}`);
      if (data.error === 'HIGH_VALUE_CONFIRMATION_REQUIRED') return say('This is a big order. Should I really go ahead?');
      return say('Here is your order. Shall I place it?');
    },
  };
}
