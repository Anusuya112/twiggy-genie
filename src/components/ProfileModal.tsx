import React, { useEffect, useState } from 'react';
import { X, ShieldCheck, LogOut } from 'lucide-react';
import type { Diet, PublicUser } from '../lib/types.ts';
import { ALL_ALLERGENS } from '../lib/images.ts';
import { apiRequest } from '../lib/api.ts';

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  user: PublicUser | null;
  token: string | null;
  cities: string[];
  onAuthChange: (token: string, user: PublicUser) => void;
  onProfileUpdated: (user: PublicUser) => void;
  onSignOutDemo: () => void;
}

type ModalMode = 'profile' | 'login' | 'signup';

const DIET_OPTIONS: Array<{ id: Diet; label: string; desc: string }> = [
  { id: 'veg', label: 'Vegetarian', desc: 'Blocks egg & non-veg' },
  { id: 'jain', label: 'Jain', desc: 'Strict jain-friendly only' },
  { id: 'eggetarian', label: 'Eggetarian', desc: 'Allows veg & egg' },
  { id: 'nonveg', label: 'Non-veg', desc: 'All dishes allowed' },
];

export function ProfileModal({
  open,
  onClose,
  user,
  token,
  cities,
  onAuthChange,
  onProfileUpdated,
  onSignOutDemo,
}: ProfileModalProps) {
  const [mode, setMode] = useState<ModalMode>('profile');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Profile fields
  const [name, setName] = useState('');
  const [city, setCity] = useState('Madurai');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);

  // Auth fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (user) {
      setName(user.profile.name);
      setCity(user.profile.city);
      setAddress(user.profile.address);
      setDiet(user.profile.diet);
      setAllergens(user.profile.allergens);
      setBudget(user.profile.budget);
    }
    setError(null);
    setSuccessMsg(null);
  }, [user, open]);

  if (!open) return null;

  const toggleAllergen = (id: string) => {
    setAllergens((prev) => (prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]));
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiRequest<{ user: PublicUser }>('/api/profile', {
        method: 'PATCH',
        token,
        body: JSON.stringify({ name, city, address, diet, allergens, budget: Number(budget) }),
      });
      onProfileUpdated(res.user);
      setSuccessMsg('Profile saved. All guardrails and ETA calculations now use these settings.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await apiRequest<{ user: PublicUser; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onAuthChange(res.token, res.user);
      setMode('profile');
      setSuccessMsg('Signed in successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await apiRequest<{ user: PublicUser; token: string }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          name,
          city,
          address: address || undefined,
          diet,
          allergens,
          budget: Number(budget),
        }),
      });
      onAuthChange(res.token, res.user);
      setMode('profile');
      setSuccessMsg('Account created with isolated cart & order history.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signup failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
      <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E3E0D8] bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#E3E0D8] pb-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#16191D]">Account &amp; Safety Profile</h2>
            <p className="mt-1 text-sm text-[#525866]">
              Diet and allergen rules are enforced strictly in backend code.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#525866] hover:bg-[#EFEDE6] hover:text-[#16191D]"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="mt-4 flex gap-1 rounded-xl bg-[#EFEDE6] p-1">
          {([
            ['profile', 'Active Profile'],
            ['login', 'Log In'],
            ['signup', 'Sign Up'],
          ] as Array<[ModalMode, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setMode(id);
                setError(null);
                setSuccessMsg(null);
              }}
              className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-colors ${
                mode === id ? 'bg-white text-[#16191D] shadow-sm' : 'text-[#525866] hover:text-[#16191D]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-[#C81E1E]/25 bg-[#C81E1E]/5 px-4 py-3 text-sm text-[#9B1C1C]">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#0E7A46]/25 bg-[#0E7A46]/5 px-4 py-3 text-sm text-[#0E7A46]">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-[#525866]">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 w-full rounded-xl border border-[#E3E0D8] px-3.5 py-2.5 text-sm outline-none focus:border-[#D94814]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-[#525866]">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1.5 w-full rounded-xl border border-[#E3E0D8] px-3.5 py-2.5 text-sm outline-none focus:border-[#D94814]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-[#D94814] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#B83B0E] disabled:opacity-60"
            >
              {saving ? 'Signing in...' : 'Log In'}
            </button>
          </form>
        )}

        {(mode === 'profile' || mode === 'signup') && (
          <form onSubmit={mode === 'profile' ? handleSaveProfile : handleSignup} className="mt-5 space-y-4">
            {mode === 'profile' && user && (
              <div className="flex items-center justify-between rounded-xl bg-[#F7F6F2] px-4 py-2.5 text-xs text-[#525866]">
                <span className="truncate">
                  {user.isDemo ? 'Isolated guest session' : user.email}
                </span>
                <button
                  type="button"
                  onClick={onSignOutDemo}
                  className="ml-3 flex shrink-0 items-center gap-1 font-semibold text-[#16191D] hover:text-[#D94814]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Reset session</span>
                </button>
              </div>
            )}

            {mode === 'signup' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-[#525866]">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="arjun@example.com"
                    className="mt-1.5 w-full rounded-xl border border-[#E3E0D8] px-3.5 py-2 text-sm outline-none focus:border-[#D94814]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-[#525866]">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 6 characters"
                    className="mt-1.5 w-full rounded-xl border border-[#E3E0D8] px-3.5 py-2 text-sm outline-none focus:border-[#D94814]"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-[#525866]">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#E3E0D8] px-3.5 py-2 text-sm outline-none focus:border-[#D94814]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-[#525866]">
                  City
                </label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#E3E0D8] bg-white px-3.5 py-2 text-sm outline-none focus:border-[#D94814]"
                >
                  {cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold uppercase tracking-wide text-[#525866]">
                  Delivery Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, area, landmark"
                  className="mt-1.5 w-full rounded-xl border border-[#E3E0D8] px-3.5 py-2 text-sm outline-none focus:border-[#D94814]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-[#525866]">
                  Budget (₹)
                </label>
                <input
                  type="number"
                  min={50}
                  max={50000}
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-xl border border-[#E3E0D8] px-3.5 py-2 font-mono text-sm tabular-nums outline-none focus:border-[#D94814]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-[#525866]">
                Diet Rule (Enforced in Code)
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {DIET_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDiet(opt.id)}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                      diet === opt.id
                        ? 'border-[#16191D] bg-[#16191D] text-white'
                        : 'border-[#E3E0D8] bg-white text-[#16191D] hover:bg-[#F7F6F2]'
                    }`}
                  >
                    <div className="text-sm font-semibold">{opt.label}</div>
                    <div className={`text-[11px] ${diet === opt.id ? 'text-white/75' : 'text-[#525866]'}`}>
                      {opt.desc}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-[#525866]">
                Restricted Allergens
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                {ALL_ALLERGENS.map((alg) => {
                  const selected = allergens.includes(alg.id);
                  return (
                    <button
                      key={alg.id}
                      type="button"
                      onClick={() => toggleAllergen(alg.id)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-[#C81E1E] bg-[#C81E1E] text-white'
                          : 'border-[#E3E0D8] bg-white text-[#525866] hover:border-[#CFCAC0]'
                      }`}
                    >
                      {alg.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-[#D94814] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#B83B0E] disabled:opacity-60"
            >
              {saving
                ? 'Saving...'
                : mode === 'profile'
                ? 'Save Safety Profile'
                : 'Create Account & Start Ordering'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
