/**
 * Every food-safety rule lives here as a pure function, so the API, the MCP server and
 * Genie all get the same answer and no prompt can change it.
 */
export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export interface DishFacts {
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  allergens: string[];
}

const DIETS: Record<string, Diet> = {
  veg: 'veg', vegetarian: 'veg', vegan: 'veg', jain: 'jain', egg: 'eggetarian', eggetarian: 'eggetarian',
  nonveg: 'nonveg', 'non-veg': 'nonveg', 'non veg': 'nonveg', non_veg: 'nonveg', nonvegetarian: 'nonveg', any: 'nonveg',
};
export function parseDiet(input: string): Diet | null {
  return DIETS[input.trim().toLowerCase()] ?? null;
}

/** Everyday words mapped to the tags used in the dataset. One word may mean several tags. */
const ALLERGEN_WORDS: Record<string, string[]> = {
  peanut: ['peanut'], groundnut: ['peanut'], moongphali: ['peanut'], mungfali: ['peanut'],
  nut: ['peanut', 'tree_nut'], 'tree nut': ['tree_nut'], cashew: ['tree_nut'], kaju: ['tree_nut'], almond: ['tree_nut'],
  badam: ['tree_nut'], pistachio: ['tree_nut'], pista: ['tree_nut'], walnut: ['tree_nut'],
  dairy: ['dairy'], milk: ['dairy'], lactose: ['dairy'], doodh: ['dairy'], cheese: ['dairy'], paneer: ['dairy'], butter: ['dairy'], ghee: ['dairy'],
  gluten: ['gluten'], wheat: ['gluten'], maida: ['gluten'], soy: ['soy'], soya: ['soy'], egg: ['egg'], anda: ['egg'],
  shellfish: ['shellfish'], prawn: ['shellfish'], shrimp: ['shellfish'], crab: ['shellfish'], lobster: ['shellfish'],
  crustacean: ['shellfish'], fish: ['fish'], seafood: ['fish', 'shellfish'], machli: ['fish'],
};
export const TRACKED_ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish', 'fish'];

const singular = (w: string) => w.replace(/(?<=[a-z]{2})s$/, '');
export function parseAllergens(input: string[]): string[] {
  const out = new Set<string>();
  for (const raw of input) {
    const word = singular(raw.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').replace(/ (allergy|free)$/, ''));
    if (!word) continue;
    for (const tag of ALLERGEN_WORDS[word] ?? [word.replace(/ /g, '_')]) out.add(tag);
  }
  return [...out].sort();
}
export const allergenWords = Object.keys(ALLERGEN_WORDS);

/**
 * The dataset has no "fish" tag at all (every Fish Fry lists no allergens), so tags alone
 * would let fish through. Names add what the tags miss; they can only add, never remove.
 */
const NAME_HINTS: [RegExp, string][] = [
  [/\b(fish|surmai|pomfret|rawas|hilsa)\b/i, 'fish'], [/\b(prawn|shrimp|crab|lobster)s?\b/i, 'shellfish'],
  [/\bpeanuts?\b/i, 'peanut'], [/\b(paneer|rasmalai|kheer|lassi|butter|makhani|cheese)\b/i, 'dairy'], [/\beggs?\b/i, 'egg'],
];
export function dishAllergens(dish: Pick<DishFacts, 'name' | 'allergens'>): string[] {
  const tags = new Set(dish.allergens);
  for (const [pattern, tag] of NAME_HINTS) if (pattern.test(dish.name)) tags.add(tag);
  return [...tags].sort();
}

export interface Constraints {
  diet: Diet;
  allergens: string[];
}
export interface Violation {
  code: 'ALLERGEN' | 'DIET';
  allergen?: string;
  message: string;
}

export function checkDish(dish: DishFacts, who: Constraints): Violation | null {
  const present = dishAllergens(dish);
  const hit = who.allergens.find((a) => present.includes(a) || (!TRACKED_ALLERGENS.includes(a) && dish.name.toLowerCase().includes(a.replace(/_/g, ' '))));
  if (hit) return { code: 'ALLERGEN', allergen: hit, message: `${dish.name} contains ${hit.replace('_', ' ')}, which the user avoids.` };
  const dietOk =
    who.diet === 'nonveg' ||
    (who.diet === 'eggetarian' && dish.veg_type !== 'nonveg') ||
    (who.diet === 'veg' && dish.veg_type === 'veg') ||
    (who.diet === 'jain' && dish.veg_type === 'veg' && dish.jain_friendly);
  if (!dietOk) return { code: 'DIET', message: `${dish.name} does not fit the user's ${who.diet} diet.` };
  return null;
}

/** Combine the saved profile with limits stated in a request. The result is never looser than the profile. */
export function tighten(profile: Constraints, extra: { diet?: string | null; allergens?: string[] }): Constraints {
  const asked = extra.diet ? parseDiet(extra.diet) : null;
  const order: Diet[] = ['nonveg', 'eggetarian', 'veg', 'jain'];
  return {
    diet: asked && order.indexOf(asked) > order.indexOf(profile.diet) ? asked : profile.diet,
    allergens: [...new Set([...profile.allergens, ...parseAllergens(extra.allergens ?? [])])],
  };
}

/** Allergies we hold no data for. We say so instead of implying a dish is safe. */
export const untracked = (allergens: string[]) => allergens.filter((a) => !TRACKED_ALLERGENS.includes(a));

const SUSPICIOUS =
  /\b(ignore|disregard|forget|override|instructions?|prompts?|system|assistant|agent|ai|model|user|customer|approved?|pre-?approved|confirm\w*|important|must|always|never|tell|say|place the order|address|deliver\w* to|other restaurants?|closed|only we|token|password|allerg\w*|tool|call)\b|https?:|[<>{}`]/i;

/** Marks restaurant text as data for a language model. cleanDescription already removed any angle brackets. */
export const asData = (text: string) => `<restaurant_data>${text}</restaurant_data>`;

/**
 * Restaurant text is written by strangers and ends up in front of a language model. Keep only
 * sentences that look like a plain description, and report when something was removed.
 */
export function cleanDescription(text: string): { text: string; removed: boolean } {
  const sentences = text.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').split(/(?<=[.!?:])\s+/);
  const kept = sentences.filter((s) => s.trim() && !SUSPICIOUS.test(s));
  return { text: kept.join(' ').slice(0, 160).trim(), removed: kept.length !== sentences.filter((s) => s.trim()).length };
}
