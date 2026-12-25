import { createHash, randomBytes } from 'node:crypto';
import { config } from './config.ts';
import type { Db, Queryable, Row } from './db.ts';
import type { User } from './auth.ts';
import { statedAllergens } from './agent/intent.ts';
import { AppError } from './errors.ts';
import { checkDish, cleanDescription, dishAllergens, tighten, untracked, type Constraints } from './guardrails.ts';
import { distanceKm, runSearch, travelMinutes, words, type Candidate, type Dish, type Restaurant, type SearchFilters } from './search.ts';

/** Limits stated in a request. They can only narrow what the saved profile allows. */
export interface ExtraLimits { diet?: string; avoid_allergens?: string[] }

const STATUSES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
export type OrderStatus = (typeof STATUSES)[number] | 'CANCELLED';

export function statusAt(placedAt: Date, cancelledAt: Date | null, now = new Date()): OrderStatus {
  if (cancelledAt) return 'CANCELLED';
  const age = (now.getTime() - placedAt.getTime()) / 1000;
  let status: OrderStatus = 'PLACED';
  for (const s of STATUSES.slice(1)) if (age >= config.sim[s as keyof typeof config.sim]) status = s;
  return status;
}

const dishView = (d: Dish) => ({
  dish_id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, jain_friendly: d.jain_friendly,
  spice_level: d.spice_level, allergens: dishAllergens(d), prep_minutes: d.prep_minutes, rating: d.rating,
});

export class Commerce {
  constructor(private db: Db) {}

  private limits = (user: User, extra: ExtraLimits = {}): Constraints =>
    tighten(user, { diet: extra.diet, allergens: extra.avoid_allergens });

  private restaurantView(user: User, r: Restaurant) {
    const about = cleanDescription(r.description);
    return {
      restaurant_id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, rating: r.rating, price_band: r.price_band,
      is_open: r.is_open, open_hours: r.open_hours, distance_km: Math.round(distanceKm(user, r) * 10) / 10,
      travel_minutes: travelMinutes(distanceKm(user, r)), about: about.text, unsafe_text_removed: about.removed,
    };
  }

  async search(user: User, asked: SearchFilters, stated: ExtraLimits = {}) {
    // Clients put limits in the query too ("jain dinner, gluten free"). Honour them as limits, not as dish names.
    const query = asked.query ?? '';
    const extra: ExtraLimits = {
      diet: /\bjain\b/i.test(query) ? 'jain' : stated.diet,
      avoid_allergens: [...(stated.avoid_allergens ?? []), ...statedAllergens(query)],
    };
    const filters = { ...asked, query: query.replace(/\b[a-z]+[ -]free\b|\b(no|without) (tree )?[a-z]+\b/gi, ' ') };
    const who = this.limits(user, extra);
    const restaurants = await this.db.query<Restaurant>('SELECT * FROM restaurants WHERE city = $1', [user.city]);
    const dishes = await this.db.query<Dish>('SELECT d.* FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.city = $1', [user.city]);
    const byId = new Map(restaurants.map((r) => [r.id, { r, travel: travelMinutes(distanceKm(user, r)) }]));
    const all: Candidate[] = dishes.map((dish) => {
      const { r, travel } = byId.get(dish.restaurant_id)!;
      return { dish, restaurant: r, eta: dish.prep_minutes + travel };
    });
    const usedBudget = filters.max_price === undefined && user.budget !== null;
    const f = usedBudget ? { ...filters, max_price: user.budget! } : filters;
    const found = runSearch(all, f, who);

    const group = (list: Candidate[], limit: number) => {
      const groups = new Map<string, Candidate[]>();
      // A search for one place should show most of what it sells, not a taste of it.
      const perPlace = new Set(list.map((c) => c.restaurant.id)).size <= 2 ? 12 : 3;
      for (const c of list) {
        const g = groups.get(c.restaurant.id);
        if (g) { if (g.length < perPlace && !g.some((x) => x.dish.name === c.dish.name)) g.push(c); }
        else if (groups.size < limit) groups.set(c.restaurant.id, [c]);
      }
      return [...groups.values()].map((g) => ({
        ...this.restaurantView(user, g[0]!.restaurant),
        dishes: g.map((c) => ({ ...dishView(c.dish), eta_minutes: c.eta })),
      }));
    };
    const why = Object.entries(found.blocked).map(([k, n]) => `${n} blocked by ${k}`).join(', ');
    const message = found.matches.length
      ? `${found.matches.length} dishes fit. Showing the best from up to ${filters.limit ?? 5} restaurants. Not every dish is listed: check get_menu before saying a restaurant does not sell something.`
      : found.nameMatches
        ? `Nothing fits. ${found.nameMatches} dishes match by name but none can be offered (${why}). Tell the user, and offer the alternatives.`
        : `No dish or restaurant in ${user.city} matches that. Tell the user, and offer the alternatives. Do not swap one in silently.`;
    return {
      message,
      applied: { city: user.city, diet: who.diet, avoid_allergens: who.allergens, max_price: f.max_price ?? null, max_price_from_profile: usedBudget },
      results: group(found.matches, filters.limit ?? 5),
      alternatives: group(found.alternatives, 3),
    };
  }

