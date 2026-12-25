import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { createEvalUser, issueToken, logIn, revokeToken, signUp, updateProfile, userByToken, type User } from './auth.ts';
import { CITIES } from './cities.ts';
import { Commerce } from './commerce.ts';
import { config } from './config.ts';
import type { Db } from './db.ts';
import { AppError } from './errors.ts';
import { TRACKED_ALLERGENS } from './guardrails.ts';
import { buildMcpServer } from './mcp.ts';
import { clearChat, loadChat, runGenie } from './agent/genie.ts';
import { pickLlm, type Llm } from './agent/llm.ts';

const profile = z.object({
  name: z.string().trim().max(80).optional(),
  address: z.string().trim().max(160).optional(),
  city: z.string().max(40).optional(),
  area: z.string().max(60).optional(),
  diet: z.string().max(20).optional(),
  allergens: z.array(z.string().max(40)).max(20).optional(),
  budget: z.number().int().positive().max(100000).nullish(),
});
const signup = profile.extend({ email: z.email('Enter a valid email.'), password: z.string().min(8, 'Use at least 8 characters for the password.').max(200) });
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const searchQuery = z.object({
  query: z.string().max(200).optional(), cuisine: z.string().max(40).optional(), veg_only: bool.optional(), include_closed: bool.optional(),
  max_price: z.coerce.number().positive().optional(), min_rating: z.coerce.number().min(0).max(5).optional(),
  max_eta_minutes: z.coerce.number().positive().optional(), min_spice: z.coerce.number().optional(), max_spice: z.coerce.number().optional(),
  sort: z.enum(['relevance', 'price', 'rating', 'eta']).optional(), limit: z.coerce.number().int().min(1).max(20).optional(),
});

const COOKIE = 'twiggy_session';
const cookieToken = (req: Request) => /(?:^|;\s*)twiggy_session=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
const bearer = (req: Request) => /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')?.[1];

type Authed = Request & { user: User; token: string };

