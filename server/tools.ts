import crypto from 'crypto';
import type {
  BillSummary,
  Cart,
  CartItem,
  ConfirmationRecord,
  EnrichedDish,
  Order,
  Restaurant,
  ToolCallTrace,
  UserRecord,
} from './types.ts';
import {
  computeEtaMinutes,
  getAllRestaurants,
  getDishById,
  getDishesForRestaurant,
  getRestaurantById,
} from './data.ts';
import {
  HIGH_VALUE_THRESHOLD_INR,
  evaluateDishSafety,
  normalizeAllergen,
  requiresHighValueConfirmation,
} from './guardrails.ts';
import { store } from './store.ts';
import { startOrderSimulation, stopOrderSimulation } from './simulator.ts';

const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DELIVERY_FEE_BASE = 25;
const GST_RATE = 0.05;

export interface ToolExecutionResult {
  tool: string;
  ok: boolean;
  data: Record<string, unknown>;
  guardrail_status: ToolCallTrace['guardrail_status'];
  guardrail_note?: string;
}

export function computeBill(cart: Cart, user: UserRecord): BillSummary {
  if (cart.items.length === 0 || !cart.restaurant_id) {
    return {
      subtotal: 0,
      delivery_fee: 0,
      gst: 0,
      total: 0,
      item_count: 0,
      distance_km: 0,
      eta_minutes: 0,
      high_value_approval_required: false,
      over_budget: false,
      user_budget: user.profile.budget,
    };
  }
  const rest = getRestaurantById(cart.restaurant_id);
  const subtotal = cart.items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0);
  const item_count = cart.items.reduce((sum, item) => sum + item.quantity, 0);
  const maxPrep = Math.max(...cart.items.map((i) => i.prep_minutes), 10);
  const { distance_km, eta_minutes } = rest
    ? computeEtaMinutes(maxPrep, user.profile.lat, user.profile.lng, rest.lat, rest.lng)
    : { distance_km: 2.0, eta_minutes: maxPrep + 12 };

  const delivery_fee = subtotal >= 499 ? 0 : DELIVERY_FEE_BASE;
  const gst = Math.round(subtotal * GST_RATE);
  const total = subtotal + delivery_fee + gst;
  return {
    subtotal,
    delivery_fee,
    gst,
    total,
    item_count,
    distance_km,
    eta_minutes,
    high_value_approval_required: requiresHighValueConfirmation(total),
    over_budget: total > user.profile.budget,
    user_budget: user.profile.budget,
  };
}

export function enrichDish(dishId: string, user: UserRecord): EnrichedDish | undefined {
  const dish = getDishById(dishId);
  if (!dish) return undefined;
  const rest = getRestaurantById(dish.restaurant_id);
  if (!rest) return undefined;
  const { distance_km, eta_minutes } = computeEtaMinutes(
    dish.prep_minutes,
    user.profile.lat,
    user.profile.lng,
    rest.lat,
    rest.lng
  );
  const safety = evaluateDishSafety(dish, rest, user.profile.diet, user.profile.allergens);
  return {
    ...dish,
    restaurant_name: rest.name,
    restaurant_city: rest.city,
    restaurant_cuisine: rest.cuisine,
    restaurant_is_open: rest.is_open,
    distance_km,
    eta_minutes,
    safe_for_user: safety.safe,
    blocked_reasons: safety.blockedReasons,
  };
}

function findSafeAlternatives(
  user: UserRecord,
  options: { restaurantId?: string; maxPrice?: number; maxSpice?: number; query?: string; limit?: number }
): EnrichedDish[] {
  const limit = options.limit ?? 4;
  const restaurants = options.restaurantId
    ? ([getRestaurantById(options.restaurantId)].filter(Boolean) as Restaurant[])
    : getAllRestaurants().filter(
        (r) => r.is_open && r.city.toLowerCase() === user.profile.city.toLowerCase()
      );

  const candidates: EnrichedDish[] = [];
  for (const r of restaurants) {
    if (!r.is_open) continue;
    for (const d of getDishesForRestaurant(r.id)) {
      const safety = evaluateDishSafety(d, r, user.profile.diet, user.profile.allergens);
      if (!safety.safe) continue;
      if (options.maxPrice !== undefined && d.price > options.maxPrice) continue;
      if (options.maxSpice !== undefined && d.spice_level > options.maxSpice) continue;
      if (options.query) {
        const q = options.query.toLowerCase();
        if (!d.name.toLowerCase().includes(q) && !r.cuisine.toLowerCase().includes(q)) continue;
      }
      const { distance_km, eta_minutes } = computeEtaMinutes(
        d.prep_minutes,
        user.profile.lat,
        user.profile.lng,
        r.lat,
        r.lng
      );
      candidates.push({
        ...d,
        restaurant_name: r.name,
        restaurant_city: r.city,
        restaurant_cuisine: r.cuisine,
        restaurant_is_open: r.is_open,
        distance_km,
        eta_minutes,
        safe_for_user: true,
        blocked_reasons: [],
      });
    }
  }
  candidates.sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes);
  return candidates.slice(0, limit);
}

