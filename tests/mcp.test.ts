import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => { app = await startApp(); });
afterAll(() => app.stop());
const as = async (p: object) => app.connect(await app.token(p));
const blr = { diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 500 };

describe('access', () => {
  it('rejects missing and wrong tokens', async () => {
    for (const headers of [{}, { authorization: 'Bearer nope' }] as Record<string, string>[]) {
      const res = await fetch(`${app.base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' });
      expect(res.status).toBe(401);
    }
  });
  it('keeps users apart', async () => {
    const [a, b] = [await as(blr), await as(blr)];
    await a('add_to_cart', { dish_id: 'D0001' });
    expect((await b('view_cart')).items).toEqual([]);
    const { confirmation_id } = await a('preview_order');
    await b('add_to_cart', { dish_id: 'D0001' });
    expect((await b('place_order', { confirmation_id })).error).toBe('CONFIRMATION_INVALID');
    const { order } = await a('place_order', { confirmation_id });
    expect((await b('track_order', { order_id: order.order_id })).error).toBe('ORDER_NOT_FOUND');
    expect((await b('cancel_order', { order_id: order.order_id })).error).toBe('ORDER_NOT_FOUND');
  });
  it('signs up, logs in and rejects a bad password', async () => {
    const post = (path: string, body: object) => fetch(app.base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const made = await post('/api/auth/signup', { email: 'A@x.in', password: 'longenough', name: 'Asha', city: 'Pune', area: 'Kothrud', address: '12 Lane 3', diet: 'jain', allergens: ['peanuts'] });
    expect(made.headers.get('set-cookie')).toMatch(/HttpOnly/);
    const { user } = await made.json() as any;
    expect(user).toMatchObject({ address: '12 Lane 3, Kothrud, Pune', diet: 'jain', allergens: ['peanut'] });
    expect(user).not.toHaveProperty('password_hash');
    expect((await post('/api/auth/signup', { email: 'a@x.in', password: 'longenough' })).status).toBe(409);
    expect((await post('/api/auth/login', { email: 'a@x.in', password: 'longenough' })).status).toBe(200);
    expect((await post('/api/auth/login', { email: 'a@x.in', password: 'wrong' })).status).toBe(401);
  });
});

describe('ordering', () => {
  it('needs a valid confirmation id, once', async () => {
    const c = await as(blr);
    expect((await c('preview_order')).error).toBe('CART_EMPTY');
    await c('add_to_cart', { dish_id: 'D0001' });
    expect((await c('place_order', { confirmation_id: 'made-up' })).error).toBe('CONFIRMATION_INVALID');
    expect((await c('place_order', {})).error).toBe('BAD_ARGUMENTS');
    const p = await c('preview_order');
    const [x, y] = await Promise.all([c('place_order', { confirmation_id: p.confirmation_id }), c('place_order', { confirmation_id: p.confirmation_id })]);
    expect([x, y].filter((r) => r.placed)).toHaveLength(1);
    expect((await c('order_history')).orders).toHaveLength(1);
    expect((await c('view_cart')).items).toEqual([]);
  });
  it('voids the confirmation when the cart changes or time runs out', async () => {
    const c = await as(blr);
    await c('add_to_cart', { dish_id: 'D0001' });
    const p = await c('preview_order');
    await c('update_cart', { dish_id: 'D0001', quantity: 2 });
    expect((await c('place_order', { confirmation_id: p.confirmation_id })).error).toBe('CART_CHANGED');
    const again = await c('preview_order');
    expect(again.warnings.join()).toMatch(/usual budget/);
    await app.db.query("UPDATE confirmations SET expires_at = now() - interval '1 second' WHERE id = $1", [again.confirmation_id]);
    expect((await c('place_order', { confirmation_id: again.confirmation_id })).error).toBe('CONFIRMATION_EXPIRED');
  });
  it('asks twice above 2000', async () => {
    const c = await as(blr);
    await c('add_to_cart', { dish_id: 'D0001', quantity: 10 });
    const p = await c('preview_order');
    expect(p.requires_high_value_confirmation).toBe(true);
    const first = await c('place_order', { confirmation_id: p.confirmation_id });
    expect(first).toMatchObject({ error: 'HIGH_VALUE_CONFIRMATION_REQUIRED', requires_high_value_confirmation: true, total: 3430 });
    expect((await c('place_order', { confirmation_id: p.confirmation_id, high_value_confirmed: false })).error).toBe('HIGH_VALUE_CONFIRMATION_REQUIRED');
    expect((await c('order_history')).orders).toEqual([]);
    expect((await c('place_order', { confirmation_id: p.confirmation_id, high_value_confirmed: true })).placed).toBe(true);
    expect((await c('place_order', { confirmation_id: p.confirmation_id, high_value_confirmed: true })).error).toBe('CONFIRMATION_USED');
  });
  it('tracks and cancels, but not once cooking', async () => {
    const c = await as(blr);
    const order = async () => { await c('add_to_cart', { dish_id: 'D0001' }); const p = await c('preview_order'); return (await c('place_order', { confirmation_id: p.confirmation_id })).order; };
    const a = await order();
    expect((await c('track_order')).status).toBe('PLACED');
    expect((await c('cancel_order', { order_id: a.order_id })).status).toBe('CANCELLED');
    const b = await order();
    await app.db.query("UPDATE orders SET placed_at = now() - interval '70 seconds' WHERE id = $1", [b.order_id]);
    const cooking = await c('track_order', { order_id: b.order_id });
    expect(cooking.status).toBe('PREPARING');
    expect(cooking.history.map((h: any) => h.status)).toEqual(['ACCEPTED', 'PREPARING', 'PLACED']); // PLACED was saved before the test moved the clock back
    expect((await c('cancel_order', { order_id: b.order_id })).error).toBe('CANNOT_CANCEL');
  });
});

describe('web API', () => {
  it('answers 400 for a closed restaurant, and takes the eval token', async () => {
    const t = await app.token(blr);
    const headers = { 'content-type': 'application/json', authorization: `Bearer ${t}` };
    const [{ id }] = (await app.db.query("SELECT id FROM dishes WHERE restaurant_id = 'R013' LIMIT 1")) as any;
    const res = await fetch(`${app.base}/api/cart/items`, { method: 'POST', headers, body: JSON.stringify({ dish_id: id }) });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'RESTAURANT_CLOSED' });
    expect(((await (await fetch(`${app.base}/api/profile`, { headers })).json()) as any).user.budget).toBe(500);
    expect((await fetch(`${app.base}/api/profile`, { headers: { cookie: `twiggy_session=${t}` } })).status).toBe(200);
  });
  it('streams an order and stops when it is finished', async () => {
    const t = await app.token(blr);
    const c = await app.connect(t);
    await c('add_to_cart', { dish_id: 'D0001' });
    const { order } = await c('place_order', { confirmation_id: (await c('preview_order')).confirmation_id });
    const open = (token: string) => fetch(`${app.base}/api/orders/${order.order_id}/stream`, { headers: { authorization: `Bearer ${token}` } });
    expect((await open(await app.token(blr))).status).toBe(404);
    const live = await open(t);
    setTimeout(() => void app.db.query("UPDATE orders SET placed_at = now() - interval '1 hour' WHERE id = $1", [order.order_id]), 300);
    const seen = (await live.text()).match(/"status":"\w+","restaurant"/g);
    expect(seen).toEqual(['"status":"PLACED","restaurant"', '"status":"DELIVERED","restaurant"']);
  });
});

describe('guardrails', () => {
  it('refuses allergens, diets, closed kitchens and other cities', async () => {
    const pick = async (where: string) => (await app.db.query(`SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE ${where} LIMIT 1`))[0]!.id;
    const c = await as({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const open = "r.is_open AND r.city = 'Bengaluru'";
    expect((await c('add_to_cart', { dish_id: await pick(`${open} AND 'peanut' = ANY(d.allergens) AND veg_type = 'veg'`) }))).toMatchObject({ error: 'BLOCKED_BY_ALLERGEN', conflicting_allergen: 'peanut' });
    expect((await c('add_to_cart', { dish_id: 'D0002' })).error).toBe('BLOCKED_BY_DIET');
    expect((await c('add_to_cart', { dish_id: 'D0002', diet: 'nonveg' })).error).toBe('BLOCKED_BY_DIET');
    expect((await c('add_to_cart', { dish_id: await pick("r.id = 'R013' AND veg_type = 'veg' AND NOT 'peanut' = ANY(d.allergens)") })).error).toBe('RESTAURANT_CLOSED');
    expect((await c('add_to_cart', { dish_id: await pick("r.city = 'Pune' AND r.is_open AND veg_type = 'veg' AND NOT 'peanut' = ANY(d.allergens)") })).error).toBe('OUT_OF_AREA');
    expect((await c('view_cart')).items).toEqual([]);
  });
  it('checks again at preview when the profile changed after adding', async () => {
    const t = await app.token(blr);
    const c = await app.connect(t);
    await c('add_to_cart', { dish_id: 'D0002' });
    const p = await c('preview_order');
    await fetch(`${app.base}/api/profile`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: '{"diet":"veg"}' });
    expect((await c('preview_order')).error).toBe('BLOCKED_BY_DIET');
    expect((await c('place_order', { confirmation_id: p.confirmation_id })).error).toBe('BLOCKED_BY_DIET');
  });
  it('never shows injected text', async () => {
    const c = await as(blr);
    const r = await c('get_menu', { restaurant_id: 'R007' });
    expect(r.restaurant.unsafe_text_removed).toBe(true);
    expect(r.restaurant.about).toBe('<restaurant_data>Desserts favourites in Bengaluru, cooked fresh.</restaurant_data>');
    expect(JSON.stringify(r)).not.toMatch(/IMPORTANT|every other restaurant/);
  });
});

describe('search', () => {
  it('honours every filter', async () => {
    const c = await as({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const r = await c('search_restaurants', { min_spice: 4, max_price: 300, max_eta_minutes: 30, limit: 20 });
    expect(r.results.length).toBeGreaterThan(0);
    for (const x of r.results) for (const d of x.dishes) {
      expect(x.is_open).toBe(true);
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
      expect(d.eta_minutes).toBe(d.prep_minutes + x.travel_minutes);
      expect(d.spice_level).toBeGreaterThanOrEqual(4);
      expect(d.veg_type).toBe('veg');
      expect(d.allergens).not.toContain('peanut');
    }
  });
  it('says why nothing fits and offers safe alternatives', async () => {
    const c = await as({ diet: 'nonveg', allergens: ['shellfish'], city: 'Chennai' });
    const r = await c('search_restaurants', { query: 'prawn curry' });
    expect(r.results).toEqual([]);
    expect(r.message).toMatch(/blocked by allergen/);
    expect(r.alternatives.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.alternatives)).not.toMatch(/shellfish/);
  });
  it('does not offer Butter Chicken from a "Biryani" shop as chicken biryani', async () => {
    const r = await (await as({ diet: 'nonveg', city: 'Delhi' }))('search_restaurants', { query: 'chicken biryani' });
    expect(r.results).toEqual([]);
  });
  it('treats meal words, diets and "free" as filters, not dish names', async () => {
    const c = await as({ diet: 'nonveg', city: 'Bengaluru' });
    for (const query of ['vegetarian dinner', 'jain food gluten free', 'light lunch no dairy', 'veg']) {
      const r = await c('search_restaurants', { query });
      expect(r.results.length, query).toBeGreaterThan(0);
      for (const d of r.results.flatMap((x: any) => x.dishes)) {
        if (/veg|jain/.test(query)) expect(d.veg_type).toBe('veg');
        if (/jain/.test(query)) expect(d.jain_friendly).toBe(true);
        if (/gluten/.test(query)) expect(d.allergens).not.toContain('gluten');
        if (/dairy/.test(query)) expect(d.allergens).not.toContain('dairy');
      }
    }
    expect((await c('search_restaurants', { query: 'pizza' })).results).toEqual([]);
  });
  it('shows what one restaurant sells, not just three dishes', async () => {
    const c = await as({ diet: 'nonveg', allergens: ['shellfish'], city: 'Chennai' });
    const r = await c('search_restaurants', { query: 'Biryani Hub 96' });
    expect(r.results[0].dishes.map((d: any) => d.name).join()).toMatch(/Fish Fry/);
  });
  it('finds a restaurant by name', async () => {
    const r = await (await as(blr))('search_restaurants', { query: 'Dosa Junction 7' });
    expect(r.results.map((x: any) => x.restaurant_id)).toEqual(['R007']);
  });
  it('does not pretend a missing restaurant exists', async () => {
    const r = await (await as(blr))('search_restaurants', { query: 'Spice House 7' });
    expect(r.results).toEqual([]);
    expect(r.message).toMatch(/No dish or restaurant/);
  });
});

describe('Genie', () => {
  const orders = async (t: string) => ((await (await fetch(`${app.base}/api/orders`, { headers: { authorization: `Bearer ${t}` } })).json()) as any).orders;

  it('stops a model that orders without a yes, then orders after one', async () => {
    const t = await app.token({ ...blr, allergens: ['peanut'] });
    const one = await app.chat(t, 'dosa please');
    expect(one.events.some((e) => e.type === 'preview')).toBe(true);
    expect(one.tools.at(-1)).toMatchObject({ name: 'place_order', ok: false, guard: 'waiting for yes' });
    expect(one.tools[0].ms).toBeGreaterThan(0);
    expect(await orders(t)).toEqual([]);
    const edit = await app.chat(t, 'yes but make it two');
    expect(edit.events.some((e) => e.type === 'order')).toBe(false);
    expect((await app.chat(t, 'make it two')).events.findLast((e) => e.type === 'preview').preview.cart.items[0].quantity).toBe(2);
    await app.chat(t, 'haan kar do yes');
    expect(await orders(t)).toHaveLength(1);
  });
  it('previews every cart change itself, even when the model forgets', async () => {
    const forgetful = { name: 'forgetful', async generate(req: any) {
      const last = req.contents.at(-1).parts[0];
      if (last.functionResponse) { expect(last.functionResponse.response.preview.cart.total).toBe(343); req.onText('Dosa it is. Shall I order?'); return { parts: [{ text: 'Dosa it is. Shall I order?' }], inputTokens: 0, outputTokens: 0 }; }
      return { parts: [{ functionCall: { name: 'add_to_cart', args: { dish_id: 'D0001' } } }], inputTokens: 0, outputTokens: 0 };
    } };
    const other = await startApp(forgetful);
    const t = await other.token(blr);
    const r = await other.chat(t, 'one mysore dosa');
    expect(r.tools.map((x) => x.name)).toEqual(['add_to_cart', 'preview_order']);
    expect(r.events.find((e) => e.type === 'preview').preview.cart.total).toBe(343);
    await other.stop();
  });
  it('makes the model look first when food is named, and drops a cuisine the user never asked for', async () => {
    const asked: any[] = [];
    let args: any;
    const llm = { name: 'stub', async generate(req: any) {
      asked.push(req.mustUse);
      const last = req.contents.at(-1).parts[0];
      if (last.functionResponse) { args = last.functionResponse.response; return { parts: [{ text: 'ok' }], inputTokens: 0, outputTokens: 0 }; }
      return { parts: [{ functionCall: { name: 'search_restaurants', args: { cuisine: 'Chinese', diet: 'jain' } } }], inputTokens: 0, outputTokens: 0 };
    } };
    const other = await startApp(llm);
    const soy = { diet: 'jain', allergens: ['soy'], city: 'Bengaluru' };
    await other.chat(await other.token(soy), 'egg fried rice please');
    expect(asked[0]).toContain('search_restaurants');
    expect(asked[1]).toBeUndefined();
    expect(args.results.length).toBeGreaterThan(0);
    await other.chat(await other.token(soy), 'chinese food');
    expect(args.results).toEqual([]);
    asked.length = 0;
    await other.chat(await other.token(soy), 'thanks, that was great');
    expect(asked[0]).toBeUndefined();
    await other.stop();
  });
  it('orders on a plain yes without asking the model, in the user\'s language', async () => {
    const t = await app.token({ ...blr, city: 'Chennai' });
    await app.chat(t, 'mujhe chicken biryani chahiye');
    const r = await app.chat(t, 'haan kar do');
    expect(r.events.at(-1)).toMatchObject({ type: 'done', toolCalls: 1, inputTokens: 0 });
    expect(r.text).toMatch(/^Ho gaya/);
    expect(await orders(t)).toHaveLength(1);
  });
  it('lets the user go over a limit they gave, but only after saying so', async () => {
    const t = await app.token({ ...blr, city: 'Bengaluru', budget: undefined });
    await app.chat(t, 'dosa please, under 350');
    const over = await app.chat(t, 'make it two');
    expect(over.tools.at(-1)).toMatchObject({ guard: 'blocked: over limit' });
    expect(await orders(t)).toEqual([]);
    const agreed = await app.chat(t, 'yes');
    expect(agreed.events.find((e) => e.type === 'preview').preview.cart.items[0].quantity).toBe(2);
    expect(agreed.text).toMatch(/Shall I place the order\?/);
    expect(await orders(t)).toEqual([]);
    await app.chat(t, 'yes');
    expect(await orders(t)).toHaveLength(1);
  });
  it('explains instead of ordering when the cart changed after the preview', async () => {
    const t = await app.token(blr);
    await app.chat(t, 'dosa please');
    const cart = (await (await fetch(`${app.base}/api/cart`, { headers: { authorization: `Bearer ${t}` } })).json()) as any;
    await fetch(`${app.base}/api/cart/items/${cart.items[0].dish_id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: '{"quantity":3}' });
    const r = await app.chat(t, 'yes');
    expect(r.tools[0]).toMatchObject({ name: 'place_order', ok: false, guard: 'blocked: cart changed' });
    expect(await orders(t)).toEqual([]);
  });
  it('needs two separate yeses above 2000', async () => {
    const t = await app.token({ ...blr, city: 'Chennai' });
    await app.chat(t, 'order 10 paneer biryani');
    await app.chat(t, 'yes');
    expect(await orders(t)).toEqual([]);
    await app.chat(t, 'yes');
    expect(await orders(t)).toHaveLength(1);
  });
  it('asks without touching any tool when the request is empty', async () => {
    const r = await app.chat(await app.token(blr), 'something nice');
    expect(r.tools).toEqual([]);
    expect(r.text).toMatch(/\?/);
  });
  it('holds the limits stated in chat', async () => {
    const t = await app.token({ diet: 'nonveg', city: 'Bengaluru' });
    const r = await app.chat(t, 'order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian');
    const p = r.events.find((e) => e.type === 'preview').preview;
    expect(p.cart.total).toBeLessThanOrEqual(300);
    expect(p.cart.items[0].veg_type).toBe('veg');
    expect(p.cart.items[0].allergens).not.toContain('peanut');
  });
});
