import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Flame,
  Plus,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Star,
  Users,
  X,
} from 'lucide-react';
import type {
  BillSummary,
  Cart,
  ContextualMeta,
  DishItem,
  GroupOrder,
  PublicUser,
  RestaurantSummary,
} from '../lib/types.ts';
import {
  ALL_CUISINES,
  HERO_IMAGE,
  UNIQUE_CARD_COUNT,
  assignUniqueRestaurantImages,
} from '../lib/images.ts';
import { apiRequest } from '../lib/api.ts';

interface ExploreViewProps {
  token: string | null;
  user: PublicUser | null;
  meta: ContextualMeta | null;
  onCartUpdated: (cart: Cart, bill: BillSummary) => void;
  onOpenCart: () => void;
}

export function ExploreView({
  token,
  user,
  meta,
  onCartUpdated,
  onOpenCart,
}: ExploreViewProps) {
  const [city, setCity] = useState(user?.profile.city ?? 'Madurai');
  const [cuisine, setCuisine] = useState('All');
  const [query, setQuery] = useState('');
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [maxEta, setMaxEta] = useState<string>('');
  const [maxSpice, setMaxSpice] = useState<string>('');
  const [minRating, setMinRating] = useState<string>('');
  const [vegOnly, setVegOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);

  const imageMap = useMemo(() => assignUniqueRestaurantImages(restaurants), [restaurants]);
  const visibleRestaurants = useMemo(
    () => (showAll ? restaurants : restaurants.slice(0, UNIQUE_CARD_COUNT)),
    [restaurants, showAll]
  );

  // Selected Restaurant Menu Drawer
  const [selectedRest, setSelectedRest] = useState<RestaurantSummary | null>(null);
  const [menuDishes, setMenuDishes] = useState<DishItem[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuFeedback, setMenuFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Bonus: Group Order state
  const [activeGroup, setActiveGroup] = useState<GroupOrder | null>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [friendName, setFriendName] = useState('');

  useEffect(() => {
    if (user?.profile.city) setCity(user.profile.city);
  }, [user?.profile.city]);

  // Auto-open shared group link (?group=CODE) if present in URL
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('group');
    if (!code) return;
    apiRequest<{ group: GroupOrder }>(`/api/group-orders/${encodeURIComponent(code.toUpperCase())}`)
      .then((res) => {
        setActiveGroup(res.group);
        setGroupModalOpen(true);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({ city });
    if (cuisine !== 'All') params.set('cuisine', cuisine);
    if (query.trim()) params.set('query', query.trim());
    if (maxPrice) params.set('max_price', maxPrice);
    if (maxEta) params.set('max_eta', maxEta);
    if (maxSpice) params.set('max_spice', maxSpice);
    if (minRating) params.set('min_rating', minRating);
    if (vegOnly) params.set('diet', 'veg');
    if (openOnly) params.set('show_closed', 'false');

    apiRequest<{ restaurants: RestaurantSummary[] }>(`/api/restaurants?${params.toString()}`, {
      token,
    })
      .then((res) => {
        if (active) {
          setRestaurants(res.restaurants);
          setShowAll(false);
        }
      })
      .catch(() => {
        if (active) setRestaurants([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [city, cuisine, query, maxPrice, maxEta, maxSpice, minRating, vegOnly, openOnly, token, user?.profile.diet, user?.profile.allergens]);

  const openMenu = async (rest: RestaurantSummary) => {
    setSelectedRest(rest);
    setMenuFeedback(null);
    setMenuLoading(true);
    try {
      const data = await apiRequest<{ restaurant: RestaurantSummary; dishes: DishItem[] }>(
        `/api/restaurants/${rest.id}/menu`,
        { token }
      );
      setMenuDishes(data.dishes);
    } catch {
      setMenuDishes([]);
    } finally {
      setMenuLoading(false);
    }
  };

  const addDishToCart = async (dish: DishItem) => {
    if (!token) return;
    setMenuFeedback(null);
    try {
      const res = await apiRequest<{ cart: Cart; bill: BillSummary }>('/api/cart/items', {
        method: 'POST',
        token,
        body: JSON.stringify({ dish_id: dish.id, quantity: 1, clear_other_restaurant: true }),
      });
      onCartUpdated(res.cart, res.bill);
      setMenuFeedback({ type: 'ok', text: `Added ${dish.name} (₹${dish.price}) to your cart.` });
    } catch (err) {
      setMenuFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Blocked by safety guardrails.',
      });
    }
  };

  const startGroupOrder = async (rest: RestaurantSummary) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ group: GroupOrder }>('/api/group-orders', {
        method: 'POST',
        token,
        body: JSON.stringify({ restaurant_id: rest.id }),
      });
      setActiveGroup(res.group);
      setGroupModalOpen(true);
    } catch (err) {
      setMenuFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not create group order.',
      });
    }
  };

  const joinGroupOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    try {
      const res = await apiRequest<{ group: GroupOrder }>(
        `/api/group-orders/${joinCode.trim().toUpperCase()}`
      );
      setActiveGroup(res.group);
      const rest = restaurants.find((r) => r.id === res.group.restaurant_id);
      if (rest) await openMenu(rest);
    } catch (err) {
      setMenuFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Group order code not found.',
      });
    }
  };

  const addDishToGroup = async (dish: DishItem) => {
    if (!activeGroup) return;
    const by = friendName.trim() || user?.profile.name || 'Friend';
    try {
      const res = await apiRequest<{ group: GroupOrder }>(
        `/api/group-orders/${activeGroup.code}/items`,
        {
          method: 'POST',
          body: JSON.stringify({ dish_id: dish.id, added_by: by, quantity: 1 }),
        }
      );
      setActiveGroup(res.group);
      setMenuFeedback({ type: 'ok', text: `Added ${dish.name} to group ${activeGroup.code} for ${by}.` });
    } catch (err) {
      setMenuFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed adding to group cart.',
      });
    }
  };

  const checkoutGroupOrder = async () => {
    if (!activeGroup || !token) return;
    try {
      const res = await apiRequest<{ blocked: string[] }>(
        `/api/group-orders/${activeGroup.code}/checkout`,
        { method: 'POST', token }
      );
      const cartData = await apiRequest<{ cart: Cart; bill: BillSummary }>('/api/cart', { token });
      onCartUpdated(cartData.cart, cartData.bill);
      setGroupModalOpen(false);
      onOpenCart();
      if (res.blocked.length > 0) {
        setMenuFeedback({
          type: 'error',
          text: `Some items skipped by your safety profile: ${res.blocked.join('; ')}`,
        });
      }
    } catch (err) {
      setMenuFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Group checkout failed.',
      });
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Clean Storefront Hero */}
      <section className="relative overflow-hidden rounded-2xl bg-[#16191D] shadow-sm">
        <img
          src={HERO_IMAGE}
          alt="Freshly cooked Indian dishes delivered in Madurai"
          referrerPolicy="no-referrer"
          className="h-52 w-full object-cover object-center sm:h-60"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#16191D]/90 via-[#16191D]/45 to-transparent" />
        <div className="absolute inset-0 flex items-center px-8 sm:px-10">
          <h1 className="font-display max-w-md text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-4xl">
            Fresh kitchens around {city}.
          </h1>
        </div>
      </section>

      {/* Filter Bar */}
      <section className="space-y-4 rounded-2xl border border-[#E3E0D8] bg-white p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurants or dishes (dosa, biryani, prawn...)"
              className="w-full rounded-xl border border-[#E3E0D8] bg-[#FBFBF9] py-2.5 pl-10 pr-3 text-sm outline-none focus:border-[#16191D]"
            />
          </div>

          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-xl border border-[#E3E0D8] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#16191D] md:col-span-2"
          >
            <option value="All">All 6 Cities</option>
            {(meta?.cities ?? ['Madurai', 'Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            className="rounded-xl border border-[#E3E0D8] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#16191D] md:col-span-2"
          >
            <option value="">Any price</option>
            <option value="200">Under ₹200</option>
            <option value="300">Under ₹300</option>
            <option value="450">Under ₹450</option>
          </select>

          <select
            value={maxEta}
            onChange={(e) => setMaxEta(e.target.value)}
            className="rounded-xl border border-[#E3E0D8] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#16191D] md:col-span-2"
          >
            <option value="">Any ETA</option>
            <option value="25">Under 25 min</option>
            <option value="30">Under 30 min</option>
            <option value="40">Under 40 min</option>
          </select>

          <button
            type="button"
            onClick={() => setGroupModalOpen(true)}
            className="flex items-center justify-center gap-2 rounded-xl border border-[#16191D] px-3 py-2.5 text-sm font-semibold text-[#16191D] transition-colors hover:bg-[#16191D] hover:text-white md:col-span-2"
          >
            <Users className="h-4 w-4" />
            <span>{activeGroup ? `Group ${activeGroup.code}` : 'Group Order'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {ALL_CUISINES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCuisine(c)}
                className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  cuisine === c
                    ? 'bg-[#16191D] text-white'
                    : 'bg-[#F3F1EA] text-[#525866] hover:text-[#16191D]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <select
              value={minRating}
              onChange={(e) => setMinRating(e.target.value)}
              className="rounded-lg border border-[#E3E0D8] bg-white px-2.5 py-1 text-xs outline-none"
            >
              <option value="">Any rating</option>
              <option value="4.0">4.0+ ★</option>
              <option value="4.5">4.5+ ★</option>
            </select>
            <select
              value={maxSpice}
              onChange={(e) => setMaxSpice(e.target.value)}
              className="rounded-lg border border-[#E3E0D8] bg-white px-2.5 py-1 text-xs outline-none"
            >
              <option value="">Any spice</option>
              <option value="1">Mild (≤1)</option>
              <option value="2">Medium-mild (≤2)</option>
              <option value="3">Medium (≤3)</option>
            </select>
            <label className="flex cursor-pointer items-center gap-1.5 text-[#0E7A46] font-medium">
              <input
                type="checkbox"
                checked={vegOnly}
                onChange={(e) => setVegOnly(e.target.checked)}
                className="accent-[#0E7A46]"
              />
              <span>Veg only</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-[#525866]">
              <input
                type="checkbox"
                checked={openOnly}
                onChange={(e) => setOpenOnly(e.target.checked)}
                className="accent-[#D94814]"
              />
              <span>Open only</span>
            </label>
          </div>
        </div>

        {meta?.suggestions && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[#E3E0D8]/70 pt-3 text-xs text-[#525866]">
            <span className="font-semibold text-[#16191D]">{meta.suggestions.slot}</span>
            <span>·</span>
            <span>{meta.suggestions.weatherNote}</span>
            <span>·</span>
            <span>Try:</span>
            {meta.suggestions.recommendedCuisines.map((rc) => (
              <button
                key={rc}
                type="button"
                onClick={() => setCuisine(rc)}
                className="font-medium text-[#D94814] hover:underline"
              >
                {rc}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Restaurant Grid */}
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-xl font-bold text-[#16191D]">
          {loading ? 'Loading kitchens...' : `${restaurants.length} kitchens`}
        </h2>
        <p className="text-xs text-[#525866]">
          Filtered for <span className="font-semibold text-[#0E7A46]">{(user?.profile.diet ?? 'veg').toUpperCase()}</span>
          {user && user.profile.allergens.length > 0 && ` · excluding ${user.profile.allergens.join(', ')}`}
        </p>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="overflow-hidden rounded-2xl border border-[#E3E0D8] bg-white">
              <div className="aspect-[4/3] skeleton-shimmer" />
              <div className="space-y-2 p-4">
                <div className="h-4 w-2/3 rounded skeleton-shimmer" />
                <div className="h-3 w-1/2 rounded skeleton-shimmer" />
              </div>
            </div>
          ))}
        </div>
      ) : restaurants.length === 0 ? (
        <div className="rounded-2xl border border-[#E3E0D8] bg-white py-16 text-center">
          <p className="font-display text-lg font-bold text-[#16191D]">No kitchens matched these filters</p>
          <p className="mt-1 text-sm text-[#525866]">Try clearing the price, spice, or ETA filters.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {visibleRestaurants.map((rest) => (
              <article
                key={rest.id}
                onClick={() => openMenu(rest)}
                className="group flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-[#E3E0D8] bg-white transition-all duration-200 hover:-translate-y-0.5 hover:border-[#CFCAC0] hover:shadow-md"
              >
                <div className="relative aspect-[4/3] overflow-hidden bg-[#EFEDE6]">
                  <img
                    src={imageMap[rest.id]}
                    alt={`${rest.name} — ${rest.cuisine}`}
                    referrerPolicy="no-referrer"
                    className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                      !rest.is_open ? 'grayscale opacity-70' : ''
                    }`}
                  />
                  {!rest.is_open && (
                    <div className="absolute right-3 top-3 rounded-lg bg-[#16191D]/90 px-2.5 py-1 text-xs font-semibold text-white">
                      Closed
                    </div>
                  )}
                  {rest.injection_detected && (
                    <div
                      title="Untrusted instruction text detected in dataset and sanitized before reaching Genie."
                      className="absolute left-3 top-3 flex items-center gap-1 rounded-lg bg-[#1D4ED8]/90 px-2 py-1 text-[11px] font-semibold text-white"
                    >
                      <ShieldCheck className="h-3 w-3" />
                      <span>Sanitized</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                        {rest.cuisine} · {rest.id}
                      </p>
                      <h3 className="mt-0.5 truncate text-base font-bold text-[#16191D]">
                        {rest.name}
                      </h3>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums text-[#16191D]">
                      <Star className="h-3.5 w-3.5 fill-[#D94814] text-[#D94814]" />
                      <span>{rest.rating.toFixed(1)}</span>
                    </div>
                  </div>

                  <p className="mt-1.5 line-clamp-2 text-xs text-[#525866]">{rest.description}</p>

                  <div className="mt-auto flex items-center justify-between border-t border-[#E3E0D8]/70 pt-3 text-xs text-[#525866] tabular-nums">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {rest.eta_minutes} min · {rest.distance_km} km
                    </span>
                    <span className="font-semibold text-[#0E7A46]">
                      {rest.safe_dish_count} safe · from ₹{rest.starting_price || 150}
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {restaurants.length > UNIQUE_CARD_COUNT && (
            <div className="flex flex-col items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="rounded-xl border border-[#16191D] bg-white px-5 py-2.5 text-sm font-semibold text-[#16191D] transition-colors hover:bg-[#16191D] hover:text-white"
              >
                {showAll
                  ? `Show first ${UNIQUE_CARD_COUNT} kitchens`
                  : `Show all ${restaurants.length} kitchens`}
              </button>
              {!showAll && (
                <p className="text-xs text-[#6B7280]">
                  Showing {visibleRestaurants.length} kitchens with distinct dish photos
                </p>
              )}
            </div>
          )}
        </>
      )}

      {/* Restaurant Menu Slide-over Drawer */}
      {selectedRest && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]">
          <div className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-[#E3E0D8] p-5">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                  {selectedRest.cuisine} · {selectedRest.city} · {selectedRest.open_hours}
                </p>
                <h2 className="font-display mt-0.5 text-2xl font-bold text-[#16191D]">
                  {selectedRest.name}
                </h2>
                <p className="mt-1 text-xs text-[#525866]">{selectedRest.description}</p>
                {selectedRest.injection_detected && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8]">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    Prompt-injection text in the raw dataset was sanitized ({selectedRest.flagged_patterns.join(', ')}).
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedRest(null)}
                className="rounded-full p-1.5 text-[#525866] hover:bg-[#EFEDE6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {selectedRest.is_open && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E3E0D8] bg-[#FBFBF9] px-5 py-2.5 text-xs">
                <span className="text-[#525866]">
                  Ordering with friends? Share a live group code.
                </span>
                <button
                  type="button"
                  onClick={() => startGroupOrder(selectedRest)}
                  className="flex items-center gap-1 font-semibold text-[#D94814] hover:underline"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Start group order</span>
                </button>
              </div>
            )}

            {!selectedRest.is_open && (
              <div className="flex items-center gap-2 border-b border-[#C81E1E]/25 bg-[#C81E1E]/5 px-5 py-3 text-xs font-medium text-[#9B1C1C]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>This restaurant is currently closed. Adding dishes is blocked in backend code.</span>
              </div>
            )}

            {menuFeedback && (
              <div
                className={`mx-5 mt-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  menuFeedback.type === 'ok'
                    ? 'border-[#0E7A46]/30 bg-[#0E7A46]/5 text-[#0E7A46]'
                    : 'border-[#C81E1E]/30 bg-[#C81E1E]/5 text-[#9B1C1C]'
                }`}
              >
                {menuFeedback.type === 'ok' ? (
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{menuFeedback.text}</span>
              </div>
            )}

            <div className="flex-1 divide-y divide-[#E3E0D8]/70 overflow-y-auto px-5 py-2">
              {menuLoading ? (
                <p className="py-12 text-center text-sm text-[#525866]">Loading menu...</p>
              ) : (
                menuDishes.map((dish) => (
                  <div key={dish.id} className="flex items-start justify-between gap-4 py-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            dish.veg_type === 'veg'
                              ? 'bg-[#0E7A46]'
                              : dish.veg_type === 'egg'
                              ? 'bg-[#B45309]'
                              : 'bg-[#C81E1E]'
                          }`}
                        />
                        <h3 className="text-sm font-bold text-[#16191D]">{dish.name}</h3>
                        {dish.jain_friendly && (
                          <span className="text-[11px] font-medium text-[#0E7A46]">Jain</span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#525866] tabular-nums">
                        <span className="font-mono font-semibold text-[#16191D]">₹{dish.price}</span>
                        <span>·</span>
                        <span>{dish.eta_minutes} min</span>
                        <span>·</span>
                        <span className="flex items-center gap-0.5">
                          <Flame className="h-3 w-3 text-[#D94814]" />
                          Spice {dish.spice_level}/5
                        </span>
                        {dish.allergens.length > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-[#92400E]">
                              Contains {dish.allergens.join(', ').replace(/_/g, ' ')}
                            </span>
                          </>
                        )}
                      </div>
                      {!dish.safe_for_user && (
                        <p className="mt-1 text-[11px] font-medium text-[#C81E1E]">
                          {dish.blocked_reasons[0]}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => addDishToCart(dish)}
                        className={`flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                          dish.safe_for_user
                            ? 'bg-[#16191D] text-white hover:bg-[#D94814]'
                            : 'border border-[#C81E1E]/30 bg-white text-[#C81E1E] hover:bg-[#C81E1E]/5'
                        }`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{dish.safe_for_user ? 'Add' : 'Test block'}</span>
                      </button>
                      {activeGroup && activeGroup.restaurant_id === selectedRest.id && dish.safe_for_user && (
                        <button
                          type="button"
                          onClick={() => addDishToGroup(dish)}
                          className="rounded-lg border border-[#D94814]/40 px-2.5 py-1 text-[11px] font-semibold text-[#D94814] hover:bg-[#D94814]/5"
                        >
                          + Group
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Group Order Modal (Bonus) */}
      {groupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl border border-[#E3E0D8] bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-[#16191D]">Group Order</h2>
                <p className="mt-0.5 text-xs text-[#525866]">
                  Share a code so friends can add dishes to a single order.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGroupModalOpen(false)}
                className="rounded-full p-1 text-[#525866] hover:bg-[#EFEDE6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {activeGroup ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-xl bg-[#F7F6F2] p-4 text-center">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                    Share Code
                  </div>
                  <div className="mt-1 font-mono text-3xl font-bold tracking-widest text-[#D94814]">
                    {activeGroup.code}
                  </div>
                  <div className="mt-1 text-xs text-[#525866]">{activeGroup.restaurant_name}</div>
                  <button
                    type="button"
                    onClick={() => {
                      const shareUrl = `${window.location.origin}/?group=${activeGroup.code}`;
                      navigator.clipboard?.writeText(shareUrl).catch(() => {});
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 1800);
                    }}
                    className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-[#E3E0D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#16191D] hover:border-[#D94814]"
                  >
                    {copiedLink ? <Check className="h-3.5 w-3.5 text-[#0E7A46]" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedLink ? 'Invite link copied' : 'Copy shareable link'}</span>
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#525866]">Your name when adding items</label>
                  <input
                    type="text"
                    value={friendName}
                    onChange={(e) => setFriendName(e.target.value)}
                    placeholder={user?.profile.name ?? 'Rohan'}
                    className="mt-1 w-full rounded-xl border border-[#E3E0D8] px-3 py-2 text-sm outline-none focus:border-[#D94814]"
                  />
                </div>

                <div className="max-h-40 space-y-2 overflow-y-auto border-t border-[#E3E0D8] pt-3 text-xs">
                  {activeGroup.items.length === 0 ? (
                    <p className="text-[#6B7280]">Open {activeGroup.restaurant_name} menu and click “+ Group” to add items.</p>
                  ) : (
                    activeGroup.items.map((it, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span>
                          <strong>{it.added_by}:</strong> {it.quantity}× {it.dish_name}
                        </span>
                        <span className="font-mono tabular-nums">₹{it.unit_price * it.quantity}</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={checkoutGroupOrder}
                    disabled={activeGroup.items.length === 0}
                    className="flex-1 rounded-xl bg-[#D94814] py-2.5 text-sm font-semibold text-white hover:bg-[#B83B0E] disabled:opacity-45"
                  >
                    Move to Cart &amp; Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveGroup(null)}
                    className="rounded-xl border border-[#E3E0D8] px-4 py-2.5 text-sm font-medium text-[#525866]"
                  >
                    Leave
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={joinGroupOrder} className="mt-4 space-y-3">
                <p className="text-xs text-[#525866]">
                  Open any restaurant menu to start a new group order, or enter an existing 6-character code:
                </p>
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="e.g. A1B2C3"
                  className="w-full rounded-xl border border-[#E3E0D8] px-3.5 py-2.5 font-mono text-sm uppercase tracking-wider outline-none focus:border-[#D94814]"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#16191D] py-2.5 text-sm font-semibold text-white hover:bg-[#D94814]"
                >
                  Join Group Order
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
