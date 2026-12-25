import { config } from './config.ts';
import { checkDish, type Constraints, type DishFacts } from './guardrails.ts';

export interface Restaurant {
  id: string; name: string; city: string; cuisine: string; description: string; lat: number; lng: number;
  rating: number; open_hours: string; is_open: boolean; price_band: number;
}
export interface Dish extends DishFacts {
  id: string; restaurant_id: string; spice_level: number; price: number; prep_minutes: number; rating: number;
}

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export const travelMinutes = (km: number) => Math.ceil(((km * config.roadFactor) / config.speedKmph) * 60);

export interface SearchFilters {
  query?: string; cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number;
  max_eta_minutes?: number; min_spice?: number; max_spice?: number; include_closed?: boolean;
  sort?: 'relevance' | 'price' | 'rating' | 'eta'; limit?: number;
}
export interface Candidate { dish: Dish; restaurant: Restaurant; eta: number }

const STOP = new Set(['a', 'an', 'the', 'some', 'something', 'food', 'dish', 'please', 'with', 'and', 'or', 'for', 'of', 'from', 'me', 'i', 'want', 'order', 'get', 'any',
  // These describe a meal rather than name a dish. Looking for a dish called "dinner" finds nothing.
  'dinner', 'lunch', 'breakfast', 'brunch', 'meal', 'snack', 'option', 'item', 'light', 'spicy', 'mild', 'cheap', 'good', 'nice', 'tasty', 'best', 'quick', 'fast', 'vegetarian', 'jain']);
const SAME: Record<string, string> = {
  biriyani: 'biryani', briyani: 'biryani', dosai: 'dosa', sweet: 'dessert', mithai: 'dessert', shrimp: 'prawn',
  brinji: 'biryani', golgappa: 'pani', noodle: 'noodle', veggie: 'veg', chhole: 'chole',
};
export function words(text: string): string[] {
  return text.toLowerCase().normalize('NFKC').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)).map((w) => SAME[w] ?? w).filter((w) => !STOP.has(w));
}

/** A dish that really is something sweet, wherever it is sold. */
const SWEET = /\b(brownie|custard|gulab jamun|chikki|rasmalai)\b/i;

/** How many query words this dish answers. */
function matchScore(q: string[], c: Candidate): { words: number; full: boolean } {
  // "Biryani" as a cuisine must not turn a Butter Chicken into a match for "chicken biryani".
  const food = new Set([...words(c.dish.name), ...(c.restaurant.cuisine === 'Biryani' ? [] : words(c.restaurant.cuisine)), ...(SWEET.test(c.dish.name) ? ['dessert'] : [])]);
  const place = new Set(words(c.restaurant.name));
  const left = q.filter((w) => !food.has(w));
  // One shared word is not enough to mean a restaurant: many are called "Biryani Something".
  const namesPlace = q.filter((w) => place.has(w)).length >= 2 && left.every((w) => place.has(w));
  return { words: q.length - left.length, full: !left.length || namesPlace };
}

type Reason = 'allergen' | 'diet' | 'price' | 'eta' | 'closed' | 'rating' | 'spice';
function rejections(c: Candidate, f: SearchFilters, who: Constraints): Reason[] {
  const out: Reason[] = [];
  const v = checkDish(c.dish, who);
  if (v) out.push(v.code === 'ALLERGEN' ? 'allergen' : 'diet');
  if (f.veg_only && c.dish.veg_type !== 'veg' && !out.includes('diet')) out.push('diet');
  if (f.max_price !== undefined && c.dish.price > f.max_price) out.push('price');
  if (f.max_eta_minutes !== undefined && c.eta > f.max_eta_minutes) out.push('eta');
  if (!c.restaurant.is_open && !f.include_closed) out.push('closed');
  if (f.min_rating !== undefined && c.restaurant.rating < f.min_rating) out.push('rating');
  if ((f.min_spice !== undefined && c.dish.spice_level < f.min_spice) || (f.max_spice !== undefined && c.dish.spice_level > f.max_spice)) out.push('spice');
  return out;
}

export function runSearch(all: Candidate[], filters: SearchFilters, who: Constraints) {
  let q = words(filters.query ?? '');
  // "vegetarian" or a bare "veg" is a filter. In "veg biryani" it is part of the name.
  const onlyVeg = /\b(vegetarian|vegan)\b/i.test(filters.query ?? '') || (q.length === 1 && q[0] === 'veg');
  if (onlyVeg) q = q.filter((w) => w !== 'veg');
  const f = onlyVeg ? { ...filters, veg_only: true } : filters;
  const inCuisine = f.cuisine ? all.filter((c) => c.restaurant.cuisine.toLowerCase() === f.cuisine!.trim().toLowerCase()) : all;
  const exact = inCuisine.filter((c) => matchScore(q, c).full);

  const matches: Candidate[] = [];
  const blocked: Partial<Record<Reason, number>> = {};
  for (const c of exact) {
    const why = rejections(c, f, who);
    if (!why.length) matches.push(c);
    else for (const r of why) blocked[r] = (blocked[r] ?? 0) + 1;
  }
  const rank: Record<NonNullable<SearchFilters['sort']>, (c: Candidate) => number> = {
    price: (c) => c.dish.price,
    eta: (c) => c.eta,
    rating: (c) => -(c.restaurant.rating + c.dish.rating),
    relevance: (c) => -(c.restaurant.rating + c.dish.rating) + c.eta / 30,
  };
  const by = rank[f.sort ?? 'relevance'];
  matches.sort((a, b) => by(a) - by(b) || a.dish.id.localeCompare(b.dish.id));

  // Nothing fits: offer near misses that still pass every safety rule and hard limit.
  let alternatives: Candidate[] = [];
  if (!matches.length) {
    alternatives = all
      .filter((c) => !rejections(c, { ...f, min_spice: undefined, max_spice: undefined, min_rating: undefined }, who).length)
      .map((c) => ({ c, s: matchScore(q, c).words })).sort((a, b) => b.s - a.s || by(a.c) - by(b.c)).map((x) => x.c);
  }
  return { matches, alternatives, blocked, nameMatches: exact.length };
}
