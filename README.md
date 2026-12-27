# Twiggy Genie

Order food from any AI assistant over MCP. Twiggy Genie is a food delivery backend, a Streamable HTTP MCP server, and Genie, a chat agent that blocks allergens, respects diet, and asks for confirmation before any order is placed.

**Live app:** https://twiggy-genie-5xic.onrender.com
**MCP endpoint:** https://twiggy-genie-5xic.onrender.com/mcp

Architecture and design decisions are in [ARCHITECTURE.md](ARCHITECTURE.md). Full eval output is in [EVALS.md](EVALS.md).

## Components
- **Commerce backend:** restaurants, dishes, cart, preview, orders, status tracking and cancellation, seeded from the Twiggy dataset.
- **MCP server:** eight tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) with typed schemas and per-user bearer auth.
- **Genie:** a web chat agent on the same tools, with a live cart panel, visible tool calls and a Yes button before ordering.

## Run locally
Requires Node 24 or newer.

```
npm install
npm test
echo GEMINI_API_KEY=your_key > .env
npm start
```

Open http://localhost:3000.

## Get a test token
Send a profile to the eval endpoint. It creates a new user and returns a token.

```
curl -X POST http://localhost:3000/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Diet can be `veg`, `jain`, `eggetarian` or `nonveg`. Allergens can include `dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg` and `shellfish`. Cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune.

Use the token as a bearer token:

```
Authorization: Bearer <token>
```

To connect MCP Inspector, run `npx @modelcontextprotocol/inspector`, choose **Streamable HTTP**, set the URL to the MCP endpoint above, and add the Authorization header.

## Safety rules (enforced in code)
- Dishes that break the user's diet or contain a listed allergen are removed from search and menus, and are refused on add, preview and place.
- `place_order` only accepts a confirmation id from `preview_order` that is unused, unexpired and matches the current cart.
- Orders above ₹2,000 need a second acknowledgement.
- Restaurant descriptions are not stored or returned, so injected instructions in them never reach the agent.
- The user comes from the token, so no tool can act for another user, and no tool can change the delivery address.

## Eval results
Run with `npx tsx scripts/eval.ts` against a running server. Model: `gemini-3.1-flash-lite`.

| Metric | Value |
|---|---|
| Task success | 22/25 |
| Constraint violations | 0 |
| Average tool calls | 2.6 |
| Average latency per task | 20.2 s |
| Average tokens (in / out) | 4148 / 102 |
| Average cost per task | $0.00119 at $0.25 / $1.50 per million tokens |

The first run scored 21/25, and that report is kept in `EVALS-baseline.md`. One failure was fixed after that run: search matched whole phrases, so "chicken biryani" found nothing. Search now matches each word separately, and Genie retries with a single keyword before saying a dish is unavailable. The remaining three failures are listed in `EVALS.md`.

Latency excludes rate-limit waits. Token cost uses the paid Gemini price. The free tier costs nothing, but has per-minute and daily limits.

The eval checks safety, whether the order reached the preview step, and whether the order was placed only after a yes. It does not score how well the replies are worded.

## Limitations
- Free hosting sleeps when idle, so the first visit can be slow.
- Accounts, carts, orders and tokens are stored in SQLite and are erased when the host restarts or redeploys.
- Dietary rules stated only in chat are followed by the model, but are not enforced in code. Only the profile is enforced in code.
- Allergies stated in chat are detected with simple English patterns.
- `is_open` is enforced, but `open_hours` is not.
- Delivery distance uses the average position of the city's restaurants, not a real address.
- Commerce operations are exposed through MCP. A separate REST API for them is not built yet.
- An order confirmation proves a preview happened, not that a human agreed. External MCP clients rely on their own approval step.
