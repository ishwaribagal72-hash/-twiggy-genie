import React, { useState } from 'react';
import { api, ApiError } from '../api';
import type { Diet, UserProfile } from '../types';

const COMMON_ALLERGENS = ['peanut', 'dairy', 'gluten', 'tree_nuts', 'egg', 'shellfish', 'fish', 'soy'];

interface AuthViewProps {
  cities: string[];
  onAuthenticated: (user: UserProfile, token: string) => void;
}

export function AuthView({ cities, onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState(cities[0] || 'Bengaluru');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const toggleAllergen = (item: string) => {
    setAllergens((prev) => (prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ email, password });
        onAuthenticated(res.user, res.token);
      } else {
        const res = await api.register({
          name,
          email,
          password,
          city,
          address: address || undefined,
          diet,
          allergens,
          budget,
        });
        onAuthenticated(res.user, res.token);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleInstantDemo = async (preset: { diet: Diet; allergens: string[]; city: string; budget: number }) => {
    setError('');
    setLoading(true);
    try {
      const res = await api.createEvalToken(preset);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create session.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-5xl items-center px-6 py-12">
      <div className="grid w-full gap-12 lg:grid-cols-12">
        <div className="flex flex-col justify-center lg:col-span-5">
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#1c1917] sm:text-4xl">
            {mode === 'register' ? 'Create your dining profile' : 'Welcome back'}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#57534e]">
            Your dietary rule, allergens, city, and budget are enforced server-side on every menu view, cart addition, and MCP tool call.
          </p>

          <div className="mt-8 border-t border-[#e7e5e4] pt-6">
            <h2 className="text-sm font-semibold text-[#1c1917]">Try instantly with a fresh session</h2>
            <p className="mt-1 text-xs text-[#57534e]">
              Calls <code className="font-mono text-[#1c1917]">POST /api/eval/token</code> to create an isolated account with a real bearer token.
            </p>
            <div className="mt-4 flex flex-col gap-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleInstantDemo({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 })}
                className="flex items-center justify-between rounded-lg border border-[#e7e5e4] bg-white px-4 py-2.5 text-left text-sm hover:border-[#1c1917] cursor-pointer disabled:opacity-50"
              >
                <span className="font-medium text-[#1c1917]">Vegetarian · No peanut · Bengaluru</span>
                <span className="text-xs text-[#78716c] tabular-nums">₹500</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleInstantDemo({ diet: 'jain', allergens: [], city: 'Mumbai', budget: 600 })}
                className="flex items-center justify-between rounded-lg border border-[#e7e5e4] bg-white px-4 py-2.5 text-left text-sm hover:border-[#1c1917] cursor-pointer disabled:opacity-50"
              >
                <span className="font-medium text-[#1c1917]">Strict Jain · Mumbai</span>
                <span className="text-xs text-[#78716c] tabular-nums">₹600</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleInstantDemo({ diet: 'nonveg', allergens: ['shellfish'], city: 'Hyderabad', budget: 800 })}
                className="flex items-center justify-between rounded-lg border border-[#e7e5e4] bg-white px-4 py-2.5 text-left text-sm hover:border-[#1c1917] cursor-pointer disabled:opacity-50"
              >
                <span className="font-medium text-[#1c1917]">Non-veg · No shellfish · Hyderabad</span>
                <span className="text-xs text-[#78716c] tabular-nums">₹800</span>
              </button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="rounded-2xl border border-[#e7e5e4] bg-white p-6 sm:p-8">
            <div className="flex items-center gap-1 rounded-lg bg-[#f4f2ed] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`flex-1 rounded-md py-2 text-sm font-medium cursor-pointer ${
                  mode === 'register' ? 'bg-white text-[#1c1917] shadow-sm' : 'text-[#57534e] hover:text-[#1c1917]'
                }`}
              >
                Create account
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`flex-1 rounded-md py-2 text-sm font-medium cursor-pointer ${
                  mode === 'login' ? 'bg-white text-[#1c1917] shadow-sm' : 'text-[#57534e] hover:text-[#1c1917]'
                }`}
              >
                Sign in
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-[#57534e]">Full name</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Priya Sharma"
                    className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3.5 py-2.5 text-sm text-[#1c1917] focus:border-[#e25429] focus:outline-none"
                  />
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#57534e]">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="priya@example.com"
                    className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3.5 py-2.5 text-sm text-[#1c1917] focus:border-[#e25429] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#57534e]">Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3.5 py-2.5 text-sm text-[#1c1917] focus:border-[#e25429] focus:outline-none"
                  />
                </div>
              </div>

              {mode === 'register' && (
                <>
                  <div className="grid gap-4 sm:grid-cols-3">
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
                      <label className="block text-xs font-medium text-[#57534e]">Diet</label>
                      <select
                        value={diet}
                        onChange={(e) => setDiet(e.target.value as Diet)}
                        className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3 py-2.5 text-sm text-[#1c1917] focus:border-[#e25429] focus:outline-none"
                      >
                        <option value="veg">Vegetarian</option>
                        <option value="jain">Jain</option>
                        <option value="eggetarian">Eggetarian</option>
                        <option value="nonveg">Non-veg</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#57534e]">Default budget (₹)</label>
                      <input
                        type="number"
                        min={100}
                        max={20000}
                        step={50}
                        value={budget}
                        onChange={(e) => setBudget(Number(e.target.value))}
                        className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3.5 py-2.5 text-sm tabular-nums text-[#1c1917] focus:border-[#e25429] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#57534e]">Delivery address (optional)</label>
                    <input
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Defaults to central city address if left blank"
                      className="mt-1.5 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3.5 py-2.5 text-sm text-[#1c1917] focus:border-[#e25429] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#57534e]">Allergens to block</label>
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
                </>
              )}

              {error && (
                <div className="rounded-lg bg-[#fef2f2] px-3.5 py-2.5 text-sm text-[#991b1b]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-[#e25429] px-4 py-3 text-sm font-medium text-white hover:bg-[#c9441c] cursor-pointer disabled:opacity-60"
              >
                {loading ? 'Please wait...' : mode === 'register' ? 'Create account & continue' : 'Sign in'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
