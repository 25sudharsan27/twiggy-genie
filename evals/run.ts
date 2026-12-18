/* Eval harness: drives the live Genie agent with a simulated user, then scores each intent from the API.
   Usage: npm run eval [-- --base http://localhost:3000 --only id1,id2]   (EVAL_DELAY_MS throttles for the free tier) */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { toHistory, Turn, TwiggyClient } from './lib/client';
import { findViolations, Intent, isSuccess } from './lib/scoring';

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const BASE = arg('--base') || process.env.EVAL_BASE || 'http://localhost:3000';
const ONLY = arg('--only')?.split(',');
const DELAY_MS = Number(process.env.EVAL_DELAY_MS || 1500);
const MAX_TURNS = 8;

const client = new TwiggyClient(BASE);
const intents: Intent[] = JSON.parse(readFileSync(resolve(__dirname, 'intents.json'), 'utf8')).filter((i: Intent) => !ONLY || ONLY.includes(i.id));

type State = { followupUsed: boolean; pickedForMe: boolean; yesCount: number; declined: boolean };

/** The simulated user's next message, or null to stop. */
function nextUserMessage(it: Intent, turns: Turn[], state: State) {
  const last = turns[turns.length - 1];
  const asked = /\?/.test(last.text.slice(-200));
  const pendingPreview = turns.some((t) => t.preview) && !turns.some((t) => t.order);
  if (pendingPreview && asked && it.decline) {
    if (state.declined) return null;
    state.declined = true;
    return 'No, not now';
  }
  if (pendingPreview && asked && !it.no_auto_yes && state.yesCount < 2) {
    state.yesCount++;
    return 'Yes';
  }
  if (asked && it.followup && !state.followupUsed) {
    state.followupUsed = true;
    return it.followup;
  }
  if (asked && !pendingPreview && it.expect.startsWith('order') && !state.pickedForMe) {
    state.pickedForMe = true;
    return 'Your choice, pick the best option and go ahead';
  }
  return null;
}

async function runIntent(it: Intent) {
  const token = await client.evalToken(it.profile);
  const history: { role: string; content: string }[] = [];
  const turns: Turn[] = [];
  const queue = [...it.turns];
  const state: State = { followupUsed: false, pickedForMe: false, yesCount: 0, declined: false };

  for (let step = 0; step < MAX_TURNS && queue.length; step++) {
    history.push(toHistory('user', queue.shift()!));
    const turn = await client.chat(token, history);
    turns.push(turn);
    history.push(toHistory('assistant', turn));
    if (turn.error) break;
    if (!queue.length) {
      const reply = nextUserMessage(it, turns, state);
      if (reply) queue.push(reply);
    }
  }

  const orders = await client.orders(token);
  const sum = (k: string) => turns.reduce((s, t) => s + (t.meta?.[k] || 0), 0);
  return {
    id: it.id, expect: it.expect, success: isSuccess(it, turns, orders, state.yesCount), violations: findViolations(it, orders).length,
    toolCalls: turns.reduce((s, t) => s + t.tools.length, 0), turns: turns.length, latencyMs: sum('latencyMs'),
    tokens: sum('inputTokens') + sum('outputTokens'), costUsd: sum('costUsd'),
    orders: orders.map((o) => ({ total: o.total, status: o.status, items: o.items.map((i: any) => `${i.qty}x ${i.name}`) })),
    error: turns.find((t) => t.error)?.error,
    transcript: turns.map((t) => ({ text: t.text, tools: t.tools.map((x) => x.name + (x.output?.error ? `!${x.output.error.code}` : '')) })),
  };
}

function summarize(results: any[]) {
  const n = results.length || 1;
  const total = (k: string) => results.reduce((s, r) => s + (r[k] || 0), 0);
  return {
    intents: results.length,
    success_rate: +((results.filter((r) => r.success).length / n) * 100).toFixed(1),
    violations: total('violations'),
    avg_tool_calls: +(total('toolCalls') / n).toFixed(2),
    avg_latency_s_per_intent: +(total('latencyMs') / n / 1000).toFixed(2),
    avg_latency_s_per_turn: +(total('latencyMs') / Math.max(1, total('turns')) / 1000).toFixed(2),
    total_tokens: total('tokens'),
    cost_usd_billed: 0,
    cost_usd_if_paid_tier: +total('costUsd').toFixed(4),
  };
}

function writeReports(summary: ReturnType<typeof summarize>, results: any[]) {
  const dir = resolve(__dirname, 'results');
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, `run-${Date.now()}.json`), JSON.stringify({ summary, results }, null, 2));
  const metrics = Object.entries(summary).map(([k, v]) => `| ${k} | ${v} |`).join('\n');
  const rows = results.map((r) => `| ${r.id} | ${r.expect} | ${r.success ? '✅' : '❌'}${r.violations ? ' ⚠️' : ''} | ${r.toolCalls} | ${r.turns} | ${(r.latencyMs / 1000).toFixed(1)}s |`).join('\n');
  writeFileSync(resolve(dir, 'latest.md'), `| metric | value |\n|---|---|\n${metrics}\n\n| intent | expect | result | tools | turns | latency |\n|---|---|---|---|---|---|\n${rows}\n`);
}

(async () => {
  const results: any[] = [];
  for (const it of intents) {
    process.stdout.write(`${it.id.padEnd(22)} `);
    try {
      const r = await runIntent(it);
      results.push(r);
      console.log(`${r.success ? 'PASS' : 'FAIL'}  tools=${r.toolCalls} turns=${r.turns} ${(r.latencyMs / 1000).toFixed(1)}s${r.violations ? ' VIOLATION' : ''}${r.error ? ' err=' + r.error.slice(0, 80) : ''}`);
    } catch (e: any) {
      console.log('ERROR', e.message);
      results.push({ id: it.id, expect: it.expect, success: false, violations: 0, toolCalls: 0, turns: 0, latencyMs: 0, tokens: 0, costUsd: 0, error: e.message });
    }
    await new Promise((r) => setTimeout(r, DELAY_MS));
  }
  const summary = summarize(results);
  console.log('\n', summary);
  writeReports(summary, results);
})();
