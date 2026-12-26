import { useCallback, useEffect, useState } from 'react';
import { api, setAuthToken } from './api';
import { AuthView } from './components/AuthView';
import { CartDrawer } from './components/CartDrawer';
import { DiscoverView } from './components/DiscoverView';
import { GenieChatView } from './components/GenieChatView';
import { LandingView } from './components/LandingView';
import { MenuView } from './components/MenuView';
import { OrdersView } from './components/OrdersView';
import { ProfileView } from './components/ProfileView';
import { SettingsView } from './components/SettingsView';
import { TopBar } from './components/TopBar';
import type { AppView, CartSummary, OrderRecord, UserProfile } from './types';

export default function App() {
  const [view, setView] = useState<AppView>('landing');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [cities, setCities] = useState<string[]>(['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [counts, setCounts] = useState({ restaurants: 120, dishes: 3000, intents: 40 });
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [chatInitialPrompt, setChatInitialPrompt] = useState<string | undefined>(undefined);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);

  const showToast = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 3800);
  }, []);

  useEffect(() => {
    api
      .getMeta()
      .then((meta) => {
        if (meta.cities.length) setCities(meta.cities);
        setCuisines(meta.cuisines);
        setCounts(meta.counts);
      })
      .catch(() => {});
  }, []);

  const refreshCart = useCallback(() => {
    api
      .getCart()
      .then((res) => setCart(res.cart))
      .catch(() => {});
  }, []);

  const refreshOrders = useCallback(() => {
    api
      .getOrders()
      .then((res) => setOrders(res.orders))
      .catch(() => {});
  }, []);

  const handleAuthenticated = (nextUser: UserProfile, token: string) => {
    setAuthToken(token);
    setUser(nextUser);
    setView('discover');
    refreshCart();
    refreshOrders();
    showToast(`Signed in as ${nextUser.name}.`);
  };

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setAuthToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setCartOpen(false);
    setView('landing');
    showToast('Signed out.');
  };

  const handleNavigate = (next: AppView) => {
    if (!user && next !== 'landing' && next !== 'auth') {
      setView('auth');
      return;
    }
    setView(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectRestaurant = (id: string) => {
    setSelectedRestaurantId(id);
    setView('menu');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOrderPlaced = (order: OrderRecord) => {
    setCartOpen(false);
    setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
    setSelectedOrderId(order.id);
    setView('orders');
  };

  const handleOpenChat = (initialPrompt?: string) => {
    setChatInitialPrompt(initialPrompt);
    setView('chat');
  };

  return (
    <div className="min-h-screen bg-[#faf9f6] text-[#1c1917]">
      <TopBar
        view={view}
        user={user}
        cartCount={cart?.item_count || 0}
        onNavigate={handleNavigate}
        onOpenCart={() => setCartOpen(true)}
      />

      <main>
        {view === 'landing' && (
          <LandingView counts={counts} onStart={() => setView(user ? 'discover' : 'auth')} />
        )}

        {view === 'auth' && (
          <AuthView cities={cities} onAuthenticated={handleAuthenticated} />
        )}

        {user && view === 'discover' && (
          <DiscoverView
            user={user}
            cities={cities}
            cuisines={cuisines}
            orders={orders}
            onSelectRestaurant={handleSelectRestaurant}
            onOpenChat={handleOpenChat}
            onCartUpdated={refreshCart}
            onViewOrder={(orderId) => {
              setSelectedOrderId(orderId);
              setView('orders');
            }}
            onToast={showToast}
          />
        )}

        {user && view === 'menu' && selectedRestaurantId && (
          <MenuView
            restaurantId={selectedRestaurantId}
            onBack={() => setView('discover')}
            onCartUpdated={refreshCart}
            onToast={showToast}
          />
        )}

        {user && view === 'chat' && (
          <GenieChatView
            user={user}
            initialPrompt={chatInitialPrompt}
            onConsumeInitialPrompt={() => setChatInitialPrompt(undefined)}
            onCartUpdated={refreshCart}
            onOrderPlaced={handleOrderPlaced}
            onSelectRestaurant={handleSelectRestaurant}
            onToast={showToast}
          />
        )}

        {user && view === 'orders' && (
          <OrdersView
            orders={orders}
            selectedOrderId={selectedOrderId}
            onSelectOrder={setSelectedOrderId}
            onRefresh={refreshOrders}
            onToast={showToast}
          />
        )}

        {user && view === 'profile' && (
          <ProfileView
            user={user}
            cities={cities}
            onUpdated={(updated) => {
              setUser(updated);
              refreshCart();
            }}
            onToast={showToast}
          />
        )}

        {user && view === 'settings' && (
          <SettingsView
            user={user}
            cities={cities}
            onLogout={handleLogout}
            onToast={showToast}
          />
        )}
      </main>

      {user && (
        <CartDrawer
          open={cartOpen}
          cart={cart}
          onClose={() => setCartOpen(false)}
          onCartChange={setCart}
          onOrderPlaced={handleOrderPlaced}
          onToast={showToast}
        />
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2.5 text-sm font-medium shadow-lg ${
            toast.tone === 'error'
              ? 'bg-[#991b1b] text-white'
              : 'bg-[#1c1917] text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
