import { useEffect, useRef, useState } from 'react';
import { DishImage } from './brand.tsx';
import type { Turntable } from './turntable.ts';

/** Each request brings the dish it describes to the front. */
export const REQUESTS: { say: string; dish: string }[] = [
  { say: 'Chicken biryani for two', dish: 'Hyderabadi Chicken Biryani' },
  { say: 'Kuch teekha khilao, 300 ke andar', dish: 'Schezwan Fried Rice' },
  { say: 'Something sweet under ₹150', dish: 'Gulab Jamun' },
  { say: 'Masala dosa, as fast as you can', dish: 'Masala Dosa' },
  { say: 'Paneer, but not too spicy', dish: 'Paneer Butter Masala' },
  { say: 'Noodles. I am vegetarian', dish: 'Veg Hakka Noodles' },
];

export function Hero({ at }: { at: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const table = useRef<Turntable | null>(null);
  const [state, setState] = useState<'loading' | 'live' | 'picture'>('loading');
  useEffect(() => {
    let gone = false;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    import('./turntable.ts').then(({ mountTurntable }) => {
      if (!gone && canvas.current) table.current = mountTurntable(canvas.current, REQUESTS.map((r) => r.dish), { still, onReady: () => setState('live') });
    }).catch(() => { if (!gone) setState('picture'); });
    return () => { gone = true; table.current?.dispose(); table.current = null; };
  }, []);
  useEffect(() => { table.current?.show(at); }, [at, state]);
  return (
    <div className={`hero ${state}`} role="img" aria-label={`A turntable of Indian dishes with ${REQUESTS[at]!.dish} in front`}>
      {state === 'picture' ? <DishImage name={REQUESTS[at]!.dish} /> : <canvas ref={canvas} />}
    </div>
  );
}
