import { stepCountIs, streamText } from 'ai';
import { env } from '../config/env';
import { ChatMessage } from '../common/types';
import { keyPool, QueueTimeoutError } from './key-pool';

const MAX_STEPS = 12;
const QUEUE_NOTICE_AFTER_MS = 1500;

type Emit = (event: string, data: unknown) => void;
type StopFn = (opts: { steps: any[] }) => boolean;
export type RunResult = { ok: boolean; inputTokens?: number; outputTokens?: number; error?: string };

export const llmConfigured = () => keyPool.size > 0;

const BUSY_MESSAGE = 'Genie is very busy right now (free Gemini tier). Please try again in a minute.';

/**
 * Streams one agent turn. Every model call inside the tool loop goes through the key pool, which
 * queues when all keys are at their per-minute limit, so bursts wait instead of failing.
 */
export async function streamAgentTurn(opts: { system: string; messages: ChatMessage[]; tools: Record<string, any>; emit: Emit; stopAfter?: StopFn }): Promise<RunResult> {
  const first = await attemptTurn(opts);
  // A transient overload mid-stream is retried once, but only if nothing reached the user and no tool ran.
  if (!first.ok && first.retryable) {
    await new Promise((r) => setTimeout(r, 2000));
    return attemptTurn(opts);
  }
  return first;
}

async function attemptTurn(opts: Parameters<typeof streamAgentTurn>[0]): Promise<RunResult & { retryable?: boolean }> {
  let emittedAnything = false;
  const emit = (event: string, data: unknown) => { if (event !== 'status') emittedAnything = true; opts.emit(event, data); };
  let noticeSent = false;
  const onWait = (ms: number) => {
    if (noticeSent || ms < QUEUE_NOTICE_AFTER_MS) return;
    noticeSent = true;
    opts.emit('status', { message: `Lots of people ordering right now. You're in the queue (~${Math.ceil(ms / 1000)}s)…` });
  };

  let failed = '';
  try {
    const result = streamText({
      model: keyPool.model(onWait),
      system: opts.system,
      messages: opts.messages,
      tools: opts.tools,
      stopWhen: opts.stopAfter ? [stepCountIs(MAX_STEPS), opts.stopAfter] : stepCountIs(MAX_STEPS),
      temperature: 0.2,
      maxRetries: 0, // the pool does retries across keys
    } as any);

    for await (const p of result.fullStream as AsyncIterable<any>) {
      if (p.type === 'text-delta' && p.text) emit('text', { delta: p.text });
      else if (p.type === 'tool-call') emit('tool-call', { id: p.toolCallId, name: p.toolName, input: p.input });
      else if (p.type === 'tool-result') emit('tool-result', { id: p.toolCallId, name: p.toolName, output: p.output });
      else if (p.type === 'tool-error') emit('tool-result', { id: p.toolCallId, name: p.toolName, output: { error: { message: String(p.error) } } });
      else if (p.type === 'error') failed = String(p.error?.message || p.error);
    }
    if (!failed) {
      const usage: any = await Promise.resolve(result.totalUsage).catch(() => ({}));
      return { ok: true, inputTokens: usage?.inputTokens || 0, outputTokens: usage?.outputTokens || 0 };
    }
  } catch (e: any) {
    failed = e instanceof QueueTimeoutError ? BUSY_MESSAGE : e?.message || 'LLM error';
  }
  console.warn(`genie: turn failed: ${failed.slice(0, 160)}`);
  const retryable = !emittedAnything && /high demand|overloaded|unavailable|503/i.test(failed);
  return { ok: false, retryable, error: /quota|exhausted|rate.?limit|429|demand|QueueTimeout/i.test(failed) ? BUSY_MESSAGE : failed };
}

/** What the same tokens would cost on the paid tier (the free tier bills $0). */
export const estimateCostUsd = (inputTokens: number, outputTokens: number) =>
  +((inputTokens * env.gemini.priceInPerM + outputTokens * env.gemini.priceOutPerM) / 1e6).toFixed(6);
