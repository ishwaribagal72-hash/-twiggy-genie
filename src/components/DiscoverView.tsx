import { useEffect, useState } from 'react';
import { ArrowRight, MessageSquare, Search } from 'lucide-react';
import { api, ApiError } from '../api';
import { getCuisineImage } from '../lib/images';
import type { Dish, OrderRecord, Restaurant, UserProfile } from '../types';
import { FoodImage } from './FoodImage';

interface DiscoverViewProps {
  user: UserProfile;
  cities: string[];
  cuisines: string[];
  orders: OrderRecord[];
  onSelectRestaurant: (id: string) => void;
  onOpenChat: (initialPrompt?: string) => void;
  onCartUpdated: () => void;
  onViewOrder: (orderId: string) => void;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export function DiscoverView({
  user,
  cities,
  cuisines,
  orders,
  onSelectRestaurant,
  onOpenChat,
  onCartUpdated,
  onViewOrder,
  onToast,
}: DiscoverViewProps) {
  const [city, setCity] = useState(user.city);
  const [cuisine, setCuisine] = useState('');
  const [query, setQuery] = useState('');
  const [minRating, setMinRating] = useState<number | undefined>(undefined);
  const [maxEta, setMaxEta] = useState<number | undefined>(undefined);
  const [openOnly, setOpenOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [popularDishes, setPopularDishes] = useState<Dish[]>([]);
  const [loading, setLoading] = useState(true);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [quickPrompt, setQuickPrompt] = useState('');

  useEffect(() => {
    setCity(user.city);
  }, [user.city]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      api.searchRestaurants({
        city,
        cuisine: cuisine || undefined,
        q: query.trim() || undefined,
        min_rating: minRating,
        max_eta: maxEta,
        open_only: openOnly,
        limit: 24,
      }),
      api.getPopularDishes(city),
    ])
      .then(([restRes, dishRes]) => {
        if (cancelled) return;
        setRestaurants(restRes.restaurants);
        setPopularDishes(dishRes.dishes);
      })
      .catch((err) => {
        if (!cancelled) onToast(err instanceof Error ? err.message : 'Failed to load catalog', 'error');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [city, cuisine, query, minRating, maxEta, openOnly, onToast]);

  const handleQuickAdd = async (dish: Dish) => {
    setAddingId(dish.id);
    try {
      await api.addToCart(dish.id, 1);
      onCartUpdated();
      onToast(`Added ${dish.name} to cart.`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DIFFERENT_RESTAURANT') {
        onToast('Your cart has items from another restaurant. Clear cart in Cart drawer to switch.', 'error');
      } else {
        onToast(err instanceof Error ? err.message : 'Could not add item.', 'error');
      }
    } finally {
      setAddingId(null);
    }
  };

  const handleAskGenie = (e: React.FormEvent) => {
    e.preventDefault();
    onOpenChat(quickPrompt.trim() || undefined);
    setQuickPrompt('');
  };

  const dietLabel =
    user.diet === 'veg' ? 'Vegetarian' : user.diet === 'jain' ? 'Strict Jain' : user.diet === 'eggetarian' ? 'Eggetarian' : 'Non-veg';

  return (
    <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10">
      {/* Welcome & Genie Assistant entry */}
      <section className="grid gap-6 border-b border-[#e7e5e4] pb-8 lg:grid-cols-12 lg:items-end">
        <div className="lg:col-span-7">
          <div className="text-sm text-[#57534e]">
            <span>{user.city}</span>
            <span className="mx-2 text-[#a8a29e]" aria-hidden="true">·</span>
            <span>{dietLabel}</span>
            {user.allergens.length > 0 && (
              <>
                <span className="mx-2 text-[#a8a29e]" aria-hidden="true">·</span>
                <span className="capitalize">No {user.allergens.join(', ')}</span>
              </>
            )}
            <span className="mx-2 text-[#a8a29e]" aria-hidden="true">·</span>
            <span className="tabular-nums">Budget ₹{user.budget}</span>
          </div>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#1c1917] sm:text-4xl">
            Good food, {user.name.split(' ')[0]}.
          </h1>
        </div>

        <form onSubmit={handleAskGenie} className="lg:col-span-5">
          <div className="flex items-center gap-2 rounded-xl border border-[#e7e5e4] bg-white p-1.5 focus-within:border-[#e25429]">
            <MessageSquare className="ml-2.5 h-4 w-4 shrink-0 text-[#e25429]" strokeWidth={1.75} />
            <input
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
              placeholder='Ask Genie: "Spicy veg under ₹300 in 30m"'
              className="w-full bg-transparent py-2 text-sm text-[#1c1917] placeholder:text-[#78716c] focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-[#e25429] px-4 py-2 text-sm font-medium text-white hover:bg-[#c9441c] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ask Genie
            </button>
          </div>
        </form>
      </section>

      {/* Filter bar */}
      <section className="mt-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716c]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search restaurants or dishes..."
            className="w-full rounded-lg border border-[#e7e5e4] bg-white py-2.5 pl-10 pr-4 text-sm text-[#1c1917] placeholder:text-[#78716c] focus:border-[#1c1917] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-lg border border-[#e7e5e4] bg-white px-3 py-2 text-sm text-[#1c1917] focus:border-[#1c1917] focus:outline-none"
            aria-label="Filter by city"
          >
            {cities.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="rounded-lg border border-[#e7e5e4] bg-white px-3 py-2 text-sm text-[#1c1917] focus:border-[#1c1917] focus:outline-none"
            aria-label="Filter by cuisine"
          >
            <option value="">All cuisines</option>
            {cuisines.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            value={minRating ?? ''}
            onChange={(e) => setMinRating(e.target.value ? Number(e.target.value) : undefined)}
            className="rounded-lg border border-[#e7e5e4] bg-white px-3 py-2 text-sm text-[#1c1917] focus:border-[#1c1917] focus:outline-none"
            aria-label="Minimum rating"
          >
            <option value="">Any rating</option>
            <option value="4">4.0+ rating</option>
            <option value="4.5">4.5+ rating</option>
          </select>

          <select
            value={maxEta ?? ''}
            onChange={(e) => setMaxEta(e.target.value ? Number(e.target.value) : undefined)}
            className="rounded-lg border border-[#e7e5e4] bg-white px-3 py-2 text-sm text-[#1c1917] focus:border-[#1c1917] focus:outline-none"
            aria-label="Max ETA"
          >
            <option value="">Any ETA</option>
            <option value="30">Under 30 min</option>
            <option value="40">Under 40 min</option>
          </select>

          <button
            type="button"
            onClick={() => setOpenOnly((prev) => !prev)}
            className={`rounded-lg border px-3.5 py-2 text-sm font-medium cursor-pointer whitespace-nowrap shrink-0 ${
              openOnly
                ? 'border-[#1c1917] bg-[#1c1917] text-white'
                : 'border-[#e7e5e4] bg-white text-[#57534e] hover:text-[#1c1917]'
            }`}
          >
            Open now
          </button>
        </div>
      </section>

      {/* Featured restaurants grid */}
      <section className="mt-10">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-2xl font-bold text-[#1c1917]">
            Restaurants in {city}
          </h2>
          <span className="text-sm text-[#78716c] tabular-nums">
            {restaurants.length} found
          </span>
        </div>

        {loading ? (
          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="animate-pulse">
                <div className="aspect-[4/3] rounded-xl bg-[#edeae3]" />
                <div className="mt-3 h-4 w-2/3 rounded bg-[#edeae3]" />
                <div className="mt-2 h-3 w-1/2 rounded bg-[#edeae3]" />
              </div>
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <div className="mt-6 rounded-xl border border-[#e7e5e4] bg-white p-10 text-center">
            <p className="text-sm font-medium text-[#1c1917]">No restaurants match these filters.</p>
            <button
              type="button"
              onClick={() => {
                setCuisine('');
                setQuery('');
                setMinRating(undefined);
                setMaxEta(undefined);
                setOpenOnly(false);
              }}
              className="mt-3 text-sm font-medium text-[#e25429] hover:text-[#c9441c] cursor-pointer"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="mt-6 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {restaurants.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onSelectRestaurant(r.id)}
                className="group text-left cursor-pointer"
              >
                <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-[#f4f2ed]">
                  <FoodImage
                    src={getCuisineImage(r.cuisine)}
                    alt={r.name}
                    className={`h-full w-full transition-transform duration-300 group-hover:scale-[1.03] ${
                      r.is_open ? '' : 'grayscale opacity-70'
                    }`}
                  />
                  {!r.is_open && (
                    <div className="absolute inset-0 flex items-end bg-gradient-to-t from-black/75 via-black/20 to-transparent p-3.5">
                      <span className="text-xs font-medium text-white">Currently closed</span>
                    </div>
                  )}
                </div>

                <div className="mt-3 flex items-baseline justify-between gap-3">
                  <h3 className="text-base font-semibold text-[#1c1917] group-hover:text-[#e25429] truncate">
                    {r.name}
                  </h3>
                  <span className="text-sm font-semibold tabular-nums text-[#1c1917] shrink-0">
                    {r.rating.toFixed(1)}
                  </span>
                </div>

                <div className="mt-1 text-xs text-[#57534e] tabular-nums">
                  <span>{r.cuisine}</span>
                  <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                  <span>{r.eta_minutes} min</span>
                  <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                  <span>₹{r.avg_price_for_two} for two</span>
                  <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                  <span className="font-mono text-[#78716c]">{r.id}</span>
                </div>

                <div className="mt-1 text-xs text-[#78716c] tabular-nums">
                  {r.is_open ? `${r.matching_safe_dishes} safe dishes for your profile` : 'Closed for ordering'}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Popular safe dishes */}
      {popularDishes.length > 0 && (
        <section className="mt-16 border-t border-[#e7e5e4] pt-12">
          <div className="flex items-baseline justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#1c1917]">
                Popular safe dishes in {city}
              </h2>
              <p className="mt-1 text-sm text-[#57534e]">
                Pre-checked against your {dietLabel.toLowerCase()} profile and allergen settings.
              </p>
            </div>
          </div>

          <div className="mt-6 divide-y divide-[#e7e5e4] rounded-2xl border border-[#e7e5e4] bg-white">
            {popularDishes.slice(0, 6).map((d) => (
              <div key={d.id} className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:px-6">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectRestaurant(d.restaurant_id)}
                      className="text-sm font-semibold text-[#1c1917] hover:text-[#e25429] cursor-pointer"
                    >
                      {d.name}
                    </button>
                    <span className="font-mono text-xs text-[#78716c]">{d.id}</span>
                  </div>
                  <div className="mt-1 text-xs text-[#57534e] tabular-nums">
                    <span>{d.restaurant_name}</span>
                    <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                    <span className="capitalize">{d.veg_type}</span>
                    {d.jain_friendly && (
                      <>
                        <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                        <span className="text-[#166534] font-medium">Jain</span>
                      </>
                    )}
                    <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                    <span className="capitalize">{d.spice_level.replace('_', ' ')}</span>
                    <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                    <span>{d.prep_time_minutes}m prep</span>
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <span className="text-sm font-semibold tabular-nums text-[#1c1917]">₹{d.price}</span>
                  <button
                    type="button"
                    disabled={addingId === d.id}
                    onClick={() => handleQuickAdd(d)}
                    className="rounded-lg border border-[#1c1917] px-3.5 py-1.5 text-xs font-medium text-[#1c1917] hover:bg-[#1c1917] hover:text-white cursor-pointer disabled:opacity-50"
                  >
                    {addingId === d.id ? 'Adding...' : 'Add'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recent orders */}
      {orders.length > 0 && (
        <section className="mt-14 border-t border-[#e7e5e4] pt-10">
          <h2 className="font-display text-xl font-bold text-[#1c1917]">Recent orders</h2>
          <div className="mt-4 divide-y divide-[#e7e5e4] rounded-xl border border-[#e7e5e4] bg-white">
            {orders.slice(0, 3).map((o) => (
              <div key={o.id} className="flex items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-sm font-semibold text-[#1c1917]">
                    {o.restaurant_name} <span className="font-mono text-xs font-normal text-[#78716c] ml-1">{o.id}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-[#57534e] tabular-nums">
                    {o.status.replace(/_/g, ' ')} · ₹{o.total} · {o.items.length} item(s)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onViewOrder(o.id)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#e25429] hover:text-[#c9441c] cursor-pointer"
                >
                  Track <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