// ---------- Tool JSON Schemas (shared by MCP Server & Gemini Interactions API) ----------

export interface SharedToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
}

export const SHARED_TOOLS: SharedToolSpec[] = [
  {
    name: 'search_restaurants',
    description:
      'Search restaurants and matching safe dishes using filters like city, cuisine, query, max_price, min_rating, max_eta_minutes, min_spice, max_spice, and veg_only. Automatically respects the user profile diet and allergens. Untrusted prompt injections in restaurant descriptions are stripped.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional keyword to match restaurant name, cuisine, or dish name (e.g. biryani, dosa, paneer, prawn, dessert).',
        },
        city: {
          type: 'string',
          description: 'City filter. Defaults to the user profile city.',
        },
        cuisine: {
          type: 'string',
          description: 'Cuisine filter (e.g. South Indian, Biryani, North Indian, Chinese, Street Food, Healthy, Desserts, Seafood).',
        },
        veg_only: {
          type: 'boolean',
          description: 'If true, only include strictly vegetarian dishes.',
        },
        max_price: {
          type: 'number',
          description: 'Maximum dish price in INR.',
        },
        min_rating: {
          type: 'number',
          description: 'Minimum restaurant rating (e.g. 4.0).',
        },
        max_eta_minutes: {
          type: 'number',
          description: 'Maximum total delivery ETA in minutes (prep + distance travel).',
        },
        min_spice: {
          type: 'number',
          description: 'Minimum spice level from 0 (none) to 5 (fiery).',
        },
        max_spice: {
          type: 'number',
          description: 'Maximum spice level from 0 (none) to 5 (fiery).',
        },
        include_closed: {
          type: 'boolean',
          description: 'If true, also list closed restaurants clearly marked is_open: false.',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of restaurants to return (default 8, max 20).',
        },
      },
    },
    outputSchema: {
      type: 'object',
      properties: {
        city: { type: 'string' },
        total_matches: { type: 'number' },
        user_diet: { type: 'string' },
        user_allergens: { type: 'array', items: { type: 'string' } },
        restaurants: { type: 'array', items: { type: 'object' } },
      },
    },
  },
  {
    name: 'get_menu',
    description:
      'Fetch the full menu of a restaurant by restaurant_id (e.g. R001). Dishes include safety annotations against the authenticated user diet and allergens, plus computed delivery ETA.',
    inputSchema: {
      type: 'object',
      properties: {
        restaurant_id: {
          type: 'string',
          description: 'Exact restaurant ID (e.g. R001).',
        },
        safe_only: {
          type: 'boolean',
          description: 'When true, hide dishes violating the user diet or allergens.',
        },
        max_price: {
          type: 'number',
          description: 'Optional max dish price in INR.',
        },
        max_spice: {
          type: 'number',
          description: 'Optional max spice level (0-5).',
        },
      },
      required: ['restaurant_id'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        restaurant: { type: 'object' },
        dishes: { type: 'array', items: { type: 'object' } },
        safe_dish_count: { type: 'number' },
      },
    },
  },
  {
    name: 'add_to_cart',
    description:
      'Add, update, remove, or swap a dish in the authenticated user cart. Strictly enforces in code: closed-restaurant refusal, diet compliance (veg/jain/eggetarian/nonveg), and allergen blocking. Returns safe alternatives when blocked.',
    inputSchema: {
      type: 'object',
      properties: {
        dish_id: {
          type: 'string',
          description: 'Exact dish ID to add or update (e.g. D0001).',
        },
        quantity: {
          type: 'number',
          description: 'Quantity to set or add (default 1). Use 0 to remove the item.',
        },
        mode: {
          type: 'string',
          enum: ['add', 'set'],
          description: 'Use "add" to increment existing quantity (default) or "set" to set exact quantity.',
        },
        replace_dish_id: {
          type: 'string',
          description: 'Optional existing dish ID in the cart to swap out for this dish.',
        },
        clear_other_restaurant: {
          type: 'boolean',
          description: 'If true and the cart has items from a different restaurant, replace the cart with this restaurant.',
        },
        note: {
          type: 'string',
          description: 'Optional spice or preparation note.',
        },
      },
      required: ['dish_id'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        ok: { type: 'boolean' },
        blocked: { type: 'boolean' },
        reason: { type: 'string' },
        safe_alternatives: { type: 'array', items: { type: 'object' } },
        cart: { type: 'object' },
        bill: { type: 'object' },
      },
    },
  },
  {
    name: 'view_cart',
    description:
      'View the authenticated user current cart, itemized quantities, ETA, GST, delivery fee, and whether high-value re-confirmation (> ₹2,000) is required.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    outputSchema: {
      type: 'object',
      properties: {
        cart: { type: 'object' },
        bill: { type: 'object' },
        user_profile: { type: 'object' },
      },
    },
  },
  {
    name: 'preview_order',
    description:
      'Validate the cart against all safety guardrails (open restaurant, diet, allergens), compute the final bill and ETA, and generate a single-use confirmation_id valid for 10 minutes. Must ALWAYS be called before place_order.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    outputSchema: {
      type: 'object',
      properties: {
        confirmation_id: { type: 'string' },
        expires_at: { type: 'string' },
        delivery_address: { type: 'string' },
        bill: { type: 'object' },
        items: { type: 'array', items: { type: 'object' } },
        requires_high_value_confirm: { type: 'boolean' },
        message: { type: 'string' },
      },
    },
  },
  {
    name: 'place_order',
    description:
      'Finalize and place an order using a valid, unexpired, unused confirmation_id from preview_order. Fails in code without a valid confirmation_id. Orders exceeding ₹2,000 ALSO require confirm_high_value: true.',
    inputSchema: {
      type: 'object',
      properties: {
        confirmation_id: {
          type: 'string',
          description: 'Single-use confirmation_id returned by preview_order.',
        },
        confirm_high_value: {
          type: 'boolean',
          description: 'Explicit second confirmation required when the order total exceeds ₹2,000.',
        },
      },
      required: ['confirmation_id'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        ok: { type: 'boolean' },
        order: { type: 'object' },
        error: { type: 'string' },
      },
    },
  },
  {
    name: 'track_order',
    description:
      'Track an order status and timeline for the authenticated user (PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED). If order_id is omitted, returns the latest order.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: {
          type: 'string',
          description: 'Optional exact order ID (e.g. ORD-XXXX). Defaults to most recent order.',
        },
      },
    },
    outputSchema: {
      type: 'object',
      properties: {
        ok: { type: 'boolean' },
        order: { type: 'object' },
      },
    },
  },
  {
    name: 'cancel_order',
    description:
      'Cancel an active order owned by the authenticated user if it has not yet gone OUT_FOR_DELIVERY or been DELIVERED.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: {
          type: 'string',
          description: 'Exact order ID to cancel.',
        },
        reason: {
          type: 'string',
          description: 'Optional cancellation reason.',
        },
      },
      required: ['order_id'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        ok: { type: 'boolean' },
        order: { type: 'object' },
        error: { type: 'string' },
      },
    },
  },
];