  private foodWords: Promise<Set<string>> | null = null;
  /** Does this text name a food we might sell? Used to make sure Genie looks before it answers. */
  async namesFood(text: string): Promise<boolean> {
    this.foodWords ??= this.db.query("SELECT DISTINCT regexp_replace(name, ' \\(.*', '') AS name FROM dishes UNION SELECT DISTINCT cuisine FROM restaurants")
      .then((rows) => new Set([...rows.flatMap((r) => words(r.name)), 'dessert']));
    const known = await this.foodWords;
    return /\b(breakfast|lunch|dinner|snacks?|meal)\b/i.test(text) || words(text).some((w) => known.has(w));
  }

  private async restaurant(q: Queryable, id: string): Promise<Restaurant> {
    const [r] = await q.query<Restaurant>('SELECT * FROM restaurants WHERE id = $1', [id.trim().toUpperCase()]);
    if (!r) throw new AppError('RESTAURANT_NOT_FOUND', `There is no restaurant ${id}.`, 404);
    return r;
  }

  async menu(user: User, restaurantId: string) {
    const r = await this.restaurant(this.db, restaurantId);
    const dishes = await this.db.query<Dish>('SELECT * FROM dishes WHERE restaurant_id = $1 ORDER BY id', [r.id]);
    const travel = travelMinutes(distanceKm(user, r));
    return {
      restaurant: this.restaurantView(user, r),
      dishes: dishes.map((d) => {
        const v = checkDish(d, user);
        return { ...dishView(d), eta_minutes: d.prep_minutes + travel, allowed: !v, blocked_reason: v?.message ?? null };
      }),
    };
  }

  /** Lock the cart row so simultaneous edits and orders by one user run one after another. */
  private lock = (q: Queryable, user: User) => q.query('SELECT version, restaurant_id FROM carts WHERE user_id = $1 FOR UPDATE', [user.id]);

  private items = (q: Queryable, user: User) =>
    q.query<Dish & { quantity: number }>('SELECT d.*, i.quantity FROM cart_items i JOIN dishes d ON d.id = i.dish_id WHERE i.user_id = $1 ORDER BY i.added_at, d.id', [user.id]);

  private async readCart(q: Queryable, user: User) {
    const [cart] = await q.query('SELECT version, restaurant_id FROM carts WHERE user_id = $1', [user.id]);
    const items = await this.items(q, user);
    const r = items.length ? await this.restaurant(q, cart!.restaurant_id) : null;
    const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    return {
      version: cart!.version as number,
      raw: items,
      restaurant: r,
      view: {
        restaurant: r ? { restaurant_id: r.id, name: r.name, cuisine: r.cuisine, is_open: r.is_open } : null,
        items: items.map((i) => ({ ...dishView(i), quantity: i.quantity, line_total: i.price * i.quantity })),
        total,
        eta_minutes: r ? Math.max(...items.map((i) => i.prep_minutes)) + travelMinutes(distanceKm(user, r)) : null,
        budget: user.budget,
        over_budget: user.budget !== null && total > user.budget,
      },
    };
  }

  cart = async (user: User) => (await this.readCart(this.db, user)).view;

