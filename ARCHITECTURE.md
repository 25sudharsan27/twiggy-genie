# Twiggy Genie: Architecture

```
 Browser (React + Vite)                         External MCP client / eval bot
   │  POST /api/genie/chat (SSE)                   │  POST /mcp  (Bearer token)
   │  GET  /api/cart, /api/orders, SSE stream      │
   ▼                                               ▼
 ┌──────────────────────── NestJS (one process, one port) ───────────────────────┐
 │ GenieController ── AI SDK streamText(Gemini, tools) ──┐                        │
 │   yes-gate (human must say "yes" to this preview)     │                        │
 │                                                       ▼                        │
 │ McpController (Streamable HTTP, stateless) ──►  TOOLS registry (tools.ts)      │
 │ REST controllers ────────────────────────────►  commerce.ts  ◄── guardrails.ts │
 │ Simulator (interval) ── order_events ── SSE           │                        │
 └───────────────────────────────────────────────────────┼────────────────────────┘
                                                         ▼
                                                   PostgreSQL
```

## Code layout

```
apps/api/src/
  main.ts, app.module.ts      bootstrap: migrate + seed if empty, serve web build, mount feature modules
  config/env.ts               typed env (keys, model, ports, paths)
  database/                   pg pool + tx helper, schema, seed/ (catalog data, deterministic generator, loader)
  guardrails/                 pure rules: diet, injection, hours, geo (ETA), confirmation (yes / ₹2000)
  common/                     shared types, ToolError, SSE helper
  users/                      user repository (SQL)
  auth/                       JWT + bcrypt service, profile normalization, /api/auth, /api/me, /api/eval/token
  catalog/                    search + menu service, response views (withholds flagged text), REST
  cart/                       cart repository + service (add/update/clear with guardrails), REST
  orders/                     pricing, preview/place/track/cancel, status machine, simulator, REST + SSE
  tools/tool-registry.ts      the 10 tools: zod schema + handler, shared by MCP and Genie
  mcp/                        MCP server factory + stateless Streamable HTTP controller
  genie/                      system prompt, yes-gate, agent tool wrapper, Gemini key/model router, SSE chat
apps/web/src/
  App.tsx                     auth gate
  pages/MainPage.tsx          chat + cart + orders layout
  components/                 AuthScreen, ProfileFields/Editor, Header, ChatPanel, MessageBubble, ToolTrace, OrderPreviewCard, CartPanel, OrdersPanel
  hooks/                      useAuth, useGenieChat, useCartAndOrders, useVoiceInput
  lib/                        api client, Genie SSE stream parser + history builder
evals/
  run.ts                      runner + simulated user;  lib/client.ts (HTTP/SSE);  lib/scoring.ts (DB-based scoring)
```

## Key decisions

**One tool registry, two front doors.** `tools.ts` defines each tool once (zod schema + handler). The MCP server registers them for external clients; the Genie agent wraps the same definitions as AI SDK tools. Behaviour is the same whether a bot calls MCP or a human chats with Genie.

**Guardrails live in the service layer, not the prompt.** `guardrails.ts` and `commerce.ts` enforce them on every path, so a jailbroken or confused model still cannot violate them:

| Rule | Where it is enforced |
|---|---|
| Diet: veg excludes egg/meat, jain needs `is_jain`, eggetarian allows egg | `dishViolation()`, called on search filtering, get_menu, add_to_cart and again at preview/place |
| Allergens: normalized (milk→dairy, prawn→shellfish); egg dishes always carry `egg` | `dishViolation()` |
| Closed restaurants cannot take orders (IST clock, hours that cross midnight, temporarily closed) | `isOpen()` at add, preview and place |
| `place_order` requires a confirmation id | `confirmations` table: random id, bound to user, 5-min expiry, cart hash, single use (`FOR UPDATE` + `UPDATE … WHERE used_at IS NULL` + `UNIQUE orders.confirmation_id`) |
| Re-ask above ₹2,000 | Preview marks `high_value`; place_order needs `high_value_ack=true`. In Genie the yes-gate also requires **two** user "yes" messages |
| Prompt injection in restaurant data | Detected at seed time (`looksLikeInjection`) and stored as `flagged`. Tools return `[withheld …]` instead of the text, so the model never sees the payload. The system prompt also marks all tool data as untrusted |
| Agent can't place an order the user didn't approve | Genie's `place_order` wrapper checks that the latest user message is affirmative (English + Hinglish) and that the id matches the last preview shown |

**ETA** = slowest item `prep_min` + travel (`5 + 3 min/km`, haversine from the user's location to the restaurant).

**Lifecycle simulator**: PLACED → ACCEPTED (1 sim-min) → PREPARING (3) → OUT_FOR_DELIVERY (3 + prep) → DELIVERED (ETA). One sim-minute = `SIM_SECONDS_PER_MIN` real seconds (default 4). Transitions use conditional updates, so a concurrent cancel always wins. Each change is written to `order_events` and pushed over SSE. Cancel is allowed until OUT_FOR_DELIVERY.

**MCP transport**: Streamable HTTP in stateless mode. Each POST builds a server bound to the bearer token's user, with JSON responses enabled. No session affinity is needed, which suits ngrok and multiple replicas.

**Multi-turn memory**: the client sends the conversation each turn. Assistant turns carry a compact `<tool_log>` of earlier tool calls, so later turns still have dish, confirmation and order ids without server-side sessions.

**Model**: Gemini (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`, free tier) via the Vercel AI SDK, max 12 tool steps per turn, temperature 0.2.

**Rate limits (free tier ≈ 15 requests/min per Google project)**, handled in `genie/key-pool.ts` and `genie/llm-router.ts`:
- *Queue, don't fail.* Every model call (each agent step, not just each chat turn) goes through a pool of `GEMINI_API_KEYS`. A call takes the key with the most room in its 60-second window. When all keys are full it waits for the next free slot, and the user sees "you're in the queue". A 429 puts that key on cooldown for Google's `retry in Ns` and the call moves to another key. An error is shown only if no slot frees within `GEMINI_MAX_QUEUE_WAIT_MS` (45s).
- *Fewer calls per order.* `add_to_cart` accepts several items and `preview=true`, returning the confirmation preview in the same call. The tool loop stops right after a successful preview or placed order, and the server writes that reply itself instead of spending another model call. A typical order is 3 model calls (search → add+preview, then place after "yes") instead of about 6.
- A transient overload mid-stream is retried once, but only if nothing was shown to the user and no tool ran, so a cart action is never duplicated.

## Data
The seed is a deterministic synthetic generator: 6 cities × 20 restaurants × 25 dishes = 120 / 3,000. It includes restaurants open past midnight, breakfast-only and temporarily closed ones, and 36 injection texts. Drop a real dataset at `data/restaurants.json` (`{restaurants:[…], dishes:[…]}`) and it is loaded instead.

## Trade-offs / next steps
- The yes-gate state is in memory (single node). Move it to Redis or Postgres to scale out.
- Keyword search; pgvector embeddings would handle "something comforting" better.
- No real payments or addresses; the address is free text on the preview.
