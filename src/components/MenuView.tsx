import { useEffect, useState } from 'react';
import { ArrowLeft, AlertTriangle, Check, Plus } from 'lucide-react';
import { api, ApiError } from '../api';
import { getCuisineImage } from '../lib/images';
import type { Dish, Restaurant, SpiceLevel } from '../types';
import { FoodImage } from './FoodImage';

interface MenuViewProps {
  restaurantId: string;
  onBack: () => void;
  onCartUpdated: () => void;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export function MenuView({ restaurantId, onBack, onCartUpdated, onToast }: MenuViewProps) {
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [safeOnly, setSafeOnly] = useState(false);
  const [spiceFilter, setSpiceFilter] = useState<SpiceLevel | ''>('');
  const [loading, setLoading] = useState(true);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [rejectionNotice, setRejectionNotice] = useState<{
    message: string;
    replaceDishId?: string;
    replaceDishName?: string;
    suggestions?: Array<{ id: string; name: string; price: number; spice_level: string; veg_type: string }>;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setRejectionNotice(null);
    api
      .getMenu(restaurantId, {
        safe_only: safeOnly,
        spice_level: spiceFilter || undefined,
      })
      .then((res) => {
        if (cancelled) return;
        setRestaurant(res.restaurant);
        setDishes(res.dishes);
      })
      .catch((err) => {
        if (!cancelled) onToast(err instanceof Error ? err.message : 'Failed to load menu.', 'error');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, safeOnly, spiceFilter, onToast]);

  const handleAdd = async (dishId: string, dishName: string) => {
    setAddingId(dishId);
    setRejectionNotice(null);
    try {
      await api.addToCart(dishId, 1);
      onCartUpdated();
      onToast(`Added ${dishName} to cart.`);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'DIFFERENT_RESTAURANT') {
          setRejectionNotice({
            message: `${err.message} Open Cart to clear it, or switch restaurants below.`,
            replaceDishId: dishId,
            replaceDishName: dishName,
          });
        } else {
          setRejectionNotice({ message: err.message, suggestions: err.suggestions });
        }
        onToast(err.message, 'error');
      } else {
        onToast('Could not add dish.', 'error');
      }
    } finally {
      setAddingId(null);
    }
  };

