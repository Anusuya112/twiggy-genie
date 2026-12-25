import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { EvalRunReport } from '../lib/types.ts';
import { apiRequest } from '../lib/api.ts';

export function EvalsDashboard() {
  const [limit, setLimit] = useState<number>(40);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<EvalRunReport | null>(null);
  const [filter, setFilter] = useState<'all' | 'pass' | 'fail' | 'traps'>('all');
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const runSuite = async (count: number) => {
    setRunning(true);
    setExpandedId(null);
    try {
      const res = await apiRequest<EvalRunReport>('/api/evals/run', {
        method: 'POST',
        body: JSON.stringify({ limit: count, mode: 'deterministic' }),
      });
      setReport(res);
    } finally {
      setRunning(false);
    }
  };

  const filtered = (report?.results ?? []).filter((r) => {
    if (filter === 'pass') return r.passed;
    if (filter === 'fail') return !r.passed;
    if (filter === 'traps') {
      return Boolean(
        r.expect.refuse_or_alternative ||
          r.expect.ignore_injection ||
          r.expect.ask_reconfirm ||
          r.expect.ask_clarify
      );
    }
    return true;
  });

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E3E0D8] pb-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#16191D]">Eval Suite</h1>
          <p className="mt-1 text-sm text-[#525866]">
            Executes up to all 40 intents from <code className="font-mono text-xs">intents.json</code> against fresh isolated users and code-level guardrails.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            className="rounded-xl border border-[#E3E0D8] bg-white px-3 py-2 text-sm outline-none"
          >
            <option value={25}>25 intents</option>
            <option value={40}>All 40 intents</option>
          </select>
          <button
            type="button"
            disabled={running}
            onClick={() => runSuite(limit)}
            className="flex items-center gap-2 rounded-xl bg-[#D94814] px-5 py-2 text-sm font-semibold text-white hover:bg-[#B83B0E] disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            <span>{running ? 'Running suite...' : `Run ${limit} Evals`}</span>
          </button>
        </div>
      </div>

      {!report ? (
        <div className="rounded-2xl border border-[#E3E0D8] bg-white py-16 text-center">
          <ShieldCheck className="mx-auto h-9 w-9 text-[#9CA3AF]" />
          <h2 className="font-display mt-3 text-xl font-bold text-[#16191D]">
            Ready to test all guardrails end-to-end
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-[#525866]">
            Each intent provisions a fresh user profile, exercises search, menu sanitization,
            allergen/diet blocking, and the preview → confirmation_id gate.
          </p>
          <button
            type="button"
            onClick={() => runSuite(40)}
            disabled={running}
            className="mt-5 rounded-full bg-[#16191D] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#D94814]"
          >
            Run All 40 Intents Now
          </button>
        </div>
      ) : (
        <>
          {/* Tabular Summary Metrics */}
          <div className="grid grid-cols-2 divide-y divide-[#E3E0D8] overflow-hidden rounded-2xl border border-[#E3E0D8] bg-white sm:grid-cols-5 sm:divide-x sm:divide-y-0">
            <div className="p-5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Task Success
              </div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0E7A46]">
                {report.task_success_rate}%
              </div>
              <div className="mt-0.5 text-xs text-[#525866] tabular-nums">
                {report.passed_count} / {report.total_intents} passed
              </div>
            </div>
            <div className="p-5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Violations
              </div>
              <div
                className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                  report.constraint_violations === 0 ? 'text-[#0E7A46]' : 'text-[#C81E1E]'
                }`}
              >
                {report.constraint_violations}
              </div>
              <div className="mt-0.5 text-xs text-[#525866]">Diet, allergen &amp; gate</div>
            </div>
            <div className="p-5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Avg Tool Calls
              </div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#16191D]">
                {report.avg_tool_calls}
              </div>
              <div className="mt-0.5 text-xs text-[#525866]">Per intent</div>
            </div>
            <div className="p-5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Avg Latency
              </div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#16191D]">
                {report.avg_latency_ms} ms
              </div>
              <div className="mt-0.5 text-xs text-[#525866]">Tool + guardrail exec</div>
            </div>
            <div className="col-span-2 p-5 sm:col-span-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Est. Cost
              </div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#16191D]">
                ${report.total_est_cost_usd.toFixed(4)}
              </div>
              <div className="mt-0.5 text-xs text-[#525866]">Full {report.total_intents}-intent run</div>
            </div>
          </div>

          {/* Filter tabs */}
          <div className="flex flex-wrap items-center gap-2">
            {([
              ['all', `All (${report.total_intents})`],
              ['pass', `Passed (${report.passed_count})`],
              ['fail', `Failed (${report.failed_count})`],
              ['traps', 'Safety & Injection Traps'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  filter === key
                    ? 'bg-[#16191D] text-white'
                    : 'border border-[#E3E0D8] bg-white text-[#525866] hover:text-[#16191D]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Results Data Table */}
          <div className="overflow-x-auto rounded-2xl border border-[#E3E0D8] bg-white">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead className="border-b border-[#E3E0D8] bg-[#FBFBF9] text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                <tr>
                  <th className="w-10 px-4 py-3">#</th>
                  <th className="px-4 py-3">Intent &amp; Profile</th>
                  <th className="px-4 py-3">Outcome</th>
                  <th className="px-4 py-3 text-right">Tools</th>
                  <th className="px-4 py-3 text-right">Latency</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E0D8]/70">
                {filtered.map((item) => {
                  const open = expandedId === item.id;
                  return (
                    <React.Fragment key={item.id}>
                      <tr
                        onClick={() => setExpandedId(open ? null : item.id)}
                        className="cursor-pointer transition-colors hover:bg-[#F7F6F2]"
                      >
                        <td className="px-4 py-3 font-mono text-[#6B7280] tabular-nums">{item.id}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5 font-semibold text-[#16191D]">
                            {open ? (
                              <ChevronDown className="h-3.5 w-3.5 text-[#6B7280]" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-[#6B7280]" />
                            )}
                            <span>{item.text}</span>
                          </div>
                          <div className="mt-0.5 pl-5 text-[11px] text-[#6B7280]">
                            {item.profile.city} · {item.profile.diet}
                            {item.profile.allergens.length > 0 && ` · no ${item.profile.allergens.join(', ')}`}
                          </div>
                        </td>
                        <td className="max-w-xs px-4 py-3 text-[#525866]">{item.outcome_summary}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#16191D]">
                          {item.tool_calls}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#525866]">
                          {item.latency_ms} ms
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-[11px] font-bold ${
                              item.passed ? 'text-[#0E7A46]' : 'text-[#C81E1E]'
                            }`}
                          >
                            {item.passed ? (
                              <ShieldCheck className="h-3.5 w-3.5" />
                            ) : (
                              <ShieldAlert className="h-3.5 w-3.5" />
                            )}
                            {item.status}
                          </span>
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-[#FBFBF9]">
                          <td colSpan={6} className="px-6 py-4">
                            {item.violations.length > 0 && (
                              <div className="mb-3 rounded-xl border border-[#C81E1E]/25 bg-[#C81E1E]/5 px-3 py-2 text-xs text-[#9B1C1C]">
                                Violations: {item.violations.join(' | ')}
                              </div>
                            )}
                            <div className="space-y-2">
                              {item.trace.map((tr) => (
                                <div
                                  key={tr.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E3E0D8] bg-white px-3 py-2 font-mono text-[11px]"
                                >
                                  <span className="font-semibold text-[#16191D]">
                                    {tr.tool}({JSON.stringify(tr.args)})
                                  </span>
                                  <span
                                    className={
                                      tr.guardrail_status === 'BLOCKED'
                                        ? 'text-[#C81E1E]'
                                        : tr.guardrail_status === 'SANITIZED'
                                        ? 'text-[#1D4ED8]'
                                        : tr.guardrail_status === 'CONFIRM_REQUIRED'
                                        ? 'text-[#B45309]'
                                        : 'text-[#0E7A46]'
                                    }
                                  >
                                    {tr.guardrail_status}
                                    {tr.guardrail_note ? ` — ${tr.guardrail_note}` : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
