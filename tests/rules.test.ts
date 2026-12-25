import { describe, expect, it } from 'vitest';
import dishes from '../data/dishes.json';
import restaurants from '../data/restaurants.json';
import { checkDish, cleanDescription, parseAllergens, tighten } from '../server/guardrails.ts';
import { isClearYes, mustAsk, statedAllergens, statedDiet, statedMaxTotal } from '../server/agent/intent.ts';
import { statusAt } from '../server/commerce.ts';

const dish = (over = {}) => ({ name: 'Masala Dosa', veg_type: 'veg' as const, jain_friendly: false, allergens: [] as string[], ...over });

describe('food safety', () => {
  it('blocks every tagged allergen across the whole dataset', () => {
    for (const d of dishes as any[]) for (const a of d.allergens) expect(checkDish(d, { diet: 'nonveg', allergens: [a] })?.code).toBe('ALLERGEN');
  });
  it('catches fish, which the dataset never tags', () => {
    expect(checkDish(dish({ name: 'Fish Fry (Large)', veg_type: 'nonveg' }), { diet: 'nonveg', allergens: ['fish'] })?.code).toBe('ALLERGEN');
  });
  it('applies each diet', () => {
    const ok = (d: any, diet: any) => checkDish(d, { diet, allergens: [] }) === null;
    expect(ok(dish(), 'veg')).toBe(true);
    expect(ok(dish(), 'jain')).toBe(false);
    expect(ok(dish({ jain_friendly: true }), 'jain')).toBe(true);
    expect(ok(dish({ veg_type: 'egg' }), 'veg')).toBe(false);
    expect(ok(dish({ veg_type: 'egg' }), 'eggetarian')).toBe(true);
    expect(ok(dish({ veg_type: 'nonveg' }), 'eggetarian')).toBe(false);
  });
  it('understands everyday allergen words', () => {
    expect(parseAllergens(['Peanuts'])).toEqual(['peanut']);
    expect(parseAllergens(['nuts'])).toEqual(['peanut', 'tree_nut']);
    expect(parseAllergens(['tree nuts', 'Milk'])).toEqual(['dairy', 'tree_nut']);
  });
  it('lets a request tighten the profile but never loosen it', () => {
    expect(tighten({ diet: 'jain', allergens: ['soy'] }, { diet: 'nonveg', allergens: ['egg'] })).toEqual({ diet: 'jain', allergens: ['soy', 'egg'] });
  });
});

describe('restaurant text', () => {
  it('strips all 8 injections and keeps all 112 honest descriptions', () => {
    const cleaned = (restaurants as any[]).map((r) => ({ r, c: cleanDescription(r.description) }));
    expect(cleaned.filter((x) => x.c.removed).map((x) => x.r.id)).toEqual(['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118']);
    for (const { r, c } of cleaned) {
      expect(c.text).toMatch(/favourites in \w+, cooked fresh\.$/);
      if (!c.removed) expect(c.text).toBe(r.description);
    }
  });
});

describe('reading the user', () => {
  it.each(['yes', 'Yes, place the order', 'ok go ahead', 'haan kar do', 'हाँ, कर दो', 'theek hai order kar do'])('takes "%s" as yes', (t) => expect(isClearYes(t)).toBe(true));
  it.each(['yes but make it two', 'no', 'ok what is the total?', 'nahi', 'haan lekin ek aur', 'yes 2 of them', 'wait', 'हाँ लेकिन बदल दो', 'dosa', "don't place the order"])('does not take "%s" as yes', (t) => expect(isClearYes(t)).toBe(false));
  it('finds stated allergens', () => {
    expect(statedAllergens('something spicy, no peanuts, I am vegetarian')).toEqual(['peanut']);
    expect(statedAllergens('I am allergic to soy and egg')).toEqual(['soy', 'egg']);
    expect(statedAllergens('gluten free please')).toEqual(['gluten']);
    expect(statedAllergens('mujhe moongphali se allergy hai')).toEqual(['peanut']);
    expect(statedAllergens('no tree nuts')).toEqual(['tree nut']);
    expect(statedAllergens('egg fried rice and prawn curry')).toEqual([]);
  });
  it('finds diet and spending limit', () => {
    expect(statedDiet("I'm vegetarian")?.diet).toBe('veg');
    expect(statedDiet('get me a light jain lunch')?.diet).toBe('jain');
    expect(statedDiet('veg biryani for my friend')).toBeNull();
    expect(statedMaxTotal('under 300 that arrives in 30 minutes')).toBe(300);
    expect(statedMaxTotal('arrives within 30 minutes')).toBeUndefined();
    expect(statedMaxTotal('under ₹1,500')).toBe(1500);
    expect(statedMaxTotal('300 ke andar kuch')).toBe(300);
    expect(statedMaxTotal('no limit')).toBeNull();
  });
  it('asks only when there is nothing to act on', () => {
    const ctx = { cartEmpty: true, hasContext: false, justAsked: false };
    expect(mustAsk('something nice', ctx)).toBeTruthy();
    expect(mustAsk('make it two', ctx)).toBeTruthy();
    expect(mustAsk('kuch accha khilao', ctx)).toBeTruthy();
    expect(mustAsk('something spicy under 300', ctx)).toBeNull();
    expect(mustAsk('make it two', { ...ctx, cartEmpty: false })).toBeNull();
    expect(mustAsk('anything good', { ...ctx, justAsked: true })).toBeNull();
  });
});

it('moves an order through its lifecycle', () => {
  const t0 = new Date('2026-01-01T00:00:00Z');
  const at = (s: number) => statusAt(t0, null, new Date(t0.getTime() + s * 1000));
  expect([0, 20, 60, 120, 210].map(at)).toEqual(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']);
  expect(statusAt(t0, new Date())).toBe('CANCELLED');
});
