import { ShoppingBag } from 'lucide-react';
import type { AppView, UserProfile } from '../types';

interface TopBarProps {
  view: AppView;
  user: UserProfile | null;
  cartCount: number;
  onNavigate: (view: AppView) => void;
  onOpenCart: () => void;
}

export function TopBar({ view, user, cartCount, onNavigate, onOpenCart }: TopBarProps) {
  if (!user) {
    return (
      <header className="sticky top-0 z-30 border-b border-[#e7e5e4] bg-[#faf9f6]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="font-display text-xl font-bold tracking-tight text-[#1c1917] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Twiggy Genie
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#57534e]">
            <a href="#cuisines" className="hover:text-[#1c1917] whitespace-nowrap shrink-0">
              Cuisines
            </a>
            <a href="#safeguards" className="hover:text-[#1c1917] whitespace-nowrap shrink-0">
              Safeguards
            </a>
            <a href="#mcp" className="hover:text-[#1c1917] whitespace-nowrap shrink-0">
              MCP Server
            </a>
            <button
              type="button"
              onClick={() => onNavigate('auth')}
              className="hover:text-[#1c1917] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign in
            </button>
          </nav>

          <button
            type="button"
            onClick={() => onNavigate('auth')}
            className="rounded-lg bg-[#e25429] px-4 py-2 text-sm font-medium text-white hover:bg-[#c9441c] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Get started
          </button>
        </div>
      </header>
    );
  }

  const navItems: Array<{ id: AppView; label: string }> = [
    { id: 'discover', label: 'Discover' },
    { id: 'chat', label: 'Genie AI' },
    { id: 'orders', label: 'Orders' },
    { id: 'profile', label: 'Profile' },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-[#e7e5e4] bg-[#faf9f6]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-5 sm:px-8">
        <button
          type="button"
          onClick={() => onNavigate('discover')}
          className="font-display text-xl font-bold tracking-tight text-[#1c1917] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Twiggy Genie
        </button>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
          {navItems.map((item) => {
            const active = view === item.id || (view === 'menu' && item.id === 'discover');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'text-[#1c1917]' : 'text-[#57534e] hover:text-[#1c1917]'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 -bottom-[21px] h-[2px] bg-[#e25429]" />
                )}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onOpenCart}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1c1917] px-4 py-2 text-sm font-medium text-white hover:bg-[#332e2b] whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
          aria-label="Open cart"
        >
          <ShoppingBag className="h-4 w-4" strokeWidth={1.75} />
          <span>Cart ({cartCount})</span>
        </button>
      </div>

      {/* Mobile navigation strip */}
      <nav className="flex md:hidden items-center gap-5 overflow-x-auto border-t border-[#e7e5e4] px-5 py-2 text-xs font-medium">
        {navItems.map((item) => {
          const active = view === item.id || (view === 'menu' && item.id === 'discover');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`whitespace-nowrap shrink-0 cursor-pointer ${
                active ? 'text-[#e25429] font-semibold' : 'text-[#57534e]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
