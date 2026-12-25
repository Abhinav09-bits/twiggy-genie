import type { ReactNode } from 'react';

/** Twiggy's mark: a bowl with a twig growing out of it. */
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="17" fill="#0b7a43" />
      <path d="M12 35h40a20 19 0 0 1-40 0z" fill="#fff" />
      <path d="M32 33V18" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
      <path d="M31 25c-9 1-14-3-15-11 9-1 14 3 15 11zM33 19c0-7 4-11 12-12 1 8-4 12-12 12z" fill="#ffc857" />
    </svg>
  );
}

const slug = (name: string) => name.replace(/ \(.*\)$/, '').toLowerCase().replace(/[^a-z]+/g, '-');
/** Pictures are rendered from the 3D models in food3d.ts. */
export function DishImage({ name, className = '' }: { name: string; className?: string }) {
  return <img className={`dish ${className}`} src={`/food/${slug(name)}.webp`} width={480} height={400} alt="" loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />;
}
/** Soft plate colours behind the food, one per cuisine. */
export const TINT: Record<string, string> = {
  'South Indian': '#e2f1dd', Chinese: '#fde4df', 'Street Food': '#ffedcc', Healthy: '#e8f4cf', 'North Indian': '#fde3d2', Seafood: '#d8eef4', Biryani: '#fdeac3', Desserts: '#fce2eb',
};
export const FACE: Record<string, string> = {
  'South Indian': 'Masala Dosa', Chinese: 'Veg Hakka Noodles', 'Street Food': 'Vada Pav', Healthy: 'Quinoa Salad', 'North Indian': 'Butter Chicken', Seafood: 'Prawn Curry', Biryani: 'Hyderabadi Chicken Biryani', Desserts: 'Gulab Jamun',
};

const PATHS = {
  chat: 'M4 5h16v11H9l-5 4z', shop: 'M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5', bag: 'M5 8h14l1 13H4zM8.5 8a3.5 3.5 0 0 1 7 0',
  pin: 'M12 21s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5', send: 'M12 20V5M5 11l7-7 7 7',
  mic: 'M12 15a3.5 3.5 0 0 0 3.5-3.5v-5a3.5 3.5 0 0 0-7 0v5A3.5 3.5 0 0 0 12 15zM5 11.5a7 7 0 0 0 14 0M12 18.5V22', back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9.5C7.5 20 4 17 4 12V6z', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.5-6.5 8-6.5s8 2.5 8 6.5',
  star: 'M12 3l2.8 5.8 6.200.9-4.5 4.400 1 6.300L12 17.5l-5.5 2.900 1-6.300L3 9.700l6.200-.9z',
};
export function Icon({ name, size = 20, fill = false }: { name: keyof typeof PATHS; size?: number; fill?: boolean }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}

type Tone = { ground: string; ink: string; accent: string };
export const CUISINE: Record<string, Tone> = {
  'South Indian': { ground: '#1f6b3a', ink: '#fbf3d6', accent: '#f2b632' },
  Chinese: { ground: '#a81f2d', ink: '#fdeccb', accent: '#f0b429' },
  'Street Food': { ground: '#e08a1e', ink: '#3a1606', accent: '#fff1cf' },
  Healthy: { ground: '#bcd98b', ink: '#1f4522', accent: '#e4572e' },
  'North Indian': { ground: '#7a2348', ink: '#fde6c8', accent: '#f29f3d' },
  Seafood: { ground: '#135e7c', ink: '#e8f6f4', accent: '#ff8d6b' },
  Biryani: { ground: '#4a2a63', ink: '#fbe7c0', accent: '#e8a93a' },
  Desserts: { ground: '#f2b8c6', ink: '#5c1a34', accent: '#fff6ea' },
};
export const tone = (cuisine: string): Tone => CUISINE[cuisine] ?? CUISINE['North Indian']!;

