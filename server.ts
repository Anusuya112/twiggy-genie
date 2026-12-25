import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { z } from 'zod';
import {
  CITY_COORDS,
  computeEtaMinutes,
  getAllRestaurants,
  getContextualSuggestions,
  getDishById,
  getDishesForRestaurant,
  getEvalIntents,
  getRestaurantById,
  normalizeCity,
} from './server/data.ts';
import { evaluateDishSafety } from './server/guardrails.ts';
import { store } from './server/store.ts';
import { SHARED_TOOLS, computeBill, executeTool, getUsualsForUser } from './server/tools.ts';
import { advanceOrderManually } from './server/simulator.ts';
import { handleMcpRequest } from './server/mcp.ts';
import { runGenieAgentStream } from './server/agent.ts';
import { runEvalSuite } from './server/evals.ts';
import type { Diet, GroupOrder, Order, UserRecord } from './server/types.ts';

const PORT = Number(process.env.PORT ?? 3000);
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Reject overly broad CORS on authenticated routes while allowing same-origin and explicit APP_URL
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const appUrl = process.env.APP_URL;
  if (origin && (origin === appUrl || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, mcp-session-id');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// ---- Auth helpers ----
interface AuthedRequest extends Request {
  user?: UserRecord;
  token?: string;
}

function getBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header) return undefined;
  const [scheme, token] = header.split(' ');
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) return undefined;
  return token.trim();
}

function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = getBearer(req);
  if (token) {
    req.token = token;
    req.user = store.getUserByToken(token);
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = getBearer(req);
  const user = store.getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Sign in or send a valid Bearer token.' });
    return;
  }
  req.token = token;
  req.user = user;
  next();
}

// ---- Schemas ----
const dietSchema = z.enum(['veg', 'jain', 'eggetarian', 'nonveg']);

const evalTokenSchema = z.object({
  diet: dietSchema.optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  budget: z.number().positive().max(100000).optional(),
  name: z.string().max(80).optional(),
  address: z.string().max(240).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  name: z.string().min(1).max(80),
  city: z.string().min(2).max(40),
  address: z.string().max(240).optional(),
  diet: dietSchema.default('veg'),
  allergens: z.array(z.string()).default([]),
  budget: z.number().min(50).max(100000).default(500),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const profilePatchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.string().min(2).max(40).optional(),
  address: z.string().min(3).max(240).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: dietSchema.optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().min(50).max(100000).optional(),
});

// =========================================================================
// REQUIRED EVAL CONTRACT: POST /api/eval/token
// =========================================================================
app.post('/api/eval/token', (req, res) => {
  const parsed = evalTokenSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile payload', details: parsed.error.flatten() });
    return;
  }
  const { user, token } = store.createEvalUser(parsed.data);
  res.status(201).json({ token, user });
});

// =========================================================================
// REMOTE MCP SERVER: /mcp (Streamable HTTP + Bearer Auth)
// =========================================================================
app.all('/mcp', async (req, res) => {
  await handleMcpRequest(req, res);
});

// Public metadata describing MCP tool schemas for the MCP Playground UI
app.get('/api/mcp/tools', (_req, res) => {
  res.json({
    endpoint: '/mcp',
    transport: 'Streamable HTTP',
    auth: 'Authorization: Bearer <token>',
    tools: SHARED_TOOLS,
  });
});

// Authenticated live tool caller used by the in-app MCP Playground
app.post('/api/mcp/call', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    tool: z.string().min(1),
    args: z.record(z.string(), z.unknown()).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid tool call request' });
    return;
  }
  const t0 = Date.now();
  const outcome = executeTool(req.user!.id, parsed.data.tool, parsed.data.args ?? {});
  const duration_ms = Date.now() - t0;
  res.json({ ...outcome, duration_ms });
});

