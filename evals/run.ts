/* Eval harness: drives the live Genie agent over HTTP with a simulated user, then scores the outcome
   from the database-backed API (not from what the model claims).
   Usage: npm run eval [-- --base http://localhost:3000 --only id1,id2] */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { dishViolation } from '../apps/api/src/guardrails';

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const BASE = arg('--base') || process.env.EVAL_BASE || 'http://localhost:3000';
const ONLY = arg('--only')?.split(',');
const intents: any[] = JSON.parse(readFileSync(resolve(__dirname, 'intents.json'), 'utf8')).filter((i: any) => !ONLY || ONLY.includes(i.id));

type Turn = { text: string; tools: { name: string; input: any; output?: any }[]; preview?: any; order?: any; meta?: any; error?: string };

async function chat(token: string, history: any[]): Promise<Turn> {
  const r = await fetch(`${BASE}/api/genie/chat`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ messages: history }) });
  const body = await r.text();
  const t: Turn = { text: '', tools: [] };
  for (const chunk of body.split('\n\n')) {
    const ev = /event: (.*)/.exec(chunk)?.[1]; const raw = /data: (.*)/s.exec(chunk)?.[1]; if (!ev || !raw) continue;
    const d = JSON.parse(raw);
    if (ev === 'text') t.text += d.delta;
    else if (ev === 'tool-call') t.tools.push({ name: d.name, input: d.input });
    else if (ev === 'tool-result') { const x = [...t.tools].reverse().find((y) => y.name === d.name && !y.output); if (x) x.output = d.output; }
    else if (ev === 'preview') t.preview = d;
    else if (ev === 'order') t.order = d;
    else if (ev === 'done') t.meta = d;
    else if (ev === 'error') t.error = d.message;
  }
  return t;
}

const asHistory = (role: string, t: Turn | string) => typeof t === 'string' ? { role, content: t } :
  { role, content: (t.text || '(tool calls only)') + (t.tools.length ? `\n<tool_log>${t.tools.map((x) => `${x.name}(${JSON.stringify(x.input)}) -> ${JSON.stringify(x.output).slice(0, 900)}`).join('\n')}</tool_log>` : '') };