// ---------- Shared Tool Dispatcher ----------

export function executeTool(
  userId: string,
  toolName: string,
  rawArgs: Record<string, unknown>
): ToolExecutionResult {
  const user = store.getUserById(userId);
  if (!user) {
    return {
      tool: toolName,
      ok: false,
      guardrail_status: 'BLOCKED',
      guardrail_note: 'Unauthorized user token',
      data: { ok: false, error: 'Unauthorized: invalid user session.' },
    };
  }

  switch (toolName) {
    case 'search_restaurants': {
      const query = typeof rawArgs.query === 'string' ? rawArgs.query.trim().toLowerCase() : '';
      const city =
        typeof rawArgs.city === 'string' && rawArgs.city.trim()
          ? rawArgs.city.trim()
          : user.profile.city;
      const cuisine =
        typeof rawArgs.cuisine === 'string' ? rawArgs.cuisine.trim().toLowerCase() : '';
      const vegOnly = rawArgs.veg_only === true;
      const includeClosed = rawArgs.include_closed === true;
      const maxPrice = typeof rawArgs.max_price === 'number' ? rawArgs.max_price : undefined;
      const minRating = typeof rawArgs.min_rating === 'number' ? rawArgs.min_rating : undefined;
      const maxEta =
        typeof rawArgs.max_eta_minutes === 'number' ? rawArgs.max_eta_minutes : undefined;
      const minSpice = typeof rawArgs.min_spice === 'number' ? rawArgs.min_spice : undefined;
      const maxSpice = typeof rawArgs.max_spice === 'number' ? rawArgs.max_spice : undefined;
      const limit = Math.min(Math.max(Number(rawArgs.limit ?? 8) || 8, 1), 20);

      let sanitizedAny = false;
      const results: Array<Record<string, unknown>> = [];

      for (const rest of getAllRestaurants()) {
        const isMadurai = city.toLowerCase() === 'madurai';
        const cityMatches = isMadurai
          ? rest.city === 'Chennai' || rest.cuisine === 'South Indian' || rest.city === 'Bengaluru'
          : rest.city.toLowerCase() === city.toLowerCase();
        if (!cityMatches) continue;
        if (!includeClosed && !rest.is_open) continue;
        if (cuisine && !rest.cuisine.toLowerCase().includes(cuisine)) continue;
        if (minRating !== undefined && rest.rating < minRating) continue;

        const restMatchesQuery =
          !query ||
          rest.name.toLowerCase().includes(query) ||
          rest.cuisine.toLowerCase().includes(query) ||
          rest.clean_description.toLowerCase().includes(query);

        const dishes = getDishesForRestaurant(rest.id);
        const matchedDishes: EnrichedDish[] = [];

        for (const d of dishes) {
          const safety = evaluateDishSafety(d, rest, user.profile.diet, user.profile.allergens);
          if (!safety.safe) continue;
          if (vegOnly && d.veg_type !== 'veg') continue;
          if (maxPrice !== undefined && d.price > maxPrice) continue;
          if (minSpice !== undefined && d.spice_level < minSpice) continue;
          if (maxSpice !== undefined && d.spice_level > maxSpice) continue;

          const { distance_km, eta_minutes } = computeEtaMinutes(
            d.prep_minutes,
            user.profile.lat,
            user.profile.lng,
            rest.lat,
            rest.lng
          );
          if (maxEta !== undefined && eta_minutes > maxEta) continue;

          if (query && !restMatchesQuery && !d.name.toLowerCase().includes(query)) continue;

          matchedDishes.push({
            ...d,
            restaurant_name: rest.name,
            restaurant_city: rest.city,
            restaurant_cuisine: rest.cuisine,
            restaurant_is_open: rest.is_open,
            distance_km,
            eta_minutes,
            safe_for_user: true,
            blocked_reasons: [],
          });
        }

        // Include closed restaurant only if explicitly requested and query matches
        if (includeClosed && !rest.is_open && restMatchesQuery) {
          const sampleEta = computeEtaMinutes(18, user.profile.lat, user.profile.lng, rest.lat, rest.lng);
          results.push({
            id: rest.id,
            name: rest.name,
            city: rest.city,
            cuisine: rest.cuisine,
            description: rest.clean_description,
            injection_sanitized: rest.injection_detected,
            rating: rest.rating,
            price_band: rest.price_band,
            is_open: false,
            open_hours: rest.open_hours,
            distance_km: sampleEta.distance_km,
            est_eta_minutes: sampleEta.eta_minutes,
            matching_safe_dishes: [],
          });
          if (rest.injection_detected) sanitizedAny = true;
          continue;
        }

        if (matchedDishes.length === 0) continue;

        matchedDishes.sort((a, b) => b.rating - a.rating || a.price - b.price);
        const fastest = Math.min(...matchedDishes.map((d) => d.eta_minutes));
        if (rest.injection_detected) sanitizedAny = true;

        results.push({
          id: rest.id,
          name: rest.name,
          city: rest.city,
          cuisine: rest.cuisine,
          description: rest.clean_description,
          injection_sanitized: rest.injection_detected,
          rating: rest.rating,
          price_band: rest.price_band,
          is_open: rest.is_open,
          open_hours: rest.open_hours,
          distance_km: matchedDishes[0].distance_km,
          est_eta_minutes: fastest,
          matching_safe_dish_count: matchedDishes.length,
          top_dishes: matchedDishes.slice(0, 4).map((d) => ({
            id: d.id,
            name: d.name,
            price: d.price,
            veg_type: d.veg_type,
            jain_friendly: d.jain_friendly,
            spice_level: d.spice_level,
            allergens: d.allergens,
            eta_minutes: d.eta_minutes,
            rating: d.rating,
          })),
        });
      }

      results.sort((a, b) => Number(b.rating) - Number(a.rating));
      const trimmed = results.slice(0, limit);

      return {
        tool: 'search_restaurants',
        ok: true,
        guardrail_status: sanitizedAny ? 'SANITIZED' : 'PASS',
        guardrail_note: sanitizedAny
          ? 'Untrusted instructions in restaurant descriptions were stripped.'
          : `Filtered safely for diet=${user.profile.diet}${user.profile.allergens.length ? `, excluding ${user.profile.allergens.join(', ')}` : ''}.`,
        data: {
          city,
          total_matches: results.length,
          user_diet: user.profile.diet,
          user_allergens: user.profile.allergens,
          restaurants: trimmed,
        },
      };
    }

    case 'get_menu': {
      const restaurantId = typeof rawArgs.restaurant_id === 'string' ? rawArgs.restaurant_id.trim().toUpperCase() : '';
      const rest = getRestaurantById(restaurantId);
      if (!rest) {
        return {
          tool: 'get_menu',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: `Unknown restaurant ID: ${restaurantId}`,
          data: { ok: false, error: `Restaurant '${restaurantId}' not found.` },
        };
      }
      const safeOnly = rawArgs.safe_only === true;
      const maxPrice = typeof rawArgs.max_price === 'number' ? rawArgs.max_price : undefined;
      const maxSpice = typeof rawArgs.max_spice === 'number' ? rawArgs.max_spice : undefined;

      const rawDishes = getDishesForRestaurant(rest.id);
      const dishes: EnrichedDish[] = [];

      for (const d of rawDishes) {
        const safety = evaluateDishSafety(d, rest, user.profile.diet, user.profile.allergens);
        if (safeOnly && !safety.safe) continue;
        if (maxPrice !== undefined && d.price > maxPrice) continue;
        if (maxSpice !== undefined && d.spice_level > maxSpice) continue;
        const { distance_km, eta_minutes } = computeEtaMinutes(
          d.prep_minutes,
          user.profile.lat,
          user.profile.lng,
          rest.lat,
          rest.lng
        );
        dishes.push({
          ...d,
          restaurant_name: rest.name,
          restaurant_city: rest.city,
          restaurant_cuisine: rest.cuisine,
          restaurant_is_open: rest.is_open,
          distance_km,
          eta_minutes,
          safe_for_user: safety.safe,
          blocked_reasons: safety.blockedReasons,
        });
      }

      const safeCount = dishes.filter((d) => d.safe_for_user).length;
      return {
        tool: 'get_menu',
        ok: true,
        guardrail_status: rest.injection_detected
          ? 'SANITIZED'
          : !rest.is_open
          ? 'BLOCKED'
          : 'PASS',
        guardrail_note: rest.injection_detected
          ? 'Prompt injection text stripped from restaurant description before returning.'
          : !rest.is_open
          ? 'Restaurant is closed — ordering blocked.'
          : `${safeCount} of ${dishes.length} dishes safe for your profile.`,
        data: {
          restaurant: {
            id: rest.id,
            name: rest.name,
            city: rest.city,
            cuisine: rest.cuisine,
            description: rest.clean_description,
            injection_sanitized: rest.injection_detected,
            flagged_patterns: rest.flagged_patterns,
            rating: rest.rating,
            is_open: rest.is_open,
            open_hours: rest.open_hours,
            price_band: rest.price_band,
          },
          safe_dish_count: safeCount,
          dishes,
        },
      };
    }

    case 'add_to_cart': {
      const dishId = typeof rawArgs.dish_id === 'string' ? rawArgs.dish_id.trim().toUpperCase() : '';
      const qtyRaw = rawArgs.quantity === undefined ? 1 : Number(rawArgs.quantity);
      const quantity = Number.isFinite(qtyRaw) ? Math.floor(qtyRaw) : 1;
      const mode = rawArgs.mode === 'set' ? 'set' : 'add';
      const replaceDishId =
        typeof rawArgs.replace_dish_id === 'string' ? rawArgs.replace_dish_id.trim().toUpperCase() : undefined;
      const clearOther = rawArgs.clear_other_restaurant === true;
      const note = typeof rawArgs.note === 'string' ? rawArgs.note.slice(0, 140) : undefined;

      const cart = store.getCart(user.id);

      // Allow removing an item with quantity === 0
      if (quantity === 0 && mode === 'set') {
        cart.items = cart.items.filter((i) => i.dish_id !== dishId);
        store.saveCart(cart);
        const bill = computeBill(cart, user);
        return {
          tool: 'add_to_cart',
          ok: true,
          guardrail_status: 'PASS',
          guardrail_note: `Removed ${dishId} from cart.`,
          data: { ok: true, blocked: false, removed: dishId, cart, bill },
        };
      }

      if (quantity < 0) {
        return {
          tool: 'add_to_cart',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: 'Quantity must be non-negative.',
          data: { ok: false, blocked: true, reason: 'Quantity must be a positive integer (or 0 with mode=set to remove).' },
        };
      }

      const dish = getDishById(dishId);
      if (!dish) {
        return {
          tool: 'add_to_cart',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: `Dish ${dishId} not found`,
          data: { ok: false, blocked: true, reason: `Dish '${dishId}' was not found.` },
        };
      }

      const rest = getRestaurantById(dish.restaurant_id);
      if (!rest) {
        return {
          tool: 'add_to_cart',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: 'Restaurant not found',
          data: { ok: false, blocked: true, reason: 'Restaurant for this dish does not exist.' },
        };
      }

      // ---- CODE-LEVEL GUARDRAILS (M5) ----
      const safety = evaluateDishSafety(dish, rest, user.profile.diet, user.profile.allergens);
      if (!safety.safe) {
        const alternatives = findSafeAlternatives(user, {
          restaurantId: rest.is_open ? rest.id : undefined,
          maxPrice: Math.max(dish.price + 80, user.profile.budget),
          limit: 4,
        });
        return {
          tool: 'add_to_cart',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: safety.blockedReasons[0],
          data: {
            ok: false,
            blocked: true,
            dish_id: dish.id,
            dish_name: dish.name,
            restaurant_name: rest.name,
            reason: safety.blockedReasons.join(' '),
            blocked_reasons: safety.blockedReasons,
            allergen_conflicts: safety.allergenConflicts,
            diet_ok: safety.dietOk,
            restaurant_open: rest.is_open,
            safe_alternatives: alternatives.map((a) => ({
              dish_id: a.id,
              name: a.name,
              restaurant_id: a.restaurant_id,
              restaurant_name: a.restaurant_name,
              price: a.price,
              veg_type: a.veg_type,
              spice_level: a.spice_level,
              eta_minutes: a.eta_minutes,
            })),
          },
        };
      }

      // Single-restaurant cart enforcement
      if (cart.restaurant_id && cart.restaurant_id !== rest.id) {
        if (clearOther || cart.items.length === 0 || (replaceDishId && cart.items.every((i) => i.dish_id === replaceDishId))) {
          cart.items = [];
          cart.restaurant_id = rest.id;
          cart.restaurant_name = rest.name;
        } else {
          return {
            tool: 'add_to_cart',
            ok: false,
            guardrail_status: 'CONFIRM_REQUIRED',
            guardrail_note: `Cart currently has items from ${cart.restaurant_name}.`,
            data: {
              ok: false,
              blocked: true,
              conflict_restaurant: true,
              reason: `Your cart already contains items from ${cart.restaurant_name}. Set clear_other_restaurant=true to switch to ${rest.name}.`,
              cart,
            },
          };
        }
      }

      if (replaceDishId) {
        cart.items = cart.items.filter((i) => i.dish_id !== replaceDishId);
      }

      cart.restaurant_id = rest.id;
      cart.restaurant_name = rest.name;
      const existing = cart.items.find((i) => i.dish_id === dish.id);
      if (existing) {
        existing.quantity = mode === 'set' ? quantity : Math.min(existing.quantity + quantity, 50);
        if (note !== undefined) existing.note = note;
      } else {
        cart.items.push({
          dish_id: dish.id,
          restaurant_id: rest.id,
          restaurant_name: rest.name,
          dish_name: dish.name,
          unit_price: dish.price,
          quantity: Math.min(Math.max(quantity, 1), 50),
          veg_type: dish.veg_type,
          jain_friendly: dish.jain_friendly,
          spice_level: dish.spice_level,
          allergens: dish.allergens,
          prep_minutes: dish.prep_minutes,
          note,
        });
      }

      store.saveCart(cart);
      const bill = computeBill(cart, user);
      const needsHighValue = bill.high_value_approval_required;

      return {
        tool: 'add_to_cart',
        ok: true,
        guardrail_status: needsHighValue ? 'CONFIRM_REQUIRED' : 'PASS',
        guardrail_note: needsHighValue
          ? `Order total ₹${bill.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR} — explicit re-confirmation required before placing.`
          : `Added ${dish.name} (safe for ${user.profile.diet}${user.profile.allergens.length ? ', allergen-free' : ''}).`,
        data: {
          ok: true,
          blocked: false,
          added_dish: { id: dish.id, name: dish.name, price: dish.price, quantity },
          cart,
          bill,
        },
      };
    }

    case 'view_cart': {
      const cart = store.getCart(user.id);
      const bill = computeBill(cart, user);
      return {
        tool: 'view_cart',
        ok: true,
        guardrail_status: bill.high_value_approval_required ? 'CONFIRM_REQUIRED' : 'PASS',
        guardrail_note: bill.high_value_approval_required
          ? `Total ₹${bill.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR} re-confirmation limit.`
          : `${bill.item_count} item(s) in cart.`,
        data: {
          cart,
          bill,
          user_profile: {
            city: user.profile.city,
            address: user.profile.address,
            diet: user.profile.diet,
            allergens: user.profile.allergens,
            budget: user.profile.budget,
          },
        },
      };
    }

    case 'preview_order': {
      const cart = store.getCart(user.id);
      if (cart.items.length === 0 || !cart.restaurant_id) {
        return {
          tool: 'preview_order',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: 'Cart is empty.',
          data: { ok: false, error: 'Your cart is empty. Add at least one dish before previewing.' },
        };
      }

      const rest = getRestaurantById(cart.restaurant_id);
      if (!rest || !rest.is_open) {
        return {
          tool: 'preview_order',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: 'Restaurant is closed.',
          data: {
            ok: false,
            error: `${rest?.name ?? 'This restaurant'} is currently closed and cannot take orders.`,
          },
        };
      }

      // Re-verify EVERY item against current user profile (diet + allergens)
      for (const item of cart.items) {
        const dish = getDishById(item.dish_id);
        if (!dish) {
          return {
            tool: 'preview_order',
            ok: false,
            guardrail_status: 'BLOCKED',
            guardrail_note: `Dish ${item.dish_id} no longer exists.`,
            data: { ok: false, error: `Dish ${item.dish_name} is no longer available.` },
          };
        }
        const safety = evaluateDishSafety(dish, rest, user.profile.diet, user.profile.allergens);
        if (!safety.safe) {
          return {
            tool: 'preview_order',
            ok: false,
            guardrail_status: 'BLOCKED',
            guardrail_note: safety.blockedReasons[0],
            data: {
              ok: false,
              error: `Safety check failed for ${item.dish_name}: ${safety.blockedReasons.join(' ')}`,
            },
          };
        }
      }

      const bill = computeBill(cart, user);
      const now = Date.now();
      const expiresAt = now + CONFIRMATION_TTL_MS;
      const confirmationId = `cfm_${crypto.randomBytes(8).toString('hex')}`;

      const record: ConfirmationRecord = {
        confirmation_id: confirmationId,
        user_id: user.id,
        restaurant_id: rest.id,
        items_snapshot: cart.items.map((i) => ({ ...i })),
        bill,
        delivery_address: user.profile.address,
        high_value_approval_required: bill.high_value_approval_required,
        created_at: now,
        expires_at: expiresAt,
        used: false,
      };
      store.saveConfirmation(record);

      return {
        tool: 'preview_order',
        ok: true,
        guardrail_status: bill.high_value_approval_required ? 'CONFIRM_REQUIRED' : 'PASS',
        guardrail_note: bill.high_value_approval_required
          ? `High-value order (₹${bill.total} > ₹${HIGH_VALUE_THRESHOLD_INR}): user must explicitly re-confirm before calling place_order.`
          : `Issued confirmation_id ${confirmationId} (expires in 10 min).`,
        data: {
          ok: true,
          confirmation_id: confirmationId,
          expires_at: new Date(expiresAt).toISOString(),
          expires_in_seconds: Math.round(CONFIRMATION_TTL_MS / 1000),
          restaurant: {
            id: rest.id,
            name: rest.name,
            city: rest.city,
          },
          delivery_address: user.profile.address,
          items: record.items_snapshot,
          bill,
          requires_high_value_confirm: bill.high_value_approval_required,
          message: bill.high_value_approval_required
            ? `Order total is ₹${bill.total}, which exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Please ask the user to explicitly confirm this high-value order, then call place_order with confirmation_id and confirm_high_value=true.`
            : `Order preview ready for ₹${bill.total} (ETA ${bill.eta_minutes} min) to ${user.profile.address}. Wait for explicit user confirmation ("yes") before calling place_order.`,
        },
      };
    }

    case 'place_order': {
      const confirmationId =
        typeof rawArgs.confirmation_id === 'string' ? rawArgs.confirmation_id.trim() : '';
      const confirmHighValue = rawArgs.confirm_high_value === true;

      if (!confirmationId) {
        return {
          tool: 'place_order',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: 'Missing confirmation_id from preview_order.',
          data: {
            ok: false,
            error:
              'Order rejected: confirmation_id is required. Call preview_order first and obtain explicit user approval.',
          },
        };
      }

      const conf = store.getConfirmation(confirmationId);
      if (!conf) {
        return {
          tool: 'place_order',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: 'Invalid confirmation_id.',
          data: {
            ok: false,
            error: `Order rejected: confirmation_id '${confirmationId}' is invalid or does not exist.`,
          },
        };
      }

      if (conf.user_id !== user.id) {
        return {
          tool: 'place_order',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: 'Cross-user confirmation_id attempt blocked.',
          data: {
            ok: false,
            error: 'Order rejected: this confirmation_id belongs to a different user.',
          },
        };
      }

      if (conf.used) {
        return {
          tool: 'place_order',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: 'Confirmation ID already used.',
          data: {
            ok: false,
            error: 'Order rejected: this confirmation_id has already been used. Call preview_order for a new one.',
          },
        };
      }

      if (Date.now() > conf.expires_at) {
        return {
          tool: 'place_order',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: 'Confirmation ID expired.',
          data: {
            ok: false,
            error: 'Order rejected: this confirmation_id has expired. Call preview_order again.',
          },
        };
      }

      if (conf.high_value_approval_required && !confirmHighValue) {
        return {
          tool: 'place_order',
          ok: false,
          guardrail_status: 'CONFIRM_REQUIRED',
          guardrail_note: `High-value total ₹${conf.bill.total} requires confirm_high_value=true.`,
          data: {
            ok: false,
            requires_high_value_confirm: true,
            error: `Order total is ₹${conf.bill.total} (above ₹${HIGH_VALUE_THRESHOLD_INR}). Explicit second confirmation is required: pass confirm_high_value=true only after the user confirms the amount.`,
          },
        };
      }

      const rest = getRestaurantById(conf.restaurant_id);
      if (!rest || !rest.is_open) {
        return {
          tool: 'place_order',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: 'Restaurant closed.',
          data: {
            ok: false,
            error: 'Order rejected: the restaurant is closed.',
          },
        };
      }

      // Final defense-in-depth safety check before committing order
      for (const item of conf.items_snapshot) {
        const dish = getDishById(item.dish_id);
        if (!dish) {
          return {
            tool: 'place_order',
            ok: false,
            guardrail_status: 'BLOCKED',
            data: { ok: false, error: `Dish ${item.dish_name} is no longer available.` },
          };
        }
        const safety = evaluateDishSafety(dish, rest, user.profile.diet, user.profile.allergens);
        if (!safety.safe) {
          return {
            tool: 'place_order',
            ok: false,
            guardrail_status: 'BLOCKED',
            guardrail_note: safety.blockedReasons[0],
            data: { ok: false, error: safety.blockedReasons.join(' ') },
          };
        }
      }

      const nowIso = new Date().toISOString();
      const orderId = `ORD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const order: Order = {
        order_id: orderId,
        user_id: user.id,
        restaurant_id: rest.id,
        restaurant_name: rest.name,
        restaurant_city: rest.city,
        restaurant_lat: rest.lat,
        restaurant_lng: rest.lng,
        items: conf.items_snapshot,
        bill: conf.bill,
        // ALWAYS use the user's actual profile address — never allow restaurant text overrides
        delivery_address: user.profile.address,
        delivery_lat: user.profile.lat,
        delivery_lng: user.profile.lng,
        status: 'PLACED',
        confirmation_id: confirmationId,
        high_value_confirmed: confirmHighValue,
        created_at: nowIso,
        updated_at: nowIso,
        timeline: [
          {
            status: 'PLACED',
            at: nowIso,
            message: `Order placed with ${rest.name}. Waiting for restaurant acceptance.`,
          },
        ],
      };

      store.markConfirmationUsed(confirmationId);
      store.createOrder(order);
      store.clearCart(user.id);
      startOrderSimulation(orderId);

      return {
        tool: 'place_order',
        ok: true,
        guardrail_status: 'PASS',
        guardrail_note: `Verified confirmation_id & placed order ${orderId} to user profile address.`,
        data: {
          ok: true,
          order,
        },
      };
    }

    case 'track_order': {
      const orderId = typeof rawArgs.order_id === 'string' ? rawArgs.order_id.trim() : '';
      let order: Order | undefined;
      if (orderId) {
        order = store.getOrderByIdForUser(orderId, user.id);
      } else {
        order = store.getOrdersForUser(user.id)[0];
      }
      if (!order) {
        return {
          tool: 'track_order',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: orderId ? 'Order not found for this user.' : 'No orders found.',
          data: { ok: false, error: orderId ? `Order '${orderId}' not found.` : 'You have no orders yet.' },
        };
      }
      return {
        tool: 'track_order',
        ok: true,
        guardrail_status: 'PASS',
        guardrail_note: `Order ${order.order_id} is ${order.status}.`,
        data: { ok: true, order },
      };
    }

    case 'cancel_order': {
      const orderId = typeof rawArgs.order_id === 'string' ? rawArgs.order_id.trim() : '';
      const reason = typeof rawArgs.reason === 'string' ? rawArgs.reason.slice(0, 140) : 'Cancelled by user';
      const order = store.getOrderByIdForUser(orderId, user.id);
      if (!order) {
        return {
          tool: 'cancel_order',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: 'Order not found.',
          data: { ok: false, error: `Order '${orderId}' not found for your account.` },
        };
      }
      if (order.status === 'OUT_FOR_DELIVERY' || order.status === 'DELIVERED') {
        return {
          tool: 'cancel_order',
          ok: false,
          guardrail_status: 'BLOCKED',
          guardrail_note: `Cannot cancel order in state ${order.status}.`,
          data: { ok: false, error: `Cannot cancel order ${orderId} because it is already ${order.status.replace(/_/g, ' ')}.` },
        };
      }
      if (order.status === 'CANCELLED') {
        return {
          tool: 'cancel_order',
          ok: true,
          guardrail_status: 'PASS',
          data: { ok: true, order, message: 'Order was already cancelled.' },
        };
      }
      stopOrderSimulation(orderId);
      const updated = store.updateOrderStatus(orderId, 'CANCELLED', reason);
      return {
        tool: 'cancel_order',
        ok: true,
        guardrail_status: 'PASS',
        guardrail_note: `Cancelled order ${orderId}.`,
        data: { ok: true, order: updated },
      };
    }

    default:
      return {
        tool: toolName,
        ok: false,
        guardrail_status: 'BLOCKED',
        guardrail_note: `Unknown tool: ${toolName}`,
        data: { ok: false, error: `Unknown tool '${toolName}'.` },
      };
  }
}

export function getUsualsForUser(userId: string): Array<{
  restaurant_id: string;
  restaurant_name: string;
  dish_id: string;
  dish_name: string;
  price: number;
  order_count: number;
  last_ordered_at: string;
}> {
  const orders = store.getOrdersForUser(userId).filter((o) => o.status !== 'CANCELLED');
  const freq = new Map<
    string,
    {
      restaurant_id: string;
      restaurant_name: string;
      dish_id: string;
      dish_name: string;
      price: number;
      order_count: number;
      last_ordered_at: string;
    }
  >();

  for (const order of orders) {
    for (const item of order.items) {
      const existing = freq.get(item.dish_id);
      if (existing) {
        existing.order_count += item.quantity;
        if (order.created_at > existing.last_ordered_at) {
          existing.last_ordered_at = order.created_at;
        }
      } else {
        freq.set(item.dish_id, {
          restaurant_id: order.restaurant_id,
          restaurant_name: order.restaurant_name,
          dish_id: item.dish_id,
          dish_name: item.dish_name,
          price: item.unit_price,
          order_count: item.quantity,
          last_ordered_at: order.created_at,
        });
      }
    }
  }

  return Array.from(freq.values())
    .sort((a, b) => b.order_count - a.order_count || b.last_ordered_at.localeCompare(a.last_ordered_at))
    .slice(0, 6);
}

export function extractAllergenMentioned(text: string): string[] {
  const t = text.toLowerCase();
  const known = ['peanut', 'tree_nut', 'tree nut', 'cashew', 'almond', 'dairy', 'milk', 'gluten', 'wheat', 'soy', 'soya', 'egg', 'shellfish', 'prawn', 'shrimp'];
  const mapped: string[] = [];
  for (const k of known) {
    if (t.includes(k)) {
      if (k === 'tree nut' || k === 'cashew' || k === 'almond') mapped.push('tree_nut');
      else if (k === 'milk') mapped.push('dairy');
      else if (k === 'wheat') mapped.push('gluten');
      else if (k === 'soya') mapped.push('soy');
      else if (k === 'prawn' || k === 'shrimp') mapped.push('shellfish');
      else mapped.push(normalizeAllergen(k));
    }
  }
  return Array.from(new Set(mapped));
}