/** The first word of a restaurant's name picks its emblem. i = ink, a = accent. */
const EMBLEMS: Record<string, (i: string, a: string) => ReactNode> = {
  Dosa: (i, a) => <><path d="M15 42L43 14a8 8 0 0 1 11 11L26 53a8 8 0 0 1-11-11z" fill={i} /><circle cx="20.5" cy="47.5" r="4" stroke={a} strokeWidth="2.5" fill="none" /><path d="M31 39l14-14" stroke={a} strokeWidth="2.5" strokeLinecap="round" /><path d="M8 20h18a9 9 0 0 1-18 0z" fill={a} /></>,
  Urban: (i, a) => <><path d="M14 48V28h10v20zM27 48V16h11v32zM41 48V24h10v24z" fill={i} /><path d="M30 22h5M30 29h5M30 36h5M17 34h4M44 31h4M44 38h4" stroke={a} strokeWidth="3" /></>,
  Tadka: (i, a) => <><path d="M12 34h28a14 14 0 0 1-28 0z" fill={i} /><path d="M39 36l14-14" stroke={i} strokeWidth="5" strokeLinecap="round" /><path d="M20 28c-4-6 4-8 0-14M28 28c-4-6 4-8 0-14" stroke={a} strokeWidth="3" fill="none" strokeLinecap="round" /></>,
  Sweet: (i, a) => <><circle cx="24" cy="36" r="9" fill={i} /><circle cx="41" cy="36" r="9" fill={i} /><circle cx="32.5" cy="23" r="9" fill={a} /><path d="M12 48h41" stroke={i} strokeWidth="4" strokeLinecap="round" /></>,
  Chaat: (i, a) => <><path d="M11 33h42c-2 12-10 17-21 17s-19-5-21-17z" fill={i} /><circle cx="22" cy="26" r="7" fill={a} /><circle cx="35" cy="22" r="8" fill={a} /><circle cx="46" cy="28" r="5" fill={a} /></>,
  Spice: (i, a) => <><path d="M20 18c10-4 15 1 16 9 1 10 7 17 18 20-22 7-36-6-34-29z" fill={i} /><path d="M27 17c0-5-3-7-8-8M18 20c4-5 13-6 18-1" stroke={a} strokeWidth="4" fill="none" strokeLinecap="round" /></>,
  Tiffin: (i, a) => <><path d="M18 22h28v8H18zM18 32h28v8H18zM18 42h28v9H18z" fill={i} /><path d="M15 46V20c0-10 34-10 34 0v26" stroke={a} strokeWidth="3.5" fill="none" /></>,
  Dragon: (i, a) => <><path d="M11 32h42c-1 11-8 18-21 18S12 43 11 32z" fill={i} /><path d="M20 30c0-7 7-7 7 0M29 30c0-7 7-7 7 0M38 30c0-7 7-7 7 0" stroke={i} strokeWidth="3" fill="none" /><path d="M30 24L48 9M36 25L54 13" stroke={a} strokeWidth="3" strokeLinecap="round" /></>,
  Masala: (i, a) => <><path d="M14 30h34l-5 16c-1 4-23 4-24 0z" fill={i} /><path d="M32 28L46 11" stroke={a} strokeWidth="6" strokeLinecap="round" /><path d="M22 51h18" stroke={i} strokeWidth="4" strokeLinecap="round" /></>,
  Biryani: (i, a) => <><path d="M12 32c0 24 40 24 40 0z" fill={i} /><path d="M10 30h44" stroke={i} strokeWidth="5" strokeLinecap="round" /><path d="M17 26c4-11 26-11 30 0z" fill={a} /><circle cx="32" cy="14" r="3" fill={i} /></>,
  Coastal: (i, a) => <><path d="M10 30c10-14 26-14 34 0-8 14-24 14-34 0z" fill={i} /><path d="M42 30l12-9v18z" fill={i} /><circle cx="20" cy="28" r="2.5" fill={a} /><path d="M12 50c6-5 10 5 16 0s10 5 16 0 7 2 8 1" stroke={a} strokeWidth="3" fill="none" strokeLinecap="round" /></>,
  Royal: (i, a) => <><path d="M12 44l-2-24 12 10 10-16 10 16 12-10-2 24z" fill={i} /><path d="M12 50h40" stroke={a} strokeWidth="4" strokeLinecap="round" /><circle cx="32" cy="37" r="4" fill={a} /></>,
  Desi: (i, a) => <><path d="M24 14h16v5l-3 4c12 5 13 27-1 28h-8c-14-1-13-23-1-28l-3-4z" fill={i} /><path d="M16 36c6 5 10-5 16 0s10-5 16 0" stroke={a} strokeWidth="3" fill="none" /></>,
  Green: (i, a) => <><path d="M14 48C10 24 26 12 52 13c1 26-14 40-38 35z" fill={i} /><path d="M13 52c6-14 15-22 27-28" stroke={a} strokeWidth="3" fill="none" strokeLinecap="round" /></>,
  Grill: (i, a) => <><path d="M12 50L52 12M14 14l38 38" stroke={i} strokeWidth="3" strokeLinecap="round" /><path d="M20 32l9 9-6 6-9-9zM35 16l9 9-6 6-9-9z" fill={a} /><circle cx="24" cy="24" r="6" fill={i} /><circle cx="42" cy="42" r="6" fill={i} /></>,
};

