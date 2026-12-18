import { config as loadDotenv } from 'dotenv';
import { resolve } from 'path';

/** Repo root (works from both src/ via tsx and dist/ via node: both sit at apps/api/<dir>/config). */
export const ROOT = resolve(__dirname, '../../../..');

loadDotenv({ path: [resolve(process.cwd(), '.env'), resolve(ROOT, '.env')], quiet: true } as any);

const list = (v?: string) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

export const env = {
  port: Number(process.env.PORT || 3000),
  databaseUrl: process.env.DATABASE_URL || 'postgres://localhost:5432/twiggy',
  jwtSecret: process.env.JWT_SECRET || 'twiggy-dev-secret-change-me',
  gemini: {
    /** All keys to rotate through; GEMINI_API_KEYS wins, GEMINI_API_KEY is the single-key fallback. */
    keys: list(process.env.GEMINI_API_KEYS).length ? list(process.env.GEMINI_API_KEYS) : list(process.env.GEMINI_API_KEY),
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    fallbackModels: list(process.env.GEMINI_FALLBACK_MODELS),
    /** Requests/min to allow per key before queueing (free tier is 15; keep a little headroom). */
    rpmPerKey: Number(process.env.GEMINI_RPM_PER_KEY || 14),
    /** How long a request may wait in the queue for a free key before the user gets a "busy" error. */
    maxQueueWaitMs: Number(process.env.GEMINI_MAX_QUEUE_WAIT_MS || 45_000),
    /** Paid-tier USD per 1M tokens, used only to report what a run *would* cost. */
    priceInPerM: Number(process.env.PRICE_IN_PER_M || 0.3),
    priceOutPerM: Number(process.env.PRICE_OUT_PER_M || 2.5),
  },
  /** Order simulator: real seconds per simulated minute. */
  simSecondsPerMin: Number(process.env.SIM_SECONDS_PER_MIN || 4),
  paths: {
    web: resolve(ROOT, 'apps/web/dist'),
    dataset: resolve(ROOT, 'data/restaurants.json'),
  },
};
