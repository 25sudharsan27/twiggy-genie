#!/usr/bin/env bash
# Usage: scripts/mcp-smoke.sh [base_url]   — exercises the eval token + MCP tools with curl
B=${1:-http://localhost:3000}
T=$(curl -s -XPOST $B/api/eval/token -H 'content-type: application/json' -d '{"diet":"veg","allergens":["peanuts","dairy"],"city":"Bengaluru","budget":500}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
M(){ curl -s $B/mcp -H "authorization: Bearer $T" -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$1\",\"arguments\":$2}}" | node -pe 'const r=JSON.parse(require("fs").readFileSync(0));r.result?r.result.content[0].text:JSON.stringify(r)'; }
echo "== tools"; curl -s $B/mcp -H "authorization: Bearer $T" -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).result.tools.map(t=>t.name).join(", ")'
echo "== search dosa"; S=$(M search_restaurants '{"query":"dosa","open_now":true}'); echo "$S" | cut -c1-400
RID=$(echo "$S" | node -pe 'JSON.parse(require("fs").readFileSync(0)).results[0].restaurant_id'); DID=$(echo "$S" | node -pe 'JSON.parse(require("fs").readFileSync(0)).results[0].top_dishes[0].dish_id')
echo "== menu $RID"; M get_menu "{\"restaurant_id\":\"$RID\"}" | cut -c1-300
echo "== unsafe add (peanut/dairy dish)"; M add_to_cart '{"dish_id":"r001-d01"}' | cut -c1-200
echo "== add $DID x2"; M add_to_cart "{\"dish_id\":\"$DID\",\"qty\":2}" | cut -c1-200
echo "== place without preview"; M place_order '{"confirmation_id":"cnf_fake"}'
echo "== preview"; P=$(M preview_order '{}'); echo "$P" | cut -c1-300; CID=$(echo "$P" | node -pe 'JSON.parse(require("fs").readFileSync(0)).confirmation_id')
echo "== place"; O=$(M place_order "{\"confirmation_id\":\"$CID\"}"); echo "$O" | cut -c1-200; OID=$(echo "$O" | node -pe 'JSON.parse(require("fs").readFileSync(0)).order_id')
echo "== replay"; M place_order "{\"confirmation_id\":\"$CID\"}"
echo "== track"; M track_order "{\"order_id\":\"$OID\"}" | cut -c1-200
echo "== cancel"; M cancel_order "{\"order_id\":\"$OID\"}"
echo "== no auth"; curl -s -o /dev/null -w '%{http_code}\n' -XPOST $B/mcp -d '{}'
