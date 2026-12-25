export interface User { id: string; email: string | null; name: string; address: string; city: string; diet: string; allergens: string[]; budget: number | null }
export interface Dish { dish_id: string; name: string; price: number; veg_type: 'veg' | 'egg' | 'nonveg'; jain_friendly: boolean; spice_level: number; allergens: string[]; prep_minutes: number; rating: number; eta_minutes?: number; allowed?: boolean; blocked_reason?: string | null }
export interface Restaurant { restaurant_id: string; name: string; city: string; cuisine: string; rating: number; is_open: boolean; open_hours: string; distance_km: number; travel_minutes: number; about: string; dishes?: Dish[] }
export interface Cart { restaurant: { restaurant_id: string; name: string; cuisine: string; is_open: boolean } | null; items: (Dish & { quantity: number; line_total: number })[]; total: number; eta_minutes: number | null; budget: number | null; over_budget: boolean }
export interface Preview { confirmation_id: string; cart: Cart; address: string; requires_high_value_confirmation: boolean; warnings: string[] }
export interface Order { order_id: string; status: string; restaurant: { restaurant_id: string; name: string; cuisine: string }; items: { dish_id: string; name: string; quantity: number; line_total: number }[]; total: number; address: string; eta_minutes: number; placed_at: string; can_cancel: boolean }
export interface Trace { name: string; ok: boolean; summary: string; ms?: number; guard?: string }
export interface Message { role: 'user' | 'genie'; text: string; tools?: Trace[]; preview?: Preview; order?: Order; running?: string; error?: boolean }

export class ApiError extends Error { constructor(public code: string, message: string) { super(message); } }

async function fail(res: Response): Promise<never> {
  const body = await res.json().catch(() => null);
  throw new ApiError(body?.error ?? 'HTTP', body?.message ?? 'Twiggy could not be reached. Check your connection and try again.');
}
export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new ApiError('OFFLINE', 'Twiggy could not be reached. Check your connection and try again.'); }
  return res.ok ? res.json() : fail(res);
}

export async function streamChat(message: string, onEvent: (e: any) => void) {
  const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message }) });
  if (!res.ok || !res.body) return fail(res);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    let end;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (line.startsWith('data: ')) onEvent(JSON.parse(line.slice(6)));
    }
  }
}
export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
export const nice = (s: string) => s.replace(/_/g, ' ');
