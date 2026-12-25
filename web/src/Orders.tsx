import { useState } from 'react';
import { api, rupees, type Order } from './api.ts';
import { DishImage, TINT } from './brand.tsx';

const STAGES: [string, string][] = [['PLACED', 'Order placed'], ['ACCEPTED', 'Accepted'], ['PREPARING', 'Cooking'], ['OUT_FOR_DELIVERY', 'On the way'], ['DELIVERED', 'Delivered']];
export const SAY: Record<string, string> = {
  ACCEPTED: 'accepted your order', PREPARING: 'is cooking your order now', OUT_FOR_DELIVERY: 'sent your order. It is on the way', DELIVERED: 'delivered your order. Enjoy your meal', CANCELLED: 'has cancelled your order',
};

export function Progress({ order }: { order: Order }) {
  const at = STAGES.findIndex(([s]) => s === order.status);
  const cancelled = order.status === 'CANCELLED';
  return (
    <div className="progress">
      <span className="thumb" style={{ background: TINT[order.restaurant.cuisine] }}><DishImage name={order.items[0]?.name ?? ''} /></span>
      <p><b>{cancelled ? 'Cancelled' : STAGES[at]?.[1]}</b><small>{order.restaurant.name}, {order.order_id}</small></p>
      {!cancelled && <ol aria-label={`Step ${at + 1} of 5`}>{STAGES.map(([s, label], i) => <li key={s} className={i < at ? 'done' : i === at ? 'now' : ''}><span>{label}</span></li>)}</ol>}
    </div>
  );
}

export function Orders({ orders, onChange, onGenie }: { orders: Order[]; onChange(o: Order): void; onGenie(text: string): void }) {
  const [error, setError] = useState('');
  return (
    <main className="page narrow"><h1>Orders</h1>
      {!orders.length && <p className="muted">You have not ordered yet. Orders and their progress will show here.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="orders">{orders.map((o) => (
        <li key={o.order_id}>
          <Progress order={o} />
          <p className="muted">{o.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}</p>
          <p className="order-foot"><b>{rupees(o.total)}</b>
            {o.can_cancel && <button className="quiet" onClick={async () => { setError(''); try { onChange(await api(`/orders/${o.order_id}/cancel`, 'POST')); } catch (e: any) { setError(e.message); } }}>Cancel order</button>}
            {(o.status === 'DELIVERED' || o.status === 'CANCELLED') && <button className="quiet" onClick={() => onGenie(`Order the same again: ${o.items.map((i) => `${i.quantity} ${i.name}`).join(', ')} from ${o.restaurant.name}`)}>Order again</button>}
          </p>
        </li>))}</ul>
    </main>
  );
}
