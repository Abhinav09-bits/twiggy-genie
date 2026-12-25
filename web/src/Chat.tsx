import { useEffect, useRef, useState } from 'react';
import { rupees, type Message, type Order, type User } from './api.ts';
import { DietMark, DishImage, Icon, Mark, TINT } from './brand.tsx';
import { Progress } from './Orders.tsx';
import { canListen, canSpeak, hush, listen } from './voice.ts';

const DOING: Record<string, string> = {
  search_restaurants: 'Looking around the city', get_menu: 'Reading the menu', add_to_cart: 'Adding to your bill', update_cart: 'Changing your bill',
  view_cart: 'Checking your bill', preview_order: 'Totalling it up', place_order: 'Placing the order', track_order: 'Finding your order', cancel_order: 'Cancelling', order_history: 'Remembering past orders',
};

const CRAVINGS: [string, string, string, string][] = [
  ['Biryani', 'Hyderabadi Chicken Biryani', 'Biryani', 'I am craving biryani'], ['Dosa', 'Masala Dosa', 'South Indian', 'Get me a good dosa'], ['Noodles', 'Veg Hakka Noodles', 'Chinese', 'I want noodles'],
  ['Paneer', 'Paneer Butter Masala', 'North Indian', 'Something with paneer'], ['Chaat', 'Pani Puri', 'Street Food', 'Some chaat please'], ['Dessert', 'Gulab Jamun', 'Desserts', 'Something sweet under ₹150'],
];
function idea() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date())) % 24;
  return h >= 5 && h < 11 ? 'Idli or dosa for breakfast, quickly' : h >= 11 && h < 16 ? 'A proper lunch under ₹300' : h >= 16 && h < 19 ? 'Something to go with evening chai' : 'Dinner under ₹350, not too heavy';
}

interface Props { user: User; messages: Message[]; busy: boolean; orders: Record<string, Order>; speakOn: boolean; setSpeakOn(v: boolean): void; onSend(t: string, spoken?: boolean): void; onClear(): void }
export function Chat({ user, messages, busy, orders, speakOn, setSpeakOn, onSend, onClear }: Props) {
  const [text, setText] = useState('');
  const [lang, setLang] = useState('en-IN');
  const [stop, setStop] = useState<(() => void) | null>(null);
  const [voiceError, setVoiceError] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages]);

  const send = (t: string, spoken = false) => { if (t.trim() && !busy) { onSend(t.trim(), spoken); setText(''); } };
  const mic = () => {
    if (stop) return stop();
    hush(); setVoiceError('');
    let heard = '';
    const halt = listen(lang, { text: (t) => { heard = t; setText(t); }, end: () => { setStop(null); send(heard, true); }, error: setVoiceError });
    setStop(() => halt);
  };
  const latestPreview = messages.findLastIndex((m) => m.preview);
  const settled = messages.findLastIndex((m) => m.order) > latestPreview;

  return (
    <section className="chat" aria-label="Chat with Genie">
      <div className="talk" role="log" aria-live="polite">
        {!messages.length && (
          <div className="welcome">
            <h1>What are you craving, {user.name.split(' ')[0]}?</h1>
            <div className="cravings">{CRAVINGS.map(([label, dish, cuisine, say]) => <button key={label} onClick={() => send(say)}><span style={{ background: TINT[cuisine] }}><DishImage name={dish} /></span>{label}</button>)}</div>
            <div className="ideas">{[idea(), 'Kuch teekha khilao, 300 ke andar'].map((i) => <button key={i} onClick={() => send(i)}>{i}</button>)}</div>
          </div>)}
        {messages.map((m, i) => m.role === 'user' ? <p key={i} className="said">{m.text}</p> : (
          <div key={i} className="genie"><Mark size={34} /><div>
            {!!m.tools?.length && (
              <details className="steps"><summary aria-label={`${m.tools.length} steps. Show details`}>
                {m.tools.map((t, j) => <span key={j} className={t.ok ? 'step' : 'step stopped'}>{!t.ok && <Icon name="shield" size={13} />}{t.name} <b>{t.guard ?? `${t.ms ?? 0} ms`}</b></span>)}</summary>
                <ol>{m.tools.map((t, j) => <li key={j} className={t.ok ? '' : 'stopped'}><b>{DOING[t.name] ?? t.name}</b> {t.summary}{t.ms ? `, ${t.ms} ms` : ''}</li>)}</ol>
              </details>)}
            {m.running && <p className="doing">{DOING[m.running] ?? 'Working'}</p>}
            {!m.text && !m.running && busy && i === messages.length - 1 && <p className="doing">Thinking</p>}
            {m.text && <p className={m.error ? 'error' : ''}>{m.text}</p>}
            {m.preview && (
              <div className="ticket">
                <ul>{m.preview.cart.items.map((x) => <li key={x.dish_id}><span className="thumb big" style={{ background: TINT[m.preview!.cart.restaurant!.cuisine] }}><DishImage name={x.name} /></span>
                  <span className="line"><b><DietMark type={x.veg_type} /> {x.name}</b><small>{x.quantity} × {rupees(x.price)}</small></span><span className="money">{rupees(x.line_total)}</span></li>)}</ul>
                <p className="ticket-to">From {m.preview.cart.restaurant!.name}, about {m.preview.cart.eta_minutes} min to {m.preview.address}</p>
                <p className="total"><span>Total</span><span>{rupees(m.preview.cart.total)}</span></p>
                {m.preview.warnings.length > 0 && m.preview.cart.over_budget && <p className="note">This is over your usual {rupees(m.preview.cart.budget!)}.</p>}
                {i === latestPreview && !settled && !busy && <div className="ticket-actions"><button className="primary" onClick={() => send('Yes, place the order')}>Yes, place the order</button><button className="quiet" onClick={() => input.current?.focus()}>Change something</button></div>}
              </div>)}
            {m.order && <div className="ticket"><Progress order={orders[m.order.order_id] ?? m.order} /></div>}
          </div></div>))}
        <div ref={end} />
      </div>
      <form className="counter" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        {voiceError && <p className="error" role="alert">{voiceError}</p>}
        <div className="counter-row">
          <textarea ref={input} rows={1} value={text} maxLength={1000} aria-label="Message to Genie" placeholder={stop ? 'Listening' : 'Paneer biryani, not too spicy'} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }} />
          {canListen && <button type="button" className={stop ? 'mic on' : 'mic'} aria-label={stop ? 'Stop listening' : 'Speak your order'} aria-pressed={!!stop} disabled={busy} onClick={mic}>
<Icon name="mic" /></button>}
          <button className="send" disabled={busy || !text.trim()} aria-label="Send"><Icon name="send" /></button>
        </div>
        <div className="counter-tools">
          {canListen && <label>Speaking<select value={lang} onChange={(e) => setLang(e.target.value)}><option value="en-IN">English or Hinglish</option><option value="hi-IN">हिन्दी</option></select></label>}
          {canSpeak && <label><input type="checkbox" checked={speakOn} onChange={(e) => { setSpeakOn(e.target.checked); if (!e.target.checked) hush(); }} />Read replies aloud</label>}
          {messages.length > 0 && <button type="button" className="link" disabled={busy} onClick={onClear}>Start a new chat</button>}
        </div>
      </form>
    </section>
  );
}