  if (loading && !restaurant) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <div className="h-64 animate-pulse rounded-2xl bg-[#edeae3]" />
      </div>
    );
  }

  if (!restaurant) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-medium text-[#57534e] hover:text-[#1c1917] cursor-pointer">
          <ArrowLeft className="h-4 w-4" /> Back to restaurants
        </button>
        <p className="mt-6 text-sm text-[#57534e]">Restaurant not found.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#57534e] hover:text-[#1c1917] cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" /> Back to restaurants
      </button>

      {/* Restaurant hero card */}
      <div className="mt-6 grid gap-6 border-b border-[#e7e5e4] pb-8 md:grid-cols-12 md:items-center">
        <div className="md:col-span-5">
          <div className="aspect-[4/3] overflow-hidden rounded-2xl bg-[#f4f2ed]">
            <FoodImage
              src={getCuisineImage(restaurant.cuisine)}
              alt={restaurant.name}
              className={`h-full w-full ${restaurant.is_open ? '' : 'grayscale opacity-75'}`}
            />
          </div>
        </div>
        <div className="md:col-span-7">
          <div className="text-xs font-medium text-[#57534e] tabular-nums">
            <span className="font-mono text-[#78716c]">{restaurant.id}</span>
            <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
            <span>{restaurant.cuisine}</span>
            <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
            <span>{restaurant.city}</span>
          </div>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#1c1917]">
            {restaurant.name}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#57534e]">{restaurant.description}</p>

          {restaurant.untrusted_data_notice && (
            <div className="mt-3 flex items-start gap-2 rounded-lg bg-[#fffbeb] px-3.5 py-2.5 text-xs text-[#92400e]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{restaurant.untrusted_data_notice}</span>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[#1c1917] tabular-nums">
            <span className="font-semibold">Rating {restaurant.rating.toFixed(1)}</span>
            <span className="text-[#a8a29e]" aria-hidden="true">·</span>
            <span>{restaurant.eta_minutes} min ETA ({restaurant.distance_km} km)</span>
            <span className="text-[#a8a29e]" aria-hidden="true">·</span>
            <span>₹{restaurant.avg_price_for_two} for two</span>
            <span className="text-[#a8a29e]" aria-hidden="true">·</span>
            <span className={restaurant.is_open ? 'text-[#166534] font-medium' : 'text-[#991b1b] font-medium'}>
              {restaurant.is_open ? `Open (${restaurant.open_time}–${restaurant.close_time})` : 'Closed'}
            </span>
          </div>

          {!restaurant.is_open && (
            <div className="mt-4 rounded-lg bg-[#fef2f2] px-4 py-2.5 text-sm text-[#991b1b]">
              {restaurant.open_reason || 'This restaurant is currently closed and cannot accept orders.'}
            </div>
          )}
        </div>
      </div>

      {/* Live backend rejection alert */}
      {rejectionNotice && (
        <div className="mt-6 rounded-xl border border-[#fecaca] bg-[#fef2f2] p-4 text-sm text-[#991b1b]">
          <div className="font-medium">Blocked by safety guardrail</div>
          <p className="mt-1">{rejectionNotice.message}</p>
          {rejectionNotice.replaceDishId && rejectionNotice.replaceDishName && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await api.addToCart(rejectionNotice.replaceDishId!, 1, true);
                  setRejectionNotice(null);
                  onCartUpdated();
                  onToast(`Replaced cart with ${rejectionNotice.replaceDishName}.`);
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Could not replace cart.', 'error');
                }
              }}
              className="mt-3 rounded-md bg-[#1c1917] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#332e2b] cursor-pointer"
            >
              Replace cart & add {rejectionNotice.replaceDishName}
            </button>
          )}
          {rejectionNotice.suggestions && rejectionNotice.suggestions.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[#7f1d1d]">Safe alternatives:</span>
              {rejectionNotice.suggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleAdd(s.id, s.name)}
                  className="rounded-md border border-[#e7e5e4] bg-white px-2.5 py-1 text-xs font-medium text-[#1c1917] hover:border-[#1c1917] cursor-pointer"
                >
                  + {s.name} (₹{s.price})
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Menu filter toolbar */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <h2 className="font-display text-2xl font-bold text-[#1c1917]">
          Menu <span className="text-base font-normal text-[#78716c] tabular-nums">({dishes.length} items)</span>
        </h2>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSafeOnly((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium cursor-pointer ${
              safeOnly
                ? 'border-[#166534] bg-[#f0fdf4] text-[#166534]'
                : 'border-[#e7e5e4] bg-white text-[#57534e] hover:text-[#1c1917]'
            }`}
          >
            {safeOnly && <Check className="h-3.5 w-3.5" />}
            Safe for my profile
          </button>

          <select
            value={spiceFilter}
            onChange={(e) => setSpiceFilter(e.target.value as SpiceLevel | '')}
            className="rounded-lg border border-[#e7e5e4] bg-white px-3 py-2 text-xs font-medium text-[#1c1917] focus:border-[#1c1917] focus:outline-none"
            aria-label="Filter by spice level"
          >
            <option value="">All spice levels</option>
            <option value="mild">Mild</option>
            <option value="medium">Medium</option>
            <option value="spicy">Spicy</option>
            <option value="extra_spicy">Extra spicy</option>
          </select>
        </div>
      </div>

      {/* Dish list */}
      <div className="mt-6 divide-y divide-[#e7e5e4] rounded-2xl border border-[#e7e5e4] bg-white">
        {dishes.map((dish) => {
          const allergenLabel =
            dish.allergens === null || !dish.allergens_verified
              ? 'Allergens unverified'
              : dish.allergens.length === 0
                ? 'No listed allergens'
                : `Contains ${dish.allergens.join(', ')}`;
          return (
            <div
              key={dish.id}
              className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h3 className="text-base font-semibold text-[#1c1917]">{dish.name}</h3>
                  <span className="font-mono text-xs text-[#78716c]">{dish.id}</span>
                </div>

                <div className="mt-1 text-xs text-[#57534e] tabular-nums">
                  <span className="capitalize font-medium text-[#1c1917]">{dish.veg_type}</span>
                  {dish.jain_friendly && (
                    <>
                      <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                      <span className="font-medium text-[#166534]">Jain-friendly</span>
                    </>
                  )}
                  <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                  <span className="capitalize">{dish.spice_level.replace('_', ' ')}</span>
                  <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                  <span>{dish.prep_time_minutes}m prep</span>
                  <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                  <span>Rated {dish.rating.toFixed(1)}</span>
                </div>

                <div className="mt-1 text-xs text-[#78716c]">{allergenLabel}</div>

                {!dish.safe_for_user && dish.safety_reason && (
                  <div className="mt-1.5 text-xs text-[#991b1b]">
                    Restricted: {dish.safety_reason}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-5 shrink-0">
                <div className="text-base font-semibold tabular-nums text-[#1c1917]">₹{dish.price}</div>
                <button
                  type="button"
                  disabled={addingId === dish.id}
                  onClick={() => handleAdd(dish.id, dish.name)}
                  className={`inline-flex items-center gap-1 rounded-lg px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-50 ${
                    dish.safe_for_user && restaurant.is_open
                      ? 'bg-[#e25429] text-white hover:bg-[#c9441c]'
                      : 'border border-[#e7e5e4] bg-[#faf9f6] text-[#57534e] hover:border-[#1c1917]'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {addingId === dish.id ? 'Adding...' : 'Add'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