/** The second word picks the shape of the board, the way shop signs differ down one street. */
const BOARDS: Record<string, string> = {
  Express: 'M6 16h84v64H6l8-10-8-11 8-11-8-11 8-11z',
  Point: 'M48 3l45 45-45 45L3 48z',
  Junction: 'M48 5a43 43 0 0 1 41 30h5v26h-5a43 43 0 0 1-82 0H2V35h5A43 43 0 0 1 48 5z',
  Kitchen: 'M48 4l11 8 13-3 5 13 13 5-3 13 8 11-8 11 3 13-13 5-5 13-13-3-11 8-11-8-13 3-5-13-13-5 3-13-8-11 8-11-3-13 13-5 5-13 13 3z',
  Cafe: 'M10 92V46a38 38 0 0 1 76 0v46z',
  Co: 'M48 5a43 43 0 1 1 0 86 43 43 0 0 1 0-86z',
  House: 'M48 4l42 30v58H6V34z',
  Darbar: 'M48 3c6 12 40 14 40 42v47H8V45C8 17 42 15 48 3z',
  Corner: 'M22 6h52l16 16v52L74 90H22L6 74V22z',
  Hub: 'M30 5h36l25 25v36L66 91H30L5 66V30z',
};

export function RestaurantLogo({ name, cuisine, size = 44 }: { name: string; cuisine: string; size?: number }) {
  const [first = '', second = ''] = name.split(' ');
  const t = tone(cuisine);
  const board = BOARDS[second] ?? BOARDS.Co!;
  return (
    <svg className="rlogo" width={size} height={size} viewBox="0 0 96 96" role="img" aria-label={`${name} logo`}>
      <path d={board} fill={t.ground} />
      <path d={board} fill="none" stroke={t.accent} strokeWidth="2.5" transform="translate(48 48) scale(.88) translate(-48 -48)" />
      <g transform="translate(17 19) scale(.96)">{(EMBLEMS[first] ?? EMBLEMS.Desi!)(t.ink, t.accent)}</g>
    </svg>
  );
}

/** The square-and-dot label Indian packaging uses, always with words beside it for screen readers. */
export function DietMark({ type }: { type: 'veg' | 'egg' | 'nonveg' }) {
  const color = { veg: '#1b7a34', egg: '#c98a00', nonveg: '#a3231f' }[type];
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" role="img" aria-label={{ veg: 'Veg', egg: 'Contains egg', nonveg: 'Non-veg' }[type]}>
      <rect x="1" y="1" width="14" height="14" fill="#fff" stroke={color} strokeWidth="1.8" />
      {type === 'nonveg' ? <path d="M8 4l4.500 8h-9z" fill={color} /> : <circle cx="8" cy="8" r="3.6" fill={color} />}
    </svg>
  );
}
export function Spice({ level }: { level: number }) {
  return level ? (
    <span className="spice" role="img" aria-label={`Spice ${level} of 5`}>
      {Array.from({ length: level }, (_, i) => <svg key={i} width="9" height="12" viewBox="0 0 9 12"><path d="M6 1c-1 0-2 1-2 2-3 1-4 5-3 8 5 0 7-4 6-8 0-1 0-2-1-2z" fill="#b8232f" /></svg>)}
    </span>
  ) : null;
}
