# Architecture

## Overview
One Node.js and TypeScript service holds all three parts.

```mermaid
flowchart LR
  B[Browser chat] -->|/api/chat| G[Genie agent]
  G <-->|tool calling| L[Gemini]
  G -->|MCP over HTTP| M[MCP server /mcp]
  C[External MCP client] -->|bearer token| M
  M --> S[Service layer and guardrails]
  S --> D[(SQLite)]
```

| File | Role |
|---|---|
| `src/db.ts` | Schema and dataset seeding |
| `src/service.ts` | Search, cart, preview, order, tracking and guardrails |
| `src/auth.ts` | Users, profiles and hashed tokens |
| `src/mcp.ts` | Eight tools with input and output schemas |
| `src/genie.ts` | Agent loop and confirmation handling |
| `src/server.ts` | HTTP routes |

## Why guardrails are in code
A model can be wrong or be manipulated. The service layer therefore checks diet and profile allergens on add, and again on view, preview and place. The user always comes from the token, never from a tool argument.

Restaurant descriptions contain prompt injections. They are not loaded into the database, so no tool can return them. No MCP tool can change the delivery address.

## Confirmation flow
`preview_order` issues a random id tied to the user, cart version and total, valid for 5 minutes. `place_order` accepts it once. A cart change makes it invalid. Orders above ₹2,000 also need `acknowledge_high_value`.

Genie's model is not given `place_order`. The server calls it only when the user replies yes to the latest preview, and asks twice above ₹2,000.

A confirmation id proves that a preview happened, not that a human agreed. An external MCP client can preview and then place by itself, so there we rely on the client's tool approval.

## Ask or act
The model is instructed to ask one question when there is no clear food or referent, and otherwise to search using the stated limits. This is prompt behaviour, not a code guarantee.

## ETA and order status
ETA is the longest preparation time in the cart plus straight-line distance at 20 km/h. Order status is derived from the time since placement, so no background worker is needed.

## Known limitations
- The commerce logic is exposed through MCP, not yet through a separate REST API.
- A diet stated only in chat is followed by the model but not enforced in code.
- Allergies stated in chat are detected by simple English patterns.
- `is_open` is enforced, `open_hours` is not.
- The delivery location is the average position of the city's restaurants.
- Chat memory is held in server memory and is lost on restart.
- SQLite on a free host is erased on restart or redeploy.
