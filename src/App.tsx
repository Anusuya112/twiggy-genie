import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type {
  BillSummary,
  Cart,
  ContextualMeta,
  Order,
  PublicUser,
  UsualItem,
} from './lib/types.ts';
import { apiRequest } from './lib/api.ts';
import { Header, type NavTab } from './components/Header.tsx';
import { GenieChat } from './components/GenieChat.tsx';
import { ExploreView } from './components/ExploreView.tsx';
import { OrdersView } from './components/OrdersView.tsx';
import { McpPlayground } from './components/McpPlayground.tsx';
import { EvalsDashboard } from './components/EvalsDashboard.tsx';
import { CartPanel } from './components/CartPanel.tsx';
import { ProfileModal } from './components/ProfileModal.tsx';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('group')) {
      return 'explore';
    }
    return 'genie';
  });
  // Session token kept strictly in React memory (never persisted to browser storage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [bill, setBill] = useState<BillSummary | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [liveOrderEvents, setLiveOrderEvents] = useState<Order[]>([]);
  const [usuals, setUsuals] = useState<UsualItem[]>([]);
  const [meta, setMeta] = useState<ContextualMeta | null>(null);

  const [cartOpen, setCartOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => setToast((prev) => (prev === message ? null : prev)), 3200);
  }, []);

  const refreshUserState = useCallback(async (authToken: string) => {
    const [cartRes, ordersRes, usualRes] = await Promise.all([
      apiRequest<{ cart: Cart; bill: BillSummary }>('/api/cart', { token: authToken }),
      apiRequest<{ orders: Order[] }>('/api/orders', { token: authToken }),
      apiRequest<{ usuals: UsualItem[] }>('/api/preferences/usuals', { token: authToken }),
    ]);
    setCart(cartRes.cart);
    setBill(cartRes.bill);
    setOrders(ordersRes.orders);
    setUsuals(usualRes.usuals);
  }, []);

  const startDemoSession = useCallback(async () => {
    const res = await apiRequest<{ token: string; user: PublicUser }>('/api/auth/demo', {
      method: 'POST',
    });
    setToken(res.token);
    setUser(res.user);
    await refreshUserState(res.token);
  }, [refreshUserState]);

  // Initial bootstrap: create isolated guest session and load meta in parallel for instant boot
  useEffect(() => {
    void Promise.all([
      startDemoSession().catch(() => {}),
      apiRequest<ContextualMeta>('/api/meta?city=Madurai')
        .then(setMeta)
        .catch(() => {}),
    ]);
  }, [startDemoSession]);

  // Refresh city-aware contextual metadata when user switches city
  useEffect(() => {
    if (!user?.profile.city) return;
    apiRequest<ContextualMeta>(`/api/meta?city=${encodeURIComponent(user.profile.city)}`, { token })
      .then(setMeta)
      .catch(() => {});
  }, [user?.profile.city, token]);

  // G3: Live order tracking SSE stream scoped strictly to active user token
  useEffect(() => {
    if (!token) return;
    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);
    const handleUpdate = (e: MessageEvent) => {
      try {
        const updated = JSON.parse(e.data) as Order;
        setOrders((prev) => {
          const exists = prev.some((o) => o.order_id === updated.order_id);
          if (!exists) return [updated, ...prev];
          return prev.map((o) => (o.order_id === updated.order_id ? updated : o));
        });
        setLiveOrderEvents((prev) => [...prev.slice(-20), updated]);
      } catch {
        // ignore parse errors
      }
    };
    es.addEventListener('order_update', handleUpdate);
    return () => {
      es.removeEventListener('order_update', handleUpdate);
      es.close();
    };
  }, [token]);

  const handleCartUpdated = useCallback((nextCart: Cart, nextBill: BillSummary) => {
    setCart(nextCart);
    setBill(nextBill);
  }, []);

  const handleOrderPlaced = useCallback(
    (order: Order) => {
      setOrders((prev) => [order, ...prev.filter((o) => o.order_id !== order.order_id)]);
      if (token) {
        apiRequest<{ usuals: UsualItem[] }>('/api/preferences/usuals', { token })
          .then((res) => setUsuals(res.usuals))
          .catch(() => {});
      }
      showToast(`Order ${order.order_id} placed with ${order.restaurant_name}`);
    },
    [token, showToast]
  );

  const handleOrderChanged = useCallback((order: Order) => {
    setOrders((prev) => prev.map((o) => (o.order_id === order.order_id ? order : o)));
  }, []);

  const handleQuickAddDish = useCallback(
    async (dishId: string) => {
      if (!token) return;
      try {
        const res = await apiRequest<{ cart: Cart; bill: BillSummary }>('/api/cart/items', {
          method: 'POST',
          token,
          body: JSON.stringify({ dish_id: dishId, quantity: 1, clear_other_restaurant: true }),
        });
        setCart(res.cart);
        setBill(res.bill);
        showToast('Added to cart');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Blocked by safety guardrail');
      }
    },
    [token, showToast]
  );

  const handleAuthChange = useCallback(
    async (nextToken: string, nextUser: PublicUser) => {
      setToken(nextToken);
      setUser(nextUser);
      setLiveOrderEvents([]);
      await refreshUserState(nextToken);
    },
    [refreshUserState]
  );

  return (
    <div className="min-h-screen bg-[#F7F6F2] text-[#16191D]">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        cartCount={bill?.item_count ?? 0}
        onOpenCart={() => setCartOpen(true)}
        user={user}
        onOpenProfile={() => setProfileOpen(true)}
      />

      <main className="pb-12">
        {activeTab === 'genie' && (
          <GenieChat
            token={token}
            user={user}
            cart={cart}
            bill={bill}
            meta={meta}
            usuals={usuals}
            liveOrderEvents={liveOrderEvents}
            onCartUpdated={handleCartUpdated}
            onOrderPlaced={handleOrderPlaced}
            onOpenProfile={() => setProfileOpen(true)}
            onQuickAddDish={handleQuickAddDish}
          />
        )}

        {activeTab === 'explore' && (
          <ExploreView
            token={token}
            user={user}
            meta={meta}
            onCartUpdated={handleCartUpdated}
            onOpenCart={() => setCartOpen(true)}
          />
        )}

        {activeTab === 'orders' && (
          <OrdersView
            token={token}
            orders={orders}
            usuals={usuals}
            onOrderChanged={handleOrderChanged}
            onQuickAddDish={handleQuickAddDish}
            onGoExplore={() => setActiveTab('explore')}
          />
        )}

        {activeTab === 'mcp' && (
          <McpPlayground
            activeToken={token}
            cities={meta?.cities ?? ['Madurai', 'Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']}
          />
        )}

        {activeTab === 'evals' && <EvalsDashboard />}
      </main>

      {/* Slide-over Cart Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]">
          <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-end border-b border-[#E3E0D8] px-4 py-3">
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="rounded-full p-1.5 text-[#525866] hover:bg-[#EFEDE6]"
                aria-label="Close cart drawer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <CartPanel
                token={token}
                cart={cart}
                bill={bill}
                userAddress={user?.profile.address}
                onCartUpdated={handleCartUpdated}
                onOrderPlaced={(ord) => {
                  handleOrderPlaced(ord);
                  setCartOpen(false);
                  setActiveTab('orders');
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Profile / Auth Modal */}
      <ProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        user={user}
        token={token}
        cities={meta?.cities ?? ['Madurai', 'Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']}
        onAuthChange={handleAuthChange}
        onProfileUpdated={(u) => setUser(u)}
        onSignOutDemo={async () => {
          await startDemoSession();
          setProfileOpen(false);
          showToast('Started fresh isolated demo session');
        }}
      />

      {/* Minimal Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-[#16191D] px-4 py-2.5 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
