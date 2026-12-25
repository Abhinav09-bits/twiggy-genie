import { useEffect, useState } from 'react';
import { api, ApiError, nice, rupees, type Cart, type Dish, type Restaurant, type User } from './api.ts';
import { Stepper } from './Bill.tsx';
import { DietMark, DishImage, FACE, Icon, RestaurantLogo, Spice, TINT } from './brand.tsx';

export function Restaurants({ user, cart, onCart }: { user: User; cart: Cart; onCart(c: Cart): void }) {
  const [list, setList] = useState<Restaurant[] | null>(null);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [cuisine, setCuisine] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stale = false;
    const t = setTimeout(() => {
      api(`/restaurants?limit=20&include_closed=true&max_price=100000&query=${encodeURIComponent(query)}`).then((r) => {
        if (stale) return;
        setError(''); setList(r.results);
        if (!query) setCuisines(Object.keys(FACE).filter((c) => r.results.some((x: Restaurant) => x.cuisine === c)));
      }, (e) => !stale && setError(e.message));
    }, query ? 250 : 0);
    return () => { stale = true; clearTimeout(t); };
  }, [user, query]);
  if (open) return <Menu id={open} cart={cart} onBack={() => setOpen(null)} onCart={onCart} />;
  const shown = (list ?? []).filter((r) => !cuisine || r.cuisine === cuisine).sort((a, b) => Number(b.is_open) - Number(a.is_open));
  return (
    <main className="page">
      <div className="page-top"><h1>Restaurants in {user.city}</h1>
        <label className="search"><Icon name="search" size={18} /><input type="search" value={query} maxLength={80} aria-label="Search dishes or restaurants" placeholder="Dosa, biryani, a restaurant" onChange={(e) => setQuery(e.target.value)} /></label></div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="cuisines" role="group" aria-label="Cuisine">{cuisines.map((c) => (
        <button key={c} aria-pressed={cuisine === c} onClick={() => setCuisine(cuisine === c ? '' : c)}><span style={{ background: TINT[c] }}><DishImage name={FACE[c]!} /></span>{c}</button>))}
      </div>
      {!list && !error && <p className="muted">Loading restaurants</p>}
      {list && !shown.length && <p className="muted">Nothing here fits that search and your food rules. Try another dish.</p>}
      <ul className="street">{shown.map((r) => (
        <li key={r.restaurant_id}>
          <button className={r.is_open ? 'shop' : 'shop shut'} onClick={() => setOpen(r.restaurant_id)}>
            <span className="shop-photo" style={{ background: TINT[r.cuisine] }}><DishImage name={r.dishes?.[0]?.name ?? FACE[r.cuisine]!} /><RestaurantLogo name={r.name} cuisine={r.cuisine} size={52} />{!r.is_open && <em>Closed today</em>}</span>
            <span className="shop-name">{r.name}<span className="rating"><Icon name="star" size={13} fill />{r.rating.toFixed(1)}</span></span>
            <span className="muted">{r.cuisine}, {r.travel_minutes} min away</span>
          </button>
        </li>))}</ul>
    </main>
  );
}

function Menu({ id, cart, onBack, onCart }: { id: string; cart: Cart; onBack(): void; onCart(c: Cart): void }) {
  const [data, setData] = useState<{ restaurant: Restaurant; dishes: Dish[] } | null>(null);
  const [notice, setNotice] = useState<{ text: string; dish?: Dish } | null>(null);
  useEffect(() => { window.scrollTo(0, 0); api(`/restaurants/${id}/menu`).then(setData, (e) => setNotice({ text: e.message })); }, [id]);
  const run = async (fn: () => Promise<Cart>, d?: Dish) => {
    try { onCart(await fn()); setNotice(null); }
    catch (e: any) { setNotice(e instanceof ApiError && e.code === 'DIFFERENT_RESTAURANT' ? { text: 'Your cart has food from another restaurant.', dish: d } : { text: e.message }); }
  };
  const add = (d: Dish, replace = false) => run(() => api('/cart/items', 'POST', { dish_id: d.dish_id, replace_cart: replace }), d);
  if (!data) return <main className="page"><button className="back" onClick={onBack}><Icon name="back" size={18} />All restaurants</button><p className="muted">{notice?.text ?? 'Loading the menu'}</p></main>;
  const r = data.restaurant, tint = TINT[r.cuisine];
  const yes = data.dishes.filter((d) => d.allowed), no = data.dishes.filter((d) => !d.allowed);
  return (
    <main className="page">
      <button className="back" onClick={onBack}><Icon name="back" size={18} />All restaurants</button>
      <header className="menu-head" style={{ background: tint }}>
        <div><RestaurantLogo name={r.name} cuisine={r.cuisine} size={60} /><h1>{r.name}</h1><p>{r.about}</p>
          <p className="facts">{r.is_open ? <><span className="rating"><Icon name="star" size={13} fill />{r.rating.toFixed(1)}</span> {r.distance_km} km away, open {r.open_hours}</> : 'Closed today'}</p></div>
        <DishImage name={yes[0]?.name ?? FACE[r.cuisine]!} />
      </header>
      {notice && <p className="toast" role="alert">{notice.text} {notice.dish && <button className="link" onClick={() => add(notice.dish!, true)}>Start a new cart</button>}</p>}
      <ul className="menu">{yes.map((d) => {
        const inCart = cart.items.find((i) => i.dish_id === d.dish_id)?.quantity ?? 0;
        return (
          <li key={d.dish_id}>
            <div><DietMark type={d.veg_type} /><p className="dish-name">{d.name}</p><p><b>{rupees(d.price)}</b> <Spice level={d.spice_level} /></p>
              <small>{d.eta_minutes} min{d.jain_friendly ? ', Jain friendly' : ''}{d.allergens.length ? `. Contains ${d.allergens.map(nice).join(', ')}` : ''}</small></div>
            <div className="menu-photo" style={{ background: tint }}><DishImage name={d.name} />
              {r.is_open && (inCart ? <Stepper name={d.name} quantity={inCart} onChange={(n) => run(() => api(`/cart/items/${d.dish_id}`, 'PATCH', { quantity: n }))} /> : <button className="add" onClick={() => add(d)} aria-label={`Add ${d.name}`}>Add</button>)}</div>
          </li>);
      })}</ul>
      {no.length > 0 && <details className="blocked"><summary>{no.length} dishes break your food rules</summary><ul>{no.map((d) => <li key={d.dish_id}><DietMark type={d.veg_type} /> {d.name}<small>{d.blocked_reason?.split('. ')[0]!.replace(`${d.name} `, '').replace('which the user avoids', 'which you avoid').replace("the user's", 'your')}</small></li>)}</ul></details>}
    </main>
  );
}
