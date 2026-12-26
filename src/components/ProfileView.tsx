import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { Diet, PreferenceMemory, UserProfile } from '../types';

const COMMON_ALLERGENS = ['peanut', 'dairy', 'gluten', 'tree_nuts', 'egg', 'shellfish', 'fish', 'soy'];

interface ProfileViewProps {
  user: UserProfile;
  cities: string[];
  onUpdated: (user: UserProfile) => void;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export function ProfileView({ user, cities, onUpdated, onToast }: ProfileViewProps) {
  const [name, setName] = useState(user.name);
  const [address, setAddress] = useState(user.address);
  const [city, setCity] = useState(user.city);
  const [diet, setDiet] = useState<Diet>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(user.budget);
  const [memory, setMemory] = useState<PreferenceMemory | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(user.name);
    setAddress(user.address);
    setCity(user.city);
    setDiet(user.diet);
    setAllergens(user.allergens);
    setBudget(user.budget);
  }, [user]);

  useEffect(() => {
    api
      .getProfile()
      .then((res) => setMemory(res.memory))
      .catch(() => {});
  }, [user.id]);

  const toggleAllergen = (item: string) => {
    setAllergens((prev) => (prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateProfile({ name, address, city, diet, allergens, budget });
      onUpdated(res.user);
      onToast('Profile and dietary preferences saved.');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not update profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8">
      <div className="border-b border-[#e7e5e4] pb-5">
        <h1 className="font-display text-3xl font-bold text-[#1c1917]">Profile & dietary preferences</h1>
        <p className="mt-1 text-sm text-[#57534e]">
          Changes apply immediately across menu filtering, Genie AI recommendations, and MCP tool calls.
        </p>
      </div>

      <form onSubmit={handleSave} className="mt-8 space-y-6 rounded-2xl border border-[#e7e5e4] bg-white p-6 sm:p-8">
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#57534e]">Full name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3.5 py-2.5 text-sm text-[#1c1917] focus:border-[#e25429] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534e]">Email (read-only)</label>
            <input
              disabled
              value={user.email}
              className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#f4f2ed] px-3.5 py-2.5 text-sm text-[#78716c]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#57534e]">Delivery address</label>
          <input
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3.5 py-2.5 text-sm text-[#1c1917] focus:border-[#e25429] focus:outline-none"
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-[#57534e]">City</label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3 py-2.5 text-sm text-[#1c1917] focus:border-[#e25429] focus:outline-none"
            >
              {cities.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534e]">Dietary rule</label>
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as Diet)}
              className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3 py-2.5 text-sm text-[#1c1917] focus:border-[#e25429] focus:outline-none"
            >
              <option value="veg">Vegetarian</option>
              <option value="jain">Strict Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-veg</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534e]">Default budget (₹)</label>
            <input
              type="number"
              min={100}
              max={100000}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
              className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3.5 py-2.5 text-sm tabular-nums text-[#1c1917] focus:border-[#e25429] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#57534e]">Allergens to strictly block</label>
          <div className="mt-2 flex flex-wrap gap-2">
            {COMMON_ALLERGENS.map((item) => {
              const active = allergens.includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => toggleAllergen(item)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                    active
                      ? 'border-[#1c1917] bg-[#1c1917] text-white'
                      : 'border-[#e7e5e4] bg-white text-[#57534e] hover:border-[#1c1917]'
                  }`}
                >
                  {item.replace('_', ' ')}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-[#e25429] px-6 py-2.5 text-sm font-medium text-white hover:bg-[#c9441c] cursor-pointer disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save preferences'}
        </button>
      </form>

      {/* Preference memory from past orders */}
      {memory && (memory.favorite_cuisines.length > 0 || memory.favorite_dishes.length > 0) && (
        <section className="mt-8 rounded-2xl border border-[#e7e5e4] bg-white p-6">
          <h2 className="font-display text-xl font-bold text-[#1c1917]">Preference memory</h2>
          <p className="mt-1 text-xs text-[#57534e]">
            Learned automatically from your past completed orders to personalize Genie AI suggestions.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 text-sm">
            <div>
              <div className="text-xs font-medium text-[#78716c]">Favorite cuisines</div>
              <div className="mt-1 text-[#1c1917]">
                {memory.favorite_cuisines.join(' · ') || 'None yet'}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-[#78716c]">Recently ordered dishes</div>
              <div className="mt-1 text-[#1c1917]">
                {memory.favorite_dishes.slice(0, 5).join(' · ') || 'None yet'}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
