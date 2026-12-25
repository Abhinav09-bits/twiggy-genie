import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, rupees, streamChat, type Cart, type Message, type Order, type User } from './api.ts';
import { Auth } from './Auth.tsx';
import { Bill } from './Bill.tsx';
import { Icon, Mark } from './brand.tsx';
import { Chat } from './Chat.tsx';
import { FoodRules } from './FoodRules.tsx';
import { Orders, Progress, SAY } from './Orders.tsx';
import { Profile } from './Profile.tsx';
import { Restaurants } from './Restaurants.tsx';
import { hush, speak } from './voice.ts';

const VIEWS = { genie: ['Genie', 'chat'], restaurants: ['Restaurants', 'shop'], orders: ['Orders', 'bag'], profile: ['Profile', 'user'] } as const;
type View = keyof typeof VIEWS;
const viewNow = (): View => { const h = location.hash.slice(1); return h in VIEWS ? (h as View) : 'genie'; };
const NO_CART: Cart = { restaurant: null, items: [], total: 0, eta_minutes: null, budget: null, over_budget: false };

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => { api('/me').then((r) => setUser(r.user), () => setUser(null)); }, []);
  if (user === undefined) return null;
  return user ? <Cafe user={user} setUser={setUser} key={user.id} /> : <Auth onUser={setUser} />;
}

function Cafe({ user, setUser }: { user: User; setUser(u: User | null): void }) {
  const [view, setView] = useState<View>(viewNow);
  const [cart, setCart] = useState<Cart>(NO_CART);
  const [orders, setOrders] = useState<Record<string, Order>>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [speakOn, setSpeakOn] = useState(false);
  const [billOpen, setBillOpen] = useState(false);
  const putOrder = useCallback((o: Order) => setOrders((all) => ({ ...all, [o.order_id]: o })), []);

  useEffect(() => {
    const go = () => { setView(viewNow()); setBillOpen(false); };
    addEventListener('hashchange', go);
    api('/cart').then(setCart, () => {});
    api('/chat').then((r) => setMessages(r.messages), () => {});
    const loadOrders = () => api('/orders').then((r) => setOrders(Object.fromEntries(r.orders.map((o: Order) => [o.order_id, o]))), () => {});
    void loadOrders();
    const events = new EventSource('/api/events');
    events.onopen = () => void loadOrders(); // catch up after a dropped connection
    events.onmessage = (e) => {
      const { order } = JSON.parse(e.data) as { order: Order };
      putOrder(order);
      if (SAY[order.status]) setMessages((m) => [...m, { role: 'genie', text: `${order.restaurant.name} ${SAY[order.status]}.` }]);
    };
    return () => { events.close(); removeEventListener('hashchange', go); hush(); };
  }, [putOrder]);

  const send = async (text: string, spoken = false) => {
    location.hash = 'genie';
    hush();
    setBusy(true);
    let mine: Message = { role: 'genie', text: '', tools: [] };
    // Status updates can arrive mid-answer, so find our own message by identity rather than position.
    setMessages((m) => [...m, { role: 'user', text }, mine]);
    const patch = (p: Partial<Message>) => { const old = mine; mine = { ...mine, ...p }; const now = mine; setMessages((m) => m.map((x) => (x === old ? now : x))); };
    try {
      await streamChat(text, (e) => {
        if (e.type === 'text') patch({ text: mine.text + e.delta, running: undefined });
        if (e.type === 'tool_start') patch({ running: e.name });
        if (e.type === 'tool_end') patch({ tools: [...mine.tools!, e.trace], running: undefined });
        if (e.type === 'cart') { setCart(e.cart); if (e.cart.items.length) patch({ preview: undefined }); }
        if (e.type === 'preview') patch({ preview: e.preview });
        if (e.type === 'order') { putOrder(e.order); patch({ order: e.order }); }
        if (e.type === 'error') patch({ text: e.message, error: true, running: undefined });
      });
      if ((speakOn || spoken) && mine.text) speak(mine.text);
    } catch (e: any) { patch({ text: e.message ?? 'Genie could not be reached. Try again.', error: true, running: undefined }); }
    finally { setBusy(false); }
  };

  const list = useMemo(() => Object.values(orders).sort((a, b) => b.placed_at.localeCompare(a.placed_at)), [orders]);
  const active = list.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED');
  const count = cart.items.reduce((n, i) => n + i.quantity, 0);
  return (
    <div className={count || active ? 'app docked' : 'app'}>
      <header className="bar">
        <a className="logo" href="#genie"><Mark size={34} />Twiggy</a>
        <nav aria-label="Main">{(Object.keys(VIEWS) as View[]).map((v) => <a key={v} href={`#${v}`} aria-current={v === view ? 'page' : undefined}><Icon name={VIEWS[v][1]} size={19} />{VIEWS[v][0]}</a>)}</nav>
        <a className="place" href="#profile" title="Change your address"><Icon name="pin" size={18} /><span>{user.address}</span></a>
      </header>
      <div className="floor">
        {view === 'genie' && <Chat {...{ user, messages, busy, orders, speakOn, setSpeakOn }} onSend={send} onClear={() => { void api('/chat', 'DELETE').then(() => setMessages([]), () => {}); }} />}
        {view === 'restaurants' && <Restaurants user={user} cart={cart} onCart={setCart} />}
        {view === 'orders' && <Orders orders={list} onChange={putOrder} onGenie={send} />}
        {view === 'profile' && <Profile user={user} onUser={(u) => { setUser(u); void api('/cart').then(setCart, () => {}); }} onLogOut={async () => { await api('/auth/logout', 'POST').catch(() => {}); setUser(null); }} />}
        <aside className={billOpen ? 'side open' : 'side'}>
          <Bill cart={cart} onCart={setCart} onOrder={(o) => { putOrder(o); setMessages((m) => [...m, { role: 'genie', text: 'Your order is placed.', order: o }]); location.hash = 'orders'; }} />
          {active && <section className="tracker"><h2>Your order now</h2><Progress order={active} /></section>}
          <FoodRules user={user} />
        </aside>
      </div>
      {billOpen && <button className="scrim" aria-label="Close cart" onClick={() => setBillOpen(false)} />}
      <button className="cart-bar" hidden={!count && !active} aria-expanded={billOpen} onClick={() => setBillOpen(!billOpen)}>{billOpen ? 'Close' : count ? <><span>{count} {count === 1 ? 'item' : 'items'}</span><span>View cart, {rupees(cart.total)}</span></> : <span>Track your order</span>}</button>
    </div>
  );
}
