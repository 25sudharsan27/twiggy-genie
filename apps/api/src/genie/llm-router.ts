import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { stepCountIs, streamText } from 'ai';
import { env } from '../config/env';
import { ChatMessage } from '../common/types';

const FIRST_OUTPUT_TIMEOUT_MS = 25_000;
const MAX_STEPS = 12;
const RATE_LIMIT_RE = /quota|rate|exceeded|demand|429|503/i;

type Emit = (event: string, data: unknown) => void;
export type RunResult = { ok: boolean; model?: string; inputTokens?: number; outputTokens?: number; error?: string };

let roundRobin = 0;

/** Every (model, key) pair to try, starting at a rotating offset so load spreads across keys. */
function candidates() {
  const models = [env.gemini.model, ...env.gemini.fallbackModels];
  const combos = models.flatMap((model) => env.gemini.keys.map((key, i) => ({ model, key, label: `${model} key#${i + 1}` })));
  const start = roundRobin++ % Math.max(1, combos.length);
  return combos.map((_, i) => combos[(start + i) % combos.length]);
}

export const llmConfigured = () => env.gemini.keys.length > 0;

/**
 * Streams one agent turn. On a rate limit, overload or timeout *before anything reached the user*,
 * it fails over to the next key/model; a half-streamed turn is never replayed.
 */
export async function streamAgentTurn(opts: { system: string; messages: ChatMessage[]; tools: Record<string, any>; emit: Emit }): Promise<RunResult> {
  let lastError = 'LLM error';
  for (const { model, key, label } of candidates()) {
    let emitted = false;
    let failed = '';
    const abort = new AbortController();
    const firstOutputTimer = setTimeout(() => abort.abort(new Error(`timeout: no response from model in ${FIRST_OUTPUT_TIMEOUT_MS / 1000}s`)), FIRST_OUTPUT_TIMEOUT_MS);
    const markEmitted = () => { clearTimeout(firstOutputTimer); emitted = true; };

    try {
      const result = streamText({
        model: createGoogleGenerativeAI({ apiKey: key })(model),
        system: opts.system, messages: opts.messages, tools: opts.tools,
        stopWhen: stepCountIs(MAX_STEPS), temperature: 0.2, maxRetries: 0, abortSignal: abort.signal,
      } as any);

      for await (const p of result.fullStream as AsyncIterable<any>) {
        if (p.type === 'text-delta' && p.text) { markEmitted(); opts.emit('text', { delta: p.text }); }
        else if (p.type === 'tool-call') { markEmitted(); opts.emit('tool-call', { id: p.toolCallId, name: p.toolName, input: p.input }); }
        else if (p.type === 'tool-result') opts.emit('tool-result', { id: p.toolCallId, name: p.toolName, output: p.output });
        else if (p.type === 'tool-error') opts.emit('tool-result', { id: p.toolCallId, name: p.toolName, output: { error: { message: String(p.error) } } });
        else if (p.type === 'error') failed = String(p.error?.message || p.error);
      }
      if (!failed) {
        const usage: any = await Promise.resolve(result.totalUsage).catch(() => ({}));
        return { ok: true, model, inputTokens: usage?.inputTokens || 0, outputTokens: usage?.outputTokens || 0 };
      }
    } catch (e: any) {
      failed = e?.message || 'LLM error';
    } finally {
      clearTimeout(firstOutputTimer);
    }

    lastError = failed;
    console.warn(`genie: ${label} failed: ${failed.slice(0, 120)}`);
    if (emitted) break;
  }
  return {
    ok: false,
    error: RATE_LIMIT_RE.test(lastError) ? 'Genie is getting too many requests right now (free Gemini tier). Please wait ~30 seconds and try again.' : lastError,
  };
}

/** What the same tokens would cost on the paid tier (the free tier bills $0). */
export const estimateCostUsd = (inputTokens: number, outputTokens: number) =>
  +((inputTokens * env.gemini.priceInPerM + outputTokens * env.gemini.priceOutPerM) / 1e6).toFixed(6);
