import { ShoppingBag, User } from 'lucide-react';
import type { PublicUser } from '../lib/types.ts';

export type NavTab = 'genie' | 'explore' | 'orders' | 'mcp' | 'evals';

interface HeaderProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  cartCount: number;
  onOpenCart: () => void;
  user: PublicUser | null;
  onOpenProfile: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'genie', label: 'Genie' },
  { id: 'explore', label: 'Explore' },
  { id: 'orders', label: 'Orders' },
  { id: 'mcp', label: 'MCP' },
  { id: 'evals', label: 'Evals' },
];

export function Header({
  activeTab,
  onSelectTab,
  cartCount,
  onOpenCart,
  user,
  onOpenProfile,
}: HeaderProps) {
  const initials = user?.profile.name
    ? user.profile.name
        .split(' ')
        .map((p) => p[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : '';

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-[#E3E0D8] bg-[#F7F6F2]/95 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('genie')}
          className="font-display shrink-0 whitespace-nowrap text-xl font-bold tracking-tight text-[#16191D] transition-opacity hover:opacity-80"
        >
          Twiggy <span className="text-[#D94814]">Genie</span>
        </button>

        {/* Zone 2: Concise single-row navigation */}
        <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative whitespace-nowrap shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#16191D] text-white'
                    : 'text-[#525866] hover:bg-[#EFEDE6] hover:text-[#16191D]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary Cart CTA + compact Account button */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenProfile}
            title={user ? `${user.profile.name} · ${user.profile.city}` : 'Sign in / Profile'}
            className="flex h-9 shrink-0 items-center gap-2 rounded-full border border-[#E3E0D8] bg-white px-3 text-sm font-medium text-[#16191D] transition-colors hover:border-[#CFCAC0]"
          >
            <User className="h-4 w-4 text-[#525866]" />
            <span className="hidden sm:inline whitespace-nowrap">
              {user ? 'Profile' : 'Sign in'}
            </span>
            {initials && <span className="sm:hidden text-xs font-semibold">{initials}</span>}
          </button>

          <button
            type="button"
            onClick={onOpenCart}
            className="flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-[#D94814] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#B83B0E]"
          >
            <ShoppingBag className="h-4 w-4" />
            <span>Cart</span>
            {cartCount > 0 && (
              <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-white/20 px-1.5 font-mono text-xs tabular-nums">
                {cartCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Mobile navigation strip */}
      <div className="flex items-center gap-1 overflow-x-auto border-t border-[#E3E0D8] bg-[#F7F6F2] px-4 py-1.5 md:hidden">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium ${
                active ? 'bg-[#16191D] text-white' : 'text-[#525866]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </header>
  );
}