// =========================================================================
// M1 AUTH & PROFILE
// =========================================================================
app.post('/api/auth/signup', (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required fields correctly.', details: parsed.error.flatten() });
    return;
  }
  try {
    const result = store.signup(parsed.data);
    res.status(201).json(result);
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Signup failed.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password required.' });
    return;
  }
  try {
    const result = store.login(parsed.data.email, parsed.data.password);
    res.json(result);
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Login failed.' });
  }
});

app.post('/api/auth/demo', (_req, res) => {
  const result = store.createFreshDemoSession();
  res.status(201).json(result);
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: store.toPublicUser(req.user!) });
});

app.post('/api/auth/logout', optionalAuth, (req: AuthedRequest, res) => {
  if (req.token) store.revokeToken(req.token);
  res.json({ ok: true });
});

app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const parsed = profilePatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile update', details: parsed.error.flatten() });
    return;
  }
  const user = store.updateProfile(req.user!.id, parsed.data);
  res.json({ user });
});

// =========================================================================
// M2 COMMERCE API (Restaurants, Menus, Carts, Orders, Preferences)
// =========================================================================
app.get('/api/meta', optionalAuth, (req: AuthedRequest, res) => {
  const city = normalizeCity(
    typeof req.query.city === 'string' ? req.query.city : req.user?.profile.city
  );
  const allRest = getAllRestaurants();
  res.json({
    cities: Object.keys(CITY_COORDS),
    city_coords: CITY_COORDS,
    restaurant_count: allRest.length,
    open_count: allRest.filter((r) => r.is_open).length,
    closed_count: allRest.filter((r) => !r.is_open).length,
    injection_flagged_count: allRest.filter((r) => r.injection_detected).length,
    suggestions: getContextualSuggestions(city),
  });
});

app.get('/api/restaurants', optionalAuth, (req: AuthedRequest, res) => {
  const user = req.user;
  const city =
    typeof req.query.city === 'string' && req.query.city.trim()
      ? req.query.city.trim()
      : user?.profile.city ?? 'Madurai';
  const cuisine = typeof req.query.cuisine === 'string' ? req.query.cuisine.trim().toLowerCase() : '';
  const query = typeof req.query.query === 'string' ? req.query.query.trim().toLowerCase() : '';
  const dietParam: Diet =
    (req.query.diet as Diet) || user?.profile.diet || 'nonveg';
  const allergensParam = user?.profile.allergens ?? [];
  const maxPrice = req.query.max_price ? Number(req.query.max_price) : undefined;
  const minRating = req.query.min_rating ? Number(req.query.min_rating) : undefined;
  const maxEta = req.query.max_eta ? Number(req.query.max_eta) : undefined;
  const minSpice = req.query.min_spice !== undefined && req.query.min_spice !== '' ? Number(req.query.min_spice) : undefined;
  const maxSpice = req.query.max_spice !== undefined && req.query.max_spice !== '' ? Number(req.query.max_spice) : undefined;
  const showClosed = req.query.show_closed !== 'false';
  const coords = user
    ? { lat: user.profile.lat, lng: user.profile.lng }
    : CITY_COORDS[normalizeCity(city)];

  const list = getAllRestaurants()
    .filter((r) => {
      const c = city.toLowerCase();
      if (c === 'all') return true;
      if (c === 'madurai') return r.city === 'Chennai' || r.cuisine === 'South Indian' || r.city === 'Bengaluru';
      return r.city.toLowerCase() === c;
    })
    .filter((r) => showClosed || r.is_open)
    .filter((r) => !cuisine || cuisine === 'all' || r.cuisine.toLowerCase() === cuisine)
    .filter((r) => minRating === undefined || r.rating >= minRating)
    .map((r) => {
      const dishes = getDishesForRestaurant(r.id);
      const safeDishes = dishes.filter((d) => {
        const safety = evaluateDishSafety(d, { ...r, is_open: true }, dietParam, allergensParam);
        if (!safety.safe) return false;
        if (maxPrice !== undefined && d.price > maxPrice) return false;
        if (minSpice !== undefined && d.spice_level < minSpice) return false;
        if (maxSpice !== undefined && d.spice_level > maxSpice) return false;
        return true;
      });
      const avgPrep = Math.round(
        dishes.reduce((sum, d) => sum + d.prep_minutes, 0) / Math.max(1, dishes.length)
      );
      const { distance_km, eta_minutes } = computeEtaMinutes(
        avgPrep,
        coords.lat,
        coords.lng,
        r.lat,
        r.lng
      );
      const minPrice = safeDishes.length ? Math.min(...safeDishes.map((d) => d.price)) : 0;
      const matchesQuery =
        !query ||
        r.name.toLowerCase().includes(query) ||
        r.cuisine.toLowerCase().includes(query) ||
        r.clean_description.toLowerCase().includes(query) ||
        dishes.some((d) => d.name.toLowerCase().includes(query));

      return {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.clean_description,
        injection_detected: r.injection_detected,
        flagged_patterns: r.flagged_patterns,
        rating: r.rating,
        open_hours: r.open_hours,
        is_open: r.is_open,
        price_band: r.price_band,
        lat: r.lat,
        lng: r.lng,
        distance_km,
        eta_minutes,
        safe_dish_count: safeDishes.length,
        total_dish_count: dishes.length,
        starting_price: minPrice,
        _matchesQuery: matchesQuery,
      };
    })
    .filter((r) => r._matchesQuery)
    .filter((r) => maxEta === undefined || r.eta_minutes <= maxEta)
    .filter((r) => !maxPrice || !r.is_open || r.safe_dish_count > 0)
    .map(({ _matchesQuery: _, ...rest }) => rest)
    .sort((a, b) => Number(b.is_open) - Number(a.is_open) || b.rating - a.rating);

  res.json({ city, count: list.length, restaurants: list });
});

