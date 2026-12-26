import { ArrowRight, ShieldCheck, Terminal, UtensilsCrossed } from 'lucide-react';
import { HERO_IMAGE, SHOWCASE_CUISINES } from '../lib/images';
import { FoodImage } from './FoodImage';

interface LandingViewProps {
  counts: { restaurants: number; dishes: number; intents: number };
  onStart: () => void;
}

export function LandingView({ counts, onStart }: LandingViewProps) {
  return (
    <div className="bg-[#faf9f6] text-[#1c1917]">
      {/* Hero */}
      <section className="mx-auto max-w-6xl px-6 pt-12 pb-16 lg:pt-20 lg:pb-24">
        <div className="grid items-stretch gap-12 lg:grid-cols-12">
          <div className="flex flex-col justify-center lg:col-span-6">
            <p className="text-sm font-medium text-[#e25429]">
              Six Indian cities · Remote MCP server
            </p>
            <h1 className="mt-4 font-display text-4xl font-bold leading-[1.08] tracking-tight text-[#1c1917] sm:text-5xl lg:text-[3.5rem]">
              Order food from any AI assistant, with strict safeguards.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#57534e]">
              Twiggy Genie pairs real menus across Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, and Pune with an authenticated Streamable HTTP MCP server—enforcing dietary, allergen, budget, and confirmation rules in backend code.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onStart}
                className="inline-flex items-center gap-2 rounded-lg bg-[#e25429] px-6 py-3 text-sm font-medium text-white hover:bg-[#c9441c] cursor-pointer"
              >
                Explore menus & Genie AI
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
              </button>
              <a
                href="#mcp"
                className="inline-flex items-center gap-2 px-2 py-3 text-sm font-medium text-[#1c1917] hover:text-[#e25429]"
              >
                View MCP specification
              </a>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full overflow-hidden rounded-2xl bg-[#f4f2ed]">
              <FoodImage
                src={HERO_IMAGE}
                alt="Artisanal Indian dining spread with saffron biryani, garlic naan, dal makhani, and raita"
                className="h-72 w-full sm:h-96 lg:h-full"
              />
            </div>
          </div>
        </div>

        {/* Full-width factual strip */}
        <div className="mt-14 grid grid-cols-2 gap-6 border-t border-[#e7e5e4] pt-8 sm:grid-cols-4">
          <div>
            <div className="font-display text-3xl font-bold tabular-nums text-[#1c1917]">
              {counts.restaurants}
            </div>
            <div className="mt-1 text-sm text-[#57534e]">Restaurants (R001–R120)</div>
          </div>
          <div>
            <div className="font-display text-3xl font-bold tabular-nums text-[#1c1917]">
              {counts.dishes.toLocaleString('en-IN')}
            </div>
            <div className="mt-1 text-sm text-[#57534e]">Dishes (D0001–D3000)</div>
          </div>
          <div>
            <div className="font-display text-3xl font-bold tabular-nums text-[#1c1917]">8</div>
            <div className="mt-1 text-sm text-[#57534e]">Typed MCP tools</div>
          </div>
          <div>
            <div className="font-display text-3xl font-bold tabular-nums text-[#1c1917]">
              {counts.intents}
            </div>
            <div className="mt-1 text-sm text-[#57534e]">Evaluation intents</div>
          </div>
        </div>
      </section>

      {/* Featured cuisines */}
      <section id="cuisines" className="border-t border-[#e7e5e4] bg-white py-20">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h2 className="font-display text-3xl font-bold tracking-tight text-[#1c1917]">
                Curated kitchens across India
              </h2>
              <p className="mt-2 max-w-xl text-sm text-[#57534e]">
                Every dish carries original IDs, spice levels, Jain eligibility, verified allergen lists, and live distance-based ETA calculations.
              </p>
            </div>
            <button
              type="button"
              onClick={onStart}
              className="text-sm font-medium text-[#e25429] hover:text-[#c9441c] cursor-pointer whitespace-nowrap shrink-0"
            >
              Browse all restaurants →
            </button>
          </div>

          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {SHOWCASE_CUISINES.map((item) => (
              <button
                key={item.name}
                type="button"
                onClick={onStart}
                className="group text-left cursor-pointer"
              >
                <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[#f4f2ed]">
                  <FoodImage
                    src={item.image}
                    alt={item.name}
                    className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="mt-3 flex items-baseline justify-between gap-4">
                  <h3 className="text-base font-semibold text-[#1c1917]">{item.name}</h3>
                  <span className="text-xs text-[#78716c]">{item.caption}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Safeguards & MCP */}
      <section id="safeguards" className="border-t border-[#e7e5e4] bg-[#faf9f6] py-20">
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid gap-12 lg:grid-cols-3">
            <div>
              <ShieldCheck className="h-6 w-6 text-[#e25429]" strokeWidth={1.75} />
              <h3 className="mt-4 text-lg font-semibold text-[#1c1917]">Backend-enforced safety</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#57534e]">
                Veg, Jain, Eggetarian, and case-insensitive allergen filters run deterministically in SQLite and commerce services—never relying on model prompts alone. Missing allergen data is rejected by default.
              </p>
            </div>
            <div>
              <UtensilsCrossed className="h-6 w-6 text-[#e25429]" strokeWidth={1.75} />
              <h3 className="mt-4 text-lg font-semibold text-[#1c1917]">Single-use order confirmations</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#57534e]">
                Calling <code className="font-mono text-xs text-[#1c1917]">preview_order</code> creates an unpredictable confirmation ID bound to your user and exact cart hash. Cart edits invalidate it immediately, and orders above ₹2,000 require renewed approval.
              </p>
            </div>
            <div id="mcp">
              <Terminal className="h-6 w-6 text-[#e25429]" strokeWidth={1.75} />
              <h3 className="mt-4 text-lg font-semibold text-[#1c1917]">Remote MCP at /mcp</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#57534e]">
                Streamable HTTP transport authenticated with per-user bearer tokens. Exposes exactly 8 Zod-typed tools: search, menu, cart, preview, place, track, and cancel—ready for MCP Inspector.
              </p>
            </div>
          </div>

          <div className="mt-14 border-t border-[#e7e5e4] pt-10">
            <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-5">
                <h3 className="font-display text-2xl font-bold text-[#1c1917]">
                  Connect any MCP client in seconds
                </h3>
                <p className="mt-2 text-sm text-[#57534e]">
                  Provision a fresh authenticated evaluation user via <code className="font-mono text-xs text-[#1c1917]">POST /api/eval/token</code> and attach the returned bearer token to your MCP Inspector header.
                </p>
              </div>
              <div className="lg:col-span-7 overflow-x-auto rounded-xl bg-[#1c1917] p-5 text-xs leading-relaxed text-[#e7e5e4] font-mono">
                <pre>{`curl -X POST http://localhost:3000/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'

# Use the returned Bearer token with MCP Streamable HTTP:
# Endpoint: http://localhost:3000/mcp
# Header:   Authorization: Bearer <token>`}</pre>
              </div>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-[#e7e5e4] bg-white py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-6 text-sm text-[#57534e] sm:flex-row sm:items-center">
          <div className="font-display text-base font-semibold text-[#1c1917]">Twiggy Genie</div>
          <div>MCP Streamable HTTP · Deterministic dietary & allergen guardrails</div>
        </div>
      </footer>
    </div>
  );
}
