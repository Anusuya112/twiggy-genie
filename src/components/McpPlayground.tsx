import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { Diet, McpToolDef } from '../lib/types.ts';
import { ALL_ALLERGENS } from '../lib/images.ts';
import { apiRequest } from '../lib/api.ts';

interface McpPlaygroundProps {
  activeToken: string | null;
  cities: string[];
}

const DEFAULT_ARGS: Record<string, string> = {
  search_restaurants: JSON.stringify(
    { query: 'biryani', max_price: 350, max_eta_minutes: 35, limit: 4 },
    null,
    2
  ),
  get_menu: JSON.stringify({ restaurant_id: 'R007', safe_only: false }, null, 2),
  add_to_cart: JSON.stringify({ dish_id: 'D0001', quantity: 1 }, null, 2),
  view_cart: '{}',
  preview_order: '{}',
  place_order: JSON.stringify({ confirmation_id: '' }, null, 2),
  track_order: '{}',
  cancel_order: JSON.stringify({ order_id: 'ORD-000000', reason: 'Changed my mind' }, null, 2),
};

export function McpPlayground({ activeToken, cities }: McpPlaygroundProps) {
  const [tools, setTools] = useState<McpToolDef[]>([]);
  const [selectedTool, setSelectedTool] = useState<string>('search_restaurants');
  const [argsText, setArgsText] = useState(DEFAULT_ARGS.search_restaurants);
  const [callResult, setCallResult] = useState<{
    ok: boolean;
    guardrail_status: string;
    guardrail_note?: string;
    duration_ms: number;
    data: unknown;
  } | null>(null);
  const [calling, setCalling] = useState(false);
  const [callErr, setCallErr] = useState<string | null>(null);

  // Eval token generator (exact required contract: POST /api/eval/token)
  const [diet, setDiet] = useState<Diet>('veg');
  const [city, setCity] = useState('Madurai');
  const [budget, setBudget] = useState(500);
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [mintedToken, setMintedToken] = useState<string | null>(null);
  const [minting, setMinting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ tools: McpToolDef[] }>('/api/mcp/tools')
      .then((res) => setTools(res.tools))
      .catch(() => {});
  }, []);

  const currentToken = mintedToken || activeToken || '';
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const mcpUrl = `${origin}/mcp`;

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const mintEvalToken = async () => {
    setMinting(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/eval/token', {
        method: 'POST',
        body: JSON.stringify({ diet, allergens, city, budget: Number(budget) }),
      });
      setMintedToken(res.token);
    } finally {
      setMinting(false);
    }
  };

  const handleSelectTool = (name: string) => {
    setSelectedTool(name);
    setArgsText(DEFAULT_ARGS[name] ?? '{}');
    setCallResult(null);
    setCallErr(null);
  };

  const invokeTool = async () => {
    if (!currentToken) {
      setCallErr('Mint or sign in for a Bearer token first.');
      return;
    }
    let parsedArgs: Record<string, unknown>;
    try {
      parsedArgs = JSON.parse(argsText || '{}');
    } catch {
      setCallErr('Arguments must be valid JSON.');
      return;
    }
    setCalling(true);
    setCallErr(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        guardrail_status: string;
        guardrail_note?: string;
        duration_ms: number;
        data: unknown;
      }>('/api/mcp/call', {
        method: 'POST',
        token: currentToken,
        body: JSON.stringify({ tool: selectedTool, args: parsedArgs }),
      });
      setCallResult(res);
    } catch (err) {
      setCallErr(err instanceof Error ? err.message : 'Tool call failed.');
    } finally {
      setCalling(false);
    }
  };

  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${currentToken || '<YOUR_TOKEN>'}`,
          },
        },
      },
    },
    null,
    2
  );

  const selectedSpec = tools.find((t) => t.name === selectedTool);

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="border-b border-[#E3E0D8] pb-4">
        <h1 className="font-display text-3xl font-bold text-[#16191D]">Remote MCP Server</h1>
        <p className="mt-1 text-sm text-[#525866]">
          Streamable HTTP endpoint at <code className="rounded bg-[#EFEDE6] px-1.5 py-0.5 font-mono text-xs text-[#16191D]">{mcpUrl}</code> with per-user Bearer authentication and typed input/output schemas.
        </p>
      </div>

      {/* Eval Token Generator (POST /api/eval/token) */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#E3E0D8] bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#16191D]">
            <KeyRound className="h-4 w-4 text-[#D94814]" />
            <span>Generate Eval Bearer Token</span>
          </div>
          <p className="mt-1 text-xs text-[#525866]">
            Calls <code className="font-mono">POST /api/eval/token</code> to provision an isolated user with exact diet &amp; allergen rules.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as Diet)}
              className="rounded-xl border border-[#E3E0D8] bg-white px-3 py-2 text-xs outline-none"
            >
              <option value="veg">veg</option>
              <option value="jain">jain</option>
              <option value="eggetarian">eggetarian</option>
              <option value="nonveg">nonveg</option>
            </select>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="rounded-xl border border-[#E3E0D8] bg-white px-3 py-2 text-xs outline-none"
            >
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
              className="rounded-xl border border-[#E3E0D8] px-3 py-2 font-mono text-xs tabular-nums outline-none"
              placeholder="Budget"
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {ALL_ALLERGENS.map((a) => {
              const active = allergens.includes(a.id);
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() =>
                    setAllergens((prev) =>
                      prev.includes(a.id) ? prev.filter((x) => x !== a.id) : [...prev, a.id]
                    )
                  }
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                    active
                      ? 'border-[#C81E1E] bg-[#C81E1E] text-white'
                      : 'border-[#E3E0D8] text-[#525866]'
                  }`}
                >
                  {a.label}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={minting}
              onClick={mintEvalToken}
              className="rounded-xl bg-[#D94814] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B83B0E] disabled:opacity-50"
            >
              {minting ? 'Minting...' : 'POST /api/eval/token'}
            </button>
            {mintedToken && (
              <div className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-[#E3E0D8] bg-[#F7F6F2] px-3 py-2 font-mono text-xs">
                <span className="truncate">{mintedToken}</span>
                <button
                  type="button"
                  onClick={() => copyText('token', mintedToken)}
                  className="shrink-0 text-[#525866] hover:text-[#16191D]"
                >
                  {copiedKey === 'token' ? <Check className="h-3.5 w-3.5 text-[#0E7A46]" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Claude Desktop / Cursor / MCP Inspector config */}
        <div className="rounded-2xl border border-[#E3E0D8] bg-[#16191D] p-5 text-[#E5E7EB]">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">Claude Desktop / Cursor Config</h2>
            <button
              type="button"
              onClick={() => copyText('config', claudeConfig)}
              className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/20"
            >
              {copiedKey === 'config' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'config' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="mt-3 max-h-48 overflow-auto rounded-xl bg-black/30 p-3 font-mono text-xs leading-relaxed">
            {claudeConfig}
          </pre>
        </div>
      </section>

      {/* Interactive 8-Tool Tester */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_1fr]">
        <div className="rounded-2xl border border-[#E3E0D8] bg-white p-3">
          <div className="px-2 pb-2 text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
            8 Exposed MCP Tools
          </div>
          <div className="space-y-1">
            {tools.map((t) => (
              <button
                key={t.name}
                type="button"
                onClick={() => handleSelectTool(t.name)}
                className={`w-full rounded-xl px-3 py-2 text-left font-mono text-xs font-medium transition-colors ${
                  selectedTool === t.name
                    ? 'bg-[#16191D] text-white'
                    : 'text-[#525866] hover:bg-[#F3F1EA] hover:text-[#16191D]'
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-[#E3E0D8] bg-white p-5">
          {selectedSpec && (
            <div>
              <h3 className="font-mono text-lg font-bold text-[#16191D]">{selectedSpec.name}</h3>
              <p className="mt-1 text-sm text-[#525866]">{selectedSpec.description}</p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                Arguments (JSON)
              </label>
              <textarea
                rows={7}
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#E3E0D8] bg-[#FBFBF9] p-3 font-mono text-xs outline-none focus:border-[#16191D]"
              />
              <button
                type="button"
                disabled={calling}
                onClick={invokeTool}
                className="mt-3 flex items-center gap-2 rounded-xl bg-[#16191D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D94814] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{calling ? 'Calling tool...' : `Call ${selectedTool}`}</span>
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                  Response &amp; Guardrail Verdict
                </label>
                {callResult && (
                  <span
                    className={`flex items-center gap-1 font-mono text-xs font-semibold ${
                      callResult.guardrail_status === 'BLOCKED'
                        ? 'text-[#C81E1E]'
                        : callResult.guardrail_status === 'CONFIRM_REQUIRED'
                        ? 'text-[#B45309]'
                        : callResult.guardrail_status === 'SANITIZED'
                        ? 'text-[#1D4ED8]'
                        : 'text-[#0E7A46]'
                    }`}
                  >
                    {callResult.guardrail_status === 'BLOCKED' ? (
                      <ShieldAlert className="h-3.5 w-3.5" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    )}
                    {callResult.guardrail_status} · {callResult.duration_ms}ms
                  </span>
                )}
              </div>
              {callErr && (
                <div className="mt-2 rounded-xl border border-[#C81E1E]/25 bg-[#C81E1E]/5 px-3 py-2 text-xs text-[#9B1C1C]">
                  {callErr}
                </div>
              )}
              <pre className="mt-1.5 h-56 overflow-auto rounded-xl bg-[#16191D] p-3 font-mono text-[11px] leading-relaxed text-[#E5E7EB]">
                {callResult
                  ? JSON.stringify(callResult.data, null, 2)
                  : '// Click "Call" to execute this tool against the authenticated backend.'}
              </pre>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