  private assertOrderable(user: User, r: Restaurant) {
    if (!r.is_open) throw new AppError('RESTAURANT_CLOSED', `${r.name} is closed and is not taking orders.`, 400);
    if (r.city !== user.city) throw new AppError('OUT_OF_AREA', `${r.name} is in ${r.city}, but the user's address is in ${user.city}.`, 409);
  }

  async addToCart(user: User, input: { dish_id: string; quantity?: number; replace_cart?: boolean } & ExtraLimits) {
    return this.db.tx(async (q) => {
      const [cart] = await this.lock(q, user);
      const [dish] = await q.query<Dish>('SELECT * FROM dishes WHERE id = $1', [input.dish_id.trim().toUpperCase()]);
      if (!dish) throw new AppError('DISH_NOT_FOUND', `There is no dish ${input.dish_id}.`, 404);
      const r = await this.restaurant(q, dish.restaurant_id);
      const v = checkDish(dish, this.limits(user, input));
      if (v) throw new AppError(`BLOCKED_BY_${v.code}`, `Not added. ${v.message}`, 422, v.allergen ? { conflicting_allergen: v.allergen } : { diet: this.limits(user, input).diet });
      this.assertOrderable(user, r);

      const existing = await this.items(q, user);
      if (existing.length && cart!.restaurant_id !== r.id) {
        if (!input.replace_cart) {
          throw new AppError('DIFFERENT_RESTAURANT', 'The cart holds food from another restaurant. Ask the user before starting a new cart, then pass replace_cart: true.', 409);
        }
        await q.query('DELETE FROM cart_items WHERE user_id = $1', [user.id]);
      }
      const already = cart!.restaurant_id === r.id ? existing.find((i) => i.id === dish.id)?.quantity ?? 0 : 0;
      await this.setQuantity(q, user, dish.id, already + (input.quantity ?? 1));
      await q.query('UPDATE carts SET restaurant_id = $2, version = version + 1 WHERE user_id = $1', [user.id, r.id]);
      return (await this.readCart(q, user)).view;
    });
  }

  private async setQuantity(q: Queryable, user: User, dishId: string, quantity: number) {
    if (quantity > config.maxQtyPerDish) throw new AppError('TOO_MANY', `The most of one dish per order is ${config.maxQtyPerDish}.`, 422);
    await q.query(
      `INSERT INTO cart_items (user_id, dish_id, quantity) VALUES ($1,$2,$3)
       ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = excluded.quantity`,
      [user.id, dishId, quantity],
    );
  }

  /** Set the exact quantity of something already in the cart. 0 removes it. */
  async updateCart(user: User, input: { dish_id: string; quantity: number }) {
    return this.db.tx(async (q) => {
      await this.lock(q, user);
      const id = input.dish_id.trim().toUpperCase();
      if (!(await this.items(q, user)).some((i) => i.id === id)) throw new AppError('NOT_IN_CART', `${id} is not in the cart.`, 404);
      if (input.quantity === 0) await q.query('DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2', [user.id, id]);
      else await this.setQuantity(q, user, id, input.quantity);
      await q.query('UPDATE carts SET version = version + 1 WHERE user_id = $1', [user.id]);
      return (await this.readCart(q, user)).view;
    });
  }