export function createApp(db: Db, opts: { llm?: Llm } = {}) {
  const app = express();
  const commerce = new Commerce(db);
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': null } } }));
  app.use(express.json({ limit: '100kb' }));

  const limit = (perMinute: number, byUser = false) => rateLimit({
    windowMs: 60_000, limit: perMinute, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => (byUser && (req as Authed).user?.id) || ipKeyGenerator(req.ip ?? ''),
    message: { error: 'TOO_MANY_REQUESTS', message: 'Too many requests. Wait a minute and try again.' },
  });

  const auth = async (req: Request, res: Response, next: NextFunction) => {
    const token = bearer(req) ?? cookieToken(req);
    const user = token ? await userByToken(db, token) : null;
    if (!user) throw new AppError('NOT_LOGGED_IN', 'Log in first.', 401);
    Object.assign(req, { user, token });
    next();
  };
  const startSession = async (res: Response, user: User) => {
    res.cookie(COOKIE, await issueToken(db, user.id, 'session'), { httpOnly: true, sameSite: 'lax', secure: config.production, maxAge: 30 * 864e5, path: '/' });
    res.json({ user });
  };
  const u = (req: Request) => (req as unknown as Authed).user;

  app.get('/healthz', async (_req, res) => { await db.query('SELECT 1'); res.json({ ok: true }); });

  // Contract used by the automated tests
  app.post('/api/eval/token', limit(120), async (req, res) => {
    const user = await createEvalUser(db, profile.parse(req.body ?? {}) as any);
    res.json({ token: await issueToken(db, user.id, 'mcp', 7) });
  });

  // MCP: stateless Streamable HTTP, one server per request, bound to the token's user
  app.post('/mcp', async (req, res) => {
    const token = bearer(req);
    const user = token ? await userByToken(db, token) : null;
    if (!user) {
      res.status(401).set('WWW-Authenticate', 'Bearer realm="twiggy"').json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Send a valid Twiggy token as Authorization: Bearer <token>.' } });
      return;
    }
    const server = buildMcpServer(commerce, user);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { void transport.close(); void server.close(); });
    await server.connect(transport as any);
    await transport.handleRequest(req, res, req.body);
  });
  app.all('/mcp', (_req, res) => { res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Use POST.' } }); });

  // Accounts
  app.get('/api/options', (_req, res) => { res.json({ cities: Object.fromEntries(Object.entries(CITIES).map(([c, a]) => [c, a.map((x) => x.name)])), allergens: TRACKED_ALLERGENS }); });
  app.post('/api/auth/signup', limit(10), async (req, res) => startSession(res, await signUp(db, signup.parse(req.body) as any)));
  app.post('/api/auth/login', limit(10), async (req, res) => {
    const b = z.object({ email: z.string().max(200), password: z.string().max(200) }).parse(req.body);
    await startSession(res, await logIn(db, b.email, b.password));
  });
  app.post('/api/auth/logout', auth, async (req, res) => { await revokeToken(db, (req as unknown as Authed).token); res.clearCookie(COOKIE, { path: '/' }).json({ ok: true }); });
  app.get(['/api/profile', '/api/me'], auth, (req, res) => { res.json({ user: u(req) }); });
  app.patch('/api/profile', auth, async (req, res) => { res.json({ user: await updateProfile(db, u(req), profile.parse(req.body) as any) }); });
  app.post('/api/mcp-token', auth, limit(10, true), async (req, res) => { res.json({ token: await issueToken(db, u(req).id, 'mcp', 30) }); });

  // Shop
  app.get('/api/restaurants', auth, async (req, res) => { res.json(await commerce.search(u(req), searchQuery.parse(req.query))); });
  app.get('/api/restaurants/:id/menu', auth, async (req, res) => { res.json(await commerce.menu(u(req), String(req.params.id))); });
  app.get('/api/cart', auth, async (req, res) => { res.json(await commerce.cart(u(req))); });
  app.post('/api/cart/items', auth, async (req, res) => {
    const b = z.object({ dish_id: z.string().max(20), quantity: z.number().int().min(1).max(20).default(1), replace_cart: z.boolean().optional() }).parse(req.body);
    res.json(await commerce.addToCart(u(req), b));
  });
  app.patch('/api/cart/items/:dishId', auth, async (req, res) => {
    const { quantity } = z.object({ quantity: z.number().int().min(0).max(20) }).parse(req.body);
    res.json(await commerce.updateCart(u(req), { dish_id: String(req.params.dishId), quantity }));
  });
  app.post('/api/orders/preview', auth, async (req, res) => { res.json(await commerce.preview(u(req))); });
  app.post('/api/orders', auth, async (req, res) => {
    const b = z.object({ confirmation_id: z.string().max(100), high_value_confirmed: z.boolean().optional() }).parse(req.body);
    res.json(await commerce.place(u(req), b.confirmation_id, b.high_value_confirmed));
  });
  app.get('/api/orders', auth, async (req, res) => { res.json({ orders: await commerce.orders(u(req)) }); });
  app.get('/api/orders/:id', auth, async (req, res) => { res.json(await commerce.track(u(req), String(req.params.id))); });
  app.post('/api/orders/:id/cancel', auth, async (req, res) => { res.json(await commerce.cancel(u(req), String(req.params.id))); });

  // Server-sent events
  const sse = (res: Response) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    return (data: unknown) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(data)}\n\n`); };
  };

  /** One order: its current state at once, then each change, closing when it is finished. */
  app.get('/api/orders/:id/stream', auth, async (req, res) => {
    const id = String(req.params.id);
    let order = await commerce.track(u(req), id);
    const send = sse(res);
    const finished = () => order.status === 'DELIVERED' || order.status === 'CANCELLED';
    send({ type: 'order_status', order });
    if (finished()) { res.end(); return; }
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const next = await commerce.track(u(req), id);
        if (next.status !== order.status) { order = next; send({ type: 'order_status', order }); }
        if (finished()) { clearInterval(timer); res.end(); }
      } catch (e) { console.error('Order stream failed:', e); } finally { busy = false; }
    }, 1000);
    res.on('close', () => clearInterval(timer));
  });

  /** Pushes each order status change, so the chat can announce it. */
  app.get('/api/events', auth, (req, res) => {
    const send = sse(res);
    const seen = new Map<string, string>();
    let first = true, busy = false, ticks = 0;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        for (const o of await commerce.orders(u(req), 5)) {
          if (!first && seen.get(o.order_id) !== o.status) send({ type: 'order_status', order: o });
          seen.set(o.order_id, o.status);
        }
        first = false;
        if (++ticks % 8 === 0) res.write(': keep-alive\n\n');
      } catch (e) { console.error('Order updates failed:', e); } finally { busy = false; }
    };
    void tick();
    const timer = setInterval(tick, 2500);
    res.on('close', () => clearInterval(timer));
  });

  // Genie
  let llm = opts.llm;
  const model = () => (llm ??= pickLlm());
  const busy = new Set<string>();
  app.get('/api/chat', auth, async (req, res) => { res.json({ messages: (await loadChat(db, u(req).id)).log }); });
  app.delete('/api/chat', auth, async (req, res) => { await clearChat(db, u(req).id); res.json({ ok: true }); });
  app.post('/api/chat', limit(200), auth, limit(20, true), async (req, res) => {
    const { message } = z.object({ message: z.string().trim().min(1).max(1000) }).parse(req.body);
    const user = u(req);
    const chosen = model(); // fails early, before the stream starts, when no key is set
    if (busy.has(user.id)) throw new AppError('STILL_WORKING', 'Genie is still answering your last message.', 409);
    busy.add(user.id);
    const stop = new AbortController();
    res.on('close', () => { if (!res.writableEnded) stop.abort(); });
    const send = sse(res);
    try {
      await runGenie({ db, commerce, llm: chosen }, user, message, send, stop.signal);
    } catch (e) {
      if (!(e instanceof AppError)) console.error('Chat failed:', e);
      send({ type: 'error', code: e instanceof AppError ? e.code : 'INTERNAL', message: e instanceof AppError ? e.message : 'Something went wrong. Try again.' });
    } finally {
      busy.delete(user.id);
      res.end();
    }
  });

  app.use('/api', () => { throw new AppError('NOT_FOUND', 'There is nothing at this address.', 404); });

  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*path}', (_req, res) => { res.sendFile('index.html', { root: dist }); });
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) { res.end(); return; }
    if (err instanceof AppError) { res.status(err.status).json({ error: err.code, message: err.message, ...err.details }); return; }
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'BAD_INPUT', message: err.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ` : '') + i.message).join(' ') }); return; }
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') { res.status(err.status).json({ error: 'BAD_INPUT', message: 'The request body could not be read.' }); return; }
    console.error(err);
    res.status(500).json({ error: 'INTERNAL', message: 'Something went wrong. Try again.' });
  });
  return app;
}
