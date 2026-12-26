import { useState } from 'react';
import { Check, Copy, LogOut } from 'lucide-react';
import { api, getAuthToken } from '../api';
import type { Diet, UserProfile } from '../types';

interface SettingsViewProps {
  user: UserProfile;
  cities: string[];
  onLogout: () => void;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export function SettingsView({ user, cities, onLogout, onToast }: SettingsViewProps) {
  const [evalDiet, setEvalDiet] = useState<Diet>('veg');
  const [evalCity, setEvalCity] = useState(cities[5] || 'Pune');
  const [evalBudget, setEvalBudget] = useState(500);
  const [evalAllergens, setEvalAllergens] = useState('peanut');
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const mcpUrl = `${origin}/mcp`;
  const sessionToken = getAuthToken();

  const copyText = (key: string, value: string) => {
    navigator.clipboard.writeText(value).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
      onToast('Copied to clipboard.');
    });
  };

  const handleGenerateEvalToken = async () => {
    setBusy(true);
    try {
      const allergens = evalAllergens
        .split(',')
        .map((a) => a.trim().toLowerCase())
        .filter(Boolean);
      const res = await api.createEvalToken({
        diet: evalDiet,
        allergens,
        city: evalCity,
        budget: evalBudget,
      });
      setGeneratedToken(res.token);
      onToast('Fresh evaluation user & bearer token created.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create token.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const tools = [
    'search_restaurants',
    'get_menu',
    'add_to_cart',
    'view_cart',
    'preview_order',
    'place_order',
    'track_order',
    'cancel_order',
  ];

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8 space-y-8">
      <div className="border-b border-[#e7e5e4] pb-5">
        <h1 className="font-display text-3xl font-bold text-[#1c1917]">Settings & MCP connection</h1>
        <p className="mt-1 text-sm text-[#57534e]">
          Connect external AI assistants and MCP Inspector directly to this running Streamable HTTP MCP endpoint.
        </p>
      </div>

      {/* MCP Endpoint details */}
      <section className="rounded-2xl border border-[#e7e5e4] bg-white p-6 space-y-5">
        <h2 className="font-display text-xl font-bold text-[#1c1917]">Streamable HTTP MCP endpoint</h2>
        <div>
          <label className="text-xs font-medium text-[#78716c]">Server URL</label>
          <div className="mt-1.5 flex items-center gap-2">
            <code className="flex-1 rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3.5 py-2 font-mono text-xs text-[#1c1917] truncate">
              {mcpUrl}
            </code>
            <button
              type="button"
              onClick={() => copyText('url', mcpUrl)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#e7e5e4] px-3 py-2 text-xs font-medium text-[#1c1917] hover:border-[#1c1917] cursor-pointer"
            >
              {copiedKey === 'url' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              Copy
            </button>
          </div>
        </div>

        {sessionToken && (
          <div>
            <label className="text-xs font-medium text-[#78716c]">Current session Bearer token</label>
            <div className="mt-1.5 flex items-center gap-2">
              <code className="flex-1 rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3.5 py-2 font-mono text-xs text-[#1c1917] truncate">
                {sessionToken}
              </code>
              <button
                type="button"
                onClick={() => copyText('session', sessionToken)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#e7e5e4] px-3 py-2 text-xs font-medium text-[#1c1917] hover:border-[#1c1917] cursor-pointer"
              >
                {copiedKey === 'session' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                Copy
              </button>
            </div>
          </div>
        )}

        <div>
          <div className="text-xs font-medium text-[#78716c]">Exposed MCP tools (exact set of 8)</div>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono text-xs text-[#1c1917]">
            {tools.map((t) => (
              <div key={t} className="rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3 py-2">
                {t}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Evaluation token generator */}
      <section className="rounded-2xl border border-[#e7e5e4] bg-white p-6 space-y-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#1c1917]">Provision evaluation token</h2>
          <p className="mt-1 text-xs text-[#57534e]">
            Calls <code className="font-mono text-[#1c1917]">POST /api/eval/token</code> to create a fresh isolated user for MCP Inspector or automated tests.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-[#57534e]">Diet</label>
            <select
              value={evalDiet}
              onChange={(e) => setEvalDiet(e.target.value as Diet)}
              className="mt-1 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3 py-2 text-sm text-[#1c1917]"
            >
              <option value="veg">veg</option>
              <option value="jain">jain</option>
              <option value="eggetarian">eggetarian</option>
              <option value="nonveg">nonveg</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534e]">City</label>
            <select
              value={evalCity}
              onChange={(e) => setEvalCity(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3 py-2 text-sm text-[#1c1917]"
            >
              {cities.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534e]">Allergens</label>
            <input
              value={evalAllergens}
              onChange={(e) => setEvalAllergens(e.target.value)}
              placeholder="peanut, dairy"
              className="mt-1 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3 py-2 text-sm text-[#1c1917]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534e]">Budget (₹)</label>
            <input
              type="number"
              value={evalBudget}
              onChange={(e) => setEvalBudget(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[#e7e5e4] bg-[#faf9f6] px-3 py-2 text-sm tabular-nums text-[#1c1917]"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={handleGenerateEvalToken}
          className="rounded-lg bg-[#1c1917] px-4 py-2 text-sm font-medium text-white hover:bg-[#332e2b] cursor-pointer disabled:opacity-50"
        >
          {busy ? 'Generating...' : 'Generate token'}
        </button>

        {generatedToken && (
          <div className="rounded-lg border border-[#e7e5e4] bg-[#faf9f6] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#166534]">Fresh token ready</span>
              <button
                type="button"
                onClick={() => copyText('eval', generatedToken)}
                className="text-xs font-medium text-[#e25429] cursor-pointer"
              >
                {copiedKey === 'eval' ? 'Copied' : 'Copy token'}
              </button>
            </div>
            <code className="mt-1 block break-all font-mono text-xs text-[#1c1917]">{generatedToken}</code>
          </div>
        )}
      </section>

      {/* Account sign out */}
      <section className="flex items-center justify-between rounded-2xl border border-[#e7e5e4] bg-white p-6">
        <div>
          <div className="text-sm font-semibold text-[#1c1917]">{user.name}</div>
          <div className="text-xs text-[#57534e]">{user.email}</div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-2 rounded-lg border border-[#e7e5e4] px-4 py-2 text-sm font-medium text-[#1c1917] hover:border-[#991b1b] hover:text-[#991b1b] cursor-pointer"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </section>
    </div>
  );
}
