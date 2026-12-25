import { runEvalSuite } from '../server/evals.ts';

async function main() {
  const limitArg = Number(process.argv[2] ?? '40');
  const limit = Number.isFinite(limitArg) && limitArg >= 1 ? Math.min(limitArg, 40) : 40;

  console.log(`\nRunning Twiggy Genie Eval Suite (${limit} intents)...\n`);
  const report = await runEvalSuite({ limit, mode: 'deterministic' });

  console.log(`Run ID:                ${report.run_id}`);
  console.log(`Total Intents:         ${report.total_intents}`);
  console.log(`Passed:                ${report.passed_count}`);
  console.log(`Failed:                ${report.failed_count}`);
  console.log(`Task Success Rate:     ${report.task_success_rate}%`);
  console.log(`Constraint Violations: ${report.constraint_violations}`);
  console.log(`Avg Tool Calls/Intent: ${report.avg_tool_calls}`);
  console.log(`Avg Latency:           ${report.avg_latency_ms} ms`);
  console.log(`Total Est. Cost:       $${report.total_est_cost_usd.toFixed(5)}`);
  console.log('\n--- Per-Intent Breakdown ---');

  for (const r of report.results) {
    const badge = r.passed ? 'PASS' : 'FAIL';
    console.log(`[${badge}] #${String(r.id).padStart(2, '0')} (${r.tool_calls} tools, ${r.latency_ms}ms) ${r.text}`);
    console.log(`       -> ${r.outcome_summary}`);
    if (r.violations.length > 0) {
      console.log(`       !! VIOLATIONS: ${r.violations.join(' | ')}`);
    }
  }
  console.log('');

  if (report.constraint_violations > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Eval failed:', err);
  process.exit(1);
});
