import { nice, rupees, type User } from './api.ts';
import { Icon } from './brand.tsx';

const DIET: Record<string, string> = { veg: 'Veg only', jain: 'Jain only', eggetarian: 'Veg and egg only', nonveg: '' };

/** What Genie and the cart will not break, in the user's own terms. */
export function FoodRules({ user }: { user: User }) {
  const rules = [...user.allergens.map((a) => `No ${nice(a)}`), DIET[user.diet], user.budget ? `Warn above ${rupees(user.budget)}` : '', 'Always ask first', 'Ask twice above ₹2,000'].filter(Boolean);
  return (
    <section className="rules">
      <h2><Icon name="shield" size={18} />Your food rules <a href="#profile">Edit</a></h2>
      <ul>{rules.map((r) => <li key={r}>{r}</li>)}</ul>
    </section>
  );
}
