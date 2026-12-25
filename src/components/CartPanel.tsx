import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import type { BillSummary, Cart, Order, OrderPreview } from '../lib/types.ts';
import { apiRequest } from '../lib/api.ts';

interface CartPanelProps {
  token: string | null;
  cart: Cart | null;
  bill: BillSummary | null;
  userAddress?: string;
  onCartUpdated: (cart: Cart, bill: BillSummary) => void;
  onOrderPlaced: (order: Order) => void;
  compact?: boolean;
}

export function CartPanel({
  token,
  cart,
  bill,
  userAddress,
  onCartUpdated,
  onOrderPlaced,
  compact = false,
}: CartPanelProps) {
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placedNotice, setPlacedNotice] = useState<string | null>(null);

  const items = cart?.items ?? [];

  const updateQty = async (dishId: string, nextQty: number) => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setPreview(null);
    setHighValueChecked(false);
    try {
      const res = await apiRequest<{ cart: Cart; bill: BillSummary }>('/api/cart/items', {
        method: 'POST',
        token,
        body: JSON.stringify({ dish_id: dishId, quantity: nextQty, mode: 'set' }),
      });
      onCartUpdated(res.cart, res.bill);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update cart.');
    } finally {
      setBusy(false);
    }
  };

  const clearCart = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const res = await apiRequest<{ cart: Cart; bill: BillSummary }>('/api/cart', {
        method: 'DELETE',
        token,
      });
      onCartUpdated(res.cart, res.bill);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear cart.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setPlacedNotice(null);
    setHighValueChecked(false);
    try {
      const data = await apiRequest<OrderPreview>('/api/cart/preview', {
        method: 'POST',
        token,
      });
      setPreview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate order preview.');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!token || !preview) return;
    setBusy(true);
    setError(null);
    try {
      const data = await apiRequest<{ ok: boolean; order: Order }>('/api/orders', {
        method: 'POST',
        token,
        body: JSON.stringify({
          confirmation_id: preview.confirmation_id,
          confirm_high_value: preview.requires_high_value_confirm ? highValueChecked : false,
        }),
      });
      setPreview(null);
      setHighValueChecked(false);
      setPlacedNotice(`Order ${data.order.order_id} placed with ${data.order.restaurant_name}.`);
      const refreshed = await apiRequest<{ cart: Cart; bill: BillSummary }>('/api/cart', { token });
      onCartUpdated(refreshed.cart, refreshed.bill);
      onOrderPlaced(data.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order placement refused.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`flex h-full flex-col ${compact ? '' : 'p-5'}`}>
      <div className="flex items-center justify-between border-b border-[#E3E0D8] pb-3.5">
        <div>
          <h3 className="font-display text-lg font-bold text-[#16191D]">Live Cart</h3>
          <p className="text-xs text-[#525866]">
            {cart?.restaurant_name ? cart.restaurant_name : 'No restaurant selected'}
          </p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={clearCart}
            className="flex items-center gap-1 text-xs font-medium text-[#6B7280] hover:text-[#C81E1E]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#C81E1E]/25 bg-[#C81E1E]/5 px-3 py-2.5 text-xs text-[#9B1C1C]">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {placedNotice && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#0E7A46]/25 bg-[#0E7A46]/5 px-3 py-2.5 text-xs text-[#0E7A46]">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{placedNotice}</span>
        </div>
      )}

      {items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#EFEDE6] text-[#6B7280]">
            <ShoppingBag className="h-5 w-5" />
          </div>
          <p className="mt-3 text-sm font-semibold text-[#16191D]">Your cart is empty</p>
          <p className="mt-1 max-w-[220px] text-xs text-[#525866]">
            Ask Genie for a meal or add dishes directly from Explore.
          </p>
        </div>
      ) : (
        <>
          <div className="flex-1 space-y-3 overflow-y-auto py-4">
            {items.map((item) => (
              <div
                key={item.dish_id}
                className="flex items-start justify-between gap-3 border-b border-[#E3E0D8]/70 pb-3 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        item.veg_type === 'veg'
                          ? 'bg-[#0E7A46]'
                          : item.veg_type === 'egg'
                          ? 'bg-[#B45309]'
                          : 'bg-[#C81E1E]'
                      }`}
                    />
                    <p className="truncate text-sm font-semibold text-[#16191D]">{item.dish_name}</p>
                  </div>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    ₹{item.unit_price} each · Spice {item.spice_level}/5
                    {item.jain_friendly ? ' · Jain' : ''}
                  </p>
                  {item.note && (
                    <p className="mt-0.5 text-[11px] italic text-[#525866]">{item.note}</p>
                  )}
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <div className="flex items-center rounded-lg border border-[#E3E0D8] bg-[#F7F6F2]">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateQty(item.dish_id, item.quantity - 1)}
                      className="p-1.5 text-[#525866] hover:text-[#16191D]"
                      aria-label={`Decrease quantity of ${item.dish_name}`}
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="min-w-[24px] text-center font-mono text-xs font-semibold tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateQty(item.dish_id, item.quantity + 1)}
                      className="p-1.5 text-[#525866] hover:text-[#16191D]"
                      aria-label={`Increase quantity of ${item.dish_name}`}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#16191D]">
                    ₹{item.unit_price * item.quantity}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {bill && (
            <div className="border-t border-[#E3E0D8] pt-3.5">
              <div className="space-y-1.5 text-xs text-[#525866]">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums text-[#16191D]">₹{bill.subtotal}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery ({bill.distance_km} km)</span>
                  <span className="font-mono tabular-nums text-[#16191D]">
                    {bill.delivery_fee === 0 ? 'Free' : `₹${bill.delivery_fee}`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>GST (5%)</span>
                  <span className="font-mono tabular-nums text-[#16191D]">₹{bill.gst}</span>
                </div>
                <div className="flex justify-between border-t border-[#E3E0D8] pt-2 text-sm font-bold text-[#16191D]">
                  <span>Total</span>
                  <span className="font-mono tabular-nums">₹{bill.total}</span>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between text-xs text-[#525866]">
                <span className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-[#D94814]" />
                  ETA {bill.eta_minutes} min
                </span>
                <span className="flex items-center gap-1 text-[#0E7A46]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Profile verified
                </span>
              </div>

              {bill.over_budget && !bill.high_value_approval_required && (
                <p className="mt-2 text-xs text-[#B45309]">
                  Over your ₹{bill.user_budget} default budget target.
                </p>
              )}

              {bill.high_value_approval_required && (
                <div className="mt-2.5 rounded-xl border border-[#B45309]/30 bg-[#B45309]/5 px-3 py-2 text-xs text-[#92400E]">
                  High-value order (&gt; ₹2,000). Explicit second confirmation is required before checkout.
                </div>
              )}

              {!preview ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePreview}
                  className="mt-4 w-full rounded-xl bg-[#16191D] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#2A2F37] disabled:opacity-60"
                >
                  {busy ? 'Verifying guardrails...' : 'Preview Order'}
                </button>
              ) : (
                <div className="mt-4 space-y-2.5 rounded-xl border border-[#0E7A46]/30 bg-[#0E7A46]/5 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0E7A46]">Confirmation ID ready</span>
                    <span className="font-mono text-[11px] text-[#16191D]">{preview.confirmation_id}</span>
                  </div>
                  <p className="text-[11px] text-[#525866]">
                    Deliver to: <span className="font-medium text-[#16191D]">{userAddress || preview.delivery_address}</span>
                  </p>

                  {preview.requires_high_value_confirm && (
                    <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-white p-2 text-xs text-[#92400E]">
                      <input
                        type="checkbox"
                        checked={highValueChecked}
                        onChange={(e) => setHighValueChecked(e.target.checked)}
                        className="mt-0.5 accent-[#D94814]"
                      />
                      <span>
                        I explicitly confirm placing this high-value order for <strong>₹{preview.bill.total}</strong>.
                      </span>
                    </label>
                  )}

                  <button
                    type="button"
                    disabled={busy || (preview.requires_high_value_confirm && !highValueChecked)}
                    onClick={handlePlaceOrder}
                    className="w-full rounded-xl bg-[#D94814] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#B83B0E] disabled:opacity-50"
                  >
                    {busy ? 'Placing order...' : `Place Order · ₹${preview.bill.total}`}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
