import { CheckCircle2, Clock, FastForward, Package, RotateCcw, XCircle } from 'lucide-react';
import type { Order, OrderStatus, UsualItem } from '../lib/types.ts';
import { apiRequest } from '../lib/api.ts';

interface OrdersViewProps {
  token: string | null;
  orders: Order[];
  usuals: UsualItem[];
  onOrderChanged: (order: Order) => void;
  onQuickAddDish: (dishId: string) => Promise<void>;
  onGoExplore: () => void;
}

const STAGES: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export function OrdersView({
  token,
  orders,
  usuals,
  onOrderChanged,
  onQuickAddDish,
  onGoExplore,
}: OrdersViewProps) {
  const advanceStage = async (orderId: string) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ order: Order }>(`/api/orders/${orderId}/advance`, {
        method: 'POST',
        token,
      });
      onOrderChanged(res.order);
    } catch {
      // ignore
    }
  };

  const cancelOrder = async (orderId: string) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ order: Order }>(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        token,
        body: JSON.stringify({ reason: 'Cancelled from live tracker' }),
      });
      onOrderChanged(res.order);
    } catch {
      // ignore
    }
  };

  return (
    <div className="mx-auto max-w-[1160px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E3E0D8] pb-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#16191D]">Orders &amp; Live Tracker</h1>
          <p className="mt-1 text-sm text-[#525866]">
            Order lifecycle advances automatically via Server-Sent Events (PLACED → DELIVERED).
          </p>
        </div>
      </div>

      {usuals.length > 0 && (
        <section className="rounded-2xl border border-[#E3E0D8] bg-white p-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Your Usuals (Preference Memory)</span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {usuals.slice(0, 3).map((u) => (
              <div
                key={u.dish_id}
                className="flex items-center justify-between rounded-xl border border-[#E3E0D8] bg-[#FBFBF9] px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#16191D]">{u.dish_name}</p>
                  <p className="truncate text-xs text-[#525866]">
                    {u.restaurant_name} · {u.order_count}x
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onQuickAddDish(u.dish_id)}
                  className="ml-2 shrink-0 rounded-lg bg-[#16191D] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#D94814]"
                >
                  ₹{u.price}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-[#E3E0D8] bg-white py-16 text-center">
          <Package className="mx-auto h-8 w-8 text-[#9CA3AF]" />
          <h2 className="font-display mt-3 text-xl font-bold text-[#16191D]">No orders placed yet</h2>
          <p className="mt-1 text-sm text-[#525866]">
            Place an order through Genie or Explore to watch real-time status tracking here.
          </p>
          <button
            type="button"
            onClick={onGoExplore}
            className="mt-5 rounded-full bg-[#D94814] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#B83B0E]"
          >
            Browse Restaurants
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const cancelled = order.status === 'CANCELLED';
            const delivered = order.status === 'DELIVERED';
            const currentIdx = STAGES.indexOf(order.status);
            const canCancel = !cancelled && !delivered && order.status !== 'OUT_FOR_DELIVERY';

            return (
              <article
                key={order.order_id}
                className="overflow-hidden rounded-2xl border border-[#E3E0D8] bg-white p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E3E0D8] pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#16191D]">
                        {order.order_id}
                      </span>
                      <span className="text-[#9CA3AF]">·</span>
                      <span className="text-sm font-semibold text-[#16191D]">
                        {order.restaurant_name}
                      </span>
                      <span className="text-[#9CA3AF]">·</span>
                      <span
                        className={`text-xs font-semibold uppercase tracking-wide ${
                          cancelled
                            ? 'text-[#C81E1E]'
                            : delivered
                            ? 'text-[#0E7A46]'
                            : 'text-[#D94814]'
                        }`}
                      >
                        {order.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#525866]">
                      Delivering to {order.delivery_address} · ETA {order.bill.eta_minutes} min
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {!cancelled && !delivered && (
                      <button
                        type="button"
                        onClick={() => advanceStage(order.order_id)}
                        className="flex items-center gap-1.5 rounded-xl border border-[#E3E0D8] px-3 py-1.5 text-xs font-semibold text-[#16191D] hover:bg-[#F7F6F2]"
                      >
                        <FastForward className="h-3.5 w-3.5" />
                        <span>Next stage</span>
                      </button>
                    )}
                    {canCancel && (
                      <button
                        type="button"
                        onClick={() => cancelOrder(order.order_id)}
                        className="flex items-center gap-1.5 rounded-xl border border-[#C81E1E]/25 px-3 py-1.5 text-xs font-semibold text-[#C81E1E] hover:bg-[#C81E1E]/5"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress Stepper */}
                {!cancelled && (
                  <div className="mt-5 grid grid-cols-5 gap-2">
                    {STAGES.map((st, idx) => {
                      const done = idx <= currentIdx;
                      return (
                        <div key={st} className="space-y-1.5">
                          <div
                            className={`h-1.5 w-full rounded-full transition-colors ${
                              done ? 'bg-[#0E7A46]' : 'bg-[#EFEDE6]'
                            }`}
                          />
                          <div
                            className={`text-[10px] font-semibold uppercase tracking-wide sm:text-[11px] ${
                              done ? 'text-[#16191D]' : 'text-[#9CA3AF]'
                            }`}
                          >
                            {st.replace(/_/g, ' ')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-xl bg-[#FBFBF9] p-3.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                      Items
                    </div>
                    <ul className="mt-2 space-y-1 text-xs text-[#16191D]">
                      {order.items.map((it) => (
                        <li key={it.dish_id} className="flex justify-between">
                          <span>
                            {it.quantity}× {it.dish_name}
                          </span>
                          <span className="font-mono tabular-nums">₹{it.unit_price * it.quantity}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-2 flex justify-between border-t border-[#E3E0D8] pt-2 text-xs font-bold">
                      <span>Total Paid (incl. GST &amp; delivery)</span>
                      <span className="font-mono tabular-nums">₹{order.bill.total}</span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#FBFBF9] p-3.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                      Status History
                    </div>
                    <ul className="mt-2 space-y-1.5 text-xs">
                      {order.timeline.slice(-4).map((ev, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-[#525866]">
                          {ev.status === 'DELIVERED' ? (
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0E7A46]" />
                          ) : (
                            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D94814]" />
                          )}
                          <span>
                            <strong className="text-[#16191D]">{ev.status.replace(/_/g, ' ')}:</strong>{' '}
                            {ev.message}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
