/* Gemini key pool with queueing.
   The free tier allows ~15 requests/min per Google project. Instead of failing when a key is busy, every model
   call (each agent step) goes to the key with the most spare capacity; if all keys are full, the call waits in
   line for the next free slot. A 429 puts that key on cooldown for as long as Google asks, and the call is
   retried on another key. Callers only see an error if no slot frees up within maxQueueWaitMs. */
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { wrapLanguageModel } from 'ai';
import { env } from '../config/env';

const WINDOW_MS = 60_000;
/** A call that hasn't started responding by now is treated like an overload and retried elsewhere. */
const RESPONSE_START_TIMEOUT_MS = 25_000;
const DEFAULT_COOLDOWN_MS = 30_000;
const OVERLOAD_COOLDOWN_MS = 10_000;

type Slot = { label: string; key: string; model: string; calls: number[]; cooldownUntil: number };

export class QueueTimeoutError extends Error {}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason ?? new Error('aborted')); }, { once: true });
  });

function classify(e: any): 'rate_limit' | 'overload' | 'other' {
  const msg = String(e?.message || e);
  if (e?.statusCode === 429 || /quota|exhausted|rate.?limit|429/i.test(msg)) return 'rate_limit';
  if (e?.statusCode === 503 || /overloaded|high demand|unavailable|503|response start timeout/i.test(msg)) return 'overload';
  return 'other';
}

/** Google says how long to back off, e.g. "Please retry in 48.08s." */
function retryAfterMs(e: any) {
  const s = /retry in ([\d.]+)s/i.exec(String(e?.message || ''))?.[1] ?? e?.responseHeaders?.['retry-after'];
  return s ? Math.ceil(Number(s) * 1000) + 500 : DEFAULT_COOLDOWN_MS;
}

export class KeyPool {
  private slots: Slot[];
  private clients = new Map<string, any>();

  constructor(keys: string[], models: string[], private rpm: number, private maxWaitMs: number) {
    // Primary model first, so ties go to it; each (model, key) pair has its own quota.
    this.slots = models.flatMap((model) => keys.map((key, i) => ({ label: `${model} key#${i + 1}`, key, model, calls: [], cooldownUntil: 0 })));
  }

  get size() { return this.slots.length; }

  private client(slot: Slot) {
    const id = `${slot.key}|${slot.model}`;
    if (!this.clients.has(id)) this.clients.set(id, createGoogleGenerativeAI({ apiKey: slot.key })(slot.model));
    return this.clients.get(id);
  }

  /** Earliest time this slot can take another call. */
  private freeAt(slot: Slot, now: number) {
    slot.calls = slot.calls.filter((t) => now - t < WINDOW_MS);
    const windowFree = slot.calls.length < this.rpm ? now : slot.calls[slot.calls.length - this.rpm] + WINDOW_MS;
    return Math.max(windowFree, slot.cooldownUntil);
  }

  /** Waits for the slot with the most room and reserves one call on it. */
  private async acquire(deadline: number, onWait: (ms: number) => void, signal?: AbortSignal): Promise<Slot> {
    for (;;) {
      const now = Date.now();
      // Earliest free slot; among free ones, the least used (spreads load, and works when keys share a project quota).
      const best = this.slots
        .map((s) => ({ s, at: this.freeAt(s, now) }))
        .reduce((a, b) => (b.at < a.at || (b.at === a.at && b.s.calls.length < a.s.calls.length) ? b : a));
      if (best.at <= now) {
        best.s.calls.push(now); // reserved synchronously, so concurrent callers can't double-book
        if (process.env.GEMINI_LOG_CALLS === '1') console.log(`gemini: call via ${best.s.label} (${best.s.calls.length}/${this.rpm} this minute)`);
        return best.s;
      }
      if (best.at > deadline) throw new QueueTimeoutError('All Gemini keys are rate-limited right now.');
      onWait(best.at - now);
      await sleep(Math.min(best.at - now, 1000), signal);
    }
  }

  /** Runs fn on a pooled model, queueing and failing over across keys. */
  async run<T>(fn: (model: any, signal: AbortSignal) => PromiseLike<T>, opts: { signal?: AbortSignal; onWait?: (ms: number) => void } = {}): Promise<T> {
    const deadline = Date.now() + this.maxWaitMs;
    for (;;) {
      const slot = await this.acquire(deadline, opts.onWait ?? (() => undefined), opts.signal);
      const attempt = new AbortController();
      const signal = opts.signal ? AbortSignal.any([opts.signal, attempt.signal]) : attempt.signal;
      const timer = setTimeout(() => attempt.abort(new Error('response start timeout')), RESPONSE_START_TIMEOUT_MS);
      try {
        return await fn(this.client(slot), signal);
      } catch (e: any) {
        if (opts.signal?.aborted) throw e;
        const kind = classify(e);
        if (kind === 'other') throw e;
        slot.cooldownUntil = Date.now() + (kind === 'rate_limit' ? retryAfterMs(e) : OVERLOAD_COOLDOWN_MS);
        console.warn(`gemini: ${slot.label} ${kind}, cooling down ${Math.round((slot.cooldownUntil - Date.now()) / 1000)}s`);
        if (Date.now() > deadline) throw e;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  /** A LanguageModel whose every call (generate or stream step) goes through the pool. */
  model(onWait?: (ms: number) => void) {
    const base = this.client(this.slots[0]);
    return wrapLanguageModel({
      model: base,
      middleware: {
        wrapGenerate: ({ params }: any) => this.run((m, signal) => m.doGenerate({ ...params, abortSignal: signal }), { signal: params.abortSignal, onWait }),
        wrapStream: ({ params }: any) => this.run((m, signal) => m.doStream({ ...params, abortSignal: signal }), { signal: params.abortSignal, onWait }),
      },
    });
  }
}

export const keyPool = new KeyPool(env.gemini.keys, [env.gemini.model, ...env.gemini.fallbackModels], env.gemini.rpmPerKey, env.gemini.maxQueueWaitMs);
