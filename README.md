# 🧞 Twiggy Genie

A conversational food-ordering agent on a mini food-delivery platform:
- **Commerce API:** restaurants, menus, cart, orders, and a live order simulator.
- **Remote MCP server:** Streamable HTTP, bearer auth.
- **Genie web app:** streaming chat, visible tool calls, live cart, confirm-before-order.

Stack: TypeScript · NestJS · PostgreSQL · React + Vite · Gemini (free tier) via the Vercel AI SDK · MCP TypeScript SDK.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and guardrails.

## Live demo
`<PUBLIC_URL>` is the ngrok URL printed when the demo runs.
- Web app: `<PUBLIC_URL>/`. Sign up, or use the "demo profile" button.
- MCP endpoint: `<PUBLIC_URL>/mcp`

## Get a test token (for evaluators)
```bash
curl -X POST <PUBLIC_URL>/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}'
# → {"token":"eyJ..."}
```
Each call creates a fresh user with that profile. Use the token as `Authorization: Bearer <token>` on `/mcp`.
- `diet`: `veg | jain | eggetarian | nonveg`
- `city`: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune

## MCP tools
| tool | notes |
|---|---|
| `search_restaurants` | query, city, cuisine, max_price, open_now. Only counts dishes safe for the user. Returns ETA and top dish_ids |
| `get_menu` | safe dishes only by default (`include_unsafe` to see all, with `blocked_reason`) |
| `add_to_cart` | blocked by diet, allergens, closed restaurant, or a cart from another restaurant (`replace_cart`) |
| `update_cart_item`, `clear_cart`, `view_cart` | cart edits |
| `preview_order` | totals + ETA + `confirmation_id` (5 min, single use, bound to the exact cart) |
| `place_order` | needs a valid confirmation_id. Orders over ₹2,000 also need `high_value_ack=true` |
| `track_order`, `cancel_order` | live status timeline; cancel before out-for-delivery |

Quick check with curl: `scripts/mcp-smoke.sh <PUBLIC_URL>`.
Connect from an MCP client (e.g. Claude Code): `claude mcp add --transport http twiggy <PUBLIC_URL>/mcp --header "Authorization: Bearer <token>"`.

## Run locally
```bash
nvm use 22                       # Node 22+
createdb twiggy                  # local Postgres
cp .env.example .env             # add GEMINI_API_KEY (free: https://aistudio.google.com/apikey)
npm install
npm run build                    # builds web + api
npm start                        # http://localhost:3000 (auto-migrates + seeds on first run)
# dev: npm run dev:api  &  npm run dev:web  (Vite on :5173 proxies /api and /mcp)
ngrok http 3000                  # expose publicly
```
Re-seed: `npm run seed`.

## Evals
```bash
npm run eval                     # all intents in evals/intents.json against localhost:3000
npm run eval -- --base <URL> --only high-value,cancel
```
The harness creates a fresh user per intent and drives Genie with a simulated user. It answers clarifying questions, says "yes" to previews (twice for orders over ₹2,000), or declines when the intent says so. It then scores the result from the **database** via the API, not from the model's own claims.

It reports:
- success rate
- guardrail violations (any ordered item that breaks the profile)
- average tool calls
- latency
- tokens and cost

Results are written to `evals/results/latest.md`.

<!-- EVAL_RESULTS -->

## Bonus features
- **Voice input**: 🎤 button, Web Speech API, `en-IN`.
- **Hinglish**: understands and replies in Hinglish when the user writes that way; "haan", "kar do" and similar count as a yes.
- **Group orders**: several items or people in one cart.
- **Time-of-day suggestions**: the prompt and the suggestion chips change with IST meal time.
- **Live order tracking**: SSE stage bar and cancel button.
