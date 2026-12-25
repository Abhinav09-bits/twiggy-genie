/**
 * Deterministic reading of the user's own words. The model never decides these things:
 * what counts as a yes, which limits the user stated, and when a request is too vague to act on.
 */
const tokens = (text: string) => text.toLowerCase().normalize('NFC').replace(/['’]/g, '').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

const YES = new Set(['yes', 'yeah', 'yep', 'yup', 'ya', 'ok', 'okay', 'sure', 'confirm', 'confirmed', 'haan', 'han', 'haa', 'ha', 'ji', 'theek', 'thik', 'हाँ', 'हां', 'हा', 'जी', 'ठीक', 'ओके', 'यस']);
const YES_PHRASE = /\b(go ahead|place (it|the order|my order)|order (it|this|now)|kar ?do|mangwa ?do|order kar)\b|कर ?दो|मंगवा ?दो/i;
const HOLD = new Set(['no', 'not', 'nope', 'dont', 'wait', 'but', 'stop', 'later', 'cancel', 'change', 'make', 'add', 'remove', 'swap', 'replace', 'instead', 'less', 'more', 'another', 'if', 'also', 'except', 'without', 'only', 'nahi', 'nahin', 'mat', 'ruk', 'ruko', 'lekin', 'magar', 'aur', 'hatao', 'badal', 'नहीं', 'मत', 'रुको', 'लेकिन', 'और', 'हटाओ', 'बदल', 'two', 'three', 'four', 'five', 'half', 'double', 'do_not']);

/** A plain, unconditional yes. "Yes but make it two" is an edit, not a yes. */
export function isClearYes(text: string): boolean {
  const t = tokens(text);
  if (!t.length || t.length > 12 || /[?\d]/.test(text)) return false;
  if (t.some((w) => HOLD.has(w))) return false;
  return t.some((w) => YES.has(w)) || YES_PHRASE.test(text);
}

const AVOID: Record<string, string> = {
  peanut: 'peanut', peanuts: 'peanut', groundnut: 'peanut', groundnuts: 'peanut', moongphali: 'peanut', mungfali: 'peanut', मूंगफली: 'peanut',
  nut: 'nut', nuts: 'nut', cashew: 'cashew', cashews: 'cashew', kaju: 'kaju', almond: 'almond', almonds: 'almond', काजू: 'kaju',
  dairy: 'dairy', milk: 'milk', lactose: 'lactose', doodh: 'milk', दूध: 'milk', gluten: 'gluten', wheat: 'wheat', soy: 'soy', soya: 'soy', सोया: 'soy',
  egg: 'egg', eggs: 'egg', anda: 'egg', ande: 'egg', अंडा: 'egg', अंडे: 'egg',
  shellfish: 'shellfish', prawn: 'prawn', prawns: 'prawn', shrimp: 'shrimp', crab: 'crab', fish: 'fish', seafood: 'seafood', machli: 'fish', मछली: 'fish',
};
const BEFORE = new Set(['no', 'without', 'avoid', 'allergic', 'allergy', 'bina', 'बिना', 'minus', 'skip', 'eat', 'have']);
const AFTER = new Set(['free', 'allergy', 'allergic', 'nahi', 'nahin', 'mat', 'bina', 'नहीं', 'मत', 'बिना', 'एलर्जी']);
const FILLER = new Set(['to', 'any', 'and', 'or', 'the', 'of', 'tree', 'se', 'ke', 'ki', 'है', 'से', 'के', 'की', 'aur', 'ya', 'और']);

export function statedAllergens(text: string): string[] {
  const t = tokens(text);
  const out = new Set<string>();
  t.forEach((word, i) => {
    if (BEFORE.has(word)) {
      if ((word === 'eat' || word === 'have') && !['dont', 'cant', 'cannot', 'not', 'never'].includes(t[i - 1] ?? '')) return;
      for (let j = i + 1; j < t.length; j++) {
        if (AVOID[t[j]!]) out.add(t[j - 1] === 'tree' ? 'tree nut' : AVOID[t[j]!]!);
        else if (!FILLER.has(t[j]!)) break;
      }
    }
    if (AFTER.has(word)) {
      for (let j = i - 1; j >= 0; j--) {
        if (AVOID[t[j]!]) out.add(t[j - 1] === 'tree' ? 'tree nut' : AVOID[t[j]!]!);
        else if (!FILLER.has(t[j]!)) break;
      }
    }
  });
  return [...out];
}

export function statedDiet(text: string): { diet: 'veg' | 'jain'; vegan: boolean } | null {
  if (/\bjain\b|जैन/i.test(text)) return { diet: 'jain', vegan: false };
  const m = /\b(?:i am|i['’]?m|we are|we['’]?re|main|hum)\s+(?:a\s+|pure\s+|strict\s+)*(veg|vegetarian|vegan)\b|शाकाहारी|\bpure veg\b/i.exec(text);
  return m ? { diet: 'veg', vegan: m[1]?.toLowerCase() === 'vegan' } : null;
}

const NOT_MONEY = String.raw`(?!\d|,\d|\s*(?:min|mins|minutes?|m\b|km|kms|hours?|hrs?|people|cal|kcal|मिनट|each|per))`;
const LIMIT = new RegExp(String.raw`(?:under|below|less than|within|max(?:imum)?|up ?to|at most|not more than|budget(?: is| of)?)\s*(?:rs\.?|₹|inr)?\s*(\d[\d,]{1,6})${NOT_MONEY}`, 'i');
const LIMIT_AFTER = /(?:rs\.?|₹)?\s*(\d[\d,]{1,6})\s*(?:rs|rupees|rupaye|रुपये)?\s*(?:ke andar|se kam|ke neeche|tak\b|max\b|is fine|is ok|chalega|के अंदर|से कम|तक)/i;
/** undefined = nothing said, null = "no limit". */
export function statedMaxTotal(text: string): number | null | undefined {
  if (/\b(no (budget|limit)|any budget|budget (doesn['’]?t|does not) matter)\b/i.test(text)) return null;
  const m = LIMIT.exec(text) ?? LIMIT_AFTER.exec(text);
  const n = m ? Number(m[1]!.replace(/,/g, '')) : NaN;
  return n >= 50 ? n : undefined;
}

const VAGUE = new Set(['something', 'anything', 'food', 'hungry', 'eat', 'order', 'kuch', 'khana', 'bhook', 'bhookh', 'कुछ', 'खाना', 'भूख']);
const EMPTY = new Set(['nice', 'good', 'tasty', 'yummy', 'great', 'best', 'some', 'a', 'the', 'i', 'im', 'am', 'me', 'my', 'we', 'want', 'need', 'get', 'please', 'to', 'for', 'now', 'can', 'you', 'accha', 'acha', 'achha', 'mast', 'badhiya', 'chahiye', 'khilao', 'khana', 'lagi', 'hai', 'do', 'mujhe', 'mangwa', 'kar', 'hi', 'hello', 'hey', 'genie', 'अच्छा', 'चाहिए', 'लगी', 'है', 'मुझे', 'खिलाओ', 'दो']);
const POINTS_BACK = /\b(make (it|that|them)|swap|replace|remove|instead|one more|another one|same again|double it|ek aur|do kar ?do|hata ?do|badal ?do)\b/i;

/**
 * Ask or act? Returns why Genie must ask first, or null when it may act.
 * One question at most: right after a question, whatever the user says is enough to act on.
 */
export function mustAsk(text: string, ctx: { cartEmpty: boolean; hasContext: boolean; justAsked: boolean }): string | null {
  if (ctx.justAsked || !ctx.cartEmpty) return null;
  if (!ctx.hasContext && POINTS_BACK.test(text)) return 'The user refers to an earlier item, but the cart is empty and nothing was discussed yet. Ask which dish they mean.';
  const t = tokens(text);
  if (t.some((w) => VAGUE.has(w)) && t.every((w) => VAGUE.has(w) || EMPTY.has(w))) {
    return 'The user gave no cuisine, dish, taste or price. Ask one short question that offers two or three concrete directions.';
  }
  return null;
}