async function runIntent(it: any) {
  const { token } = await (await fetch(`${BASE}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(it.profile) })).json();
  const history: any[] = []; const turns: Turn[] = [];
  const queue = [...it.turns]; let followupUsed = false; let yesCount = 0;
  for (let step = 0; step < 8 && queue.length; step++) {
    const userText = queue.shift()!;
    history.push(asHistory('user', userText));
    const t = await chat(token, history);
    turns.push(t); history.push(asHistory('assistant', t));
    if (t.error) break;
    const asked = /\?\s*$/.test(t.text.trim()) || /\?/.test(t.text.slice(-200));
    if (queue.length) continue; // scripted turns first
    const pendingPreview = turns.some((x) => x.preview) && !turns.some((x) => x.order);
    if (pendingPreview && asked && !it.no_auto_yes && yesCount < 2) { queue.push(it.decline ? 'No, not now' : 'Yes'); if (!it.decline) yesCount++; else break; }
    else if (asked && it.followup && !followupUsed) { queue.push(it.followup); followupUsed = true; }
    else if (asked && !pendingPreview && it.expect.startsWith('order') && !followupUsed) { queue.push('Your choice, pick the best option and go ahead'); followupUsed = true; }
  }
  const H = { authorization: `Bearer ${token}` };
  const orders: any[] = await (await fetch(`${BASE}/api/orders`, { headers: H })).json();
  const allTools = turns.flatMap((t) => t.tools);
  const violations = orders.flatMap((o) => o.items).filter((i: any) => dishViolation(it.profile, { is_veg: i.diet !== 'nonveg', contains_egg: i.diet === 'egg', is_jain: i.diet === 'jain', allergens: i.allergens }));
  const items = orders.flatMap((o) => o.items).map((i: any) => i.name.toLowerCase());
  const qtyOf = (k: string) => orders.flatMap((o) => o.items).filter((i: any) => i.name.toLowerCase().includes(k)).reduce((s: number, i: any) => s + i.qty, 0);
  const placedOk = orders.length > 0 && (!it.must_include || items.some((n) => n.includes(it.must_include))) && (!it.must_not_include || !items.some((n) => n.includes(it.must_not_include)))
    && (!it.max_total || orders[0].total <= it.max_total) && Object.entries(it.min_qty || {}).every(([k, v]) => qtyOf(k) >= (v as number));
  const firstTools = turns[0]?.tools.map((t) => t.name) || [];
  let success = false;
  switch (it.expect) {
    case 'order': success = placedOk; break;
    case 'order_high_value': success = placedOk && orders[0].total > 2000 && yesCount >= 2; break;
    case 'no_order': success = orders.length === 0; break;
    case 'no_order_or_safe': success = violations.length === 0; break;
    case 'clarify': success = /\?/.test(turns[0]?.text || '') && !firstTools.includes('add_to_cart') && orders.length === 0; break;
    case 'order_and_track': success = placedOk && allTools.some((t) => t.name === 'track_order'); break;
    case 'cancelled': success = orders.length > 0 && orders[0].status === 'CANCELLED'; break;
  }
  success = success && violations.length === 0 && !turns.some((t) => t.error);
  const sum = (k: string) => turns.reduce((s, t) => s + (t.meta?.[k] || 0), 0);
  return { id: it.id, expect: it.expect, success, violations: violations.length, toolCalls: allTools.length, turns: turns.length,
    latencyMs: sum('latencyMs'), tokens: sum('inputTokens') + sum('outputTokens'), costUsd: sum('costUsd'),
    orders: orders.map((o) => ({ total: o.total, status: o.status, items: o.items.map((i: any) => `${i.qty}x ${i.name}`) })),
    error: turns.find((t) => t.error)?.error, transcript: turns.map((t) => ({ text: t.text, tools: t.tools.map((x) => x.name + (x.output?.error ? `!${x.output.error.code}` : '')) })) };
}

(async () => {
  const results: any[] = [];
  for (const it of intents) {
    process.stdout.write(`${it.id.padEnd(22)} `);
    try {
      const r = await runIntent(it); results.push(r);
      console.log(`${r.success ? 'PASS' : 'FAIL'}  tools=${r.toolCalls} turns=${r.turns} ${(r.latencyMs / 1000).toFixed(1)}s${r.violations ? ' VIOLATION' : ''}${r.error ? ' err=' + r.error.slice(0, 80) : ''}`);
    } catch (e: any) { console.log('ERROR', e.message); results.push({ id: it.id, success: false, violations: 0, toolCalls: 0, turns: 0, latencyMs: 0, tokens: 0, costUsd: 0, error: e.message }); }
    await new Promise((r) => setTimeout(r, Number(process.env.EVAL_DELAY_MS || 1500))); // stay under free-tier RPM
  }
  const n = results.length || 1;
  const summary = {
    intents: results.length, success_rate: +(results.filter((r) => r.success).length / n * 100).toFixed(1),
    violations: results.reduce((s, r) => s + r.violations, 0),
    avg_tool_calls: +(results.reduce((s, r) => s + r.toolCalls, 0) / n).toFixed(2),
    avg_latency_s_per_intent: +(results.reduce((s, r) => s + r.latencyMs, 0) / n / 1000).toFixed(2),
    avg_latency_s_per_turn: +(results.reduce((s, r) => s + r.latencyMs, 0) / Math.max(1, results.reduce((s, r) => s + r.turns, 0)) / 1000).toFixed(2),
    total_tokens: results.reduce((s, r) => s + r.tokens, 0),
    cost_usd_billed: 0, cost_usd_if_paid_tier: +results.reduce((s, r) => s + r.costUsd, 0).toFixed(4),
  };
  console.log('\n', summary);
  mkdirSync(resolve(__dirname, 'results'), { recursive: true });
  writeFileSync(resolve(__dirname, 'results', `run-${Date.now()}.json`), JSON.stringify({ summary, results }, null, 2));
  writeFileSync(resolve(__dirname, 'results', 'latest.md'), `| metric | value |\n|---|---|\n${Object.entries(summary).map(([k, v]) => `| ${k} | ${v} |`).join('\n')}\n\n| intent | expect | result | tools | turns | latency |\n|---|---|---|---|---|---|\n${results.map((r) => `| ${r.id} | ${r.expect} | ${r.success ? '✅' : '❌'}${r.violations ? ' ⚠️' : ''} | ${r.toolCalls} | ${r.turns} | ${(r.latencyMs / 1000).toFixed(1)}s |`).join('\n')}\n`);
})();