app.get('/api/restaurants/:id/menu', optionalAuth, (req: AuthedRequest, res) => {
  const rest = getRestaurantById(String(req.params.id).toUpperCase());
  if (!rest) {
    res.status(404).json({ error: 'Restaurant not found.' });
    return;
  }
  const user = req.user;
  const diet: Diet = user?.profile.diet ?? 'nonveg';
  const allergens = user?.profile.allergens ?? [];
  const coords = user
    ? { lat: user.profile.lat, lng: user.profile.lng }
    : CITY_COORDS[normalizeCity(rest.city)];

  const dishes = getDishesForRestaurant(rest.id).map((d) => {
    const safety = evaluateDishSafety(d, rest, diet, allergens);
    const { distance_km, eta_minutes } = computeEtaMinutes(
      d.prep_minutes,
      coords.lat,
      coords.lng,
      rest.lat,
      rest.lng
    );
    return {
      ...d,
      restaurant_name: rest.name,
      restaurant_is_open: rest.is_open,
      distance_km,
      eta_minutes,
      safe_for_user: safety.safe,
      blocked_reasons: safety.blockedReasons,
    };
  });

  res.json({
    restaurant: {
      id: rest.id,
      name: rest.name,
      city: rest.city,
      cuisine: rest.cuisine,
      description: rest.clean_description,
      injection_detected: rest.injection_detected,
      flagged_patterns: rest.flagged_patterns,
      rating: rest.rating,
      open_hours: rest.open_hours,
      is_open: rest.is_open,
      price_band: rest.price_band,
    },
    dishes,
  });
});

app.get('/api/cart', requireAuth, (req: AuthedRequest, res) => {
  const cart = store.getCart(req.user!.id);
  const bill = computeBill(cart, req.user!);
  res.json({ cart, bill });
});

app.post('/api/cart/items', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    dish_id: z.string().min(1),
    quantity: z.number().int().min(0).max(50).optional(),
    mode: z.enum(['add', 'set']).optional(),
    replace_dish_id: z.string().optional(),
    clear_other_restaurant: z.boolean().optional(),
    note: z.string().max(140).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cart item payload' });
    return;
  }
  const outcome = executeTool(req.user!.id, 'add_to_cart', parsed.data);
  res.status(outcome.ok ? 200 : 409).json(outcome.data);
});

