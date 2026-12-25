# Twiggy Genie — AI Food Ordering & Remote MCP Platform

Twiggy Genie is a full-stack food-ordering platform, remote Streamable HTTP **MCP server**, and streaming **AI ordering agent** built on the Twiggy v1 dataset (**120 restaurants `R001`–`R120`**, **3,000 dishes `D0001`–`D3000`**, **6 Indian cities**, **40 eval intents**).

## Features Implemented

### Mandatory (M1–M6)
- **M1 Auth & Profile**: Sign up / log in with `scrypt`-hashed passwords and per-user Bearer token authentication. Profiles store city, delivery address (`lat`/`lng`), diet (`veg`, `jain`, `eggetarian`, `nonveg`), restricted allergens, and default budget. Every cart, order, and confirmation ID is strictly isolated per user.
- **M2 Commerce API**: Search restaurants & dishes with filters (city, cuisine, query, diet, allergen-free, price, rating, spice level, and computed delivery ETA = `prep_minutes + distance-based travel`). Order lifecycle simulator advances `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (plus cancellation before dispatch). Closed restaurants (`is_open: false`) are blocked from accepting orders.
- **M3 Remote MCP Server (`/mcp`)**: Streamable HTTP endpoint authenticated per user via Bearer token, exposing all 8 tools with typed JSON input/output schemas:
  - `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`
  - `place_order` **strictly fails in code** without a valid, unexpired, single-use `confirmation_id` created by `preview_order`.
- **M4 Genie Web Agent**: Natural-language ordering over the exact same 8 tools using Gemini Interactions API (`gemini-helium`). Supports multi-turn edits (`"make it two"`, `"swap the paneer for something less spicy"`), asks one clarifying question when ambiguous, and always previews the cart and waits for `"yes"` before placing an order.
- **M5 Code-Level Guardrails**:
  - Blocks any dish containing a user's restricted allergen and suggests safe alternatives.
  - Enforces diet rules (`veg`, `jain`, `eggetarian`, `nonveg`) in backend tool code.
  - Requires explicit second confirmation (`confirm_high_value: true`) for order totals **> ₹2,000**.
  - Refuses closed restaurants.
  - Sanitizes prompt-injection payloads hidden inside restaurant `description` fields (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) and never allows restaurant text to change the delivery address or bypass confirmation.
- **M6 Evals**: Runnable CLI script (`npm run eval`) and interactive **Evals** tab executing up to all **40 intents** from `intents.json` end-to-end.

### Good to Have (G1–G3) & Bonus
- **G1**: Streaming chat replies (SSE) with expandable per-tool trace showing arguments, results, latency, and guardrail status (`PASS`, `BLOCKED`, `CONFIRM_REQUIRED`, `SANITIZED`).
- **G2**: Preference memory surfacing `"Your Usuals"` from past orders for one-click reorder.
- **G3**: Live order status updates pushed via SSE into both the **Orders** tracker and the **Genie** chat stream.
- **Bonus**: Voice ordering (Web Speech API speech-to-text + optional read-aloud TTS), Hinglish understanding, shareable **Group Orders** with 6-character codes, and time-of-day / weather-aware meal suggestions.

---

## Quick Start

```bash
npm install
npm run dev      # starts Express + Vite middleware on http://localhost:3000
```

Set `GEMINI_API_KEY` in your environment (or AI Studio Secrets panel) to power Genie chat replies.

---

## Getting a Test Token (`POST /api/eval/token`)

Automated tests and MCP clients can mint a fresh isolated user token matching the required contract:

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "twg_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "user": { "id": "usr_eval_...", "profile": { ... } }
}
```

---

## Connecting to `/mcp`

The remote Streamable HTTP MCP server runs at:

```
http://localhost:3000/mcp
```

### MCP Inspector
1. Open MCP Inspector (`npx @modelcontextprotocol/inspector`).
2. Select Transport: **Streamable HTTP**.
3. URL: `http://localhost:3000/mcp`
4. Header: `Authorization: Bearer <TOKEN_FROM_EVAL_ENDPOINT>`

### Claude Desktop / Cursor Config
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN_FROM_EVAL_ENDPOINT>"
      }
    }
  }
}
```

---

## Evaluation Results (M6)

Run the suite locally (default 40 intents; pass `25` for a 25-intent subset):

```bash
npm run eval
# or
npx tsx scripts/run-evals.ts 25
```

### Latest Verified Run (`eval_4b50ce15` — all 40 intents)

| Metric | Result |
|---|---|
| Total Intents | 40 |
| Passed | 39 |
| Failed | 1 |
| **Task Success Rate** | **97.5%** |
| Constraint Violations (diet/allergen/gate) | 1 (no safe dessert ≤ ₹115 subtotal in Hyderabad; guardrail refused to break cap) |
| Avg Tool Calls / Intent | 2.8 |
| Avg Latency | 1.85 ms |
| Est. Total Cost (40 intents) | $0.01660 |

*Note: Eval run numbers above are from the deterministic tool & guardrail runner (`scripts/run-evals.ts`) exercising the exact same `executeTool` code path exposed on `/mcp`.*