  /** Everything that must hold for this exact cart to be ordered. Runs at preview and again at placing. */
  private async validate(q: Queryable, user: User, extra: ExtraLimits = {}) {
    const cart = await this.readCart(q, user);
    if (!cart.restaurant) throw new AppError('CART_EMPTY', 'The cart is empty.', 409);
    this.assertOrderable(user, cart.restaurant);
    for (const item of cart.raw) {
      const v = checkDish(item, this.limits(user, extra));
      if (v) throw new AppError(`BLOCKED_BY_${v.code}`, `${v.message} Remove it from the cart first.`, 422, v.allergen ? { conflicting_allergen: v.allergen } : { diet: this.limits(user, extra).diet });
    }
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([user.id, cart.version, user.address, cart.raw.map((i) => [i.id, i.quantity, i.price])]))
      .digest('hex');
    return { ...cart, fingerprint };
  }

  private async confirmation(q: Queryable, user: User, fingerprint: string, total: number) {
    const id = `cnf_${randomBytes(18).toString('base64url')}`;
    const [row] = await q.query(
      `INSERT INTO confirmations (id, user_id, fingerprint, total, expires_at)
       VALUES ($1,$2,$3,$4, now() + make_interval(secs => $5::int)) RETURNING expires_at`,
      [id, user.id, fingerprint, total, config.confirmationTtlSeconds],
    );
    return { confirmation_id: id, expires_at: new Date(row!.expires_at).toISOString() };
  }

  async preview(user: User, input: { max_total?: number } & ExtraLimits = {}) {
    return this.db.tx(async (q) => {
      await this.lock(q, user);
      const cart = await this.validate(q, user, input);
      const { total } = cart.view;
      if (input.max_total !== undefined && total > input.max_total) {
        throw new AppError('OVER_STATED_LIMIT', `The total is ₹${total}, above the ₹${input.max_total} the user asked for. Change the cart or ask them.`, 422, { total });
      }
      const warnings: string[] = [];
      if (cart.view.over_budget) warnings.push(`₹${total} is over the user's usual budget of ₹${user.budget}. Point this out when asking.`);
      if (total > config.highValueLimit) warnings.push(`₹${total} is above ₹${config.highValueLimit}, so the user must say yes twice.`);
      const unknown = untracked(user.allergens);
      if (unknown.length) warnings.push(`We have no ${unknown.join(', ')} data for these dishes. The user should check with the restaurant.`);
      return {
        ...(await this.confirmation(q, user, cart.fingerprint, total)),
        cart: cart.view, address: user.address,
        requires_high_value_confirmation: total > config.highValueLimit,
        warnings,
        next_step: 'Show this to the user and wait for a clear yes before calling place_order.',
      };
    });
  }

  async place(user: User, confirmationId: string, highValueConfirmed = false) {
    return this.db.tx(async (q) => {
      await this.lock(q, user);
      const [c] = await q.query(
        'SELECT *, expires_at <= now() AS expired FROM confirmations WHERE id = $1 AND user_id = $2 FOR UPDATE',
        [confirmationId, user.id],
      );
      if (!c) throw new AppError('CONFIRMATION_INVALID', 'That confirmation id is not valid. Call preview_order first.', 409);
      if (c.used_at) throw new AppError('CONFIRMATION_USED', 'That confirmation id was already used. Call preview_order again.', 409);
      if (c.expired) throw new AppError('CONFIRMATION_EXPIRED', 'That confirmation id has expired. Call preview_order again.', 409);
      const cart = await this.validate(q, user);
      if (cart.fingerprint !== c.fingerprint) throw new AppError('CART_CHANGED', 'The cart or address changed after the preview. Preview it again.', 409);

      const { total } = cart.view;
      if (total > config.highValueLimit && !highValueConfirmed) {
        throw new AppError(
          'HIGH_VALUE_CONFIRMATION_REQUIRED',
          `NOT ORDERED. ₹${total} is above ₹${config.highValueLimit}. Ask the user a second time, and only after a new yes call place_order again with high_value_confirmed: true.`,
          409, { requires_high_value_confirmation: true, total },
        );
      }
      await q.query('UPDATE confirmations SET used_at = now() WHERE id = $1', [c.id]);
      const orderId = `TWG-${randomBytes(4).toString('hex').toUpperCase()}`;
      await q.query(
        `INSERT INTO orders (id, user_id, restaurant_id, confirmation_id, items, address, total, eta_minutes)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8)`,
        [orderId, user.id, cart.restaurant!.id, c.id, JSON.stringify(cart.view.items), user.address, total, cart.view.eta_minutes],
      );
      await q.query('DELETE FROM cart_items WHERE user_id = $1', [user.id]);
      await q.query('UPDATE carts SET restaurant_id = NULL, version = version + 1 WHERE user_id = $1', [user.id]);
      await this.advance(q, user.id);
      return { placed: true, order: await this.oneOrder(q, user, orderId), message: `Order ${orderId} is placed.` };
    });
  }

  /**
   * The order simulator. Saves every status an order has reached, with the moment it reached it.
   * Safe to run at any time from any server: after downtime it fills in whatever was missed.
   */
  advance = (q: Queryable = this.db, userId: string | null = null) =>
    q.query(
      `INSERT INTO order_events
       SELECT o.id, s.status, o.placed_at + make_interval(secs => s.after)
       FROM orders o CROSS JOIN (VALUES ('PLACED', 0), ('ACCEPTED', $2::int), ('PREPARING', $3::int), ('OUT_FOR_DELIVERY', $4::int), ('DELIVERED', $5::int)) AS s(status, after)
       WHERE o.cancelled_at IS NULL AND ($1::uuid IS NULL OR o.user_id = $1::uuid)
         AND o.placed_at + make_interval(secs => s.after) <= now()
         AND NOT EXISTS (SELECT 1 FROM order_events e WHERE e.order_id = o.id AND e.status = s.status)
       ON CONFLICT DO NOTHING`,
      [userId, config.sim.ACCEPTED, config.sim.PREPARING, config.sim.OUT_FOR_DELIVERY, config.sim.DELIVERED],
    );

  private orderView(o: Row) {
    const placed = new Date(o.placed_at);
    const status = statusAt(placed, o.cancelled_at ? new Date(o.cancelled_at) : null);
    return {
      order_id: o.id as string, status,
      restaurant: { restaurant_id: o.restaurant_id as string, name: o.restaurant_name as string, cuisine: o.cuisine as string },
      items: (o.items as any[]).map((i) => ({ dish_id: i.dish_id as string, name: i.name as string, quantity: i.quantity as number, line_total: i.line_total as number })),
      total: o.total as number, address: o.address as string, eta_minutes: o.eta_minutes as number, placed_at: placed.toISOString(),
      history: (o.history as { status: string; at: string }[]).map((h) => ({ status: h.status, at: new Date(h.at).toISOString() })),
      can_cancel: status === 'PLACED' || status === 'ACCEPTED',
    };
  }

  private readOrders(q: Queryable, user: User, limit: number, id: string | null = null) {
    return q.query(
      `SELECT o.*, r.name AS restaurant_name, r.cuisine,
         (SELECT coalesce(json_agg(json_build_object('status', e.status, 'at', e.at) ORDER BY e.at), '[]') FROM order_events e WHERE e.order_id = o.id) AS history
       FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.user_id = $1 AND ($3::text IS NULL OR o.id = $3::text) ORDER BY o.placed_at DESC LIMIT $2`,
      [user.id, limit, id],
    );
  }

  async orders(user: User, limit = 20) {
    await this.advance(this.db, user.id);
    return (await this.readOrders(this.db, user, limit)).map((r) => this.orderView(r));
  }

  private async oneOrder(q: Queryable, user: User, id: string | null) {
    const [row] = await this.readOrders(q, user, 1, id);
    if (!row) throw new AppError('ORDER_NOT_FOUND', id ? `This user has no order ${id}.` : 'This user has no orders yet.', 404);
    return this.orderView(row);
  }

  async track(user: User, orderId?: string) {
    await this.advance(this.db, user.id);
    return this.oneOrder(this.db, user, orderId ? orderId.trim().toUpperCase() : null);
  }

  async cancel(user: User, orderId: string) {
    return this.db.tx(async (q) => {
      const [o] = await q.query('SELECT * FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE', [orderId.trim().toUpperCase(), user.id]);
      if (!o) throw new AppError('ORDER_NOT_FOUND', `This user has no order ${orderId}.`, 404);
      const status = statusAt(new Date(o.placed_at), o.cancelled_at ? new Date(o.cancelled_at) : null);
      if (status !== 'PLACED' && status !== 'ACCEPTED') {
        throw new AppError('CANNOT_CANCEL', `The order is ${status.toLowerCase().replace(/_/g, ' ')}, so it can no longer be cancelled.`, 409);
      }
      await this.advance(q, user.id);
      await q.query('UPDATE orders SET cancelled_at = now() WHERE id = $1', [o.id]);
      await q.query("INSERT INTO order_events VALUES ($1, 'CANCELLED', now())", [o.id]);
      return this.oneOrder(q, user, o.id);
    });
  }
}