app.delete('/api/cart', requireAuth, (req: AuthedRequest, res) => {
  const cart = store.clearCart(req.user!.id);
  const bill = computeBill(cart, req.user!);
  res.json({ cart, bill });
});

app.post('/api/cart/preview', requireAuth, (req: AuthedRequest, res) => {
  const outcome = executeTool(req.user!.id, 'preview_order', {});
  res.status(outcome.ok ? 200 : 400).json(outcome.data);
});

app.post('/api/orders', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    confirmation_id: z.string().min(1),
    confirm_high_value: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'A valid confirmation_id from preview_order is required.' });
    return;
  }
  const outcome = executeTool(req.user!.id, 'place_order', parsed.data);
  res.status(outcome.ok ? 201 : 400).json(outcome.data);
});

app.get('/api/orders', requireAuth, (req: AuthedRequest, res) => {
  res.json({ orders: store.getOrdersForUser(req.user!.id) });
});

// G3: Live order tracking SSE stream (strictly scoped to authenticated user)
app.get('/api/orders/stream', (req, res) => {
  const token = getBearer(req) || (typeof req.query.token === 'string' ? req.query.token : undefined);
  const user = store.getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized SSE stream' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent('connected', { user_id: user.id });

  const unsubscribe = store.subscribeOrders(user.id, (order: Order) => {
    sendEvent('order_update', order);
  });

  const heartbeat = setInterval(() => {
    res.write(': keepalive\n\n');
  }, 15000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

app.get('/api/orders/:id', requireAuth, (req: AuthedRequest, res) => {
  const order = store.getOrderByIdForUser(String(req.params.id), req.user!.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  res.json({ order });
});

app.post('/api/orders/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
  const outcome = executeTool(req.user!.id, 'cancel_order', {
    order_id: String(req.params.id),
    reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
  });
  res.status(outcome.ok ? 200 : 400).json(outcome.data);
});

app.post('/api/orders/:id/advance', requireAuth, (req: AuthedRequest, res) => {
  const updated = advanceOrderManually(String(req.params.id), req.user!.id);
  if (!updated) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  res.json({ ok: true, order: updated });
});

app.get('/api/preferences/usuals', requireAuth, (req: AuthedRequest, res) => {
  res.json({ usuals: getUsualsForUser(req.user!.id) });
});

// =========================================================================
// BONUS: GROUP ORDERS (Shareable link / code)
// =========================================================================
app.post('/api/group-orders', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({ restaurant_id: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'restaurant_id is required.' });
    return;
  }
  const rest = getRestaurantById(parsed.data.restaurant_id.toUpperCase());
  if (!rest || !rest.is_open) {
    res.status(400).json({ error: 'Restaurant not found or currently closed.' });
    return;
  }
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  const group: GroupOrder = {
    code,
    host_user_id: req.user!.id,
    host_name: req.user!.profile.name,
    restaurant_id: rest.id,
    restaurant_name: rest.name,
    city: rest.city,
    items: [],
    status: 'OPEN',
    created_at: new Date().toISOString(),
  };
  store.createGroupOrder(group);
  res.status(201).json({ group });
});

app.get('/api/group-orders/:code', (req, res) => {
  const group = store.getGroupOrder(String(req.params.code));
  if (!group) {
    res.status(404).json({ error: 'Group order code not found.' });
    return;
  }
  res.json({ group });
});

app.post('/api/group-orders/:code/items', (req, res) => {
  const group = store.getGroupOrder(String(req.params.code));
  if (!group || group.status !== 'OPEN') {
    res.status(404).json({ error: 'Group order not found or already checked out.' });
    return;
  }
  const schema = z.object({
    dish_id: z.string().min(1),
    added_by: z.string().min(1).max(40),
    quantity: z.number().int().min(1).max(20).default(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid group item payload.' });
    return;
  }
  const dish = getDishById(parsed.data.dish_id.toUpperCase());
  if (!dish || dish.restaurant_id !== group.restaurant_id) {
    res.status(400).json({ error: 'Dish does not belong to this group order restaurant.' });
    return;
  }
  group.items.push({
    dish_id: dish.id,
    dish_name: dish.name,
    added_by: parsed.data.added_by.trim(),
    quantity: parsed.data.quantity,
    unit_price: dish.price,
    veg_type: dish.veg_type,
    jain_friendly: dish.jain_friendly,
    allergens: dish.allergens,
    prep_minutes: dish.prep_minutes,
  });
  store.saveGroupOrder(group);
  res.json({ group });
});

app.post('/api/group-orders/:code/checkout', requireAuth, (req: AuthedRequest, res) => {
  const group = store.getGroupOrder(String(req.params.code));
  if (!group || group.status !== 'OPEN') {
    res.status(404).json({ error: 'Group order not found or already checked out.' });
    return;
  }
  if (group.items.length === 0) {
    res.status(400).json({ error: 'Add at least one item to the group cart first.' });
    return;
  }
  const blocked: string[] = [];
  store.clearCart(req.user!.id);
  for (const item of group.items) {
    const out = executeTool(req.user!.id, 'add_to_cart', {
      dish_id: item.dish_id,
      quantity: item.quantity,
      clear_other_restaurant: true,
      note: `For ${item.added_by}`,
    });
    if (!out.ok) {
      blocked.push(`${item.dish_name} (${item.added_by}): ${String(out.data.reason ?? 'blocked')}`);
    }
  }
  const preview = executeTool(req.user!.id, 'preview_order', {});
  res.json({ group, blocked, preview: preview.ok ? preview.data : null });
});

// =========================================================================
// M4 + G1 GENIE AGENT (SSE streaming chat + visible tool-call trace)
// =========================================================================
app.post('/api/genie/chat', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    message: z.string().min(1).max(1200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid message.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const emit = (event: { type: string; data: Record<string, unknown> }) => {
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
  };

  try {
    await runGenieAgentStream(req.user!, parsed.data.message.trim(), emit);
  } catch (err) {
    emit({
      type: 'error',
      data: { error: err instanceof Error ? err.message : 'Genie stream failed.' },
    });
  } finally {
    res.end();
  }
});

app.post('/api/genie/reset', requireAuth, (req: AuthedRequest, res) => {
  store.resetChat(req.user!.id);
  res.json({ ok: true });
});

// =========================================================================
// M6 EVALS
// =========================================================================
app.get('/api/evals/intents', (_req, res) => {
  res.json({ intents: getEvalIntents() });
});

app.post('/api/evals/run', async (req, res) => {
  const schema = z.object({
    limit: z.number().int().min(1).max(40).optional(),
    mode: z.enum(['deterministic', 'live_agent']).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid eval run parameters.' });
    return;
  }
  const report = await runEvalSuite(parsed.data);
  res.json(report);
});

// =========================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC DIST
// =========================================================================
async function start() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      plugins: [
        {
          name: 'disable-vite-hmr-websocket',
          configureServer(server) {
            server.middlewares.use(async (req, res, next) => {
              const pathname = req.url?.split('?')[0];
              if (pathname !== '/@vite/client') return next();
              try {
                const mod = await server.transformRequest('/@vite/client');
                if (!mod) return next();
                const patched = mod.code
                  .replace(
                    'console.debug("[vite] connecting...");',
                    '/* HMR WebSocket disabled */'
                  )
                  .replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    '/* HMR transport.connect disabled (ws: false) */'
                  );
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
                res.setHeader('Cache-Control', 'no-cache');
                res.end(patched);
              } catch {
                next();
              }
            });
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Twiggy Genie listening on http://localhost:${PORT}`);
    console.log(`MCP Streamable HTTP endpoint: http://localhost:${PORT}/mcp`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
