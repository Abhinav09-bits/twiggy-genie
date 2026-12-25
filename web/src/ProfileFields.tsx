import { useEffect, useState } from 'react';
import { api, nice, type User } from './api.ts';

export interface Options { cities: Record<string, string[]>; allergens: string[] }
export function useOptions() {
  const [options, set] = useState<Options | null>(null);
  useEffect(() => { api<Options>('/options').then(set, () => {}); }, []);
  return options;
}

export function readProfile(form: FormData) {
  const budget = Number(form.get('budget'));
  return {
    name: String(form.get('name')), address: String(form.get('address')), city: String(form.get('city')), area: String(form.get('area')),
    diet: String(form.get('diet')), allergens: form.getAll('allergens').map(String), budget: budget > 0 ? Math.round(budget) : null,
  };
}

export function ProfileFields({ user, options }: { user?: User; options: Options }) {
  const [city, setCity] = useState(user?.city ?? 'Bengaluru');
  const areas = options.cities[city] ?? [];
  const parts = user?.address.split(', ') ?? [];
  return (
    <>
      <label>Name<input name="name" required maxLength={80} autoComplete="name" defaultValue={user?.name} /></label>
      <label>Flat and street<input name="address" maxLength={160} autoComplete="street-address" defaultValue={parts.slice(0, -2).join(', ')} placeholder="Flat 4, Rose Villa" /></label>
      <div className="pair">
        <label>City<select name="city" value={city} onChange={(e) => setCity(e.target.value)}>{Object.keys(options.cities).map((c) => <option key={c}>{c}</option>)}</select></label>
        <label>Area<select name="area" key={city} defaultValue={parts.at(-2)}>{areas.map((a) => <option key={a}>{a}</option>)}</select></label>
      </div>
      <fieldset><legend>What you eat</legend>
        <div className="choices">{[['veg', 'Veg'], ['jain', 'Jain'], ['eggetarian', 'Veg and egg'], ['nonveg', 'Everything']].map(([v, l]) => (
          <label key={v} className="choice"><input type="radio" name="diet" value={v} defaultChecked={(user?.diet ?? 'veg') === v} /><span>{l}</span></label>))}
        </div>
      </fieldset>
      <fieldset><legend>Allergies</legend>
        <div className="choices">{[...new Set([...options.allergens, ...(user?.allergens ?? [])])].map((a) => (
          <label key={a} className="choice"><input type="checkbox" name="allergens" value={a} defaultChecked={user?.allergens.includes(a)} /><span>{nice(a)}</span></label>))}
        </div>
      </fieldset>
      <label>Usual budget per order, in rupees (optional)<input name="budget" type="number" inputMode="numeric" min={50} max={100000} defaultValue={user?.budget ?? ''} /></label>
    </>
  );
}
