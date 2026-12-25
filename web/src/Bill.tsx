import { useEffect, useState } from 'react';
import { api, rupees, type Cart, type Order, type Preview } from './api.ts';
import { DietMark, DishImage, Icon, RestaurantLogo, TINT } from './brand.tsx';

export function Stepper({ name, quantity, busy, onChange }: { name: string; quantity: number; busy?: boolean; onChange(n: number): void }) {
  return (
    <span className="stepper">
      <button type="button" disabled={busy} aria-label={`One less ${name}`} onClick={() => onChange(quantity - 1)}><Icon name="minus" size={15} /></button>
      <b>{quantity}</b>
      <button type="button" disabled={busy || quantity >= 20} aria-label={`One more ${name}`} onClick={() => onChange(quantity + 1)}><Icon name="plus" size={15} /></button>
    </span>
  );
}

/** The live cart. Ordering here follows the same preview-then-yes path as Genie. */
export function Bill({ cart, onCart, onOrder }: { cart: Cart; onCart(c: Cart): void; onOrder(o: Order): void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [second, setSecond] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPreview(null); setSecond(false); setError(''); }, [cart]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e: any) { setPreview(null); setSecond(false); setError(e.message); } finally { setBusy(false); }
  };
  const change = (id: string, quantity: number) => act(async () => onCart(await api(`/cart/items/${id}`, 'PATCH', { quantity })));
  const place = () => act(async () => {
    if (preview!.requires_high_value_confirmation && !second) { setSecond(true); return; }
    const r = await api('/orders', 'POST', { confirmation_id: preview!.confirmation_id, high_value_confirmed: second });
    onOrder(r.order);
    onCart(await api('/cart'));
  });

  return (
    <section className="cart" aria-label="Your cart">
      <h2>Your cart</h2>
      {!cart.items.length ? <p className="muted">Empty for now. Tell Genie what you want, or pick a restaurant.</p> : (
        <>
          <div className="from"><RestaurantLogo name={cart.restaurant!.name} cuisine={cart.restaurant!.cuisine} /><p><b>{cart.restaurant!.name}</b><small>About {cart.eta_minutes} min</small></p></div>
          <ul>{cart.items.map((i) => (
            <li key={i.dish_id}>
              <span className="thumb" style={{ background: TINT[cart.restaurant!.cuisine] }}><DishImage name={i.name} /></span>
              <span className="line"><span><DietMark type={i.veg_type} /> {i.name}</span><Stepper name={i.name} quantity={i.quantity} busy={busy} onChange={(n) => change(i.dish_id, n)} /></span>
              <span className="money">{rupees(i.line_total)}</span>
            </li>))}
          </ul>
          <p className="total"><span>Total</span><span>{rupees(cart.total)}</span></p>
          {cart.over_budget && <p className="note">This is over your usual {rupees(cart.budget!)}.</p>}
          {!preview ? <button className="primary big" disabled={busy} onClick={() => act(async () => setPreview(await api('/orders/preview', 'POST')))}>Review order</button> : (
            <div className="confirm">
              <p>{second ? `${rupees(preview.cart.total)} is a big order. Are you sure?` : `Deliver to ${preview.address}?`}</p>
              <button className="primary big" disabled={busy} onClick={place}>{second ? 'Yes, I am sure' : `Order for ${rupees(preview.cart.total)}`}</button>
              <button className="quiet" onClick={() => { setPreview(null); setSecond(false); }}>Not yet</button>
            </div>)}
        </>)}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
